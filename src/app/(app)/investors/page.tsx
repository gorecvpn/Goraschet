import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { PageHeader, Card, Money, Table, Empty, Stat, Badge } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
import { summarizeInvestor, capitalShares } from "@/lib/investors";
import { loadInvestorBooks } from "@/lib/funding";
import { formatBp } from "@/lib/money";
import { todayDate, toISODate } from "@/lib/dates";
import { createInvestor, payoutInvestor, saveInvestorSettings } from "./actions";

export const metadata = { title: "Инвесторы" };

const TABS = [["active", "Работают"], ["payout", "К выплате"], ["paused", "На паузе"], ["archive", "Архив"]] as const;

export default async function InvestorsPage({ searchParams }: { searchParams: Promise<{ tab?: string; ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser(["OWNER"]);
  const tab = sp.tab ?? "active";
  const [books, boxes] = await Promise.all([loadInvestorBooks(u.orgId), prisma.cashbox.findMany({ where: { orgId: u.orgId, archived: false } })]);
  const rows = books.investors.map((i) => ({ i, s: summarizeInvestor(i, books.contracts, books.txs) }));
  const shares = capitalShares(rows.filter((r) => !r.i.archived).map((r) => ({ id: r.i.id, balance: r.s.balance })));
  const tot = rows.filter((r) => !r.i.archived).reduce((a, r) => ({ balance: a.balance + r.s.balance, inDeals: a.inDeals + r.s.inDeals, available: a.available + r.s.available, payable: a.payable + r.s.payable }), { balance: 0, inDeals: 0, available: 0, payable: 0 });
  const shown = rows.filter((r) => tab === "archive" ? r.i.archived : tab === "paused" ? !r.i.archived && r.i.paused : tab === "payout" ? !r.i.archived && r.s.payable > 0 : !r.i.archived && !r.i.paused);
  const count = (k: string) => rows.filter((r) => k === "archive" ? r.i.archived : k === "paused" ? !r.i.archived && r.i.paused : k === "payout" ? !r.i.archived && r.s.payable > 0 : !r.i.archived && !r.i.paused).length;
  const pool = u.org.investorMode === "POOL";
  const today = toISODate(todayDate());
  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader
        title="Инвесторы"
        subtitle={pool ? "Новые договоры сами распределяются между инвесторами пропорционально свободному капиталу. Инвестор получает долю фактической прибыли — без процентов на вклад." : "Инвестор выбирается в договоре. Инвестор получает долю фактической прибыли — без процентов на вклад."}
        actions={
          <>
            <Modal trigger="+ Инвестор" title="Новый инвестор">
              <form action={createInvestor} className="space-y-3">
                <input name="name" required placeholder="ФИО" className="input" />
                <div className="grid grid-cols-2 gap-2"><input name="phone" placeholder="Телефон" className="input" /><input name="email" type="email" placeholder="E-mail" className="input" /></div>
                <label className="block"><span className="label">Его доля от прибыли договоров, %</span><input name="share" inputMode="decimal" defaultValue={String(u.org.investorDefaultShareBp / 100)} className="input" /></label>
                <p className="muted text-xs">Остальное — доля компании за работу. Если сделка без прибыли, инвестор ничего не теряет сверх общего риска сделки и ничего не «набегает».</p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <label className="block min-w-0"><span className="label">Первый вклад, ₽</span><input name="amount" inputMode="decimal" placeholder="0" className="input w-full min-w-0" /></label>
                  <label className="block min-w-0"><span className="label">Касса</span><select name="cashboxId" className="input w-full min-w-0">{boxes.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
                  <label className="block min-w-0"><span className="label">Дата</span><input name="date" type="date" defaultValue={today} className="input w-full min-w-0" /></label>
                </div>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="autoReinvestProfit" /> Прибыль оставлять в обороте (не выплачивать)</label>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="autoReinvestReturns" defaultChecked /> Вернувшийся капитал снова пускать в договоры</label>
                <details><summary className="muted cursor-pointer text-sm">Паспорт, адрес, заметки</summary>
                  <div className="mt-2 space-y-2"><input name="passport" placeholder="Паспорт" className="input" /><input name="address" placeholder="Адрес" className="input" /><textarea name="notes" placeholder="Условия, заметки" className="input" /></div>
                </details>
                <SubmitButton>Добавить</SubmitButton>
              </form>
            </Modal>
            <Modal trigger="Как участвуют" title="Участие инвесторов" triggerClass="btn-sec">
              <form action={saveInvestorSettings} className="space-y-3">
                <label className="flex items-start gap-2 text-sm"><input type="radio" name="investorMode" value="POOL" defaultChecked={pool} className="mt-1" /> <span><b>Общий котёл.</b> Каждый новый договор автоматически делится между инвесторами пропорционально их свободному капиталу. Если свободного не хватает — остаток на деньгах компании.</span></label>
                <label className="flex items-start gap-2 text-sm"><input type="radio" name="investorMode" value="CONTRACT" defaultChecked={!pool} className="mt-1" /> <span><b>По договорам.</b> Чьи деньги в товаре, выбираете сами при оформлении.</span></label>
                <label className="block"><span className="label">Доля инвестора от прибыли по умолчанию, %</span><input name="defaultShare" inputMode="decimal" defaultValue={String(u.org.investorDefaultShareBp / 100)} className="input" /></label>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="showOverdue" defaultChecked={u.org.investorShowOverdue} /> Показывать инвесторам задержки оплат клиентов в их кабинете</label>
                <p className="muted text-xs">Вклады под процент не принимаются — только доля фактической прибыли (мудараба).</p>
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
      <div className="no-print mb-3 flex flex-wrap gap-1.5">
        {TABS.map(([k, l]) => (
          <Link key={k} href={"/investors?tab=" + k} className={"whitespace-nowrap rounded-xl px-3 py-1.5 text-sm transition " + (tab === k ? "bg-brand-700 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800")}>{l} <span className="opacity-70">{count(k)}</span></Link>
        ))}
      </div>
      <Card>
        {shown.length === 0 ? <Empty>{tab === "payout" ? "Выплачивать некому" : "Инвесторов нет"}</Empty> : (
          <Table>
            <thead><tr><th>Инвестор</th><th>Капитал</th><th className="hidden md:table-cell">Доля капитала</th><th>В договорах</th><th>Свободно</th><th className="hidden sm:table-cell">Прибыль</th><th className="hidden lg:table-cell">Доходность</th><th>К выплате</th>{tab === "payout" && <th className="no-print"></th>}</tr></thead>
            <tbody>
              {shown.map(({ i, s }) => (
                <tr key={i.id}>
                  <td><Link href={"/investors/" + i.id} className="link font-medium">{i.name}</Link><div className="muted text-xs">{formatBp(i.profitShareBp)} прибыли{i.autoReinvestProfit ? " · реинвест" : ""}{i.paused ? " · пауза" : ""}</div></td>
                  <td><Money v={s.balance} className="font-semibold" /></td>
                  <td className="hidden md:table-cell">{formatBp(shares.get(i.id) ?? 0)}</td>
                  <td><Money v={s.inDeals} /></td>
                  <td><Money v={Math.max(0, s.free)} /></td>
                  <td className="hidden sm:table-cell"><Money v={s.accrued} className="text-emerald-600 dark:text-emerald-400" /></td>
                  <td className="hidden lg:table-cell">{s.invested ? formatBp(s.yieldBp) : "—"}</td>
                  <td>{s.payable ? <Badge tone="amber"><Money v={s.payable} /></Badge> : "—"}</td>
                  {tab === "payout" && (
                    <td className="no-print">
                      <form action={payoutInvestor.bind(null, i.id)} className="flex flex-wrap items-center justify-end gap-1">
                        <input name="amount" inputMode="decimal" defaultValue={String(s.payable / 100)} className="input w-28 py-1" />
                        <select name="cashboxId" className="input w-auto py-1">{boxes.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
                        <input type="hidden" name="date" value={today} />
                        <SubmitButton className="btn btn-sm">Выплатить</SubmitButton>
                      </form>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      <p className="muted mt-3 text-xs">Капитал возвращается в «свободно» по мере оплат клиентов. Прибыль начисляется только из фактически полученных денег: нет оплаты — нет прибыли, и наоборот.</p>
    </div>
  );
}
