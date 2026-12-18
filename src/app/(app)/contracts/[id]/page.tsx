import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { contractScope, cashboxScope, canDelete, canSeeFinance, canManageContracts } from "@/lib/access";
import { PageHeader, Card, Money, Badge, Table, Stat, Empty, Progress } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
import { CopyButton } from "@/components/CopyButton";
import { ReminderActions } from "@/components/ReminderActions";
import {
  PAYMENT_REMINDER_KIND_LABEL,
  pickContractReminderItem,
} from "@/lib/paymentReminders";
import { todayDate, formatDate, formatDateTime, toISODate } from "@/lib/dates";
import { contractState } from "@/lib/stats";
import { realizedProfit, formatBp } from "@/lib/money";
import { CONTRACT_STATUS_LABEL, PAYMENT_KIND_LABEL } from "@/lib/contracts";
import { formatPhone } from "@/lib/normalize";
import { appUrl } from "@/lib/url";
import { deletePaymentAction, payoffAction, moveDueAction, cancelContract, addContact, remindNow, updateContractInfo, fundContractAction, moveStageAction } from "../actions";
import { positionOf, PPM } from "@/lib/investors";
import { canTakePayments } from "@/lib/access";
import { PayAmount } from "@/components/PayAmount";
import { PaymentSubmitForm } from "@/components/PaymentSubmitForm";
import { scheduleChangeAction, forgiveAction } from "../actions";

const CONTACT_LABEL = { CALL: "Звонок", MESSAGE: "Сообщение", VISIT: "Встреча", PROMISE: "Обещание оплатить", NOTE: "Заметка" } as const;

export default async function ContractPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; err?: string; receipt?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const u = await requireUser();
  const c = await prisma.contract.findFirst({
    where: { id, ...contractScope(u) },
    include: {
      client: true, manager: true, investor: true, tariff: true, supplier: true, stage: true,
      fundings: { include: { investor: true } },
      schedule: { orderBy: { index: "asc" } },
      payments: { orderBy: [{ date: "desc" }, { createdAt: "desc" }], include: { cashbox: true, user: true } },
      contacts: { orderBy: { createdAt: "desc" }, include: { user: true } },
      reminders: { orderBy: { createdAt: "desc" }, take: 10 },
    },
  });
  if (!c) notFound();
  const [cashboxes, investors, managers, suppliers, stages] = await Promise.all([
    prisma.cashbox.findMany({ where: cashboxScope(u) }),
    u.role === "OWNER" ? prisma.investor.findMany({ where: { orgId: u.orgId } }) : [],
    u.role === "OWNER" ? prisma.user.findMany({ where: { orgId: u.orgId, active: true, role: { in: ["OWNER", "MANAGER"] } } }) : [],
    u.role === "OWNER" ? prisma.supplier.findMany({ where: { orgId: u.orgId, OR: [{ archived: false }, { id: c.supplierId ?? "" }] }, orderBy: { name: "asc" } }) : [],
    prisma.contractStage.findMany({ where: { orgId: u.orgId }, orderBy: { position: "asc" } }),
  ]);
  const contractProfit = realizedProfit(c, contractState(c, todayDate()).collected);
  const today = todayDate();
  const s = contractState(c, today);
  const nextReminder = c.status === "ACTIVE" ? pickContractReminderItem({ org: u.org, contract: c }) : null;
  const finance = canSeeFinance(u);
  const num = u.org.contractPrefix + c.number;
  const nextAmount = s.overdueAmount > 0 ? s.overdueAmount + (s.nextDue && s.nextDue.dueDate.getTime() === today.getTime() ? s.nextDue.amount : 0) : s.nextDue?.amount ?? 0;
  const guarantors = (c.guarantors as { fullName: string; phone: string; relation?: string | null; passport?: string | null }[]) ?? [];
  const active = c.status === "ACTIVE";
  const receipt = sp.receipt ? c.payments.find((p) => p.id === sp.receipt) : null;
  const bindPay = (pid: string) => deletePaymentAction.bind(null, pid, c.id);

  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      {receipt && (
        <div className="page-enter mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-sm dark:border-emerald-900 dark:bg-emerald-950/40">
          <span>Оплата <Money v={receipt.amount} /> принята.</span>
          <Link href={"/payments/" + receipt.id + "/receipt"} className="btn btn-sm">Квитанция</Link>
        </div>
      )}
      <PageHeader
        title={"Договор " + num}
        subtitle={<><Link href={"/clients/" + c.client.id} className="link">{c.client.fullName}</Link> · {formatPhone(c.client.phone)} · {c.productName} · от {formatDate(c.startDate)}</>}
        actions={
          <>
            <Badge tone={active ? (s.overdueAmount ? "red" : "green") : c.status === "CLOSED" ? "blue" : "slate"}>{active && s.overdueAmount ? "Просрочка " + s.overdueDays + " дн." : CONTRACT_STATUS_LABEL[c.status]}</Badge>
            <a href={"/api/contracts/" + c.id + "/pdf"} className="btn">Скачать PDF договора</a>
            <a href={"/api/contracts/" + c.id + "/pdf?inline=1"} target="_blank" rel="noopener noreferrer" className="btn-sec">Открыть PDF</a>
            <Link href={"/contracts/" + c.id + "/print"} className="btn-sec">Печать договора</Link>
            {active && <form action={remindNow.bind(null, c.id)}><SubmitButton className="btn-sec">Напомнить в WhatsApp</SubmitButton></form>}
          </>
        }
      />
      <div className="stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Сумма договора" value={<Money v={c.total} />} hint={"наценка " + (c.markup / 100).toLocaleString("ru-RU") + " ₽" + (c.markupBp ? " · " + formatBp(c.markupBp) + (c.markupPeriod === "MONTH" ? "/мес" : "") : "")} />
        <Stat label="Оплачено" value={<Money v={s.collected} />} tone="good" hint={<Progress value={s.collected} max={c.total - c.payoffDiscount} />} />
        <Stat label="Остаток" value={<Money v={s.remaining} />} hint={s.nextDue ? "след.: " + formatDate(s.nextDue.dueDate) : undefined} />
        <Stat label="Просрочено" value={<Money v={s.overdueAmount} />} tone={s.overdueAmount ? "bad" : "default"} hint={s.overdueAmount ? s.overdueCount + " платеж(а), " + s.overdueDays + " дн." : "без штрафов"} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title="График платежей" actions={active && s.remaining > 0 && canManageContracts(u) ? (
            <Modal trigger="Изменить график" title="Изменить график" triggerClass="btn-sec btn-sm">
              <div className="space-y-4">
                <p className="muted text-sm">Сумма договора и наценка не меняются — никаких доплат за отсрочку или перенос.</p>
                <form action={scheduleChangeAction.bind(null, c.id)} className="space-y-2">
                  <input type="hidden" name="op" value="postpone" />
                  <div className="font-medium">Отсрочить все неоплаченные платежи</div>
                  <div className="flex gap-2"><input name="n" type="number" min={1} max={365} defaultValue={1} className="input w-24" /><select name="unit" className="input w-auto"><option value="months">мес.</option><option value="days">дн.</option></select><SubmitButton className="btn-sec">Отсрочить</SubmitButton></div>
                </form>
                <form action={scheduleChangeAction.bind(null, c.id)} className="space-y-2">
                  <input type="hidden" name="op" value="payday" />
                  <div className="font-medium">Новый день оплаты для будущих платежей</div>
                  <div className="flex gap-2"><input name="day" type="number" min={1} max={28} defaultValue={c.firstDueDate.getUTCDate() > 28 ? 28 : c.firstDueDate.getUTCDate()} className="input w-24" /><span className="muted self-center text-sm">число месяца</span><SubmitButton className="btn-sec">Сменить</SubmitButton></div>
                </form>
                <p className="muted text-xs">Перенести один платёж — кнопка «Перенести» в строке графика.</p>
              </div>
            </Modal>
          ) : undefined}>
            <Table>
              <thead><tr><th>#</th><th>Дата</th><th>Сумма</th><th>Оплачено</th><th>Статус</th><th className="no-print"></th></tr></thead>
              <tbody>
                {c.schedule.map((it) => {
                  const left = it.amount - it.paidAmount;
                  const overdue = left > 0 && it.dueDate < today;
                  return (
                    <tr key={it.id}>
                      <td className="muted">{it.index}</td>
                      <td className="whitespace-nowrap">{formatDate(it.dueDate)}</td>
                      <td><Money v={it.amount} /></td>
                      <td><Money v={it.paidAmount} /></td>
                      <td>{left === 0 ? <Badge tone="green">оплачен {formatDate(it.paidAt)}</Badge> : overdue ? <Badge tone="red">просрочен</Badge> : it.paidAmount > 0 ? <Badge tone="amber">частично</Badge> : it.dueDate.getTime() === today.getTime() ? <Badge tone="amber">сегодня</Badge> : <Badge>ожидается</Badge>}</td>
                      <td className="no-print text-right">
                        {active && left > 0 && canManageContracts(u) && (
                          <Modal trigger="Перенести" title={"Перенос платежа №" + it.index} triggerClass="btn-sec btn-sm">
                            <form action={moveDueAction.bind(null, c.id, it.id)} className="space-y-3">
                              <p className="muted text-sm">Переносится только неоплаченный остаток — <Money v={left} />. Остальные платежи остаются на своих датах. Никаких доплат за перенос.</p>
                              <input type="date" name="newDate" required min={toISODate(today)} defaultValue={toISODate(it.dueDate)} className="input" />
                              <SubmitButton>Перенести</SubmitButton>
                            </form>
                          </Modal>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          </Card>

          <Card title="Оплаты">
            {c.payments.length === 0 ? <Empty>Оплат пока нет</Empty> : (
              <Table>
                <thead><tr><th>Дата</th><th>Сумма</th><th>Вид</th><th className="hidden sm:table-cell">Касса</th><th className="hidden md:table-cell">Принял</th><th className="no-print"></th></tr></thead>
                <tbody>
                  {c.payments.map((p) => (
                    <tr key={p.id}>
                      <td className="whitespace-nowrap">{formatDate(p.date)}</td>
                      <td><Money v={p.amount} className="font-medium" /></td>
                      <td>{PAYMENT_KIND_LABEL[p.kind]}{p.note ? <div className="muted text-xs">{p.note}</div> : null}</td>
                      <td className="hidden sm:table-cell">{p.cashbox?.name ?? "—"}</td>
                      <td className="muted hidden md:table-cell">{p.user?.name ?? "—"}</td>
                      <td className="no-print whitespace-nowrap text-right">
                        <Link href={"/payments/" + p.id + "/receipt"} className="btn-sec btn-sm">Квитанция</Link>{" "}
                        {canDelete(u) && c.status !== "CANCELLED" && <form action={bindPay(p.id)} className="inline"><SubmitButton className="btn-sec btn-sm" confirm="Удалить оплату? График пересчитается.">✕</SubmitButton></form>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>

          <Card title="Работа с клиентом" className="scroll-mt-20" actions={<span id="work" />}>
            <form action={addContact.bind(null, c.id)} className="mb-4 grid gap-2 sm:grid-cols-6">
              <select name="type" className="input sm:col-span-2" defaultValue="CALL">
                {Object.entries(CONTACT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <input name="text" placeholder="Что сказал клиент" className="input sm:col-span-4" />
              <input name="promiseDate" type="date" className="input sm:col-span-2" title="Дата обещанной оплаты" />
              <input name="promiseAmount" inputMode="decimal" placeholder="Обещанная сумма, ₽" className="input sm:col-span-2" />
              <SubmitButton className="btn sm:col-span-2">Записать</SubmitButton>
            </form>
            {c.contacts.length === 0 ? <Empty>Записей пока нет</Empty> : (
              <ul className="space-y-2">
                {c.contacts.map((k) => (
                  <li key={k.id} className="rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-800/50">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={k.type === "PROMISE" ? (k.promiseDate && k.promiseDate < today ? "red" : "amber") : "slate"}>{CONTACT_LABEL[k.type]}</Badge>
                      {k.promiseDate && <span>на {formatDate(k.promiseDate)}{k.promiseAmount ? <> · <Money v={k.promiseAmount} /></> : null}</span>}
                      <span className="muted ml-auto text-xs">{formatDateTime(k.createdAt)} · {k.user?.name ?? "—"}</span>
                    </div>
                    {k.text && <div className="mt-1">{k.text}</div>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-4">
          {active && canTakePayments(u) && (
            <Card title="Принять оплату">
              {cashboxes.length === 0 ? <p className="muted text-sm">Нет доступных касс.</p> : (
                <PaymentSubmitForm
                  key={c.payments.length}
                  submitLabel="Принять"
                  footer={<p className="muted text-xs">Частичная оплата гасит самый ранний неоплаченный платёж.</p>}
                >
                  <input type="hidden" name="contractId" value={c.id} />
                  <PayAmount nearest={nextAmount} overdue={s.overdueAmount} remaining={s.remaining} />
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block"><span className="label">Касса</span><select name="cashboxId" className="input">{cashboxes.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
                    <label className="block"><span className="label">Дата</span><input name="date" type="date" required defaultValue={toISODate(today)} className="input" /></label>
                  </div>
                  <input name="note" placeholder="Комментарий" className="input" />
                </PaymentSubmitForm>
              )}
            </Card>
          )}
          {active && s.remaining > 0 && cashboxes.length > 0 && (
            <Card title="Досрочное погашение">
              <form action={payoffAction.bind(null, c.id)} className="space-y-3">
                <p className="text-sm">Остаток к оплате: <Money v={s.remaining} className="font-semibold" /></p>
                {u.role === "OWNER" && <label className="block"><span className="label">Скидка по вашему решению, ₽ (необязательно)</span><input name="discount" inputMode="decimal" className="input" placeholder="0" /></label>}
                <div className="grid grid-cols-2 gap-2">
                  <select name="cashboxId" className="input">{cashboxes.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
                  <input name="date" type="date" required defaultValue={toISODate(today)} className="input" />
                </div>
                <SubmitButton className="btn-sec w-full" confirm="Закрыть договор досрочно?">Погасить и закрыть</SubmitButton>
                <p className="muted text-xs">Скидка — добровольная уступка продавца, а не условие договора.</p>
              </form>
              {u.role === "OWNER" && (
                <div className="mt-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <Modal trigger="Простить остаток" title="Простить остаток долга" triggerClass="btn-sec btn-sm">
                    <form action={forgiveAction.bind(null, c.id)} className="space-y-3">
                      <p className="text-sm">Договор закроется без оплаты остатка <Money v={s.remaining} />. Прибыль по договору уменьшится на эту сумму.</p>
                      <input name="reason" placeholder="Причина (например, тяжёлое положение клиента)" className="input" />
                      <input name="date" type="date" required defaultValue={toISODate(today)} className="input" />
                      <SubmitButton confirm="Простить остаток и закрыть договор?">Простить и закрыть</SubmitButton>
                    </form>
                  </Modal>
                </div>
              )}
            </Card>
          )}
          <Card title="Детали">
            <dl className="space-y-1.5 text-sm">
              <div className="flex justify-between gap-2"><dt className="muted">Цена товара</dt><dd><Money v={c.price} /></dd></div>
              <div className="flex justify-between gap-2"><dt className="muted">Первый взнос</dt><dd><Money v={c.downPayment} /></dd></div>
              <div className="flex justify-between gap-2"><dt className="muted">Наценка</dt><dd><Money v={c.markup} /></dd></div>
              <div className="flex justify-between gap-2"><dt className="muted">Срок</dt><dd>{c.intervalDays ? c.termMonths + " платежей раз в " + c.intervalDays + " дн." : c.termMonths + " мес."}</dd></div>
              {finance && c.supplier && <div className="flex justify-between gap-2"><dt className="muted">Поставщик</dt><dd>{c.supplier.name}</dd></div>}
              {c.tariff && <div className="flex justify-between gap-2"><dt className="muted">Тариф</dt><dd>{c.tariff.name}</dd></div>}
              {c.payoffDiscount > 0 && <div className="flex justify-between gap-2"><dt className="muted">Скидка при погашении</dt><dd><Money v={c.payoffDiscount} /></dd></div>}
              {finance && <div className="flex justify-between gap-2"><dt className="muted">Закупка</dt><dd><Money v={c.purchasePrice} /></dd></div>}
              {finance && <div className="flex justify-between gap-2"><dt className="muted">Прибыль получена</dt><dd className="text-emerald-600"><Money v={realizedProfit(c, s.collected)} /></dd></div>}
              <div className="flex justify-between gap-2"><dt className="muted">Менеджер</dt><dd>{c.manager?.name ?? "—"}</dd></div>
              {finance && <div className="flex justify-between gap-2"><dt className="muted">Инвестор</dt><dd>{c.investor?.name ?? (c.fundings.length ? "распределён (" + c.fundings.length + ")" : "—")}</dd></div>}
            </dl>
            {(stages.length > 0 || c.stage) && (
              canManageContracts(u) ? (
                <form action={moveStageAction.bind(null, c.id)} className="mt-3 flex items-center gap-2 text-sm">
                  <span className="muted">Стадия</span>
                  <select name="stageId" defaultValue={c.stageId ?? ""} className="input py-1"><option value="">— без стадии —</option>{stages.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
                  <SubmitButton className="btn-sec btn-sm">OK</SubmitButton>
                </form>
              ) : c.stage ? <p className="mt-3 text-sm"><span className="muted">Стадия:</span> {c.stage.name}</p> : null
            )}
            {c.productDetails && <p className="muted mt-3 whitespace-pre-wrap text-sm">{c.productDetails}</p>}
            {guarantors.length > 0 && (
              <div className="mt-3 text-sm"><div className="muted text-xs">Поручители</div>{guarantors.map((g, i) => <div key={i}>{g.fullName} · {formatPhone(g.phone)}{g.relation ? " · " + g.relation : ""}</div>)}</div>
            )}
            {c.notes && <p className="mt-3 whitespace-pre-wrap rounded-xl bg-slate-50 p-2 text-sm dark:bg-slate-800/50">{c.notes}</p>}
            {canManageContracts(u) && (
              <div className="mt-3">
                <Modal trigger="Изменить детали" title="Детали договора" triggerClass="btn-sec btn-sm">
                  <form action={updateContractInfo.bind(null, c.id)} className="space-y-3">
                    <p className="muted text-xs">Цена, наценка и график фиксированы при оформлении и не меняются.</p>
                    <label className="block"><span className="label">Описание товара</span><textarea name="productDetails" rows={2} defaultValue={c.productDetails ?? ""} className="input" /></label>
                    {[0, 1].map((i) => (
                      <div key={i} className="grid grid-cols-2 gap-2">
                        <input name={"g" + (i + 1) + "_name"} defaultValue={guarantors[i]?.fullName} placeholder={"Поручитель " + (i + 1)} className="input" />
                        <input name={"g" + (i + 1) + "_phone"} defaultValue={guarantors[i]?.phone} placeholder="Телефон" className="input" />
                        <input name={"g" + (i + 1) + "_relation"} defaultValue={guarantors[i]?.relation ?? ""} placeholder="Кем приходится" className="input" />
                        <input name={"g" + (i + 1) + "_passport"} defaultValue={guarantors[i]?.passport ?? ""} placeholder="Паспорт" className="input" />
                      </div>
                    ))}
                    {u.role === "OWNER" && (
                      <>
                        <label className="block"><span className="label">Менеджер</span><select name="managerId" defaultValue={c.managerId ?? ""} className="input"><option value="">—</option>{managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
                        <label className="block"><span className="label">Инвестор</span><select name="investorId" defaultValue={c.investorId ?? ""} className="input"><option value="">— собственные средства —</option>{investors.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
                        <label className="block"><span className="label">Закупочная цена, ₽</span><input name="purchasePrice" defaultValue={(c.purchasePrice / 100).toString()} className="input" /></label>
                        <label className="block"><span className="label">Поставщик</span><select name="supplierId" defaultValue={c.supplierId ?? ""} className="input"><option value="">—</option>{suppliers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
                      </>
                    )}
                    <label className="block"><span className="label">Заметки</span><textarea name="notes" rows={2} defaultValue={c.notes ?? ""} className="input" /></label>
                    <SubmitButton>Сохранить</SubmitButton>
                  </form>
                </Modal>
              </div>
            )}
          </Card>
          {finance && !c.investorId && (c.fundings.length > 0 || investors.length > 0) && (
            <Card title="Деньги инвесторов в договоре">
              {c.fundings.length === 0 ? <p className="muted text-sm">Товар куплен на деньги компании.</p> : (
                <ul className="space-y-1.5 text-sm">
                  {c.fundings.map((f) => {
                    const pos = positionOf(c, f);
                    return (
                      <li key={f.id} className="flex items-start justify-between gap-2">
                        <Link href={"/investors/" + f.investorId} className="link">{f.investor.name}<div className="muted text-xs">{(f.sharePpm / (PPM / 100)).toLocaleString("ru-RU", { maximumFractionDigits: 1 })}% договора · {formatBp(f.profitShareBp)} прибыли</div></Link>
                        <div className="text-right"><Money v={f.amount} /><div className="text-xs text-emerald-600">+<Money v={pos.profit} /></div></div>
                      </li>
                    );
                  })}
                  <li className="muted flex justify-between border-t border-slate-100 pt-1.5 text-xs dark:border-slate-800"><span>Прибыль договора / доля компании</span><span><Money v={contractProfit} /> / <Money v={contractProfit - c.fundings.reduce((s, f) => s + positionOf(c, f).profit, 0)} /></span></li>
                </ul>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                {c.status !== "CANCELLED" && <form action={fundContractAction.bind(null, c.id)}><input type="hidden" name="mode" value="fund" /><SubmitButton className="btn-sec btn-sm" confirm={c.fundings.length ? "Пересчитать доли по текущему свободному капиталу?" : undefined}>{c.fundings.length ? "Пересчитать доли" : "Распределить между инвесторами"}</SubmitButton></form>}
                {c.fundings.length > 0 && <form action={fundContractAction.bind(null, c.id)}><input type="hidden" name="mode" value="clear" /><SubmitButton className="btn-sec btn-sm" confirm="Убрать инвесторов из договора? Их прибыль по нему пересчитается.">Убрать</SubmitButton></form>}
              </div>
            </Card>
          )}
          {active && nextReminder && (u.role === "OWNER" || u.role === "MANAGER") && (
            <Card title="Напомнить клиенту о платеже">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <Badge tone={nextReminder.kind === "GENTLE_OVERDUE" ? "amber" : nextReminder.kind === "DUE_TODAY" ? "blue" : "slate"}>
                  {PAYMENT_REMINDER_KIND_LABEL[nextReminder.kind]}
                </Badge>
                <span className="muted">
                  {formatDate(nextReminder.dueDate)} · <Money v={nextReminder.amountLeft} className="font-semibold" />
                </span>
              </div>
              <p className="mb-3 rounded-lg bg-slate-50 p-2.5 text-xs leading-relaxed text-slate-700 dark:bg-slate-800/60 dark:text-slate-200">
                {nextReminder.messageText}
              </p>
              <ReminderActions
                contractId={nextReminder.contractId}
                paymentId={nextReminder.scheduleItemId}
                clientId={nextReminder.clientId}
                kind={nextReminder.kind}
                messageText={nextReminder.messageText}
                waUrl={nextReminder.waUrl}
                tgUrl={nextReminder.tgUrl}
                canSendBot={nextReminder.canSendBot}
              />
            </Card>
          )}
          <Card title="Кабинет клиента">
            <div className="flex flex-wrap gap-2"><CopyButton text={appUrl("/c/" + c.client.publicToken)} label="Скопировать ссылку" /><a href={"/c/" + c.client.publicToken} target="_blank" className="btn-sec btn-sm">Открыть</a></div>
          </Card>
          {c.reminders.length > 0 && (
            <Card title="Напоминания">
              <ul className="space-y-1 text-xs">{c.reminders.map((r) => <li key={r.id} className="muted">{formatDateTime(r.createdAt)} · {r.status === "SENT" ? "отправлено" : r.status === "LINK" ? "ссылка" : r.status === "FAILED" ? "ошибка" : "пропущено"}</li>)}</ul>
            </Card>
          )}
          {active && canDelete(u) && (
            <Card title="Отмена договора">
              <form action={cancelContract.bind(null, c.id)} className="space-y-2">
                <input name="reason" placeholder="Причина (возврат товара и т. п.)" className="input" />
                <SubmitButton className="btn-danger btn-sm" confirm="Отменить договор? Оплаты останутся в кассе — возврат денег оформите расходом.">Отменить договор</SubmitButton>
              </form>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
