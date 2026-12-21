// Чистые адаптеры данных OfflineSnapshot -> пропсы единых онлайн/офлайн компонентов.
import type { OfflineSnapshot, OfflineContract } from "./offlineSyncPure";
import type { TariffOpt } from "../components/ContractForm";
import { parseRub } from "./money";
import type { DashboardViewProps, DashboardRiskyDebtor, DashboardDueTodayItem } from "../components/views/DashboardView";
import type { ClientRow } from "../components/lists/ClientsList";
import type { ContractRow } from "../components/lists/ContractsList";
import type { PaymentRow } from "../components/lists/PaymentsList";
import type { PaymentReceiptData } from "../components/views/PaymentReceiptView";
import { formatDateTime } from "./dates";
import { overdueInfo } from "./money";
import type { DeskContract } from "../components/PaymentDesk";
import type { CalendarScheduleItem } from "../components/PaymentsCalendar";
import type { DebtorRow } from "../components/lists/DebtorsList";
import { availableToWithdrawBreakdown } from "./stats";
import { riskScore } from "./debtors";
import { PAYMENT_KIND_LABEL, CONTRACT_STATUS_LABEL } from "./contracts";
import { formatPhone, normalizePhone } from "./normalize";
const MONTHS_RU_SHORT = ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
function monthLabelRu(key: string): string {
  const m = parseInt(key.slice(5, 7), 10);
  if (!Number.isFinite(m) || m < 1 || m > 12) return key;
  return MONTHS_RU_SHORT[m - 1] + " " + key.slice(2, 4);
}
function formatIsoDateRu(iso: string | null | undefined): string {
  if (!iso) return "—";
  const parts = iso.slice(0, 10).split("-");
  if (parts.length !== 3) return iso;
  return parts[2] + "." + parts[1] + "." + parts[0];
}
function formatSyncTimestamp(iso: string | null | undefined): string {
  if (!iso) return "нет данных";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "нет данных";
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return dd + "." + mm + "." + yyyy + " " + hh + ":" + mi;
}

function contractMarginRatio(c: OfflineContract): number {
  const total = c.totalAmount || 0;
  if (total <= 0) return 0;
  const markup = c.markup ?? Math.max(0, total - (c.price ?? total));
  return Math.max(0, Math.min(1, markup / total));
}

export function buildDashboardViewPropsFromSnapshot(
  snapshot: OfflineSnapshot,
  todayIso: string,
): DashboardViewProps {
  const prefix = snapshot.org?.contractPrefix ?? "№";
  const finance = snapshot.permissions?.canSeeFinance ?? true;
  const curMonth = todayIso.slice(0, 7);

  const active = snapshot.contracts.filter((c) => c.status === "ACTIVE");
  const portfolio = active.reduce((s, c) => s + Math.max(0, c.remainingAmount), 0);
  const overdue = active.reduce((s, c) => s + Math.max(0, c.overdueAmount), 0);
  const cash = snapshot.cashboxes.reduce((s, b) => s + b.balance, 0);
  const activeClientsCount = new Set(active.map((c) => c.clientId)).size;

  let expectedMonth = 0;
  let paidOfExpected = 0;
  for (const c of snapshot.contracts) {
    if (c.status === "CANCELLED") continue;
    for (const it of c.schedule ?? []) {
      if (it.dueDate.slice(0, 7) === curMonth) {
        expectedMonth += it.amount;
        paidOfExpected += it.paidAmount;
      }
    }
  }
  const collectionRate = expectedMonth > 0 ? Math.round((paidOfExpected * 100) / expectedMonth) : 0;

  const contractById = new Map(snapshot.contracts.map((c) => [c.id, c]));
  const monthPayments = (snapshot.recentPayments ?? []).filter((p) => p.date.slice(0, 7) === curMonth);
  const monthCollected = monthPayments.reduce((s, p) => s + p.amount, 0);
  const monthMargin = Math.round(
    monthPayments.reduce((s, p) => {
      const c = contractById.get(p.contractId);
      return s + p.amount * (c ? contractMarginRatio(c) : 0);
    }, 0),
  );

  const txs = snapshot.cashboxTransactions ?? [];
  const expMonth = txs
    .filter((t) => t.type === "EXPENSE" && t.date.slice(0, 7) === curMonth)
    .reduce((s, t) => s + Math.abs(t.amount), 0);
  const netMonth = monthMargin - expMonth;

  const supplierDebt = (snapshot.suppliers ?? []).reduce((s, sup) => s + Math.max(0, sup.debt ?? 0), 0);
  const investorPayoutsDue = (snapshot.investors ?? []).reduce((s, inv) => {
    const free = Math.max(0, (inv.invested ?? 0) - (inv.activePortfolio ?? 0));
    return s + free;
  }, 0);
  const withdraw = availableToWithdrawBreakdown({
    cashboxesTotal: cash,
    supplierDebt: finance ? supplierDebt : 0,
    investorPayoutsDue: finance ? investorPayoutsDue : 0,
  });

  let series: DashboardViewProps["series"];
  if (snapshot.monthlySeries && snapshot.monthlySeries.length > 0) {
    series = snapshot.monthlySeries.map((pt) => ({
      label: pt.label || monthLabelRu(pt.key),
      collected: pt.collected,
      net: pt.net,
    }));
  } else {
    const [y0, m0] = todayIso.split("-").map((x) => parseInt(x, 10));
    series = [];
    for (let i = 11; i >= 0; i--) {
      const d = new Date(Date.UTC(y0, m0 - 1 - i, 1));
      const key = d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0");
      const pays = (snapshot.recentPayments ?? []).filter((p) => p.date.slice(0, 7) === key);
      const col = pays.reduce((s, p) => s + p.amount, 0);
      const mrg = Math.round(
        pays.reduce((s, p) => {
          const c = contractById.get(p.contractId);
          return s + p.amount * (c ? contractMarginRatio(c) : 0);
        }, 0),
      );
      const exp = txs
        .filter((t) => t.type === "EXPENSE" && t.date.slice(0, 7) === key)
        .reduce((s, t) => s + Math.abs(t.amount), 0);
      series.push({ label: monthLabelRu(key), collected: col, net: mrg - exp });
    }
  }

  const [fy, fm] = todayIso.split("-").map((x) => parseInt(x, 10));
  const forecastMap = new Map<string, number>();
  const forecastKeys: string[] = [];
  for (let i = 0; i < 6; i++) {
    const d = new Date(Date.UTC(fy, fm - 1 + i, 1));
    const key = d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0");
    forecastKeys.push(key);
    forecastMap.set(key, 0);
  }
  for (const c of active) {
    for (const it of c.schedule ?? []) {
      const key = it.dueDate.slice(0, 7);
      if (forecastMap.has(key) && it.paidAmount < it.amount) {
        forecastMap.set(key, (forecastMap.get(key) ?? 0) + (it.amount - it.paidAmount));
      }
    }
  }
  const forecast = forecastKeys.map((key) => ({
    key,
    label: monthLabelRu(key),
    expected: forecastMap.get(key) ?? 0,
  }));

  const contactsByContract = new Map<string, NonNullable<OfflineSnapshot["contacts"]>>();
  for (const log of snapshot.contacts ?? []) {
    const arr = contactsByContract.get(log.contractId);
    if (arr) arr.push(log);
    else contactsByContract.set(log.contractId, [log]);
  }

  const overdueActive = active.filter((c) => c.overdueAmount > 0);
  const riskyDebtors: DashboardRiskyDebtor[] = overdueActive
    .map((c) => {
      const logs = contactsByContract.get(c.id) ?? [];
      const latestPromise = logs.find((l) => l.type === "PROMISE" && l.promiseDate);
      const broken = Boolean(latestPromise?.promiseDate && latestPromise.promiseDate.slice(0, 10) < todayIso);
      const promised = Boolean(latestPromise?.promiseDate && latestPromise.promiseDate.slice(0, 10) >= todayIso);
      const badge: DashboardRiskyDebtor["badge"] = broken
        ? { tone: "red", text: "Нарушил обещание" }
        : promised && latestPromise?.promiseDate
          ? { tone: "amber", text: "Обещал " + formatIsoDateRu(latestPromise.promiseDate) }
          : logs.length === 0
            ? { tone: "slate", text: "Без контакта" }
            : { tone: "amber", text: "Связаться сегодня" };
      return {
        contractId: c.id,
        clientId: c.clientId,
        clientName: c.clientName,
        contractNumberLabel: prefix + c.number,
        productName: c.productName,
        overdueAmount: c.overdueAmount,
        overdueDays: c.daysOverdue,
        badge,
        _risk: riskScore(c.overdueAmount, c.daysOverdue),
      };
    })
    .sort((a, b) => b._risk - a._risk)
    .slice(0, 5)
    .map((item) => {
      const { _risk: _unused, ...rest } = item;
      void _unused;
      return rest;
    });

  const dueTodayItems: DashboardDueTodayItem[] = [];
  for (const c of active) {
    const it = (c.schedule ?? []).find((s) => s.dueDate.slice(0, 10) === todayIso && s.paidAmount < s.amount);
    if (it) {
      dueTodayItems.push({
        contractId: c.id,
        clientName: c.clientName,
        dueAmount: it.amount - it.paidAmount,
      });
    }
  }

  return {
    todayLabel: formatIsoDateRu(todayIso),
    orgName: snapshot.org?.name || snapshot.orgName || "ГораСчёт",
    firstName: (snapshot.user?.name || "Владелец").split(" ")[0],
    activeCount: active.length,
    collectionRate,
    finance,
    withdraw,
    netMonth,
    monthMargin,
    monthCollected,
    cash,
    overdue,
    debtorsCount: overdueActive.length,
    portfolio,
    activeClientsCount,
    expectedMonth,
    dueTodayCount: dueTodayItems.length,
    expMonth,
    series,
    forecast,
    riskyDebtors,
    dueTodayItems,
  };
}

export function buildClientRowsFromSnapshot(snapshot: OfflineSnapshot, origin = ""): ClientRow[] {
  const blPhones = new Set(
    (snapshot.blacklist ?? [])
      .map((b) => normalizePhone(b.phone ?? ""))
      .filter((p) => p.length >= 10),
  );
  const contractsByClient = new Map<string, OfflineContract[]>();
  for (const c of snapshot.contracts) {
    const arr = contractsByClient.get(c.clientId);
    if (arr) arr.push(c);
    else contractsByClient.set(c.clientId, [c]);
  }

  return snapshot.clients.map((cl) => {
    const list = contractsByClient.get(cl.id) ?? [];
    const nonCancelled = list.filter((c) => c.status !== "CANCELLED");
    const active = list.filter((c) => c.status === "ACTIVE");
    const remaining = active.reduce((s, c) => s + Math.max(0, c.remainingAmount), 0);
    const overdue = active.reduce((s, c) => s + Math.max(0, c.overdueAmount), 0);
    const phone = normalizePhone(cl.phone);
    return {
      id: cl.id,
      name: cl.fullName,
      phone,
      phoneFmt: formatPhone(cl.phone),
      address: cl.address ?? "",
      passport: "",
      createdAt: cl.createdAt ?? "",
      cabinet: origin ? origin + "/clients/" + cl.id : "/clients/" + cl.id,
      deals: nonCancelled.length,
      active: active.length,
      remaining,
      overdue,
      blacklisted: blPhones.has(phone),
      guarantor: Boolean(cl.guarantor && cl.guarantor.trim()),
    };
  });
}

export function buildContractRowsFromSnapshot(snapshot: OfflineSnapshot): ContractRow[] {
  const prefix = snapshot.org?.contractPrefix ?? "№";
  return snapshot.contracts.map((c) => {
    const status = (c.status === "CLOSED" || c.status === "CANCELLED" ? c.status : "ACTIVE") as ContractRow["status"];
    return {
      id: c.id,
      number: prefix + c.number,
      clientId: c.clientId,
      clientName: c.clientName,
      clientPhone: normalizePhone(c.clientPhone),
      product: c.productName,
      status,
      statusLabel: CONTRACT_STATUS_LABEL[status] ?? status,
      total: c.totalAmount,
      collected: c.paidAmount,
      remaining: c.remainingAmount,
      overdueAmount: c.overdueAmount,
      overdueDays: c.daysOverdue,
      nextDue: c.nextDueDate ? formatIsoDateRu(c.nextDueDate) : null,
      nextAmount: c.nextDueAmount,
      createdAt: c.startDate ?? "",
      stage: null,
      manager: c.managerName ?? null,
    };
  });
}

export function buildPaymentRowsFromSnapshot(
  snapshot: OfflineSnapshot,
  opts?: { from?: string; to?: string; cashboxId?: string },
): PaymentRow[] {
  const prefix = snapshot.org?.contractPrefix ?? "№";
  const contractById = new Map(snapshot.contracts.map((c) => [c.id, c]));
  const auditByPayment = new Map<string, { userName: string | null; createdAt: string }>();
  for (const a of snapshot.auditLogs ?? []) {
    if ((a.entity === "Payment" || a.entity === "payment") && a.entityId && !auditByPayment.has(a.entityId)) {
      auditByPayment.set(a.entityId, { userName: a.userName, createdAt: a.createdAt });
    }
  }

  return (snapshot.recentPayments ?? [])
    .filter((p) => {
      const iso = p.date.slice(0, 10);
      if (opts?.from && iso < opts.from) return false;
      if (opts?.to && iso > opts.to) return false;
      if (opts?.cashboxId && p.cashboxId !== opts.cashboxId) return false;
      return true;
    })
    .map((p) => {
      const c = contractById.get(p.contractId);
      const iso = p.date.slice(0, 10);
      const audit = auditByPayment.get(p.id);
      const kindKey = p.kind as keyof typeof PAYMENT_KIND_LABEL;
      return {
        id: p.id,
        date: formatIsoDateRu(iso),
        dateIso: iso,
        createdAt: p.date,
        clientId: c?.clientId ?? "",
        clientName: p.clientName,
        contractId: p.contractId,
        contractNumber: prefix + p.contractNumber,
        amount: p.amount,
        kind: p.kind,
        kindLabel: PAYMENT_KIND_LABEL[kindKey] ?? p.kind,
        cashbox: p.cashboxName ?? "Касса",
        user: snapshot.user?.name ?? "",
        lastEdited: audit
          ? "Последнее изменение: " + (audit.userName || snapshot.user?.name || "Система") + " · " + formatSyncTimestamp(audit.createdAt)
          : undefined,
      };
    });
}

export function buildCalendarItemsFromSnapshot(
  snapshot: OfflineSnapshot,
  yearMonth: string,
): CalendarScheduleItem[] {
  const prefix = snapshot.org?.contractPrefix ?? "№";
  const items: CalendarScheduleItem[] = [];
  for (const c of snapshot.contracts) {
    if (c.status === "CANCELLED") continue;
    (c.schedule ?? []).forEach((it, idx) => {
      const due = it.dueDate.slice(0, 10);
      if (due.slice(0, 7) !== yearMonth) return;
      items.push({
        id: c.id + "-" + idx + "-" + due,
        dueDate: due,
        amount: it.amount,
        paidAmount: it.paidAmount,
        contractId: c.id,
        contractNumber: prefix + c.number,
        clientId: c.clientId,
        clientName: c.clientName,
        productName: c.productName,
      });
    });
  }
  items.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.contractNumber.localeCompare(b.contractNumber));
  return items;
}

export function buildDebtorDataFromSnapshot(snapshot: OfflineSnapshot, todayIso: string): {
  rows: DebtorRow[];
  buckets: { label: string; sum: number }[];
  totalOverdue: number;
} {
  const prefix = snapshot.org?.contractPrefix ?? "№";
  const active = snapshot.contracts.filter((c) => c.status === "ACTIVE");
  const contactsByContract = new Map<string, NonNullable<OfflineSnapshot["contacts"]>>();
  for (const log of snapshot.contacts ?? []) {
    const arr = contactsByContract.get(log.contractId);
    if (arr) arr.push(log);
    else contactsByContract.set(log.contractId, [log]);
  }

  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let totalOverdue = 0;
  const rows: DebtorRow[] = [];

  for (const c of active) {
    const dueTodayItem = (c.schedule ?? []).find(
      (s) => s.dueDate.slice(0, 10) === todayIso && s.paidAmount < s.amount,
    );
    const dueTodayAmount = dueTodayItem ? dueTodayItem.amount - dueTodayItem.paidAmount : 0;
    const isOverdue = c.overdueAmount > 0;

    if (!isOverdue && dueTodayAmount <= 0) continue;

    if (isOverdue) {
      totalOverdue += c.overdueAmount;
      if (c.daysOverdue <= 7) b1 += c.overdueAmount;
      else if (c.daysOverdue <= 30) b2 += c.overdueAmount;
      else if (c.daysOverdue <= 90) b3 += c.overdueAmount;
      else b4 += c.overdueAmount;
    }

    const logs = contactsByContract.get(c.id) ?? [];
    const latest = logs[0] ?? null;
    const latestPromise = logs.find((l) => l.type === "PROMISE" && l.promiseDate) ?? null;
    const broken = Boolean(latestPromise?.promiseDate && latestPromise.promiseDate.slice(0, 10) < todayIso && isOverdue);
    const promised = Boolean(latestPromise?.promiseDate && latestPromise.promiseDate.slice(0, 10) >= todayIso);
    const inNoContact = isOverdue && logs.length === 0;
    const inCall = isOverdue && (broken || inNoContact || !promised);

    rows.push({
      id: c.id,
      clientId: c.clientId,
      name: c.clientName,
      phone: normalizePhone(c.clientPhone),
      phoneFmt: formatPhone(c.clientPhone),
      number: prefix + c.number,
      product: c.productName,
      overdueAmount: c.overdueAmount,
      dueTodayAmount,
      overdueDays: c.daysOverdue,
      risk: riskScore(c.overdueAmount, c.daysOverdue),
      lastContact: latest ? formatIsoDateRu(latest.createdAt) : null,
      lastContactText: latest?.text ?? null,
      promise: latestPromise?.promiseDate ? formatIsoDateRu(latestPromise.promiseDate) : null,
      promiseAmount: latestPromise?.promiseAmount ? String(Math.round(latestPromise.promiseAmount / 100)) : null,
      broken,
      reason: broken
        ? "Нарушил обещание"
        : inNoContact
          ? "Не было контакта"
          : inCall
            ? "Связаться сегодня"
            : null,
      manager: c.managerName ?? null,
      inCall,
      inNoContact,
      inPromises: promised,
      inBroken: broken,
      inToday: dueTodayAmount > 0,
      inOverdue: isOverdue,
    });
  }

  return {
    rows,
    buckets: [
      { label: "1–7 дн.", sum: b1 },
      { label: "8–30 дн.", sum: b2 },
      { label: "31–90 дн.", sum: b3 },
      { label: "90+ дн.", sum: b4 },
    ],
    totalOverdue,
  };
}

export function buildPaymentReceiptFromSnapshot(
  snapshot: OfflineSnapshot,
  paymentId: string,
  now: Date = new Date(),
): PaymentReceiptData | null {
  const p = (snapshot.recentPayments ?? []).find((item) => item.id === paymentId);
  if (!p) return null;

  const prefix = snapshot.org?.contractPrefix ?? "№";
  const orgName = snapshot.org?.name || snapshot.orgName || "ГораСчёт";
  const contract = snapshot.contracts.find((c) => c.id === p.contractId) ?? null;
  const client = contract ? snapshot.clients.find((cl) => cl.id === contract.clientId) ?? null : null;
  const audit = (snapshot.auditLogs ?? []).find(
    (a) => (a.entity === "Payment" || a.entity === "payment") && a.entityId === p.id,
  );

  const kindLabel =
    PAYMENT_KIND_LABEL[p.kind as keyof typeof PAYMENT_KIND_LABEL] ?? "Платёж";
  const receiverName =
    p.userName ??
    audit?.userName ??
    (p.id.startsWith("local-pay-") ? snapshot.user?.name ?? null : null) ??
    "—";
  const remainingAmount = contract
    ? contract.status === "ACTIVE"
      ? contract.remainingAmount
      : 0
    : 0;

  return {
    id: p.id,
    receiptNumber: p.id.slice(-8).toUpperCase(),
    orgName,
    amount: p.amount,
    contractId: p.contractId,
    contractNumberLabel: prefix + (contract?.number ?? p.contractNumber),
    contractStartDateLabel: contract?.startDate ? formatIsoDateRu(contract.startDate) : "",
    clientName: contract?.clientName ?? client?.fullName ?? p.clientName,
    clientPhone: contract?.clientPhone ?? client?.phone ?? "",
    productName: contract?.productName ?? "—",
    paymentKindLabel: kindLabel,
    paymentDateLabel: formatIsoDateRu(p.date),
    cashboxName: p.cashboxName ?? "—",
    receiverName,
    remainingAmount,
    generatedAtLabel: formatDateTime(now),
  };
}

/**
 * Очередь договоров для «Касса: принять оплату» из локального снимка — та же логика,
 * что на онлайн-странице /payments/new: просрочка (сумма × дни), потом «сегодня», потом по ближайшей дате.
 */
export function buildPaymentDeskFromSnapshot(snapshot: OfflineSnapshot, todayIso: string): DeskContract[] {
  const prefix = snapshot.org?.contractPrefix ?? "№";
  const today = new Date(todayIso.slice(0, 10) + "T00:00:00.000Z");
  const opts: (DeskContract & { sort: number })[] = snapshot.contracts
    .filter((c) => c.status === "ACTIVE")
    .map((c) => {
      const sched = (c.schedule ?? [])
        .map((s, idx) => ({ idx, dueDate: new Date(s.dueDate.slice(0, 10) + "T00:00:00.000Z"), amount: s.amount, paidAmount: s.paidAmount }))
        .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime() || a.idx - b.idx);
      const label = prefix + c.number + " · " + c.productName;
      if (sched.length > 0) {
        const i = overdueInfo(sched, today);
        const dueToday = !!i.nextDue && i.nextDue.dueDate.getTime() === today.getTime();
        const nearest = i.overdueAmount + (dueToday || i.overdueAmount === 0 ? i.nextDue?.amount ?? 0 : 0);
        const upcoming = sched.filter((s) => s.paidAmount < s.amount).slice(0, 4).map((s) => ({ date: s.dueDate.toISOString().slice(0, 10), left: s.amount - s.paidAmount }));
        const sort = i.overdueAmount > 0 ? 3e15 + i.overdueAmount * Math.max(1, i.overdueDays) : dueToday ? 2e15 : 1e15 - (i.nextDue?.dueDate.getTime() ?? 9e14) / 1000;
        return { id: c.id, label, client: c.clientName, phone: c.clientPhone, search: (label + " " + c.clientName + " " + c.clientPhone).toLowerCase(), overdue: i.overdueAmount, overdueDays: i.overdueDays, dueToday, nearest, remaining: i.remaining, upcoming, sort };
      }
      // старый снимок без графика — используем агрегаты договора
      const dueToday = !!c.nextDueDate && c.nextDueDate.slice(0, 10) === todayIso.slice(0, 10) && !c.isOverdue;
      const nearest = c.overdueAmount > 0 ? c.overdueAmount : c.nextDueAmount || 0;
      const sort = c.overdueAmount > 0 ? 3e15 + c.overdueAmount * Math.max(1, c.daysOverdue) : dueToday ? 2e15 : 1e15 - (c.nextDueDate ? new Date(c.nextDueDate.slice(0, 10) + "T00:00:00.000Z").getTime() : 9e14) / 1000;
      const upcoming = c.nextDueDate && c.nextDueAmount > 0 ? [{ date: c.nextDueDate.slice(0, 10), left: c.nextDueAmount }] : [];
      return { id: c.id, label, client: c.clientName, phone: c.clientPhone, search: (label + " " + c.clientName + " " + c.clientPhone).toLowerCase(), overdue: c.overdueAmount, overdueDays: c.daysOverdue, dueToday, nearest, remaining: c.remainingAmount, upcoming, sort };
    });
  opts.sort((a, b) => b.sort - a.sort || b.label.localeCompare(a.label, "ru", { numeric: true }));
  return opts;
}

// ===== Единые формы «Новый клиент» / «Новый договор» в офлайне =====

export type OfflineFormTariff = TariffOpt & { active: boolean };

/** Тарифы из снимка -> опции ContractForm (в снимке только активные тарифы). */
export function buildContractTariffsFromSnapshot(snapshot: OfflineSnapshot): OfflineFormTariff[] {
  return (snapshot.tariffs ?? []).map((t) => ({
    id: t.id,
    name: t.name,
    minMonths: t.minMonths,
    maxMonths: t.maxMonths,
    minDownBp: t.minDownBp,
    isDefault: t.isDefault,
    active: true,
    markupBp: t.markupBp,
    period: t.period,
    base: t.base,
    allowOverride: t.allowOverride,
  }));
}

export function buildContractClientsFromSnapshot(snapshot: OfflineSnapshot): { id: string; name: string; phone: string }[] {
  return snapshot.clients
    .map((c) => ({ id: c.id, name: c.fullName, phone: c.phone }))
    .sort((a, b) => a.name.localeCompare(b.name, "ru"));
}

/** Менеджеры для выбора: как онлайн — только владелец видит список. */
export function buildManagerOptionsFromSnapshot(snapshot: OfflineSnapshot): { id: string; name: string }[] {
  if (!(snapshot.permissions?.isOwner ?? false)) return [];
  return (snapshot.staff ?? [])
    .filter((s) => s.active && (s.role === "OWNER" || s.role === "MANAGER"))
    .map((s) => ({ id: s.id, name: s.name }));
}

const fdStr = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === "string" ? v.trim() : "";
};
const fdMoney = (fd: FormData, k: string) => {
  const v = fdStr(fd, k);
  if (!v) return 0;
  try { return parseRub(v); } catch { return 0; }
};

/** Данные общей ClientForm -> вход createOfflineClientCreateOp. */
export function offlineClientInputFromForm(fd: FormData) {
  const opt = (k: string) => fdStr(fd, k) || undefined;
  const income = fdMoney(fd, "monthlyIncome");
  return {
    fullName: fdStr(fd, "fullName"),
    phone: fdStr(fd, "phone"),
    phone2: opt("phone2"),
    email: opt("email"),
    telegramChatId: opt("telegramChatId"),
    telegramUsername: opt("telegramUsername"),
    whatsappPhone: opt("whatsappPhone"),
    passport: opt("passport"),
    passportIssued: opt("passportIssued"),
    passportIssuedAt: opt("passportIssuedAt"),
    birthDate: opt("birthDate"),
    workplace: opt("workplace"),
    monthlyIncome: income > 0 ? income : undefined,
    address: opt("address"),
    guarantor: opt("guarantor"),
    note: opt("notes"),
    managerId: opt("managerId"),
  };
}

/** Данные общей ContractForm -> вход createOfflineContractCreateOp. */
export function offlineContractInputFromForm(fd: FormData, snapshot: OfflineSnapshot) {
  const finance = snapshot.permissions?.canSeeFinance ?? false;
  const isOwner = snapshot.permissions?.isOwner ?? false;
  const opt = (k: string) => fdStr(fd, k) || undefined;
  const pct = fdStr(fd, "markupPercent").replace(",", ".");
  const markupBp = Math.max(0, Math.round((parseFloat(pct) || 0) * 100));
  const manual = fdStr(fd, "markupManual");
  const roundRaw = parseInt(fdStr(fd, "roundTo"), 10);
  const investor = fdStr(fd, "investorId");
  const purchasePrice = finance ? fdMoney(fd, "purchasePrice") : 0;
  const purchaseFromCash = finance && fd.get("purchaseFromCash") != null && purchasePrice > 0;
  const downPayment = fdMoney(fd, "downPayment");
  const cashboxId = downPayment > 0 ? opt("cashboxId") : undefined;
  return {
    clientId: fdStr(fd, "clientId"),
    productName: fdStr(fd, "productName"),
    productDetails: opt("productDetails"),
    price: fdMoney(fd, "price"),
    purchasePrice,
    downPayment,
    markupBp,
    months: parseInt(fdStr(fd, "termMonths"), 10) || 0,
    markupBase: (fdStr(fd, "base") === "PRICE" ? "PRICE" : "REMAINDER") as "PRICE" | "REMAINDER",
    markupPeriod: "TERM" as const,
    tariffId: opt("tariffId"),
    startDate: fdStr(fd, "startDate"),
    firstDueDate: opt("firstDueDate"),
    cashboxId,
    managerId: opt("managerId"),
    investorId: isOwner && investor && investor !== "pool" && investor !== "own" ? investor : undefined,
    supplierId: finance ? opt("supplierId") : undefined,
    purchaseFromCash,
    purchaseCashboxId: purchaseFromCash ? (opt("purchaseCashboxId") ?? cashboxId) : undefined,
    migratedPaid: fdMoney(fd, "migratedPaid"),
    note: opt("notes"),
    markupOverride: manual ? fdMoney(fd, "markupManual") : null,
    roundTo: Number.isInteger(roundRaw) && roundRaw >= 1 ? roundRaw : undefined,
    scheduleMode: (fdStr(fd, "mode") === "EQUAL" ? "EQUAL" : "LAST") as "LAST" | "EQUAL",
    intervalDays: (() => {
      const iv = parseInt(fdStr(fd, "intervalDays"), 10);
      return Number.isInteger(iv) && iv >= 1 && iv <= 365 ? iv : undefined;
    })(),
    items: (() => {
      try {
        const arr = JSON.parse(fdStr(fd, "items") || "[]");
        return Array.isArray(arr) && arr.length > 0 ? arr : undefined;
      } catch {
        return undefined;
      }
    })(),
    guarantors: (() => {
      const name = opt("g1_name");
      const phone = opt("g1_phone");
      if (!name || !phone) return undefined;
      return [{ fullName: name, phone, relation: opt("g1_relation") ?? null }];
    })(),
  };
}
