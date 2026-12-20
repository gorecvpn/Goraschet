import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { PageHeader, Card, Money, Empty, Stat, Badge } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { RecordRecent } from "@/components/RecentItems";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
import { collected } from "@/lib/stats";
import { formatBp, formatRub } from "@/lib/money";
import { summarizeInvestor, PPM } from "@/lib/investors";
import { loadInvestorBooks } from "@/lib/funding";
import { formatDate, todayDate, toISODate } from "@/lib/dates";
import { CONTRACT_STATUS_LABEL } from "@/lib/contracts";
import { formatPhone } from "@/lib/normalize";
import { CopyButton } from "@/components/CopyButton";
import { appUrl } from "@/lib/url";
import { updateInvestor, investorTx, deleteInvestorTx, payoutInvestor, rotateInvestorLink } from "../actions";

export default async function InvestorPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const u = await requireUser(["OWNER"]);
  const inv = await prisma.investor.findFirst({ where: { id, orgId: u.orgId } });
  if (!inv) notFound();
  const [books, txs, boxes] = await Promise.all([
    loadInvestorBooks(u.orgId),
    prisma.cashTransaction.findMany({ where: { orgId: u.orgId, investorId: inv.id }, include: { cashbox: true }, orderBy: { date: "desc" } }),
    prisma.cashbox.findMany({ where: { orgId: u.orgId, archived: false } }),
  ]);
  const b = summarizeInvestor(inv, books.contracts, books.txs);
  const byId = new Map(books.contracts.map((c) => [c.id, c]));
  const contracts = b.positions.map((p) => ({ p, c: byId.get(p.contractId)! })).sort((x, y) => y.c.number - x.c.number);
  const link = appUrl("/i/" + inv.publicToken);
  return (
    <div>
      <RecordRecent href={"/investors/" + inv.id} title={inv.name} subtitle="Инвестор" kind="investor" />
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader
        title={inv.name}
        subtitle={(inv.phone ? formatPhone(inv.phone) + " · " : "") + "доля прибыли " + formatBp(inv.profitShareBp) + (inv.paused ? " · на паузе" : "") + (inv.archived ? " · в архиве" : "")}
        actions={
          <>
            <a href={"/api/investors/" + inv.id + "/report-pdf"} className="btn-sec btn-sm">Отчёт PDF</a>
            <Modal trigger="Вклад / выплата" title="Движение денег инвестора">
              <form action={investorTx.bind(null, inv.id)} className="space-y-3">
                <select name="kind" className="input"><option value="IN">Вклад инвестора (деньги пришли в кассу)</option><option value="OUT">Выплата инвестору (прибыль или возврат вклада)</option></select>
                <select name="cashboxId" className="input">{boxes.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
                <input name="amount" required inputMode="decimal" placeholder="Сумма, ₽" className="input" />
                <input name="date" type="date" required defaultValue={toISODate(todayDate())} className="input" />
                <input name="note" placeholder="Комментарий" className="input" />
                <SubmitButton>Записать</SubmitButton>
              </form>
            </Modal>
            <Modal trigger="Изменить" title="Инвестор" triggerClass="btn-sec">
              <form action={updateInvestor.bind(null, inv.id)} className="space-y-3">
                <input name="name" defaultValue={inv.name} required className="input" />
                <input name="phone" defaultValue={inv.phone ?? ""} className="input" />
                <label className="block"><span className="label">Доля прибыли, %</span><input name="share" defaultValue={String(inv.profitShareBp / 100)} className="input" /></label>
                <p className="muted text-xs">Новая доля действует для новых договоров; в уже распределённых договорах сохраняется доля на момент распределения.</p>
                <div className="grid grid-cols-2 gap-2"><input name="email" type="email" defaultValue={inv.email ?? ""} placeholder="E-mail" className="input" /><input name="passport" defaultValue={inv.passport ?? ""} placeholder="Паспорт" className="input" /></div>
                <input name="address" defaultValue={inv.address ?? ""} placeholder="Адрес" className="input" />
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="autoReinvestProfit" defaultChecked={inv.autoReinvestProfit} /> Прибыль оставлять в обороте</label>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="autoReinvestReturns" defaultChecked={inv.autoReinvestReturns} /> Вернувшийся капитал снова в договоры</label>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="paused" defaultChecked={inv.paused} /> Пауза: не участвует в новых договорах</label>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="archived" defaultChecked={inv.archived} /> В архиве</label>
                <textarea name="notes" defaultValue={inv.notes ?? ""} className="input" />
                <SubmitButton>Сохранить</SubmitButton>
              </form>
            </Modal>
          </>
        }
      />
      <div className="stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Вложено" value={<Money v={b.invested} />} />
        <Stat label="Начислено прибыли" value={<Money v={b.accrued} />} tone="good" />
        <Stat label="Выплачено" value={<Money v={b.paidOut} />} />
        <Stat label="Баланс инвестора" value={<Money v={b.balance} />} hint="вклад + прибыль − выплаты" />
        <Stat label="Работает в договорах" value={<Money v={b.inDeals} />} />
        <Stat label="Свободно" value={<Money v={Math.max(0, b.free)} />} hint={"можно вложить: " + formatRub(b.available)} />
        <Stat label="Доходность" value={b.invested ? formatBp(b.yieldBp) : "—"} hint="прибыль к вкладу за всё время" />
        <Stat label="К выплате" value={<Money v={b.payable} />} tone={b.payable ? "warn" : "default"} hint={inv.autoReinvestProfit ? "прибыль реинвестируется" : "прибыль, ещё не выплаченная"} />
      </div>
      {b.payable > 0 && boxes.length > 0 && (
        <form action={payoutInvestor.bind(null, inv.id)} className="card mt-3 flex flex-wrap items-center gap-2 text-sm">
          <input type="hidden" name="back" value={"/investors/" + inv.id} />
          <span className="font-medium">Выплатить</span>
          <input name="amount" inputMode="decimal" defaultValue={String(b.payable / 100)} className="input w-32" />
          <select name="cashboxId" className="input w-auto">{boxes.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
          <input name="date" type="date" defaultValue={toISODate(todayDate())} className="input w-auto" />
          <SubmitButton className="btn btn-sm">Записать выплату</SubmitButton>
        </form>
      )}
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card title="Договоры на его деньги" className="lg:col-span-2">
          {contracts.length === 0 ? <Empty>Его деньги пока не вложены ни в один договор</Empty> : (
            <ul className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
              {contracts.map(({ c, p }) => {
                const col = collected(c);
                return (
                  <li key={c.id} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Link className="link font-medium" href={"/contracts/" + c.id}>{u.org.contractPrefix}{c.number}</Link>
                        <Badge>{CONTRACT_STATUS_LABEL[c.status]}</Badge>
                      </div>
                      <div className="truncate text-sm text-[#0d2118] dark:text-white">{c.client.fullName}</div>
                      <div className="muted text-xs">
                        Доля {(p.sharePpm / (PPM / 100)).toLocaleString("ru-RU", { maximumFractionDigits: 1 })}% · {formatBp(p.profitShareBp)} · собрано <Money v={col} />
                      </div>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <div className="font-semibold"><Money v={p.capital} /></div>
                      <div className="muted text-xs">в работе <Money v={p.inDeal} /></div>
                      <div className="text-xs font-medium text-emerald-600 dark:text-emerald-400">+<Money v={p.profit} /></div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        <div className="space-y-4">
          <Card title="Кабинет инвестора">
            <p className="muted mb-2 text-sm">Инвестор видит вложения, долю прибыли и выплаты по личной ссылке без входа в систему.</p>
            <div className="mb-3 break-all rounded-xl bg-[#f1f7f4] px-3 py-2 text-xs text-[#355245] dark:bg-emerald-950/40 dark:text-emerald-200/80">{link}</div>
            <div className="flex flex-wrap gap-2">
              <CopyButton text={link} label="Скопировать ссылку" />
              <a href={"/i/" + inv.publicToken} target="_blank" rel="noreferrer" className="btn-sec btn-sm">Открыть</a>
              <form action={rotateInvestorLink.bind(null, inv.id)}><SubmitButton className="btn-sec btn-sm" confirm="Сменить ссылку? Старая ссылка перестанет открываться.">Сменить ссылку</SubmitButton></form>
            </div>
          </Card>
          <Card title="Движения">
            {txs.length === 0 ? <Empty>Нет движений</Empty> : (
              <ul className="space-y-2 text-sm">
                {txs.map((t) => (
                  <li key={t.id} className="flex items-center justify-between gap-2">
                    <span><span className="muted">{formatDate(t.date)}</span> · {t.type === "INVESTOR_IN" ? "вклад" : t.type === "INVESTOR_OUT" ? "выплата" : "закупка"} · {t.cashbox.name}</span>
                    <span className="flex items-center gap-1"><Money v={t.amount} />{(t.type === "INVESTOR_IN" || t.type === "INVESTOR_OUT") && <form action={deleteInvestorTx.bind(null, inv.id, t.id)}><SubmitButton className="btn-sec btn-sm" confirm="Удалить?">✕</SubmitButton></form>}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
