// Чистая логика офлайн-очереди и синхронизации (без браузерных и серверных зависимостей).

export interface OfflineClient {
  id: string;
  fullName: string;
  phone: string;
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
}

export interface OfflineCashbox {
  id: string;
  name: string;
  /** Текущий остаток кассы, копейки */
  balance: number;
}

export interface OfflineSnapshot {
  orgId: string;
  orgName: string;
  canTakePayments: boolean;
  syncedAt: string;
  clients: OfflineClient[];
  contracts: OfflineContract[];
  cashboxes: OfflineCashbox[];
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

export interface OfflineQueueItem {
  opId: string;
  type: "payment";
  createdAt: string;
  status: "pending" | "error";
  error?: string;
  payload: OfflinePaymentPayload;
  /** Подписи для удобного отображения в локальной очереди */
  meta?: {
    contractNumber?: number;
    clientName?: string;
    cashboxName?: string;
  };
}

export interface OfflineSyncResultItem {
  opId: string;
  status: "applied" | "duplicate" | "error";
  paymentId?: string;
  error?: string;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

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
}): OfflineQueueItem {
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

function generateOpId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "op-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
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

/** Оптимистично обновляет остатки касс с учётом локальных оплат в очереди. */
export function applyPendingPaymentsToCashboxes(
  cashboxes: OfflineCashbox[],
  queue: OfflineQueueItem[],
): OfflineCashbox[] {
  const pendingByBox = new Map<string, number>();
  for (const op of queue) {
    if (op.type !== "payment" || op.status !== "pending") continue;
    pendingByBox.set(
      op.payload.cashboxId,
      (pendingByBox.get(op.payload.cashboxId) ?? 0) + op.payload.amount,
    );
  }
  if (pendingByBox.size === 0) return cashboxes;

  return cashboxes.map((b) => {
    const delta = pendingByBox.get(b.id);
    return delta ? { ...b, balance: b.balance + delta } : b;
  });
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
