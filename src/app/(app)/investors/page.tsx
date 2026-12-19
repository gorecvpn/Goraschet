import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { PageHeader, Money, Stat } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
import { InvestorsList, type InvestorRow } from "@/components/lists/InvestorsList";
import { summarizeInvestor, capitalShares } from "@/lib/investors";
import { loadInvestorBooks } from "@/lib/funding";
import { formatBp } from "@/lib/money";
import { formatPhone } from "@/lib/normalize";
import { todayDate, toISODate } from "@/lib/dates";
import { createInvestor, payoutInvestor, saveInvestorSettings } from "./actions";

export const metadata = { title: "Инвесторы" };

export default async function InvestorsPage({ searchParams }: { searchParams: Promise<{ tab?: string; ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser(["OWNER"]);
  const [books, boxes] = await Promise.all([
    loadInvestorBooks(u.orgId),
    prisma.cashbox.findMany({ where: { orgId: u.orgId, archived: false }, select: { id: true, name: true } }),
  ]);
  const summarized = books.investors.map((i) => ({ i, s: summarizeInvestor(i, books.contracts, books.txs) }));
  const shares = capitalShares(summarized.filter((r) => !r.i.archived).map((r) => ({ id: r.i.id, balance: r.s.balance })));
  const tot = summarized
    .filter((r) => !r.i.archived)
    .reduce(
      (a, r) => ({
        balance: a.balance + r.s.balance,
        inDeals: a.inDeals + r.s.inDeals,
        available: a.available + r.s.available,
        payable: a.payable + r.s.payable,
      }),
      { balance: 0, inDeals: 0, available: 0, payable: 0 },
    );
  const pool = u.org.investorMode === "POOL";
  const today = toISODate(todayDate());

  const rows: InvestorRow[] = summarized.map(({ i, s }) => ({
    id: i.id,
    name: i.name,
    phone: i.phone ?? "",
    phoneFmt: i.phone ? formatPhone(i.phone) : "",
    profitShareLabel: formatBp(i.profitShareBp),
    capitalShareLabel: formatBp(shares.get(i.id) ?? 0),
    publicToken: i.publicToken,
    autoReinvestProfit: i.autoReinvestProfit,
    paused: i.paused,
    archived: i.archived,
    balance: s.balance,
    inDeals: s.inDeals,
    free: s.free,
    accrued: s.accrued,
    payable: s.payable,
  }));

  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader
        title="Инвесторы"
        subtitle={
          pool
            ? "Новые договоры сами распределяются между инвесторами пропорционально свободному капиталу. Инвестор получает долю фактической прибыли — без процентов на вклад."
            : "Инвестор выбирается в договоре. Инвестор получает долю фактической прибыли — без процентов на вклад."
        }
        actions={
          <>
            <Modal trigger="+ Инвестор" title="Новый инвестор">
              <form action={createInvestor} className="space-y-3">
                <input name="name" required placeholder="ФИО" className="input" />
                <div className="grid grid-cols-2 gap-2">
                  <input name="phone" placeholder="Телефон" className="input" />
                  <input name="email" type="email" placeholder="E-mail" className="input" />
                </div>
                <label className="block">
                  <span className="label">Его доля от прибыли договоров, %</span>
                  <input name="share" inputMode="decimal" defaultValue={String(u.org.investorDefaultShareBp / 100)} className="input" />
                </label>
                <p className="muted text-xs">Остальное — доля компании за работу. Если сделка без прибыли, инвестор ничего не теряет сверх общего риска сделки и ничего не «набегает».</p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <label className="block min-w-0">
                    <span className="label">Первый вклад, ₽</span>
                    <input name="amount" inputMode="decimal" placeholder="0" className="input w-full min-w-0" />
                  </label>
                  <label className="block min-w-0">
                    <span className="label">Касса</span>
                    <select name="cashboxId" className="input w-full min-w-0">
                      {boxes.map((x) => (
                        <option key={x.id} value={x.id}>{x.name}</option>
                      ))}
                    </select>
                  </label>
                  <label className="block min-w-0">
                    <span className="label">Дата</span>
                    <input name="date" type="date" defaultValue={today} className="input w-full min-w-0" />
                  </label>
                </div>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="autoReinvestProfit" /> Прибыль оставлять в обороте (не выплачивать)</label>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="autoReinvestReturns" defaultChecked /> Вернувшийся капитал снова пускать в договоры</label>
                <details>
                  <summary className="muted cursor-pointer text-sm">Паспорт, адрес, заметки</summary>
                  <div className="mt-2 space-y-2">
                    <input name="passport" placeholder="Паспорт" className="input" />
                    <input name="address" placeholder="Адрес" className="input" />
                    <textarea name="notes" placeholder="Условия, заметки" className="input" />
                  </div>
                </details>
                <SubmitButton>Добавить</SubmitButton>
              </form>
            </Modal>
            <Modal trigger="Как участвуют" title="Участие инвесторов" triggerClass="btn-sec">
              <form action={saveInvestorSettings} className="space-y-3">
                <label className="flex items-start gap-2 text-sm">
                  <input type="radio" name="investorMode" value="POOL" defaultChecked={pool} className="mt-1" />
                  <span><b>Общий котёл.</b> Каждый новый договор автоматически делится между инвесторами пропорционально их свободному капиталу. Если свободного не хватает — остаток на деньгах компании.</span>
                </label>
                <label className="flex items-start gap-2 text-sm">
                  <input type="radio" name="investorMode" value="CONTRACT" defaultChecked={!pool} className="mt-1" />
                  <span><b>По договорам.</b> Чьи деньги в товаре, выбираете сами при оформлении.</span>
                </label>
                <label className="block">
                  <span className="label">Доля инвестора от прибыли по умолчанию, %</span>
                  <input name="defaultShare" inputMode="decimal" defaultValue={String(u.org.investorDefaultShareBp / 100)} className="input" />
                </label>
                <SubmitButton>Сохранить</SubmitButton>
              </form>
            </Modal>
          </>
        }
      />
      <div className="stagger mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Капитал инвесторов" value={<Money v={tot.balance} />} hint="вклады + прибыль − выплаты" />
        <Stat label="Работает в договорах" value={<Money v={tot.inDeals} />} />
        <Stat label="Можно вложить" value={<Money v={tot.available} />} tone="good" hint="в новые договоры" />
        <Stat label="К выплате" value={<Money v={tot.payable} />} tone={tot.payable ? "warn" : "default"} href="/investors?tab=payout" />
      </div>

      <InvestorsList rows={rows} boxes={boxes} today={today} initialTab={sp.tab} payoutInvestor={payoutInvestor} />

      <p className="muted mt-3 text-xs">Капитал возвращается в «свободно» по мере оплат клиентов. Прибыль начисляется только из фактически полученных денег: нет оплаты — нет прибыли, и наоборот.</p>
    </div>
  );
}
