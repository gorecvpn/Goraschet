import type {
  OfflineContract,
  OfflineQueueItem,
  OfflineSnapshot,
  OfflineTabId,
} from "@/lib/offlineSyncPure";
import { formatRub } from "@/lib/money";

export interface OfflineContractPrefill {
  clientId?: string;
  price?: string;
  down?: string;
  months?: string;
  markup?: string;
  markupBase?: "REMAINDER" | "PRICE";
  markupPeriod?: "TERM" | "MONTH";
}

export interface OfflineViewCtx {
  snapshot: OfflineSnapshot;
  queue: OfflineQueueItem[];
  online: boolean;
  syncing: boolean;
  refreshing: boolean;
  navigateTab: (tab: OfflineTabId) => void;
  enqueueOp: (op: OfflineQueueItem, okText: string) => Promise<boolean>;
  showNotice: (kind: "ok" | "err", text: string) => void;
  startPaymentFor: (contractId: string, amountKopecks?: number) => void;
  openContractWithPrefill: (prefill: OfflineContractPrefill) => void;
  openClientDetail: (clientId: string) => void;
  openContractDetail: (contractId: string) => void;
  openNewClientForm: () => void;
  openNewPaymentForm: () => void;
  triggerSyncNow: () => Promise<void>;
  triggerRefreshSnapshot: () => Promise<void>;
  triggerClearCache: () => Promise<void>;
  printContract: (contract: OfflineContract) => void;
  downloadCsv: (kind: "full" | "clients" | "contracts" | "payments" | "debtors") => void;
}

export const MONTHS_RU_SHORT = ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];

export function monthLabelRu(key: string): string {
  const m = parseInt(key.slice(5, 7), 10);
  if (!Number.isFinite(m) || m < 1 || m > 12) return key;
  return MONTHS_RU_SHORT[m - 1] + " " + key.slice(2, 4);
}

export function formatSyncTimestamp(iso: string | null | undefined): string {
  if (!iso) return "нет данных";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "нет данных";
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `${dd}.${mm}.${yyyy} ${hh}:${mi}`;
}

export function formatIsoDateRu(iso: string | null | undefined): string {
  if (!iso) return "—";
  const parts = iso.slice(0, 10).split("-");
  if (parts.length !== 3) return iso;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

export function todayLocalIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function monthIso(iso: string): string {
  return iso.slice(0, 7);
}

export function formatPhoneRu(raw: string | null | undefined): string {
  if (!raw) return "";
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 11 && (digits[0] === "7" || digits[0] === "8")) {
    return `+7 ${digits.slice(1, 4)} ${digits.slice(4, 7)}-${digits.slice(7, 9)}-${digits.slice(9, 11)}`;
  }
  return raw;
}

export function calcAgeYears(birthIso: string | null | undefined): number | null {
  if (!birthIso) return null;
  const d = new Date(birthIso);
  if (Number.isNaN(d.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age -= 1;
  return age >= 0 && age < 130 ? age : null;
}

export function daysDeltaLabel(dueIso: string, todayIso: string): { text: string; overdue: boolean } {
  const dueMs = Date.parse(dueIso.slice(0, 10) + "T00:00:00Z");
  const todayMs = Date.parse(todayIso.slice(0, 10) + "T00:00:00Z");
  if (Number.isNaN(dueMs) || Number.isNaN(todayMs)) return { text: "", overdue: false };
  const diff = Math.round((dueMs - todayMs) / 86400000);
  if (diff < 0) return { text: `просрочка ${Math.abs(diff)} дн.`, overdue: true };
  if (diff === 0) return { text: "сегодня", overdue: false };
  if (diff === 1) return { text: "завтра", overdue: false };
  return { text: `через ${diff} дн.`, overdue: false };
}

export function lastEditedLabelFor(
  snapshot: OfflineSnapshot,
  entity: "Client" | "Contract" | "Payment",
  entityId: string,
): string | null {
  const log = (snapshot.auditLogs ?? []).find(
    (a) => a.entity === entity && a.entityId === entityId,
  );
  if (!log) return null;
  const actor = log.userName || snapshot.user?.name || "Система";
  return `Последнее изменение: ${actor} · ${formatSyncTimestamp(log.createdAt)}`;
}

export function queueItemLabel(item: OfflineQueueItem): string {
  switch (item.type) {
    case "payment":
      return `Оплата · Договор №${item.meta?.contractNumber ?? item.payload.contractId.slice(0, 6)} · ${formatRub(item.payload.amount)}`;
    case "client_create":
      return `Новый клиент · ${item.payload.fullName} (${item.payload.phone})`;
    case "client_update":
      return `Изменение клиента · ${item.meta?.clientName ?? item.payload.fullName ?? item.payload.clientId.slice(0, 8)}`;
    case "contract_create":
      return `Новый договор · ${item.payload.productName} · ${formatRub(item.payload.price)}`;
    case "cashbox_tx":
      return `${item.payload.direction === "IN" ? "Приход" : "Расход"} по кассе · ${formatRub(item.payload.amount)}`;
    case "blacklist_add":
      return `Чёрный список · ${item.payload.fullName || item.payload.phone}`;
    case "whatsapp_reminder":
      return `WhatsApp напоминание · ${item.payload.clientName || item.payload.clientPhone}`;
    case "telegram_backup":
      return "Бэкап базы в Telegram";
    case "debtor_contact":
      return `Контакт по долгу · ${item.meta?.clientName || item.payload.contractId.slice(0, 6)}`;
    case "product_create":
      return `Новый товар · ${item.payload.name} (${formatRub(item.payload.price)})`;
    case "supplier_create":
      return `Новый поставщик · ${item.payload.name}`;
    case "application_create":
      return `Новая заявка · ${item.payload.fullName} · ${item.payload.productName}`;
    case "investor_create":
      return `Новый инвестор · ${item.payload.name}`;
  }
}

export const CONTACT_TYPE_LABELS: Record<string, string> = {
  CALL: "Звонок",
  MESSAGE: "Сообщение",
  VISIT: "Визит",
  PROMISE: "Обещание",
  NOTE: "Заметка",
};

export const ROLE_LABELS: Record<string, string> = {
  OWNER: "Владелец",
  MANAGER: "Менеджер",
  CASHIER: "Кассир",
  COLLECTOR: "Взыскатель",
};

export const APP_STATUS_LABELS: Record<string, string> = {
  NEW: "Новая",
  IN_REVIEW: "На проверке",
  NEEDS_INFO: "Нужны данные",
  APPROVED: "Одобрена",
  REJECTED: "Отказ",
  CANCELLED: "Отменена",
  CONTRACTED: "Оформлена",
};

export const CASH_TX_LABELS: Record<string, string> = {
  PAYMENT: "Оплата",
  EXPENSE: "Расход",
  DEPOSIT: "Внесение",
  WITHDRAWAL: "Изъятие",
  PURCHASE: "Закупка",
  TRANSFER_IN: "Перевод (вход)",
  TRANSFER_OUT: "Перевод (выход)",
  INVESTOR_IN: "Инвестор (+)",
  INVESTOR_OUT: "Инвестор (−)",
  SUPPLIER_PAYMENT: "Поставщику",
  CORRECTION: "Корректировка",
};
