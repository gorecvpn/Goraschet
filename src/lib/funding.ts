import type { Tx } from "./db";
import { prisma } from "./db";
import { allocateFunding, fundingNeed, summarizeInvestor, type FundingLike } from "./investors";

/** Все данные для расчёта капитала инвесторов организации. */
export async function loadInvestorBooks(orgId: string, tx: Tx = prisma) {
  const [investors, contracts, txs] = await Promise.all([
    tx.investor.findMany({ where: { orgId }, orderBy: { createdAt: "asc" } }),
    tx.contract.findMany({ where: { orgId, OR: [{ investorId: { not: null } }, { fundings: { some: {} } }] }, include: { payments: true, fundings: true, schedule: true, investor: true, client: true } }),
    tx.cashTransaction.findMany({ where: { orgId, investorId: { not: null } }, select: { id: true, type: true, amount: true, investorId: true, date: true } }),
  ]);
  return { investors, contracts, txs };
}

/**
 * Распределяет договор между инвесторами пропорционально свободному капиталу
 * (без тех, кто на паузе или в архиве). Возвращает созданные доли.
 */
export async function autoFundContract(tx: Tx, orgId: string, contractId: string): Promise<FundingLike[]> {
  const c = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
  if (c.investorId) return [];
  const books = await loadInvestorBooks(orgId, tx);
  const others = books.contracts.filter((x) => x.id !== c.id);
  const pool = books.investors.map((i) => ({ investorId: i.id, available: summarizeInvestor(i, others, books.txs).available, profitShareBp: i.profitShareBp }));
  const parts = allocateFunding(fundingNeed(c), pool);
  await tx.contractFunding.deleteMany({ where: { contractId: c.id } });
  if (parts.length) await tx.contractFunding.createMany({ data: parts.map((p) => ({ contractId: c.id, ...p })) });
  return parts;
}
