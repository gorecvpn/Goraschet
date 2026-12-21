import type {
  OfflineContract,
  OfflineQueueItem,
  OfflineSnapshot,
  OfflineTabId,
} from "@/lib/offlineSyncPure";
import { formatRub } from "@/lib/money";

export interface OfflineContractPrefill {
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
  triggerSyncNow: () => Promise<void>;
  triggerRefreshSnapshot: () => Promise<void>;
  triggerClearCache: () => Promise<void>;
  printContract: (contract: OfflineContract) => void;
  downloadCsv: (kind: "full" | "clients" | "contracts" | "payments" | "debtors") => void;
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
