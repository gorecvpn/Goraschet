import { prisma } from "./db";
import { supplierDebt } from "./reports";

/** Поставщики организации с суммами закупок, оплат и долга. */
export async function suppliersWithDebt(orgId: string) {
  const [suppliers, contracts, txs] = await Promise.all([
    prisma.supplier.findMany({ where: { orgId }, orderBy: { name: "asc" } }),
    prisma.contract.findMany({ where: { orgId, supplierId: { not: null } }, select: { id: true, number: true, supplierId: true, status: true, purchasePrice: true, productName: true, startDate: true } }),
    prisma.cashTransaction.findMany({ where: { orgId, supplierId: { not: null } }, select: { id: true, supplierId: true, type: true, amount: true, date: true, note: true } }),
  ]);
  return { rows: suppliers.map((s) => ({ s, ...supplierDebt(s.id, contracts, txs) })), contracts, txs };
}

export async function totalSupplierDebt(orgId: string) {
  const { rows } = await suppliersWithDebt(orgId);
  return rows.reduce((a, r) => a + Math.max(0, r.debt), 0);
}
