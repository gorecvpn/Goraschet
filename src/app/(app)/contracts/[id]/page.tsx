import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import {
  contractScope,
  cashboxScope,
  canDelete,
  canSeeFinance,
  canManageContracts,
  canTakePayments,
} from "@/lib/access";
import { Card, Money, Badge, Empty } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { RecordRecent } from "@/components/RecentItems";
import { Modal } from "@/components/Modal";
import { PhotoGallery } from "@/components/PhotoGallery";
import { SubmitButton } from "@/components/SubmitButton";
import { ReminderActions } from "@/components/ReminderActions";
import { ContractMessageTemplates } from "@/components/ContractMessageTemplates";
import { buildClientMessageTemplates } from "@/lib/clientMessageTemplates";
import { PayAmount } from "@/components/PayAmount";
import { PaymentSubmitForm } from "@/components/PaymentSubmitForm";
import { Avatar, ListCard, ListEmpty, ListRowLink } from "@/components/lists/ListKit";
import {
  ContractDetailView,
  ContractPayButton,
  ContractTabButton,
} from "@/components/details/ContractDetailView";
import {
  PAYMENT_REMINDER_KIND_LABEL,
  pickContractReminderItem,
} from "@/lib/paymentReminders";
import { todayDate, formatDate, formatDateTime, toISODate, diffDays } from "@/lib/dates";
import { contractState } from "@/lib/stats";
import { realizedProfit, formatBp } from "@/lib/money";
import { CONTRACT_STATUS_LABEL, PAYMENT_KIND_LABEL } from "@/lib/contracts";
import { formatPhone, waLink } from "@/lib/normalize";
import { positionOf, PPM } from "@/lib/investors";
import { formatLastEdited, getLastEdited } from "@/lib/lastEdited";
import {
  deletePaymentAction,
  payoffAction,
  moveDueAction,
  cancelContract,
  addContact,
  remindNow,
  updateContractInfo,
  fundContractAction,
  moveStageAction,
  scheduleChangeAction,
  forgiveAction,
} from "../actions";

const CONTACT_LABEL = {
  CALL: "Звонок",
  MESSAGE: "Сообщение",
  VISIT: "Встреча",
  PROMISE: "Обещание оплатить",
  NOTE: "Заметка",
} as const;

function formatDueDelta(dueDate: Date, today: Date) {
  const d = diffDays(dueDate, today);
  if (d < 0) return { text: "просрочен " + Math.abs(d) + " дн.", overdue: true };
  if (d === 0) return { text: "сегодня", overdue: false };
  return { text: "через " + d + " дн.", overdue: false };
}

export default async function ContractPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; err?: string; receipt?: string; tab?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const u = await requireUser();
  const c = await prisma.contract.findFirst({
    where: { id, ...contractScope(u) },
    include: {
      client: true,
      manager: true,
      investor: true,
      tariff: true,
      supplier: true,
      stage: true,
      fundings: { include: { investor: true } },
      schedule: { orderBy: { index: "asc" } },
      payments: { orderBy: [{ date: "desc" }, { createdAt: "desc" }], include: { cashbox: true, user: true } },
      contacts: { orderBy: { createdAt: "desc" }, include: { user: true } },
      reminders: { orderBy: { createdAt: "desc" }, take: 10 },
      photos: {
        orderBy: { createdAt: "desc" },
        select: { id: true, category: true, label: true, mimeType: true, sizeBytes: true, createdAt: true },
      },
    },
  });
  if (!c) notFound();

  const [cashboxes, investors, managers, suppliers, stages] = await Promise.all([
    prisma.cashbox.findMany({ where: cashboxScope(u) }),
    u.role === "OWNER" ? prisma.investor.findMany({ where: { orgId: u.orgId } }) : [],
    u.role === "OWNER"
      ? prisma.user.findMany({ where: { orgId: u.orgId, active: true, role: { in: ["OWNER", "MANAGER"] } } })
      : [],
    u.role === "OWNER"
      ? prisma.supplier.findMany({
          where: { orgId: u.orgId, OR: [{ archived: false }, { id: c.supplierId ?? "" }] },
          orderBy: { name: "asc" },
        })
      : [],
    prisma.contractStage.findMany({ where: { orgId: u.orgId }, orderBy: { position: "asc" } }),
  ]);

  const today = todayDate();
  const s = contractState(c, today);
  const contractProfit = realizedProfit(c, s.collected);
  const nextReminder = c.status === "ACTIVE" ? pickContractReminderItem({ org: u.org, contract: c }) : null;
  const finance = canSeeFinance(u);
  const num = u.org.contractPrefix + c.number;
  const nextAmount =
    s.overdueAmount > 0
      ? s.overdueAmount + (s.nextDue && s.nextDue.dueDate.getTime() === today.getTime() ? s.nextDue.amount : 0)
      : s.nextDue?.amount ?? 0;
  const guarantors =
    (c.guarantors as { fullName: string; phone: string; relation?: string | null; passport?: string | null }[]) ?? [];
  const active = c.status === "ACTIVE";
  const canPay = active && canTakePayments(u) && cashboxes.length > 0;
  const canPayoff = active && s.remaining > 0 && cashboxes.length > 0;
  const lastEditedLabel = formatLastEdited(await getLastEdited(u.orgId, "contract", c.id));
  const canCancel = active && canDelete(u);
  const receipt = sp.receipt ? c.payments.find((p) => p.id === sp.receipt) : null;
  const bindPay = (pid: string) => deletePaymentAction.bind(null, pid, c.id);

  const effectiveTotal = Math.max(1, c.total - c.payoffDiscount);
  const paidPct = Math.min(100, Math.max(0, Math.round((s.collected / effectiveTotal) * 100)));
  const paidInstallments = c.schedule.filter((it) => it.amount - it.paidAmount <= 0).length;
  const nextScheduleId = c.schedule.find((it) => it.amount - it.paidAmount > 0)?.id ?? null;
  const nextDelta = s.nextDue ? formatDueDelta(s.nextDue.dueDate, today) : null;
  const statusTone: "green" | "red" | "blue" | "slate" = active
    ? s.overdueAmount > 0
      ? "red"
      : "green"
    : c.status === "CLOSED"
      ? "blue"
      : "slate";
  const statusLabel =
    active && s.overdueAmount > 0
      ? "Просрочка " + s.overdueDays + " дн."
      : CONTRACT_STATUS_LABEL[c.status];
  const waUrl = waLink(
    c.client.phone,
    "Здравствуйте, " + (c.client.fullName.split(" ")[1] ?? c.client.fullName) + "! По договору " + num + ".",
  );

  const paymentFormNode = canPay ? (
    <PaymentSubmitForm
      key={c.payments.length}
      submitLabel="Принять оплату"
      footer={<p className="muted text-xs">Частичная оплата гасит самый ранний неоплаченный платёж.</p>}
    >
      <input type="hidden" name="contractId" value={c.id} />
      <PayAmount nearest={nextAmount} overdue={s.overdueAmount} remaining={s.remaining} />
      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className="label">Касса</span>
          <select name="cashboxId" className="input">
            {cashboxes.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="label">Дата</span>
          <input name="date" type="date" required defaultValue={toISODate(today)} className="input" />
        </label>
      </div>
      <input name="note" placeholder="Комментарий" className="input" />
    </PaymentSubmitForm>
  ) : undefined;

  const overviewTab = (
    <div className="space-y-3.5">
      {/* Unified summary card */}
      <section className="card overflow-hidden !p-0">
        <div className="p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="muted text-xs font-medium">Остаток долга</span>
            <span className="rounded-full bg-[#e6f3ec] px-2.5 py-0.5 text-xs font-semibold text-[#148f47] dark:bg-emerald-950/80 dark:text-emerald-300">
              {paidPct}% оплачено
            </span>
          </div>
          <Money v={s.remaining} className="mt-1 block text-3xl font-bold tracking-tight" />
          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#19b965] to-[#16a34a] transition-all"
              style={{ width: paidPct + "%" }}
            />
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="muted">
              оплачено <Money v={s.collected} className="font-semibold text-slate-700 dark:text-slate-200" /> из{" "}
              <Money v={c.total - c.payoffDiscount} />
            </span>
            {s.overdueAmount > 0 && (
              <Badge tone="red">
                просрочено <Money v={s.overdueAmount} /> · {s.overdueDays} дн.
              </Badge>
            )}
          </div>
          {lastEditedLabel && (
            <p className="mt-2 text-[11px] text-[#567164] dark:text-emerald-200/55">{lastEditedLabel}</p>
          )}
        </div>
        <div className="grid grid-cols-2 divide-x divide-[#0f2d1e]/[0.07] border-t border-[#0f2d1e]/[0.07] dark:divide-emerald-400/15 dark:border-emerald-400/15">
          <div className="p-4">
            <div className="muted text-xs">Следующий платёж</div>
            {s.nextDue ? (
              <>
                <Money
                  v={s.nextDue.amount}
                  className="mt-1 block text-lg font-bold tracking-tight sm:text-xl"
                />
                <p
                  className={
                    "mt-0.5 truncate text-xs " +
                    (nextDelta?.overdue ? "font-medium text-rose-600 dark:text-rose-400" : "muted")
                  }
                >
                  {formatDate(s.nextDue.dueDate)} · {nextDelta?.text}
                </p>
              </>
            ) : (
              <>
                <div className="mt-1 text-lg font-bold sm:text-xl">—</div>
                <p className="muted mt-0.5 text-xs">график закрыт</p>
              </>
            )}
          </div>
          <div className="p-4">
            <div className="muted text-xs">Взносы</div>
            <div className="mt-1 text-lg font-bold tracking-tight sm:text-xl">
              {paidInstallments} из {c.schedule.length}
            </div>
            <p className={"mt-0.5 truncate text-xs " + (s.overdueCount > 0 ? "font-medium text-rose-600 dark:text-rose-400" : "muted")}>
              {s.overdueCount > 0 ? "просрочено " + s.overdueCount : "без штрафов"}
            </p>
          </div>
        </div>
      </section>

      {/* 1-tap Pay CTA */}
      {canPay && (
        <section className="card flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="text-sm font-semibold">
              {s.overdueAmount > 0 ? "Есть просрочка к оплате" : "Быстрый приём оплаты"}
            </div>
            <p className="muted text-xs">
              {nextAmount > 0 ? (
                <>
                  Рекомендуемая сумма: <Money v={nextAmount} className="font-semibold text-slate-700 dark:text-slate-200" />
                </>
              ) : (
                "Оплата автоматически распределится по графику"
              )}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <ContractPayButton className="btn flex-1 sm:flex-none">
              Принять оплату
            </ContractPayButton>
            <ContractTabButton to="schedule" className="btn-sec">
              График
            </ContractTabButton>
          </div>
        </section>
      )}

      {/* Participants & Product */}
      <ListCard>
        <div className="px-4 py-3">
          <h2 className="text-sm font-semibold">Участники и товар</h2>
        </div>

        {/* Client row */}
        <ListRowLink
          href={"/clients/" + c.client.id}
          className="flex items-center justify-between gap-3 border-t border-[#0f2d1e]/[0.06] px-4 py-3 transition hover:bg-[#f4fbf7] dark:border-emerald-400/15 dark:hover:bg-emerald-950/35"
        >
          <div className="flex min-w-0 items-center gap-3">
            <Avatar name={c.client.fullName} />
            <div className="min-w-0">
              <div className="muted text-[11px]">Клиент</div>
              <div className="truncate font-semibold">{c.client.fullName}</div>
              <div className="muted truncate text-xs">{formatPhone(c.client.phone)}</div>
            </div>
          </div>
          <svg viewBox="0 0 24 24" className="size-4 shrink-0 text-slate-400" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="m9 18 6-6-6-6" />
          </svg>
        </ListRowLink>

        {/* Product row */}
        <div className="border-t border-[#0f2d1e]/[0.06] px-4 py-3 dark:border-emerald-400/15">
          <div className="muted text-[11px]">Товар</div>
          <div className="font-medium">{c.productName}</div>
          <div className="muted mt-0.5 text-xs">
            от {formatDate(c.startDate)} ·{" "}
            {c.intervalDays ? c.termMonths + " платежей раз в " + c.intervalDays + " дн." : c.termMonths + " мес."} ·
            итого <Money v={c.total} />
          </div>
          {c.productDetails && (
            <p className="muted mt-1 whitespace-pre-wrap text-xs">{c.productDetails}</p>
          )}
        </div>

        {/* Investor row — ONLY visible to finance/owner */}
        {finance && (c.investor || c.fundings.length > 0) && (
          <div className="border-t border-[#0f2d1e]/[0.06] px-4 py-3 dark:border-emerald-400/15">
            <div className="muted text-[11px]">Инвестор</div>
            {c.investor ? (
              <Link href={"/investors/" + c.investor.id} className="link text-sm font-medium">
                {c.investor.name}
              </Link>
            ) : (
              <div className="text-sm font-medium">Распределён ({c.fundings.length})</div>
            )}
          </div>
        )}

        {/* Manager row */}
        {c.manager && (
          <div className="border-t border-[#0f2d1e]/[0.06] px-4 py-3 dark:border-emerald-400/15">
            <div className="muted text-[11px]">Менеджер</div>
            <div className="text-sm font-medium">{c.manager.name}</div>
          </div>
        )}

        {/* Guarantors rows */}
        {guarantors.length > 0 && (
          <div className="border-t border-[#0f2d1e]/[0.06] px-4 py-3 dark:border-emerald-400/15">
            <div className="muted text-[11px]">Поручители</div>
            <div className="mt-1 space-y-1 text-sm">
              {guarantors.map((g, i) => (
                <div key={i}>
                  <span className="font-medium">{g.fullName}</span> · {formatPhone(g.phone)}
                  {g.relation ? <span className="muted"> · {g.relation}</span> : null}
                </div>
              ))}
            </div>
          </div>
        )}
      </ListCard>
    </div>
  );

  const scheduleTab = (
    <div className="space-y-3.5">
      <ListCard>
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold">График платежей</h2>
            <p className="muted text-xs">
              Оплачено {paidInstallments} из {c.schedule.length} · остаток <Money v={s.remaining} />
            </p>
          </div>
          {active && s.remaining > 0 && canManageContracts(u) && (
            <Modal trigger="Изменить график" title="Изменить график" triggerClass="btn-sec btn-sm">
              <div className="space-y-4">
                <p className="muted text-sm">
                  Сумма договора и наценка не меняются — никаких доплат за отсрочку или перенос.
                </p>
                <form action={scheduleChangeAction.bind(null, c.id)} className="space-y-2">
                  <input type="hidden" name="op" value="postpone" />
                  <div className="font-medium">Отсрочить все неоплаченные платежи</div>
                  <div className="flex gap-2">
                    <input name="n" type="number" min={1} max={365} defaultValue={1} className="input w-24" />
                    <select name="unit" className="input w-auto">
                      <option value="months">мес.</option>
                      <option value="days">дн.</option>
                    </select>
                    <SubmitButton className="btn-sec">Отсрочить</SubmitButton>
                  </div>
                </form>
                <form action={scheduleChangeAction.bind(null, c.id)} className="space-y-2">
                  <input type="hidden" name="op" value="payday" />
                  <div className="font-medium">Новый день оплаты для будущих платежей</div>
                  <div className="flex gap-2">
                    <input
                      name="day"
                      type="number"
                      min={1}
                      max={28}
                      defaultValue={c.firstDueDate.getUTCDate() > 28 ? 28 : c.firstDueDate.getUTCDate()}
                      className="input w-24"
                    />
                    <span className="muted self-center text-sm">число месяца</span>
                    <SubmitButton className="btn-sec">Сменить</SubmitButton>
                  </div>
                </form>
                <p className="muted text-xs">Перенести один платёж — кнопка «Перенести» в строке графика.</p>
              </div>
            </Modal>
          )}
        </div>

        <div>
          {c.downPayment > 0 && (
            <div className="flex items-center justify-between gap-3 border-t border-[#0f2d1e]/[0.06] bg-[#f4fbf7]/60 px-4 py-3 text-sm dark:border-emerald-400/15 dark:bg-emerald-950/20">
              <div>
                <div className="font-medium">Первоначальный взнос</div>
                <div className="muted text-xs">{formatDate(c.startDate)}</div>
              </div>
              <Money v={c.downPayment} className="font-semibold" />
            </div>
          )}

          {c.schedule.map((it) => {
            const left = it.amount - it.paidAmount;
            const overdue = left > 0 && it.dueDate < today;
            const isToday = left > 0 && it.dueDate.getTime() === today.getTime();
            const isNext = nextScheduleId === it.id;
            return (
              <div
                key={it.id}
                className={
                  "border-t border-[#0f2d1e]/[0.06] px-4 py-3.5 dark:border-emerald-400/15 " +
                  (isNext ? "bg-[#f4fbf7]/80 dark:bg-emerald-950/30" : "")
                }
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <span
                      className={
                        "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums " +
                        (left === 0
                          ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-300"
                          : overdue
                            ? "bg-rose-100 text-rose-700 dark:bg-rose-950/80 dark:text-rose-300"
                            : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300")
                      }
                    >
                      {it.index}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium">{formatDate(it.dueDate)}</span>
                        {left === 0 ? (
                          <Badge tone="green">оплачен {formatDate(it.paidAt)}</Badge>
                        ) : overdue ? (
                          <Badge tone="red">просрочен</Badge>
                        ) : it.paidAmount > 0 ? (
                          <Badge tone="amber">частично</Badge>
                        ) : isToday ? (
                          <Badge tone="amber">сегодня</Badge>
                        ) : isNext ? (
                          <Badge tone="blue">следующий</Badge>
                        ) : (
                          <Badge>ожидается</Badge>
                        )}
                      </div>
                      {it.paidAmount > 0 && left > 0 && (
                        <p className="muted mt-0.5 text-xs">
                          оплачено <Money v={it.paidAmount} /> · осталось <Money v={left} />
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <Money
                      v={it.amount}
                      className={
                        "text-sm font-semibold " +
                        (left === 0
                          ? "text-emerald-700 dark:text-emerald-300"
                          : overdue
                            ? "text-rose-600 dark:text-rose-400"
                            : "")
                      }
                    />
                  </div>
                </div>

                {active && left > 0 && (canPay || canManageContracts(u)) && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-2 pl-8">
                    {canPay && (
                      <ContractPayButton className="btn btn-sm">Оплатить</ContractPayButton>
                    )}
                    {canManageContracts(u) && (
                      <Modal trigger="Перенести" title={"Перенос платежа №" + it.index} triggerClass="btn-sec btn-sm">
                        <form action={moveDueAction.bind(null, c.id, it.id)} className="space-y-3">
                          <p className="muted text-sm">
                            Переносится только неоплаченный остаток — <Money v={left} />. Остальные платежи остаются на своих датах. Никаких доплат за перенос.
                          </p>
                          <input
                            type="date"
                            name="newDate"
                            required
                            min={toISODate(today)}
                            defaultValue={toISODate(it.dueDate)}
                            className="input"
                          />
                          <SubmitButton>Перенести</SubmitButton>
                        </form>
                      </Modal>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </ListCard>
    </div>
  );

  const paymentsTab = (
    <div className="space-y-3.5">
      <ListCard>
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold">Платежи ({c.payments.length})</h2>
            <p className="muted text-xs">
              Всего оплачено: <Money v={s.collected} className="font-semibold text-slate-700 dark:text-slate-200" />
            </p>
          </div>
          {canPay && <ContractPayButton className="btn btn-sm">+ Принять оплату</ContractPayButton>}
        </div>
        {c.payments.length === 0 ? (
          <ListEmpty>Оплат пока нет</ListEmpty>
        ) : (
          <div>
            {c.payments.map((p) => (
              <div
                key={p.id}
                className="flex items-start justify-between gap-3 border-t border-[#0f2d1e]/[0.06] px-4 py-3.5 dark:border-emerald-400/15"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium">{formatDate(p.date)}</span>
                    <span className="muted text-xs">· {PAYMENT_KIND_LABEL[p.kind]}</span>
                  </div>
                  <p className="muted truncate text-xs">
                    {p.cashbox?.name ?? "—"}
                    {p.user?.name ? " · " + p.user.name : ""}
                  </p>
                  {p.note && <p className="muted mt-0.5 text-xs">{p.note}</p>}
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <Link href={"/payments/" + p.id + "/receipt"} className="btn-sec btn-sm">
                      Квитанция
                    </Link>
                    {canDelete(u) && c.status !== "CANCELLED" && (
                      <form action={bindPay(p.id)} className="inline">
                        <SubmitButton className="btn-sec btn-sm" confirm="Удалить оплату? График пересчитается.">
                          Удалить
                        </SubmitButton>
                      </form>
                    )}
                  </div>
                </div>
                <Money v={p.amount} className="shrink-0 text-sm font-semibold text-emerald-700 dark:text-emerald-300" />
              </div>
            ))}
          </div>
        )}
      </ListCard>
    </div>
  );

  const messageTemplates = buildClientMessageTemplates({
    clientFullName: c.client.fullName,
    clientPhone: c.client.phone,
    contractNumber: u.org.contractPrefix + c.number,
    productName: c.productName,
    total: c.total,
    downPayment: c.downPayment,
    termMonths: c.termMonths,
    firstDueDateLabel: formatDate(c.firstDueDate),
    nextPaymentAmount: nextAmount,
    nextPaymentDateLabel: s.nextDue ? formatDate(s.nextDue.dueDate) : "",
    overdueAmount: s.overdueAmount,
    remaining: s.remaining,
    companyName: u.org.name,
  });

  const workTab = (
    <div className="space-y-3.5">
      <ContractMessageTemplates
        templates={messageTemplates}
        clientPhone={c.client.phone}
        defaultId={s.overdueAmount > 0 ? "gentle_overdue" : "payment_reminder"}
      />
      {active && nextReminder && (u.role === "OWNER" || u.role === "MANAGER") && (
        <Card title="Напомнить клиенту о платеже">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <Badge
              tone={
                nextReminder.kind === "GENTLE_OVERDUE"
                  ? "amber"
                  : nextReminder.kind === "DUE_TODAY"
                    ? "blue"
                    : "slate"
              }
            >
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

      {active && (
        <Card title="Быстрая связь">
          <div className="flex flex-wrap gap-2">
            <a href={"tel:+" + c.client.phone} className="btn-sec btn-sm">
              Позвонить
            </a>
            <a href={waUrl} target="_blank" rel="noreferrer" className="btn-sec btn-sm">
              WhatsApp
            </a>
            <form action={remindNow.bind(null, c.id)}>
              <SubmitButton className="btn-sec btn-sm">Напомнить в WhatsApp</SubmitButton>
            </form>
          </div>
        </Card>
      )}

      <Card title="Работа с клиентом" className="scroll-mt-20" actions={<span id="work" />}>
        <form action={addContact.bind(null, c.id)} className="mb-4 grid gap-2 sm:grid-cols-6">
          <select name="type" className="input sm:col-span-2" defaultValue="CALL">
            {Object.entries(CONTACT_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <input name="text" placeholder="Что сказал клиент" className="input sm:col-span-4" />
          <input name="promiseDate" type="date" className="input sm:col-span-2" title="Дата обещанной оплаты" />
          <input name="promiseAmount" inputMode="decimal" placeholder="Обещанная сумма, ₽" className="input sm:col-span-2" />
          <SubmitButton className="btn sm:col-span-2">Записать</SubmitButton>
        </form>
        {c.contacts.length === 0 ? (
          <Empty>Записей пока нет</Empty>
        ) : (
          <ul className="space-y-2">
            {c.contacts.map((k) => (
              <li key={k.id} className="rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-800/50">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    tone={
                      k.type === "PROMISE"
                        ? k.promiseDate && k.promiseDate < today
                          ? "red"
                          : "amber"
                        : "slate"
                    }
                  >
                    {CONTACT_LABEL[k.type]}
                  </Badge>
                  {k.promiseDate && (
                    <span>
                      на {formatDate(k.promiseDate)}
                      {k.promiseAmount ? (
                        <>
                          {" "}
                          · <Money v={k.promiseAmount} />
                        </>
                      ) : null}
                    </span>
                  )}
                  <span className="muted ml-auto text-xs">
                    {formatDateTime(k.createdAt)} · {k.user?.name ?? "—"}
                  </span>
                </div>
                {k.text && <div className="mt-1">{k.text}</div>}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {c.reminders.length > 0 && (
        <Card title="История напоминаний">
          <ul className="space-y-1 text-xs">
            {c.reminders.map((r) => (
              <li key={r.id} className="muted">
                {formatDateTime(r.createdAt)} ·{" "}
                {r.status === "SENT"
                  ? "отправлено"
                  : r.status === "LINK"
                    ? "ссылка"
                    : r.status === "FAILED"
                      ? "ошибка"
                      : "пропущено"}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );

  const contractPhotos = c.photos.map((p) => ({
    id: p.id,
    category: p.category,
    label: p.label,
    mimeType: p.mimeType,
    sizeBytes: p.sizeBytes,
    createdAt: p.createdAt.toISOString(),
    url: "/api/photos/contract/" + p.id,
  }));

  const detailsTab = (
    <div className="space-y-3.5">
      <PhotoGallery kind="contract" entityId={c.id} initialPhotos={contractPhotos} canEdit={canManageContracts(u)} />
      <Card
        title="Условия и финансы"
        actions={
          canManageContracts(u) ? (
            <Modal trigger="Изменить" title="Детали договора" triggerClass="btn-sec btn-sm">
              <form action={updateContractInfo.bind(null, c.id)} className="space-y-3">
                <p className="muted text-xs">Цена, наценка и график фиксированы при оформлении и не меняются.</p>
                <label className="block">
                  <span className="label">Описание товара</span>
                  <textarea name="productDetails" rows={2} defaultValue={c.productDetails ?? ""} className="input" />
                </label>
                {[0, 1].map((i) => (
                  <div key={i} className="grid grid-cols-2 gap-2">
                    <input
                      name={"g" + (i + 1) + "_name"}
                      defaultValue={guarantors[i]?.fullName}
                      placeholder={"Поручитель " + (i + 1)}
                      className="input"
                    />
                    <input
                      name={"g" + (i + 1) + "_phone"}
                      defaultValue={guarantors[i]?.phone}
                      placeholder="Телефон"
                      className="input"
                    />
                    <input
                      name={"g" + (i + 1) + "_relation"}
                      defaultValue={guarantors[i]?.relation ?? ""}
                      placeholder="Кем приходится"
                      className="input"
                    />
                    <input
                      name={"g" + (i + 1) + "_passport"}
                      defaultValue={guarantors[i]?.passport ?? ""}
                      placeholder="Паспорт"
                      className="input"
                    />
                  </div>
                ))}
                {u.role === "OWNER" && (
                  <>
                    <label className="block">
                      <span className="label">Менеджер</span>
                      <select name="managerId" defaultValue={c.managerId ?? ""} className="input">
                        <option value="">—</option>
                        {managers.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block">
                      <span className="label">Инвестор</span>
                      <select name="investorId" defaultValue={c.investorId ?? ""} className="input">
                        <option value="">— собственные средства —</option>
                        {investors.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block">
                      <span className="label">Закупочная цена, ₽</span>
                      <input name="purchasePrice" defaultValue={(c.purchasePrice / 100).toString()} className="input" />
                    </label>
                    <label className="block">
                      <span className="label">Поставщик</span>
                      <select name="supplierId" defaultValue={c.supplierId ?? ""} className="input">
                        <option value="">—</option>
                        {suppliers.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </>
                )}
                <label className="block">
                  <span className="label">Заметки</span>
                  <textarea name="notes" rows={2} defaultValue={c.notes ?? ""} className="input" />
                </label>
                <SubmitButton>Сохранить</SubmitButton>
              </form>
            </Modal>
          ) : undefined
        }
      >
        <dl className="space-y-2 text-sm">
          <div className="flex justify-between gap-2">
            <dt className="muted">Сумма договора</dt>
            <dd className="font-semibold"><Money v={c.total} /></dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="muted">Цена товара</dt>
            <dd><Money v={c.price} /></dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="muted">Первый взнос</dt>
            <dd><Money v={c.downPayment} /></dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="muted">Наценка</dt>
            <dd>
              <Money v={c.markup} />
              {c.markupBp ? <span className="muted"> · {formatBp(c.markupBp)}</span> : null}
            </dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="muted">Дата оформления</dt>
            <dd>{formatDate(c.startDate)}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="muted">Срок</dt>
            <dd>
              {c.intervalDays
                ? c.termMonths + " платежей раз в " + c.intervalDays + " дн."
                : c.termMonths + " мес."}
            </dd>
          </div>
          {c.tariff && (
            <div className="flex justify-between gap-2">
              <dt className="muted">Тариф</dt>
              <dd>{c.tariff.name}</dd>
            </div>
          )}
          {c.payoffDiscount > 0 && (
            <div className="flex justify-between gap-2">
              <dt className="muted">Скидка при погашении</dt>
              <dd><Money v={c.payoffDiscount} /></dd>
            </div>
          )}
          {finance && c.supplier && (
            <div className="flex justify-between gap-2">
              <dt className="muted">Поставщик</dt>
              <dd>{c.supplier.name}</dd>
            </div>
          )}
          {finance && (
            <div className="flex justify-between gap-2">
              <dt className="muted">Закупка</dt>
              <dd><Money v={c.purchasePrice} /></dd>
            </div>
          )}
          {finance && (
            <div className="flex justify-between gap-2">
              <dt className="muted">Прибыль получена</dt>
              <dd className="font-medium text-emerald-600 dark:text-emerald-400">
                <Money v={contractProfit} />
              </dd>
            </div>
          )}
          <div className="flex justify-between gap-2">
            <dt className="muted">Менеджер</dt>
            <dd>{c.manager?.name ?? "—"}</dd>
          </div>
          {finance && (
            <div className="flex justify-between gap-2">
              <dt className="muted">Инвестор</dt>
              <dd>
                {c.investor?.name ??
                  (c.fundings.length ? "распределён (" + c.fundings.length + ")" : "—")}
              </dd>
            </div>
          )}
        </dl>

        {(stages.length > 0 || c.stage) &&
          (canManageContracts(u) ? (
            <form action={moveStageAction.bind(null, c.id)} className="mt-3 flex items-center gap-2 border-t border-[#0f2d1e]/[0.06] pt-3 text-sm dark:border-emerald-400/15">
              <span className="muted">Стадия</span>
              <select name="stageId" defaultValue={c.stageId ?? ""} className="input py-1">
                <option value="">— без стадии —</option>
                {stages.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
              <SubmitButton className="btn-sec btn-sm">OK</SubmitButton>
            </form>
          ) : c.stage ? (
            <p className="mt-3 border-t border-[#0f2d1e]/[0.06] pt-3 text-sm dark:border-emerald-400/15">
              <span className="muted">Стадия:</span> {c.stage.name}
            </p>
          ) : null)}

        {c.productDetails && (
          <p className="muted mt-3 whitespace-pre-wrap text-sm">{c.productDetails}</p>
        )}
        {guarantors.length > 0 && (
          <div className="mt-3 text-sm">
            <div className="muted text-xs">Поручители</div>
            {guarantors.map((g, i) => (
              <div key={i}>
                {g.fullName} · {formatPhone(g.phone)}
                {g.relation ? " · " + g.relation : ""}
              </div>
            ))}
          </div>
        )}
        {c.notes && (
          <p className="mt-3 whitespace-pre-wrap rounded-xl bg-slate-50 p-2.5 text-sm dark:bg-slate-800/50">
            {c.notes}
          </p>
        )}
      </Card>

      {/* Investor fundings — STRICTLY owner/finance only */}
      {finance && !c.investorId && (c.fundings.length > 0 || investors.length > 0) && (
        <Card title="Деньги инвесторов в договоре">
          {c.fundings.length === 0 ? (
            <p className="muted text-sm">Товар куплен на деньги компании.</p>
          ) : (
            <ul className="space-y-1.5 text-sm">
              {c.fundings.map((f) => {
                const pos = positionOf(c, f);
                return (
                  <li key={f.id} className="flex items-start justify-between gap-2">
                    <Link href={"/investors/" + f.investorId} className="link">
                      {f.investor.name}
                      <div className="muted text-xs">
                        {(f.sharePpm / (PPM / 100)).toLocaleString("ru-RU", { maximumFractionDigits: 1 })}% договора ·{" "}
                        {formatBp(f.profitShareBp)} прибыли
                      </div>
                    </Link>
                    <div className="text-right">
                      <Money v={f.amount} />
                      <div className="text-xs text-emerald-600">
                        +<Money v={pos.profit} />
                      </div>
                    </div>
                  </li>
                );
              })}
              <li className="muted flex justify-between border-t border-slate-100 pt-1.5 text-xs dark:border-slate-800">
                <span>Прибыль договора / доля компании</span>
                <span>
                  <Money v={contractProfit} /> /{" "}
                  <Money v={contractProfit - c.fundings.reduce((acc, f) => acc + positionOf(c, f).profit, 0)} />
                </span>
              </li>
            </ul>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            {c.status !== "CANCELLED" && (
              <form action={fundContractAction.bind(null, c.id)}>
                <input type="hidden" name="mode" value="fund" />
                <SubmitButton
                  className="btn-sec btn-sm"
                  confirm={c.fundings.length ? "Пересчитать доли по текущему свободному капиталу?" : undefined}
                >
                  {c.fundings.length ? "Пересчитать доли" : "Распределить между инвесторами"}
                </SubmitButton>
              </form>
            )}
            {c.fundings.length > 0 && (
              <form action={fundContractAction.bind(null, c.id)}>
                <input type="hidden" name="mode" value="clear" />
                <SubmitButton
                  className="btn-sec btn-sm"
                  confirm="Убрать инвесторов из договора? Их прибыль по нему пересчитается."
                >
                  Убрать
                </SubmitButton>
              </form>
            )}
          </div>
        </Card>
      )}

      {/* Documents / PDF */}
      <Card title="Документы договора">
        <div className="flex flex-wrap gap-2">
          <a href={"/api/contracts/" + c.id + "/pdf"} className="btn btn-sm">
            Скачать PDF
          </a>
          <a
            href={"/api/contracts/" + c.id + "/pdf?inline=1"}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-sec btn-sm"
          >
            Открыть PDF
          </a>
          <Link href={"/contracts/" + c.id + "/print"} className="btn-sec btn-sm">
            Печать договора
          </Link>
        </div>
      </Card>

      {/* Early payoff */}
      {canPayoff && (
        <div id="payoff-section" className="scroll-mt-20">
          <Card title="Досрочное погашение">
            <form action={payoffAction.bind(null, c.id)} className="space-y-3">
              <p className="text-sm">
                Остаток к оплате: <Money v={s.remaining} className="font-semibold" />
              </p>
              {u.role === "OWNER" && (
                <label className="block">
                  <span className="label">Скидка по вашему решению, ₽ (необязательно)</span>
                  <input name="discount" inputMode="decimal" className="input" placeholder="0" />
                </label>
              )}
              <div className="grid grid-cols-2 gap-2">
                <select name="cashboxId" className="input">
                  {cashboxes.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                <input name="date" type="date" required defaultValue={toISODate(today)} className="input" />
              </div>
              <SubmitButton className="btn-sec w-full" confirm="Закрыть договор досрочно?">
                Погасить и закрыть
              </SubmitButton>
              <p className="muted text-xs">Скидка — добровольная уступка продавца, а не условие договора.</p>
            </form>
            {u.role === "OWNER" && (
              <div className="mt-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                <Modal trigger="Простить остаток" title="Простить остаток долга" triggerClass="btn-sec btn-sm">
                  <form action={forgiveAction.bind(null, c.id)} className="space-y-3">
                    <p className="text-sm">
                      Договор закроется без оплаты остатка <Money v={s.remaining} />. Прибыль по договору уменьшится на эту сумму.
                    </p>
                    <input name="reason" placeholder="Причина (например, тяжёлое положение клиента)" className="input" />
                    <input name="date" type="date" required defaultValue={toISODate(today)} className="input" />
                    <SubmitButton confirm="Простить остаток и закрыть договор?">Простить и закрыть</SubmitButton>
                  </form>
                </Modal>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Cancel contract */}
      {canCancel && (
        <div id="cancel-section" className="scroll-mt-20">
          <Card title="Отмена договора">
            <form action={cancelContract.bind(null, c.id)} className="space-y-2">
              <input name="reason" placeholder="Причина (возврат товара и т. п.)" className="input" />
              <SubmitButton
                className="btn-danger btn-sm"
                confirm="Отменить договор? Оплаты останутся в кассе — возврат денег оформите расходом."
              >
                Отменить договор
              </SubmitButton>
            </form>
          </Card>
        </div>
      )}
    </div>
  );

  return (
    <div>
      <RecordRecent href={"/contracts/" + c.id} title={num + " · " + c.client.fullName} subtitle={c.productName} kind="contract" />
      <Flash ok={sp.ok} err={sp.err} />
      {receipt && (
        <div className="page-enter mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-sm dark:border-emerald-900 dark:bg-emerald-950/40">
          <span>
            Оплата <Money v={receipt.amount} /> принята.
          </span>
          <Link href={"/payments/" + receipt.id + "/receipt"} className="btn btn-sm">
            Квитанция
          </Link>
        </div>
      )}
      <ContractDetailView
        initialTab={sp.tab}
        contractId={c.id}
        contractNumber={num}
        statusLabel={statusLabel}
        statusTone={statusTone}
        clientId={c.client.id}
        clientName={c.client.fullName}
        clientPhoneFormatted={formatPhone(c.client.phone)}
        clientPhoneRaw={c.client.phone}
        waUrl={waUrl}
        productName={c.productName}
        canPay={canPay}
        canPayoff={canPayoff}
        canCancel={canCancel}
        paymentsCount={c.payments.length}
        counts={{
          schedule: c.schedule.length,
          payments: c.payments.length,
          work: c.contacts.length,
        }}
        paymentForm={paymentFormNode}
        overview={overviewTab}
        schedule={scheduleTab}
        payments={paymentsTab}
        work={workTab}
        details={detailsTab}
      />
    </div>
  );
}
