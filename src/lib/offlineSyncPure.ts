// Чистая логика офлайн-очереди и синхронизации (без браузерных и серверных зависимостей).
import { calcContract, generateSchedule, type MarkupBaseT } from "./money";

export interface OfflineOrgMeta {
  id: string;
  name: string;
  contractPrefix: string;
  defaultMarkupBp: number;
  roundTo: number;
  city: string | null;
  phone: string | null;
  legalName: string | null;
}

export interface OfflinePermissions {
  canTakePayments: boolean;
  canManageContracts: boolean;
  canSeeFinance: boolean;
  isOwner: boolean;
  blacklistEnabled: boolean;
  whatsappConfigured: boolean;
  telegramBackupEnabled: boolean;
}

export interface OfflineClient {
  id: string;
  fullName: string;
  phone: string;
  note?: string | null;
  address?: string | null;
  createdAt?: string;
}

export interface OfflineScheduleItem {
  dueDate: string;
  amount: number;
  paidAmount: number;
}

export interface OfflineContract {
  id: string;
  number: number;
  clientId: string;
  clientName: string;
  clientPhone: string;
  productName: string;
  status: string;
  /** Итоговая сумма договора (с учётом скидки при досрочном погашении), копейки */
  totalAmount: number;
  /** Уже оплачено, копейки */
  paidAmount: number;
  /** Остаток к оплате, копейки */
  remainingAmount: number;
  /** Типовой платёж по графику, копейки */
  monthlyPayment: number;
  /** Ближайшая дата платежа YYYY-MM-DD или null */
  nextDueDate: string | null;
  /** Сумма ближайшего/просроченного платежа, копейки */
  nextDueAmount: number;
  isOverdue: boolean;
  overdueAmount: number;
  daysOverdue: number;
  startDate?: string;
  months?: number;
  downPayment?: number;
  price?: number;
  purchasePrice?: number;
  markupBp?: number;
  markup?: number;
  markupBase?: MarkupBaseT;
  note?: string | null;
  schedule?: OfflineScheduleItem[];
}

export interface OfflineCashbox {
  id: string;
  name: string;
  /** Текущий остаток кассы, копейки */
  balance: number;
}

export interface OfflineCashboxTx {
  id: string;
  cashboxId: string;
  type: string;
  /** Со знаком: приход > 0, расход < 0, копейки */
  amount: number;
  note: string | null;
  date: string;
}

export interface OfflineBlacklistEntry {
  id: string;
  fullName: string | null;
  phone: string | null;
  reason: string;
  createdAt: string;
}

export interface OfflineRecentPayment {
  id: string;
  contractId: string;
  contractNumber: number;
  clientName: string;
  amount: number;
  date: string;
  cashboxName: string | null;
  kind: string;
}

export interface OfflineSnapshot {
  orgId: string;
  orgName: string;
  canTakePayments: boolean;
  syncedAt: string;
  org?: OfflineOrgMeta;
  permissions?: OfflinePermissions;
  clients: OfflineClient[];
  contracts: OfflineContract[];
  cashboxes: OfflineCashbox[];
  cashboxTransactions?: OfflineCashboxTx[];
  blacklist?: OfflineBlacklistEntry[];
  recentPayments?: OfflineRecentPayment[];
}

export interface OfflinePaymentPayload {
  contractId: string;
  cashboxId: string;
  /** Сумма оплаты в целых копейках */
  amount: number;
  /** Дата оплаты в формате YYYY-MM-DD */
  paidAt: string;
  comment?: string;
}

export interface OfflineClientCreatePayload {
  localId: string;
  fullName: string;
  phone: string;
  note?: string;
  address?: string;
}

export interface OfflineClientUpdatePayload {
  clientId: string;
  fullName?: string;
  phone?: string;
  note?: string;
  address?: string;
}

export interface OfflineContractCreatePayload {
  localId: string;
  clientId: string;
  productName: string;
  price: number;
  purchasePrice?: number;
  downPayment: number;
  markupBp: number;
  months: number;
  markupBase: MarkupBaseT;
  startDate: string;
  firstDueDate?: string;
  cashboxId?: string;
  note?: string;
}

export interface OfflineCashboxTxPayload {
  cashboxId: string;
  direction: "IN" | "OUT";
  /** Положительная сумма в целых копейках */
  amount: number;
  date: string;
  note?: string;
}

export interface OfflineBlacklistAddPayload {
  fullName?: string;
  phone: string;
  reason: string;
}

export interface OfflineWhatsappReminderPayload {
  contractId?: string;
  clientPhone: string;
  clientName?: string;
  text: string;
}

export interface OfflineTelegramBackupPayload {
  requestedAt: string;
}

export interface OfflineQueueMeta {
  contractNumber?: number;
  clientName?: string;
  cashboxName?: string;
  label?: string;
}

interface OfflineQueueBase {
  opId: string;
  createdAt: string;
  status: "pending" | "error";
  error?: string;
  meta?: OfflineQueueMeta;
}

export type OfflineQueueItem =
  | (OfflineQueueBase & { type: "payment"; payload: OfflinePaymentPayload })
  | (OfflineQueueBase & { type: "client_create"; payload: OfflineClientCreatePayload })
  | (OfflineQueueBase & { type: "client_update"; payload: OfflineClientUpdatePayload })
  | (OfflineQueueBase & { type: "contract_create"; payload: OfflineContractCreatePayload })
  | (OfflineQueueBase & { type: "cashbox_tx"; payload: OfflineCashboxTxPayload })
  | (OfflineQueueBase & { type: "blacklist_add"; payload: OfflineBlacklistAddPayload })
  | (OfflineQueueBase & { type: "whatsapp_reminder"; payload: OfflineWhatsappReminderPayload })
  | (OfflineQueueBase & { type: "telegram_backup"; payload: OfflineTelegramBackupPayload });

export type OfflineOpType = OfflineQueueItem["type"];

export interface OfflineSyncResultItem {
  opId: string;
  status: "applied" | "duplicate" | "error";
  paymentId?: string;
  entityId?: string;
  localId?: string;
  error?: string;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function generateOpId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "op-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
}

export function generateLocalEntityId(prefix: "local-client" | "local-contract"): string {
  return `${prefix}-${generateOpId()}`;
}

export function resolveLocalId(id: string, idMap: ReadonlyMap<string, string>): string {
  return idMap.get(id) ?? id;
}

export function validateOfflinePaymentPayload(payload: OfflinePaymentPayload): void {
  if (!payload.contractId || !payload.contractId.trim()) {
    throw new Error("Выберите договор");
  }
  if (!payload.cashboxId || !payload.cashboxId.trim()) {
    throw new Error("Выберите кассу");
  }
  if (!Number.isInteger(payload.amount) || payload.amount <= 0) {
    throw new Error("Сумма оплаты должна быть больше нуля");
  }
  if (!ISO_DATE_RE.test(payload.paidAt)) {
    throw new Error("Некорректная дата оплаты");
  }
  if (payload.comment && payload.comment.length > 500) {
    throw new Error("Комментарий слишком длинный (максимум 500 символов)");
  }
}

export function createOfflinePaymentOp(input: {
  opId?: string;
  contractId: string;
  cashboxId: string;
  amount: number;
  paidAt: string;
  comment?: string;
  createdAt?: string;
  contractNumber?: number;
  clientName?: string;
  cashboxName?: string;
}): Extract<OfflineQueueItem, { type: "payment" }> {
  const comment = input.comment?.trim() || undefined;
  const payload: OfflinePaymentPayload = {
    contractId: input.contractId.trim(),
    cashboxId: input.cashboxId.trim(),
    amount: input.amount,
    paidAt: input.paidAt.trim(),
    ...(comment ? { comment } : {}),
  };
  validateOfflinePaymentPayload(payload);

  const opId = (input.opId?.trim() || generateOpId()).slice(0, 128);
  if (!opId) throw new Error("Не удалось сформировать идентификатор операции");

  return {
    opId,
    type: "payment",
    createdAt: input.createdAt || new Date().toISOString(),
    status: "pending",
    payload,
    meta: {
      ...(input.contractNumber != null ? { contractNumber: input.contractNumber } : {}),
      ...(input.clientName ? { clientName: input.clientName } : {}),
      ...(input.cashboxName ? { cashboxName: input.cashboxName } : {}),
    },
  };
}

export function createOfflineClientCreateOp(input: {
  opId?: string;
  localId?: string;
  fullName: string;
  phone: string;
  note?: string;
  address?: string;
  createdAt?: string;
}): Extract<OfflineQueueItem, { type: "client_create" }> {
  const fullName = input.fullName.trim();
  const phone = input.phone.trim();
  if (fullName.length < 2) throw new Error("Укажите ФИО клиента");
  if (phone.replace(/\D/g, "").length < 7) throw new Error("Укажите корректный телефон");
  const note = input.note?.trim() || undefined;
  const address = input.address?.trim() || undefined;
  const localId = (input.localId?.trim() || generateLocalEntityId("local-client")).slice(0, 128);
  const opId = (input.opId?.trim() || generateOpId()).slice(0, 128);

  return {
    opId,
    type: "client_create",
    createdAt: input.createdAt || new Date().toISOString(),
    status: "pending",
    payload: {
      localId,
      fullName,
      phone,
      ...(note ? { note } : {}),
      ...(address ? { address } : {}),
    },
    meta: { clientName: fullName, label: `Новый клиент: ${fullName}` },
  };
}

export function createOfflineClientUpdateOp(input: {
  opId?: string;
  clientId: string;
  fullName?: string;
  phone?: string;
  note?: string;
  address?: string;
  createdAt?: string;
}): Extract<OfflineQueueItem, { type: "client_update" }> {
  const clientId = input.clientId.trim();
  if (!clientId) throw new Error("Не указан клиент");
  const fullName = input.fullName !== undefined ? input.fullName.trim() : undefined;
  const phone = input.phone !== undefined ? input.phone.trim() : undefined;
  if (fullName !== undefined && fullName.length < 2) throw new Error("Укажите ФИО клиента");
  if (phone !== undefined && phone.replace(/\D/g, "").length < 7) throw new Error("Укажите корректный телефон");
  const note = input.note !== undefined ? input.note.trim() : undefined;
  const address = input.address !== undefined ? input.address.trim() : undefined;
  const opId = (input.opId?.trim() || generateOpId()).slice(0, 128);

  return {
    opId,
    type: "client_update",
    createdAt: input.createdAt || new Date().toISOString(),
    status: "pending",
    payload: {
      clientId,
      ...(fullName !== undefined ? { fullName } : {}),
      ...(phone !== undefined ? { phone } : {}),
      ...(note !== undefined ? { note } : {}),
      ...(address !== undefined ? { address } : {}),
    },
    meta: { clientName: fullName, label: `Изменение клиента: ${fullName || clientId}` },
  };
}

export function addOneMonthIso(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return isoDate;
  const dt = new Date(Date.UTC(y, m - 1, d));
  const targetMonth = dt.getUTCMonth() + 1;
  dt.setUTCMonth(targetMonth);
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

export function createOfflineContractCreateOp(input: {
  opId?: string;
  localId?: string;
  clientId: string;
  clientName?: string;
  productName: string;
  price: number;
  purchasePrice?: number;
  downPayment: number;
  markupBp: number;
  months: number;
  markupBase?: MarkupBaseT;
  startDate: string;
  firstDueDate?: string;
  cashboxId?: string;
  cashboxName?: string;
  note?: string;
  createdAt?: string;
}): Extract<OfflineQueueItem, { type: "contract_create" }> {
  const clientId = input.clientId.trim();
  const productName = input.productName.trim();
  if (!clientId) throw new Error("Выберите клиента");
  if (!productName) throw new Error("Укажите название товара");
  if (!Number.isInteger(input.price) || input.price <= 0) throw new Error("Цена товара должна быть больше нуля");
  if (!Number.isInteger(input.downPayment) || input.downPayment < 0) throw new Error("Первый взнос не может быть отрицательным");
  if (input.downPayment > input.price) throw new Error("Первый взнос больше цены товара");
  if (!Number.isInteger(input.months) || input.months < 1 || input.months > 120) throw new Error("Срок — от 1 до 120 месяцев");
  if (!Number.isInteger(input.markupBp) || input.markupBp < 0) throw new Error("Наценка не может быть отрицательной");
  if (!ISO_DATE_RE.test(input.startDate)) throw new Error("Некорректная дата договора");
  const firstDueDate = input.firstDueDate?.trim() || addOneMonthIso(input.startDate);
  if (!ISO_DATE_RE.test(firstDueDate)) throw new Error("Некорректная дата первого платежа");
  if (input.downPayment > 0 && !input.cashboxId?.trim()) {
    throw new Error("Выберите кассу для первого взноса");
  }

  // Проверяем расчёт мурабахи сразу при постановке в очередь
  calcContract({
    price: input.price,
    downPayment: input.downPayment,
    termMonths: input.months,
    markupBp: input.markupBp,
    base: input.markupBase ?? "REMAINDER",
  });

  const localId = (input.localId?.trim() || generateLocalEntityId("local-contract")).slice(0, 128);
  const opId = (input.opId?.trim() || generateOpId()).slice(0, 128);
  const note = input.note?.trim() || undefined;
  const cashboxId = input.cashboxId?.trim() || undefined;

  return {
    opId,
    type: "contract_create",
    createdAt: input.createdAt || new Date().toISOString(),
    status: "pending",
    payload: {
      localId,
      clientId,
      productName,
      price: input.price,
      ...(input.purchasePrice != null && input.purchasePrice > 0 ? { purchasePrice: input.purchasePrice } : {}),
      downPayment: input.downPayment,
      markupBp: input.markupBp,
      months: input.months,
      markupBase: input.markupBase ?? "REMAINDER",
      startDate: input.startDate,
      firstDueDate,
      ...(cashboxId ? { cashboxId } : {}),
      ...(note ? { note } : {}),
    },
    meta: {
      ...(input.clientName ? { clientName: input.clientName } : {}),
      ...(input.cashboxName ? { cashboxName: input.cashboxName } : {}),
      label: `Новый договор: ${productName}`,
    },
  };
}

export function createOfflineCashboxTxOp(input: {
  opId?: string;
  cashboxId: string;
  cashboxName?: string;
  direction: "IN" | "OUT";
  amount: number;
  date: string;
  note?: string;
  createdAt?: string;
}): Extract<OfflineQueueItem, { type: "cashbox_tx" }> {
  if (!input.cashboxId.trim()) throw new Error("Выберите кассу");
  if (input.direction !== "IN" && input.direction !== "OUT") throw new Error("Некорректный тип операции");
  if (!Number.isInteger(input.amount) || input.amount <= 0) throw new Error("Сумма должна быть больше нуля");
  if (!ISO_DATE_RE.test(input.date)) throw new Error("Некорректная дата операции");
  const note = input.note?.trim() || undefined;
  const opId = (input.opId?.trim() || generateOpId()).slice(0, 128);

  return {
    opId,
    type: "cashbox_tx",
    createdAt: input.createdAt || new Date().toISOString(),
    status: "pending",
    payload: {
      cashboxId: input.cashboxId.trim(),
      direction: input.direction,
      amount: input.amount,
      date: input.date,
      ...(note ? { note } : {}),
    },
    meta: {
      ...(input.cashboxName ? { cashboxName: input.cashboxName } : {}),
      label: input.direction === "IN" ? "Приход в кассу" : "Расход из кассы",
    },
  };
}

export function createOfflineBlacklistAddOp(input: {
  opId?: string;
  fullName?: string;
  phone: string;
  reason: string;
  createdAt?: string;
}): Extract<OfflineQueueItem, { type: "blacklist_add" }> {
  const phone = input.phone.trim();
  const reason = input.reason.trim();
  if (phone.replace(/\D/g, "").length < 7) throw new Error("Укажите корректный телефон");
  if (reason.length < 2) throw new Error("Укажите причину добавления в ЧС");
  const fullName = input.fullName?.trim() || undefined;
  const opId = (input.opId?.trim() || generateOpId()).slice(0, 128);

  return {
    opId,
    type: "blacklist_add",
    createdAt: input.createdAt || new Date().toISOString(),
    status: "pending",
    payload: {
      ...(fullName ? { fullName } : {}),
      phone,
      reason,
    },
    meta: {
      ...(fullName ? { clientName: fullName } : {}),
      label: `В ЧС: ${fullName || phone}`,
    },
  };
}

export function createOfflineWhatsappReminderOp(input: {
  opId?: string;
  contractId?: string;
  contractNumber?: number;
  clientPhone: string;
  clientName?: string;
  text: string;
  createdAt?: string;
}): Extract<OfflineQueueItem, { type: "whatsapp_reminder" }> {
  const clientPhone = input.clientPhone.trim();
  const text = input.text.trim();
  if (clientPhone.replace(/\D/g, "").length < 7) throw new Error("Укажите корректный номер телефона");
  if (!text) throw new Error("Введите текст напоминания");
  const opId = (input.opId?.trim() || generateOpId()).slice(0, 128);

  return {
    opId,
    type: "whatsapp_reminder",
    createdAt: input.createdAt || new Date().toISOString(),
    status: "pending",
    payload: {
      ...(input.contractId?.trim() ? { contractId: input.contractId.trim() } : {}),
      clientPhone,
      ...(input.clientName?.trim() ? { clientName: input.clientName.trim() } : {}),
      text: text.slice(0, 2000),
    },
    meta: {
      ...(input.contractNumber != null ? { contractNumber: input.contractNumber } : {}),
      ...(input.clientName ? { clientName: input.clientName } : {}),
      label: `WhatsApp: ${input.clientName || clientPhone}`,
    },
  };
}

export function createOfflineTelegramBackupOp(input: {
  opId?: string;
  createdAt?: string;
} = {}): Extract<OfflineQueueItem, { type: "telegram_backup" }> {
  const now = input.createdAt || new Date().toISOString();
  const opId = (input.opId?.trim() || generateOpId()).slice(0, 128);
  return {
    opId,
    type: "telegram_backup",
    createdAt: now,
    status: "pending",
    payload: { requestedAt: now },
    meta: { label: "Бэкап базы в Telegram" },
  };
}

/** Удаляет дубликаты по opId (сохраняя первую запись). */
export function dedupeQueueByOpId(queue: OfflineQueueItem[]): OfflineQueueItem[] {
  const seen = new Set<string>();
  const out: OfflineQueueItem[] = [];
  for (const item of queue) {
    if (!item.opId || seen.has(item.opId)) continue;
    seen.add(item.opId);
    out.push(item);
  }
  return out;
}

/**
 * Оптимистично пересчитывает остатки и просрочку договоров с учётом локальной очереди
 * (не мутирует исходный массив).
 */
export function applyPendingPaymentsToContracts(
  contracts: OfflineContract[],
  queue: OfflineQueueItem[],
): OfflineContract[] {
  const pendingByContract = new Map<string, number>();
  for (const op of queue) {
    if (op.type !== "payment" || op.status !== "pending") continue;
    pendingByContract.set(
      op.payload.contractId,
      (pendingByContract.get(op.payload.contractId) ?? 0) + op.payload.amount,
    );
  }
  if (pendingByContract.size === 0) return contracts;

  return contracts.map((c) => {
    const delta = pendingByContract.get(c.id);
    if (!delta) return c;
    const applied = Math.min(delta, c.remainingAmount);
    const remainingAmount = Math.max(0, c.remainingAmount - delta);
    const paidAmount = c.paidAmount + applied;
    const overdueAmount = Math.max(0, c.overdueAmount - delta);
    const isOverdue = overdueAmount > 0;
    const daysOverdue = isOverdue ? c.daysOverdue : 0;
    const nextDueAmount = remainingAmount === 0 ? 0 : Math.min(c.nextDueAmount, remainingAmount);
    return {
      ...c,
      paidAmount,
      remainingAmount,
      overdueAmount,
      isOverdue,
      daysOverdue,
      nextDueAmount,
    };
  });
}

/** Оптимистично обновляет остатки касс с учётом локальных оплат и операций в очереди. */
export function applyPendingPaymentsToCashboxes(
  cashboxes: OfflineCashbox[],
  queue: OfflineQueueItem[],
): OfflineCashbox[] {
  const pendingByBox = new Map<string, number>();
  for (const op of queue) {
    if (op.status !== "pending") continue;
    if (op.type === "payment") {
      pendingByBox.set(
        op.payload.cashboxId,
        (pendingByBox.get(op.payload.cashboxId) ?? 0) + op.payload.amount,
      );
    } else if (op.type === "cashbox_tx") {
      const signed = op.payload.direction === "IN" ? op.payload.amount : -op.payload.amount;
      pendingByBox.set(
        op.payload.cashboxId,
        (pendingByBox.get(op.payload.cashboxId) ?? 0) + signed,
      );
    } else if (op.type === "contract_create" && op.payload.downPayment > 0 && op.payload.cashboxId) {
      pendingByBox.set(
        op.payload.cashboxId,
        (pendingByBox.get(op.payload.cashboxId) ?? 0) + op.payload.downPayment,
      );
    }
  }
  if (pendingByBox.size === 0) return cashboxes;

  return cashboxes.map((b) => {
    const delta = pendingByBox.get(b.id);
    return delta ? { ...b, balance: b.balance + delta } : b;
  });
}

/**
 * Применяет всю локальную очередь pending-операций к снимку в FIFO-порядке
 * без мутации исходного снимка.
 */
export function applyOfflineQueueToSnapshot(
  snapshot: OfflineSnapshot,
  queue: OfflineQueueItem[],
): OfflineSnapshot {
  const pending = [...queue]
    .filter((i) => i.status === "pending")
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  if (pending.length === 0) return snapshot;

  let clients = snapshot.clients.map((c) => ({ ...c }));
  let contracts = snapshot.contracts.map((c) => ({
    ...c,
    ...(c.schedule ? { schedule: c.schedule.map((s) => ({ ...s })) } : {}),
  }));
  const cashboxes = snapshot.cashboxes.map((b) => ({ ...b }));
  const cashboxTransactions = (snapshot.cashboxTransactions ?? []).map((t) => ({ ...t }));
  const blacklist = (snapshot.blacklist ?? []).map((b) => ({ ...b }));
  const recentPayments = (snapshot.recentPayments ?? []).map((p) => ({ ...p }));

  const roundTo = snapshot.org?.roundTo ?? 100;
  let maxNumber = contracts.reduce((m, c) => Math.max(m, c.number), 0);

  for (const op of pending) {
    if (op.type === "client_create") {
      if (!clients.some((c) => c.id === op.payload.localId)) {
        clients = [
          {
            id: op.payload.localId,
            fullName: op.payload.fullName,
            phone: op.payload.phone,
            note: op.payload.note ?? null,
            address: op.payload.address ?? null,
            createdAt: op.createdAt,
          },
          ...clients,
        ];
      }
    } else if (op.type === "client_update") {
      clients = clients.map((c) => {
        if (c.id !== op.payload.clientId) return c;
        return {
          ...c,
          ...(op.payload.fullName !== undefined ? { fullName: op.payload.fullName } : {}),
          ...(op.payload.phone !== undefined ? { phone: op.payload.phone } : {}),
          ...(op.payload.note !== undefined ? { note: op.payload.note || null } : {}),
          ...(op.payload.address !== undefined ? { address: op.payload.address || null } : {}),
        };
      });
      contracts = contracts.map((c) => {
        if (c.clientId !== op.payload.clientId) return c;
        return {
          ...c,
          ...(op.payload.fullName !== undefined ? { clientName: op.payload.fullName } : {}),
          ...(op.payload.phone !== undefined ? { clientPhone: op.payload.phone } : {}),
        };
      });
    } else if (op.type === "contract_create") {
      if (!contracts.some((c) => c.id === op.payload.localId)) {
        const client = clients.find((c) => c.id === op.payload.clientId);
        const calc = calcContract({
          price: op.payload.price,
          downPayment: op.payload.downPayment,
          termMonths: op.payload.months,
          markupBp: op.payload.markupBp,
          base: op.payload.markupBase,
          roundTo,
        });
        const firstDueStr = op.payload.firstDueDate || addOneMonthIso(op.payload.startDate);
        const [fy, fm, fd] = firstDueStr.split("-").map(Number);
        const firstDueDateObj = new Date(Date.UTC(fy, (fm || 1) - 1, fd || 1));
        const rawSchedule = generateSchedule(calc.financed, op.payload.months, firstDueDateObj, roundTo);
        const schedule: OfflineScheduleItem[] = rawSchedule.map((item) => {
          const d = item.dueDate;
          const iso = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
          return { dueDate: iso, amount: item.amount, paidAmount: 0 };
        });

        maxNumber += 1;
        const newContract: OfflineContract = {
          id: op.payload.localId,
          number: maxNumber,
          clientId: op.payload.clientId,
          clientName: client?.fullName ?? op.meta?.clientName ?? "Клиент",
          clientPhone: client?.phone ?? "",
          productName: op.payload.productName,
          status: "ACTIVE",
          totalAmount: calc.total,
          paidAmount: op.payload.downPayment,
          remainingAmount: calc.financed,
          monthlyPayment: calc.monthly,
          nextDueDate: schedule[0]?.dueDate ?? null,
          nextDueAmount: schedule[0]?.amount ?? 0,
          isOverdue: false,
          overdueAmount: 0,
          daysOverdue: 0,
          startDate: op.payload.startDate,
          months: op.payload.months,
          downPayment: op.payload.downPayment,
          price: op.payload.price,
          purchasePrice: op.payload.purchasePrice ?? 0,
          markupBp: op.payload.markupBp,
          markup: calc.markup,
          markupBase: op.payload.markupBase,
          note: op.payload.note ?? null,
          schedule,
        };
        contracts = [newContract, ...contracts];

        if (op.payload.downPayment > 0 && op.payload.cashboxId) {
          const box = cashboxes.find((b) => b.id === op.payload.cashboxId);
          if (box) box.balance += op.payload.downPayment;
        }
      }
    } else if (op.type === "payment") {
      const idx = contracts.findIndex((c) => c.id === op.payload.contractId);
      if (idx >= 0) {
        const c = contracts[idx];
        const delta = op.payload.amount;
        const applied = Math.min(delta, c.remainingAmount);
        const remainingAmount = Math.max(0, c.remainingAmount - delta);
        const paidAmount = c.paidAmount + applied;
        const overdueAmount = Math.max(0, c.overdueAmount - delta);
        const isOverdue = overdueAmount > 0;
        const daysOverdue = isOverdue ? c.daysOverdue : 0;
        const nextDueAmount = remainingAmount === 0 ? 0 : Math.min(c.nextDueAmount, remainingAmount);
        contracts[idx] = {
          ...c,
          paidAmount,
          remainingAmount,
          overdueAmount,
          isOverdue,
          daysOverdue,
          nextDueAmount,
        };
        const box = cashboxes.find((b) => b.id === op.payload.cashboxId);
        if (box) box.balance += delta;
        recentPayments.unshift({
          id: `local-pay-${op.opId}`,
          contractId: c.id,
          contractNumber: c.number,
          clientName: c.clientName,
          amount: delta,
          date: op.payload.paidAt,
          cashboxName: box?.name ?? op.meta?.cashboxName ?? null,
          kind: "REGULAR",
        });
      }
    } else if (op.type === "cashbox_tx") {
      const signed = op.payload.direction === "IN" ? op.payload.amount : -op.payload.amount;
      const box = cashboxes.find((b) => b.id === op.payload.cashboxId);
      if (box) box.balance += signed;
      cashboxTransactions.unshift({
        id: `local-tx-${op.opId}`,
        cashboxId: op.payload.cashboxId,
        type: op.payload.direction === "IN" ? "DEPOSIT" : "EXPENSE",
        amount: signed,
        note: op.payload.note ?? null,
        date: op.payload.date,
      });
    } else if (op.type === "blacklist_add") {
      blacklist.unshift({
        id: `local-bl-${op.opId}`,
        fullName: op.payload.fullName ?? null,
        phone: op.payload.phone,
        reason: op.payload.reason,
        createdAt: op.createdAt,
      });
    }
  }

  return {
    ...snapshot,
    clients,
    contracts,
    cashboxes,
    cashboxTransactions: cashboxTransactions.slice(0, 60),
    blacklist,
    recentPayments: recentPayments.slice(0, 60),
  };
}

export interface ReconcileSummary {
  remainingQueue: OfflineQueueItem[];
  removedOpIds: string[];
  appliedCount: number;
  duplicateCount: number;
  errorCount: number;
}

/**
 * Применяет результаты ответа POST /api/offline/sync к локальной очереди:
 * - applied и duplicate удаляются из очереди (идемпотентность),
 * - error остаётся в очереди со статусом "error" и текстом ошибки,
 * - операции, которых не было в ответе, остаются без изменений.
 */
export function reconcileSyncResults(
  queue: OfflineQueueItem[],
  results: OfflineSyncResultItem[],
): ReconcileSummary {
  const byOp = new Map<string, OfflineSyncResultItem>();
  for (const r of results) byOp.set(r.opId, r);

  const remainingQueue: OfflineQueueItem[] = [];
  const removedOpIds: string[] = [];
  let appliedCount = 0;
  let duplicateCount = 0;
  let errorCount = 0;

  for (const op of queue) {
    const res = byOp.get(op.opId);
    if (!res) {
      remainingQueue.push(op);
      continue;
    }
    if (res.status === "applied") {
      removedOpIds.push(op.opId);
      appliedCount++;
    } else if (res.status === "duplicate") {
      removedOpIds.push(op.opId);
      duplicateCount++;
    } else {
      errorCount++;
      remainingQueue.push({
        ...op,
        status: "error",
        error: res.error || "Ошибка синхронизации",
      });
    }
  }

  return { remainingQueue, removedOpIds, appliedCount, duplicateCount, errorCount };
}

export const FORBIDDEN_SNAPSHOT_KEYS = new Set([
  "password",
  "passwordHash",
  "passport",
  "passportNumber",
  "passportIssued",
  "token",
  "publicToken",
  "secret",
  "apiKey",
  "totpSecret",
  "backupTelegramBotToken",
  "reminderWhatsappToken",
  "reminderTelegramToken",
]);

/** Проверяет, что объект снимка не содержит запрещённых секретных/паспортных ключей. */
export function findForbiddenSnapshotKeys(value: unknown, path = ""): string[] {
  const found: string[] = [];
  if (!value || typeof value !== "object") return found;
  if (Array.isArray(value)) {
    value.forEach((item, idx) => {
      found.push(...findForbiddenSnapshotKeys(item, `${path}[${idx}]`));
    });
    return found;
  }
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    const cur = path ? `${path}.${k}` : k;
    if (FORBIDDEN_SNAPSHOT_KEYS.has(k)) {
      found.push(cur);
    } else if (v && typeof v === "object") {
      found.push(...findForbiddenSnapshotKeys(v, cur));
    }
  }
  return found;
}

export interface PwaDisplayEnv {
  matchMedia?: (query: string) => { matches: boolean };
  navigator?: { standalone?: boolean };
}

/**
 * Возвращает true ТОЛЬКО если приложение запущено как установленная PWA (standalone / fullscreen / iOS Home Screen).
 * В обычной вкладке браузера возвращает false.
 */
export function detectInstalledPwa(env: PwaDisplayEnv | null | undefined): boolean {
  if (!env) return false;
  const standalone = typeof env.matchMedia === "function" && Boolean(env.matchMedia("(display-mode: standalone)")?.matches);
  const fullscreen = typeof env.matchMedia === "function" && Boolean(env.matchMedia("(display-mode: fullscreen)")?.matches);
  const iosStandalone = env.navigator?.standalone === true;
  return standalone || fullscreen || iosStandalone;
}

export function isInstalledPwa(): boolean {
  if (typeof window === "undefined") return false;
  return detectInstalledPwa(window as unknown as PwaDisplayEnv);
}

export interface BackoffOptions {
  baseMs?: number;
  maxMs?: number;
  jitterRatio?: number;
  random?: () => number;
}

/**
 * Экспоненциальная задержка с джиттером для повторных попыток синхронизации на нестабильной мобильной сети.
 */
export function computeRetryBackoffMs(attempt: number, options: BackoffOptions = {}): number {
  const baseMs = Math.max(250, options.baseMs ?? 2000);
  const maxMs = Math.max(baseMs, options.maxMs ?? 60_000);
  const jitterRatio = Math.min(0.5, Math.max(0, options.jitterRatio ?? 0.25));
  const rnd = options.random ?? Math.random;

  const safeAttempt = Number.isFinite(attempt) ? Math.max(0, Math.floor(attempt)) : 0;
  const raw = Math.min(maxMs, baseMs * Math.pow(2, safeAttempt));
  const factor = 1 + (rnd() * 2 - 1) * jitterRatio;
  return Math.round(Math.min(maxMs, Math.max(baseMs * 0.5, raw * factor)));
}

/**
 * Извлекает уникальные пути /_next/static/... (JS/CSS чанки) из HTML-страницы /offline
 * для гарантированного прекэширования в Service Worker до ухода в авиарежим.
 */
export function extractNextStaticAssets(html: string): string[] {
  const matches = html.match(/\/_next\/static\/[^"'\s<>)]+/g) ?? [];
  return Array.from(new Set(matches));
}

export const OFFLINE_TAB_IDS = ["dashboard", "debtors", "contracts", "clients", "payment", "calculator", "more"] as const;
export type OfflineTabId = (typeof OFFLINE_TAB_IDS)[number];

/**
 * Безопасный fetch с таймаутом на AbortController: при пропадании/зависании мобильной сети
 * запрос гарантированно прерывается и не держит UI или очередь синхронизации.
 */
export async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = 8000,
): Promise<Response> {
  const controller = new AbortController();
  const externalSignal = init.signal;
  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason);
  };
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }
  const safeTimeout = Number.isFinite(timeoutMs) && timeoutMs > 0 ? Math.floor(timeoutMs) : 8000;
  const timer = setTimeout(() => {
    controller.abort(new Error("FETCH_TIMEOUT"));
  }, safeTimeout);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener("abort", onExternalAbort);
    }
  }
}

/**
 * Сопоставляет внутренний маршрут приложения с соответствующей вкладкой /offline.
 */
export function mapRouteToOfflineUrl(href: string): string {
  let pathname = href;
  try {
    const parsed = new URL(href, "https://goraschet.local");
    pathname = parsed.pathname;
  } catch {
    pathname = href.split("?")[0]?.split("#")[0] || "/";
  }
  const clean = pathname.replace(/\/+$/, "") || "/";
  if (clean === "/debtors" || clean.startsWith("/debtors/")) return "/offline?tab=debtors";
  if (clean === "/contracts" || clean.startsWith("/contracts/")) return "/offline?tab=contracts";
  if (clean === "/clients" || clean.startsWith("/clients/")) return "/offline?tab=clients";
  if (clean === "/payments" || clean.startsWith("/payments/")) return "/offline?tab=payment";
  if (clean === "/calculator" || clean.startsWith("/calculator/")) return "/offline?tab=calculator";
  if (
    clean === "/cashboxes" ||
    clean.startsWith("/cashboxes/") ||
    clean === "/blacklist" ||
    clean.startsWith("/blacklist/")
  ) {
    return "/offline?tab=more";
  }
  return "/offline";
}

/**
 * Извлекает и валидирует ?tab=... из query-строки страницы /offline.
 */
export function parseOfflineTabParam(search: string): OfflineTabId | null {
  try {
    const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
    const raw = params.get("tab");
    if (!raw) return null;
    return (OFFLINE_TAB_IDS as readonly string[]).includes(raw) ? (raw as OfflineTabId) : null;
  } catch {
    return null;
  }
}

/**
 * Определяет, вызвана ли ошибка потерей сети, таймаутом или невозможной загрузкой чанка в офлайне.
 */
export function isNetworkLikeError(error: unknown): boolean {
  if (!error) return false;
  const name = typeof error === "object" && error !== null && "name" in error ? String((error as { name?: unknown }).name ?? "") : "";
  const message =
    typeof error === "object" && error !== null && "message" in error
      ? String((error as { message?: unknown }).message ?? "")
      : String(error);
  const combined = `${name} ${message}`.toLowerCase();
  return (
    combined.includes("failed to fetch") ||
    combined.includes("networkerror") ||
    combined.includes("network error") ||
    combined.includes("load failed") ||
    combined.includes("chunkloaderror") ||
    combined.includes("loading chunk") ||
    combined.includes("aborterror") ||
    combined.includes("fetch_timeout") ||
    combined.includes("err_internet_disconnected") ||
    combined.includes("offline")
  );
}
