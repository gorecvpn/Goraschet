// Чистая логика офлайн-очереди и синхронизации (без браузерных и серверных зависимостей).
import { calcContract, generateSchedule, type MarkupBaseT, type MarkupPeriodT } from "./money";

export interface OfflineOrgMeta {
  id: string;
  name: string;
  contractPrefix: string;
  defaultMarkupBp: number;
  roundTo: number;
  city: string | null;
  phone: string | null;
  email?: string | null;
  legalName: string | null;
  inn?: string | null;
  kpp?: string | null;
  ogrn?: string | null;
  legalAddress?: string | null;
  bankName?: string | null;
  bik?: string | null;
  checkingAccount?: string | null;
  corrAccount?: string | null;
  signerName?: string | null;
  signerTitle?: string | null;
  plan?: string;
  subscriptionStatus?: string;
  code?: string;
  storefrontEnabled?: boolean;
  storefrontTitle?: string | null;
  storefrontText?: string | null;
  investorMode?: string;
  investorDefaultShareBp?: number;
  scoringMinIncomeRatio?: number;
  remindersEnabled?: boolean;
  reminderBeforeDays?: number;
  overdueReminderEveryDays?: number;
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
  phone2?: string | null;
  email?: string | null;
  birthDate?: string | null;
  workplace?: string | null;
  monthlyIncome?: number | null;
  telegramUsername?: string | null;
  whatsappPhone?: string | null;
  guarantor?: string | null;
  note?: string | null;
  address?: string | null;
  managerId?: string | null;
  managerName?: string | null;
  telegramChatId?: string | null;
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
  productDetails?: string | null;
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
  firstDueDate?: string;
  months?: number;
  downPayment?: number;
  price?: number;
  purchasePrice?: number;
  markupBp?: number;
  markup?: number;
  markupBase?: MarkupBaseT;
  markupPeriod?: MarkupPeriodT;
  tariffId?: string | null;
  managerId?: string | null;
  managerName?: string | null;
  investorId?: string | null;
  investorName?: string | null;
  supplierId?: string | null;
  supplierName?: string | null;
  payoffDiscount?: number;
  closedAt?: string | null;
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
  cashboxName?: string | null;
  type: string;
  /** Со знаком: приход > 0, расход < 0, копейки */
  amount: number;
  category?: string | null;
  note: string | null;
  date: string;
  investorId?: string | null;
  supplierId?: string | null;
}

export interface OfflineBlacklistEntry {
  id: string;
  fullName: string | null;
  phone: string | null;
  reason: string;
  amountDue?: number | null;
  createdAt: string;
}

export interface OfflineRecentPayment {
  id: string;
  contractId: string;
  contractNumber: number;
  clientName: string;
  amount: number;
  date: string;
  cashboxId?: string | null;
  cashboxName: string | null;
  userName?: string | null;
  kind: string;
  note?: string | null;
}

export type OfflineContactType = "CALL" | "MESSAGE" | "VISIT" | "PROMISE" | "NOTE";

export interface OfflineContactLog {
  id: string;
  contractId: string;
  type: OfflineContactType;
  text: string | null;
  promiseDate: string | null;
  promiseAmount: number | null;
  userName?: string | null;
  createdAt: string;
}

export interface OfflineInvestor {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  profitShareBp: number;
  paused: boolean;
  autoReinvestProfit: boolean;
  autoReinvestReturns: boolean;
  notes: string | null;
  invested: number;
  activePortfolio: number;
  contractsCount: number;
}

export interface OfflineProduct {
  id: string;
  name: string;
  description: string | null;
  sku: string | null;
  purchasePrice?: number;
  price: number;
  stock: number | null;
  inStorefront: boolean;
  active: boolean;
}

export interface OfflineSupplier {
  id: string;
  name: string;
  phone: string | null;
  notes: string | null;
  debt: number;
}

export interface OfflineApplication {
  id: string;
  source: string;
  status: string;
  fullName: string;
  phone: string;
  monthlyIncome: number | null;
  address: string | null;
  workplace: string | null;
  productName: string;
  price: number;
  downPayment: number;
  termMonths: number;
  markupBp: number;
  markup: number;
  monthly: number;
  score: number | null;
  note: string | null;
  createdAt: string;
}

export interface OfflineStaff {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: string;
  seeAllClients: boolean;
  canDelete: boolean;
  monthlySalary: number;
  active: boolean;
  createdAt: string;
}

export interface OfflineSalaryAccrual {
  id: string;
  userId: string;
  userName: string;
  type: string;
  period: string;
  daysWorked: number | null;
  amount: number;
  note: string | null;
  paidAt: string | null;
  approvedAt: string | null;
}

export interface OfflineReminder {
  id: string;
  contractId: string;
  contractNumber: number;
  clientName: string;
  kind: string;
  status: string;
  phone: string;
  text: string;
  forDate: string;
  createdAt: string;
}

export interface OfflineAuditEntry {
  id: string;
  userName: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  createdAt: string;
}

export interface OfflineTariff {
  id: string;
  name: string;
  minMonths: number;
  maxMonths: number;
  markupBp: number;
  period: MarkupPeriodT;
  base: MarkupBaseT;
  minDownBp: number;
  isDefault: boolean;
  allowOverride: boolean;
}

export interface OfflineMonthlyPoint {
  key: string;
  label: string;
  collected: number;
  net: number;
}

export interface OfflineUserMeta {
  name: string;
  role: string;
}

export interface OfflineSnapshot {
  user?: OfflineUserMeta;
  monthlySeries?: OfflineMonthlyPoint[];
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
  contacts?: OfflineContactLog[];
  investors?: OfflineInvestor[];
  products?: OfflineProduct[];
  suppliers?: OfflineSupplier[];
  applications?: OfflineApplication[];
  staff?: OfflineStaff[];
  salaries?: OfflineSalaryAccrual[];
  reminders?: OfflineReminder[];
  auditLogs?: OfflineAuditEntry[];
  tariffs?: OfflineTariff[];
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
  phone2?: string;
  email?: string;
  birthDate?: string;
  workplace?: string;
  monthlyIncome?: number;
  guarantor?: string;
  managerId?: string;
  telegramChatId?: string;
  telegramUsername?: string;
  whatsappPhone?: string;
  passport?: string;
  passportIssued?: string;
  passportIssuedAt?: string;
  note?: string;
  address?: string;
}

export interface OfflineClientUpdatePayload {
  clientId: string;
  fullName?: string;
  phone?: string;
  phone2?: string;
  birthDate?: string;
  workplace?: string;
  guarantor?: string;
  managerId?: string;
  telegramChatId?: string;
  passport?: string;
  passportIssued?: string;
  note?: string;
  address?: string;
}

export interface OfflineContractCreatePayload {
  localId: string;
  clientId: string;
  productName: string;
  productDetails?: string;
  productId?: string;
  price: number;
  purchasePrice?: number;
  downPayment: number;
  markupBp: number;
  months: number;
  markupBase: MarkupBaseT;
  markupPeriod?: MarkupPeriodT;
  tariffId?: string;
  startDate: string;
  firstDueDate?: string;
  cashboxId?: string;
  managerId?: string;
  investorId?: string;
  supplierId?: string;
  purchaseFromCash?: boolean;
  purchaseCashboxId?: string;
  migratedPaid?: number;
  note?: string;
  /** Наценка суммой (копейки), если задана вручную в форме договора */
  markupOverride?: number;
  /** Округление платежа, копейки (если отличается от настройки компании) */
  roundTo?: number;
  /** Остаток округления: в последний платёж / ровные платежи */
  scheduleMode?: "LAST" | "EQUAL";
}

export interface OfflineCashboxTxPayload {
  cashboxId: string;
  direction: "IN" | "OUT";
  /** Положительная сумма в целых копейках */
  amount: number;
  date: string;
  category?: string;
  note?: string;
}

export interface OfflineBlacklistAddPayload {
  fullName?: string;
  phone: string;
  reason: string;
  amountDue?: number;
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

export interface OfflineDebtorContactPayload {
  contractId: string;
  type: OfflineContactType;
  text?: string;
  promiseDate?: string;
  promiseAmount?: number;
}

export interface OfflineProductCreatePayload {
  localId: string;
  name: string;
  price: number;
  purchasePrice?: number;
  sku?: string;
  stock?: number | null;
  description?: string;
  inStorefront?: boolean;
}

export interface OfflineSupplierCreatePayload {
  localId: string;
  name: string;
  phone?: string;
  notes?: string;
}

export interface OfflineApplicationCreatePayload {
  localId: string;
  fullName: string;
  phone: string;
  productName: string;
  price: number;
  downPayment: number;
  termMonths: number;
  markupBp?: number;
  monthlyIncome?: number;
  address?: string;
  workplace?: string;
  note?: string;
}

export interface OfflineInvestorCreatePayload {
  localId: string;
  name: string;
  phone?: string;
  email?: string;
  profitShareBp: number;
  notes?: string;
  autoReinvestProfit?: boolean;
  autoReinvestReturns?: boolean;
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
  | (OfflineQueueBase & { type: "telegram_backup"; payload: OfflineTelegramBackupPayload })
  | (OfflineQueueBase & { type: "debtor_contact"; payload: OfflineDebtorContactPayload })
  | (OfflineQueueBase & { type: "product_create"; payload: OfflineProductCreatePayload })
  | (OfflineQueueBase & { type: "supplier_create"; payload: OfflineSupplierCreatePayload })
  | (OfflineQueueBase & { type: "application_create"; payload: OfflineApplicationCreatePayload })
  | (OfflineQueueBase & { type: "investor_create"; payload: OfflineInvestorCreatePayload });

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

export function generateLocalEntityId(
  prefix:
    | "local-client"
    | "local-contract"
    | "local-product"
    | "local-supplier"
    | "local-application"
    | "local-investor",
): string {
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
  const payload: OfflinePaymentPayload = {
    contractId: input.contractId.trim(),
    cashboxId: input.cashboxId.trim(),
    amount: input.amount,
    paidAt: input.paidAt,
    ...(input.comment?.trim() ? { comment: input.comment.trim() } : {}),
  };
  validateOfflinePaymentPayload(payload);

  const opId = (input.opId?.trim() || generateOpId()).slice(0, 128);
  return {
    opId,
    type: "payment",
    createdAt: input.createdAt || new Date().toISOString(),
    status: "pending",
    payload,
    meta: {
      ...(input.contractNumber !== undefined ? { contractNumber: input.contractNumber } : {}),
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
  phone2?: string;
  email?: string;
  birthDate?: string;
  workplace?: string;
  monthlyIncome?: number;
  guarantor?: string;
  managerId?: string;
  telegramChatId?: string;
  telegramUsername?: string;
  whatsappPhone?: string;
  passport?: string;
  passportIssued?: string;
  passportIssuedAt?: string;
  note?: string;
  address?: string;
  createdAt?: string;
}): Extract<OfflineQueueItem, { type: "client_create" }> {
  const fullName = input.fullName.trim();
  const phone = input.phone.trim();
  if (!fullName) throw new Error("Укажите ФИО клиента");
  if (!phone || phone.replace(/\D/g, "").length < 6) throw new Error("Укажите корректный телефон клиента");
  if (input.birthDate && input.birthDate.trim() && !ISO_DATE_RE.test(input.birthDate.trim())) {
    throw new Error("Некорректная дата рождения");
  }
  const opId = (input.opId?.trim() || generateOpId()).slice(0, 128);
  const localId = input.localId?.trim() || generateLocalEntityId("local-client");
  const clean = (v?: string) => (v?.trim() ? v.trim() : undefined);

  return {
    opId,
    type: "client_create",
    createdAt: input.createdAt || new Date().toISOString(),
    status: "pending",
    payload: {
      localId,
      fullName,
      phone,
      ...(clean(input.phone2) ? { phone2: clean(input.phone2) } : {}),
      ...(clean(input.email) ? { email: clean(input.email) } : {}),
      ...(clean(input.birthDate) ? { birthDate: clean(input.birthDate) } : {}),
      ...(clean(input.workplace) ? { workplace: clean(input.workplace) } : {}),
      ...(Number.isInteger(input.monthlyIncome) && (input.monthlyIncome ?? 0) > 0 ? { monthlyIncome: input.monthlyIncome } : {}),
      ...(clean(input.guarantor) ? { guarantor: clean(input.guarantor) } : {}),
      ...(clean(input.managerId) ? { managerId: clean(input.managerId) } : {}),
      ...(clean(input.telegramChatId) ? { telegramChatId: clean(input.telegramChatId) } : {}),
      ...(clean(input.telegramUsername) ? { telegramUsername: clean(input.telegramUsername) } : {}),
      ...(clean(input.whatsappPhone) ? { whatsappPhone: clean(input.whatsappPhone) } : {}),
      ...(clean(input.passport) ? { passport: clean(input.passport) } : {}),
      ...(clean(input.passportIssued) ? { passportIssued: clean(input.passportIssued) } : {}),
      ...(clean(input.passportIssuedAt) ? { passportIssuedAt: clean(input.passportIssuedAt) } : {}),
      ...(clean(input.note) ? { note: clean(input.note) } : {}),
      ...(clean(input.address) ? { address: clean(input.address) } : {}),
    },
    meta: {
      clientName: fullName,
      label: `Новый клиент: ${fullName}`,
    },
  };
}

export function createOfflineClientUpdateOp(input: {
  opId?: string;
  clientId: string;
  fullName?: string;
  phone?: string;
  phone2?: string;
  birthDate?: string;
  workplace?: string;
  guarantor?: string;
  managerId?: string;
  telegramChatId?: string;
  passport?: string;
  passportIssued?: string;
  note?: string;
  address?: string;
  createdAt?: string;
}): Extract<OfflineQueueItem, { type: "client_update" }> {
  const clientId = input.clientId.trim();
  if (!clientId) throw new Error("Не указан клиент");
  const fullName = input.fullName !== undefined ? input.fullName.trim() : undefined;
  const phone = input.phone !== undefined ? input.phone.trim() : undefined;
  if (fullName !== undefined && !fullName) throw new Error("ФИО клиента не может быть пустым");
  if (phone !== undefined && phone.replace(/\D/g, "").length < 6) throw new Error("Некорректный телефон");
  if (input.birthDate !== undefined && input.birthDate.trim() && !ISO_DATE_RE.test(input.birthDate.trim())) {
    throw new Error("Некорректная дата рождения");
  }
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
      ...(input.phone2 !== undefined ? { phone2: input.phone2.trim() } : {}),
      ...(input.birthDate !== undefined ? { birthDate: input.birthDate.trim() } : {}),
      ...(input.workplace !== undefined ? { workplace: input.workplace.trim() } : {}),
      ...(input.guarantor !== undefined ? { guarantor: input.guarantor.trim() } : {}),
      ...(input.managerId !== undefined ? { managerId: input.managerId.trim() } : {}),
      ...(input.telegramChatId !== undefined ? { telegramChatId: input.telegramChatId.trim() } : {}),
      ...(input.passport !== undefined ? { passport: input.passport.trim() } : {}),
      ...(input.passportIssued !== undefined ? { passportIssued: input.passportIssued.trim() } : {}),
      ...(input.note !== undefined ? { note: input.note.trim() } : {}),
      ...(input.address !== undefined ? { address: input.address.trim() } : {}),
    },
    meta: {
      ...(fullName ? { clientName: fullName } : {}),
      label: `Обновление клиента${fullName ? `: ${fullName}` : ""}`,
    },
  };
}

export function addOneMonthIso(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const targetMonth = (m || 1); // 0-based next month
  const dt = new Date(Date.UTC(y, targetMonth, 1));
  const lastDay = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate();
  const clamped = Math.min(d || 1, lastDay);
  const res = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), clamped));
  return `${res.getUTCFullYear()}-${String(res.getUTCMonth() + 1).padStart(2, "0")}-${String(res.getUTCDate()).padStart(2, "0")}`;
}

export function createOfflineContractCreateOp(input: {
  opId?: string;
  localId?: string;
  clientId: string;
  clientName?: string;
  productName: string;
  productDetails?: string;
  productId?: string;
  price: number;
  purchasePrice?: number;
  downPayment: number;
  markupBp: number;
  months: number;
  markupBase?: MarkupBaseT;
  markupPeriod?: MarkupPeriodT;
  tariffId?: string;
  startDate: string;
  firstDueDate?: string;
  cashboxId?: string;
  cashboxName?: string;
  managerId?: string;
  investorId?: string;
  supplierId?: string;
  purchaseFromCash?: boolean;
  purchaseCashboxId?: string;
  migratedPaid?: number;
  note?: string;
  markupOverride?: number | null;
  roundTo?: number;
  scheduleMode?: "LAST" | "EQUAL";
  intervalDays?: number;
  items?: { name: string; quantity: number; price: number }[];
  guarantors?: { fullName: string; phone: string; relation?: string | null }[];
  createdAt?: string;
}): Extract<OfflineQueueItem, { type: "contract_create" }> {
  const clientId = input.clientId.trim();
  const productName = input.productName.trim();
  if (!clientId) throw new Error("Выберите клиента");
  if (!productName) throw new Error("Укажите название товара");
  if (!Number.isInteger(input.price) || input.price <= 0) throw new Error("Цена товара должна быть больше нуля");
  if (!Number.isInteger(input.downPayment) || input.downPayment < 0 || input.downPayment >= input.price) {
    throw new Error("Первый взнос должен быть от 0 до цены товара");
  }
  if (!Number.isInteger(input.months) || input.months < 1 || input.months > 120) {
    throw new Error("Срок рассрочки должен быть от 1 до 120 месяцев");
  }
  if (!Number.isInteger(input.markupBp) || input.markupBp < 0 || input.markupBp > 100000) {
    throw new Error("Некорректная наценка");
  }
  if (!ISO_DATE_RE.test(input.startDate)) throw new Error("Некорректная дата договора");
  const firstDueDate = input.firstDueDate?.trim() || addOneMonthIso(input.startDate);
  if (!ISO_DATE_RE.test(firstDueDate)) throw new Error("Некорректная дата первого платежа");

  const opId = (input.opId?.trim() || generateOpId()).slice(0, 128);
  const localId = input.localId?.trim() || generateLocalEntityId("local-contract");
  const clean = (v?: string) => (v?.trim() ? v.trim() : undefined);

  return {
    opId,
    type: "contract_create",
    createdAt: input.createdAt || new Date().toISOString(),
    status: "pending",
    payload: {
      localId,
      clientId,
      productName,
      ...(clean(input.productDetails) ? { productDetails: clean(input.productDetails) } : {}),
      ...(clean(input.productId) ? { productId: clean(input.productId) } : {}),
      price: input.price,
      ...(Number.isInteger(input.purchasePrice) && (input.purchasePrice ?? 0) >= 0
        ? { purchasePrice: input.purchasePrice }
        : {}),
      downPayment: input.downPayment,
      markupBp: input.markupBp,
      months: input.months,
      markupBase: input.markupBase ?? "REMAINDER",
      ...(input.markupPeriod ? { markupPeriod: input.markupPeriod } : {}),
      ...(clean(input.tariffId) ? { tariffId: clean(input.tariffId) } : {}),
      startDate: input.startDate,
      firstDueDate,
      ...(clean(input.cashboxId) ? { cashboxId: clean(input.cashboxId) } : {}),
      ...(clean(input.managerId) ? { managerId: clean(input.managerId) } : {}),
      ...(clean(input.investorId) ? { investorId: clean(input.investorId) } : {}),
      ...(clean(input.supplierId) ? { supplierId: clean(input.supplierId) } : {}),
      ...(input.purchaseFromCash ? { purchaseFromCash: true } : {}),
      ...(clean(input.purchaseCashboxId) ? { purchaseCashboxId: clean(input.purchaseCashboxId) } : {}),
      ...(Number.isInteger(input.migratedPaid) && (input.migratedPaid ?? 0) > 0
        ? { migratedPaid: input.migratedPaid }
        : {}),
      ...(clean(input.note) ? { note: clean(input.note) } : {}),
      ...(Number.isInteger(input.markupOverride) && (input.markupOverride ?? -1) >= 0
        ? { markupOverride: input.markupOverride as number }
        : {}),
      ...(Number.isInteger(input.roundTo) && (input.roundTo ?? 0) >= 1 ? { roundTo: input.roundTo } : {}),
      ...(input.scheduleMode === "EQUAL" ? { scheduleMode: "EQUAL" as const } : {}),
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
  category?: string;
  note?: string;
  createdAt?: string;
}): Extract<OfflineQueueItem, { type: "cashbox_tx" }> {
  if (!input.cashboxId.trim()) throw new Error("Выберите кассу");
  if (input.direction !== "IN" && input.direction !== "OUT") throw new Error("Некорректный тип операции");
  if (!Number.isInteger(input.amount) || input.amount <= 0) throw new Error("Сумма должна быть больше нуля");
  if (!ISO_DATE_RE.test(input.date)) throw new Error("Некорректная дата операции");
  const note = input.note?.trim() || undefined;
  const category = input.category?.trim() || undefined;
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
      ...(category ? { category } : {}),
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
  amountDue?: number;
  createdAt?: string;
}): Extract<OfflineQueueItem, { type: "blacklist_add" }> {
  const phone = input.phone.trim();
  const reason = input.reason.trim();
  if (!phone || phone.replace(/\D/g, "").length < 6) throw new Error("Укажите корректный телефон");
  if (!reason) throw new Error("Укажите причину добавления в чёрный список");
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
      ...(Number.isInteger(input.amountDue) && (input.amountDue ?? 0) > 0 ? { amountDue: input.amountDue } : {}),
    },
    meta: {
      ...(fullName ? { clientName: fullName } : {}),
      label: `Чёрный список: ${fullName || phone}`,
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
  if (!clientPhone || clientPhone.replace(/\D/g, "").length < 6) throw new Error("Укажите корректный телефон");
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
      text,
    },
    meta: {
      ...(input.contractNumber !== undefined ? { contractNumber: input.contractNumber } : {}),
      ...(input.clientName ? { clientName: input.clientName } : {}),
      label: `WhatsApp напоминание: ${input.clientName || clientPhone}`,
    },
  };
}

export function createOfflineTelegramBackupOp(input?: {
  opId?: string;
  createdAt?: string;
}): Extract<OfflineQueueItem, { type: "telegram_backup" }> {
  const now = input?.createdAt || new Date().toISOString();
  const opId = (input?.opId?.trim() || generateOpId()).slice(0, 128);
  return {
    opId,
    type: "telegram_backup",
    createdAt: now,
    status: "pending",
    payload: { requestedAt: now },
    meta: { label: "Отправка бэкапа в Telegram" },
  };
}

export function createOfflineDebtorContactOp(input: {
  opId?: string;
  contractId: string;
  contractNumber?: number;
  clientName?: string;
  type: OfflineContactType;
  text?: string;
  promiseDate?: string;
  promiseAmount?: number;
  createdAt?: string;
}): Extract<OfflineQueueItem, { type: "debtor_contact" }> {
  const contractId = input.contractId.trim();
  if (!contractId) throw new Error("Выберите договор");
  if (input.promiseDate && input.promiseDate.trim() && !ISO_DATE_RE.test(input.promiseDate.trim())) {
    throw new Error("Некорректная дата обещания");
  }
  const opId = (input.opId?.trim() || generateOpId()).slice(0, 128);
  return {
    opId,
    type: "debtor_contact",
    createdAt: input.createdAt || new Date().toISOString(),
    status: "pending",
    payload: {
      contractId,
      type: input.type,
      ...(input.text?.trim() ? { text: input.text.trim() } : {}),
      ...(input.promiseDate?.trim() ? { promiseDate: input.promiseDate.trim() } : {}),
      ...(Number.isInteger(input.promiseAmount) && (input.promiseAmount ?? 0) > 0
        ? { promiseAmount: input.promiseAmount }
        : {}),
    },
    meta: {
      ...(input.contractNumber !== undefined ? { contractNumber: input.contractNumber } : {}),
      ...(input.clientName ? { clientName: input.clientName } : {}),
      label: `Контакт по долгу: ${input.clientName || contractId.slice(0, 8)}`,
    },
  };
}

export function createOfflineProductCreateOp(input: {
  opId?: string;
  localId?: string;
  name: string;
  price: number;
  purchasePrice?: number;
  sku?: string;
  stock?: number | null;
  description?: string;
  inStorefront?: boolean;
  createdAt?: string;
}): Extract<OfflineQueueItem, { type: "product_create" }> {
  const name = input.name.trim();
  if (!name) throw new Error("Укажите название товара");
  if (!Number.isInteger(input.price) || input.price <= 0) throw new Error("Цена должна быть больше нуля");
  const opId = (input.opId?.trim() || generateOpId()).slice(0, 128);
  const localId = input.localId?.trim() || generateLocalEntityId("local-product");
  return {
    opId,
    type: "product_create",
    createdAt: input.createdAt || new Date().toISOString(),
    status: "pending",
    payload: {
      localId,
      name,
      price: input.price,
      ...(Number.isInteger(input.purchasePrice) && (input.purchasePrice ?? 0) >= 0
        ? { purchasePrice: input.purchasePrice }
        : {}),
      ...(input.sku?.trim() ? { sku: input.sku.trim() } : {}),
      ...(input.stock !== undefined ? { stock: input.stock } : {}),
      ...(input.description?.trim() ? { description: input.description.trim() } : {}),
      ...(input.inStorefront !== undefined ? { inStorefront: input.inStorefront } : {}),
    },
    meta: { label: `Новый товар: ${name}` },
  };
}

export function createOfflineSupplierCreateOp(input: {
  opId?: string;
  localId?: string;
  name: string;
  phone?: string;
  notes?: string;
  createdAt?: string;
}): Extract<OfflineQueueItem, { type: "supplier_create" }> {
  const name = input.name.trim();
  if (!name) throw new Error("Укажите название поставщика");
  const opId = (input.opId?.trim() || generateOpId()).slice(0, 128);
  const localId = input.localId?.trim() || generateLocalEntityId("local-supplier");
  return {
    opId,
    type: "supplier_create",
    createdAt: input.createdAt || new Date().toISOString(),
    status: "pending",
    payload: {
      localId,
      name,
      ...(input.phone?.trim() ? { phone: input.phone.trim() } : {}),
      ...(input.notes?.trim() ? { notes: input.notes.trim() } : {}),
    },
    meta: { label: `Новый поставщик: ${name}` },
  };
}

export function createOfflineApplicationCreateOp(input: {
  opId?: string;
  localId?: string;
  fullName: string;
  phone: string;
  productName: string;
  price: number;
  downPayment: number;
  termMonths: number;
  markupBp?: number;
  monthlyIncome?: number;
  address?: string;
  workplace?: string;
  note?: string;
  createdAt?: string;
}): Extract<OfflineQueueItem, { type: "application_create" }> {
  const fullName = input.fullName.trim();
  const phone = input.phone.trim();
  const productName = input.productName.trim();
  if (!fullName) throw new Error("Укажите ФИО клиента");
  if (!phone || phone.replace(/\D/g, "").length < 6) throw new Error("Укажите корректный телефон");
  if (!productName) throw new Error("Укажите товар");
  if (!Number.isInteger(input.price) || input.price <= 0) throw new Error("Цена должна быть больше нуля");
  if (!Number.isInteger(input.termMonths) || input.termMonths < 1 || input.termMonths > 120) {
    throw new Error("Срок должен быть от 1 до 120 месяцев");
  }
  const opId = (input.opId?.trim() || generateOpId()).slice(0, 128);
  const localId = input.localId?.trim() || generateLocalEntityId("local-application");
  return {
    opId,
    type: "application_create",
    createdAt: input.createdAt || new Date().toISOString(),
    status: "pending",
    payload: {
      localId,
      fullName,
      phone,
      productName,
      price: input.price,
      downPayment: Math.max(0, input.downPayment || 0),
      termMonths: input.termMonths,
      ...(Number.isInteger(input.markupBp) && (input.markupBp ?? 0) >= 0 ? { markupBp: input.markupBp } : {}),
      ...(Number.isInteger(input.monthlyIncome) && (input.monthlyIncome ?? 0) > 0
        ? { monthlyIncome: input.monthlyIncome }
        : {}),
      ...(input.address?.trim() ? { address: input.address.trim() } : {}),
      ...(input.workplace?.trim() ? { workplace: input.workplace.trim() } : {}),
      ...(input.note?.trim() ? { note: input.note.trim() } : {}),
    },
    meta: { clientName: fullName, label: `Новая заявка: ${fullName} · ${productName}` },
  };
}

export function createOfflineInvestorCreateOp(input: {
  opId?: string;
  localId?: string;
  name: string;
  phone?: string;
  email?: string;
  profitShareBp: number;
  notes?: string;
  autoReinvestProfit?: boolean;
  autoReinvestReturns?: boolean;
  createdAt?: string;
}): Extract<OfflineQueueItem, { type: "investor_create" }> {
  const name = input.name.trim();
  if (!name) throw new Error("Укажите имя инвестора");
  if (!Number.isInteger(input.profitShareBp) || input.profitShareBp < 0 || input.profitShareBp > 10000) {
    throw new Error("Доля инвестора должна быть от 0% до 100%");
  }
  const opId = (input.opId?.trim() || generateOpId()).slice(0, 128);
  const localId = input.localId?.trim() || generateLocalEntityId("local-investor");
  return {
    opId,
    type: "investor_create",
    createdAt: input.createdAt || new Date().toISOString(),
    status: "pending",
    payload: {
      localId,
      name,
      ...(input.phone?.trim() ? { phone: input.phone.trim() } : {}),
      ...(input.email?.trim() ? { email: input.email.trim() } : {}),
      profitShareBp: input.profitShareBp,
      ...(input.notes?.trim() ? { notes: input.notes.trim() } : {}),
      ...(input.autoReinvestProfit !== undefined ? { autoReinvestProfit: input.autoReinvestProfit } : {}),
      ...(input.autoReinvestReturns !== undefined ? { autoReinvestReturns: input.autoReinvestReturns } : {}),
    },
    meta: { label: `Новый инвестор: ${name}` },
  };
}

/** Удаляет дубликаты по opId (сохраняя первый элемент). */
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
    } else if (op.type === "contract_create") {
      if (op.payload.downPayment > 0 && op.payload.cashboxId) {
        pendingByBox.set(
          op.payload.cashboxId,
          (pendingByBox.get(op.payload.cashboxId) ?? 0) + op.payload.downPayment,
        );
      }
      if (op.payload.purchaseFromCash && (op.payload.purchasePrice ?? 0) > 0 && op.payload.purchaseCashboxId) {
        pendingByBox.set(
          op.payload.purchaseCashboxId,
          (pendingByBox.get(op.payload.purchaseCashboxId) ?? 0) - (op.payload.purchasePrice ?? 0),
        );
      }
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
  const contacts = (snapshot.contacts ?? []).map((c) => ({ ...c }));
  const products = (snapshot.products ?? []).map((p) => ({ ...p }));
  const suppliers = (snapshot.suppliers ?? []).map((s) => ({ ...s }));
  const applications = (snapshot.applications ?? []).map((a) => ({ ...a }));
  const investors = (snapshot.investors ?? []).map((i) => ({ ...i }));
  const staff = snapshot.staff ?? [];

  const roundTo = snapshot.org?.roundTo ?? 100;
  let maxNumber = contracts.reduce((m, c) => Math.max(m, c.number), 0);

  for (const op of pending) {
    if (op.type === "client_create") {
      if (!clients.some((c) => c.id === op.payload.localId)) {
        const mgr = op.payload.managerId ? staff.find((s) => s.id === op.payload.managerId) : undefined;
        clients = [
          {
            id: op.payload.localId,
            fullName: op.payload.fullName,
            phone: op.payload.phone,
            phone2: op.payload.phone2 ?? null,
            birthDate: op.payload.birthDate ?? null,
            workplace: op.payload.workplace ?? null,
            guarantor: op.payload.guarantor ?? null,
            managerId: op.payload.managerId ?? null,
            managerName: mgr?.name ?? null,
            telegramChatId: op.payload.telegramChatId ?? null,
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
        const mgr = op.payload.managerId ? staff.find((s) => s.id === op.payload.managerId) : undefined;
        return {
          ...c,
          ...(op.payload.fullName !== undefined ? { fullName: op.payload.fullName } : {}),
          ...(op.payload.phone !== undefined ? { phone: op.payload.phone } : {}),
          ...(op.payload.phone2 !== undefined ? { phone2: op.payload.phone2 || null } : {}),
          ...(op.payload.birthDate !== undefined ? { birthDate: op.payload.birthDate || null } : {}),
          ...(op.payload.workplace !== undefined ? { workplace: op.payload.workplace || null } : {}),
          ...(op.payload.guarantor !== undefined ? { guarantor: op.payload.guarantor || null } : {}),
          ...(op.payload.managerId !== undefined
            ? { managerId: op.payload.managerId || null, managerName: mgr?.name ?? null }
            : {}),
          ...(op.payload.telegramChatId !== undefined ? { telegramChatId: op.payload.telegramChatId || null } : {}),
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
        const opRoundTo = op.payload.roundTo ?? roundTo;
        const calc = calcContract({
          price: op.payload.price,
          downPayment: op.payload.downPayment,
          termMonths: op.payload.months,
          markupBp: op.payload.markupBp,
          period: op.payload.markupPeriod ?? "TERM",
          base: op.payload.markupBase,
          markupOverride: op.payload.markupOverride ?? null,
          mode: op.payload.scheduleMode,
          roundTo: opRoundTo,
        });
        const firstDueStr = op.payload.firstDueDate || addOneMonthIso(op.payload.startDate);
        const [fy, fm, fd] = firstDueStr.split("-").map(Number);
        const firstDueDateObj = new Date(Date.UTC(fy, (fm || 1) - 1, fd || 1));
        const rawSchedule = generateSchedule(calc.financed, op.payload.months, firstDueDateObj, opRoundTo);
        let migRem = Math.max(0, op.payload.migratedPaid ?? 0);
        const schedule: OfflineScheduleItem[] = rawSchedule.map((item) => {
          const d = item.dueDate;
          const iso = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
          const paid = Math.min(item.amount, migRem);
          migRem -= paid;
          return { dueDate: iso, amount: item.amount, paidAmount: paid };
        });

        const paidMigrated = Math.min(calc.financed, Math.max(0, op.payload.migratedPaid ?? 0));
        const remaining = Math.max(0, calc.financed - paidMigrated);
        const nextUnpaid = schedule.find((s) => s.paidAmount < s.amount);
        const inv = op.payload.investorId ? investors.find((i) => i.id === op.payload.investorId) : undefined;
        const sup = op.payload.supplierId ? suppliers.find((s) => s.id === op.payload.supplierId) : undefined;
        const mgr = op.payload.managerId ? staff.find((s) => s.id === op.payload.managerId) : undefined;

        maxNumber += 1;
        const newContract: OfflineContract = {
          id: op.payload.localId,
          number: maxNumber,
          clientId: op.payload.clientId,
          clientName: client?.fullName ?? op.meta?.clientName ?? "Клиент",
          clientPhone: client?.phone ?? "",
          productName: op.payload.productName,
          productDetails: op.payload.productDetails ?? null,
          status: remaining === 0 ? "CLOSED" : "ACTIVE",
          totalAmount: calc.total,
          paidAmount: op.payload.downPayment + paidMigrated,
          remainingAmount: remaining,
          monthlyPayment: calc.monthly,
          nextDueDate: nextUnpaid?.dueDate ?? null,
          nextDueAmount: nextUnpaid ? nextUnpaid.amount - nextUnpaid.paidAmount : 0,
          isOverdue: false,
          overdueAmount: 0,
          daysOverdue: 0,
          startDate: op.payload.startDate,
          firstDueDate: firstDueStr,
          months: op.payload.months,
          downPayment: op.payload.downPayment,
          price: op.payload.price,
          purchasePrice: op.payload.purchasePrice ?? 0,
          markupBp: op.payload.markupBp,
          markup: calc.markup,
          markupBase: op.payload.markupBase,
          markupPeriod: op.payload.markupPeriod ?? "TERM",
          tariffId: op.payload.tariffId ?? null,
          managerId: op.payload.managerId ?? null,
          managerName: mgr?.name ?? null,
          investorId: op.payload.investorId ?? null,
          investorName: inv?.name ?? null,
          supplierId: op.payload.supplierId ?? null,
          supplierName: sup?.name ?? null,
          note: op.payload.note ?? null,
          schedule,
        };
        contracts = [newContract, ...contracts];

        if (op.payload.downPayment > 0 && op.payload.cashboxId) {
          const box = cashboxes.find((b) => b.id === op.payload.cashboxId);
          if (box) box.balance += op.payload.downPayment;
        }
        if (op.payload.purchaseFromCash && (op.payload.purchasePrice ?? 0) > 0 && op.payload.purchaseCashboxId) {
          const pBox = cashboxes.find((b) => b.id === op.payload.purchaseCashboxId);
          if (pBox) pBox.balance -= op.payload.purchasePrice ?? 0;
        }
        if (op.payload.productId) {
          const prod = products.find((p) => p.id === op.payload.productId);
          if (prod && prod.stock !== null && prod.stock > 0) prod.stock -= 1;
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
        // Optimistically distribute payment across schedule items
        let left = delta;
        const nextSchedule = c.schedule?.map((s) => {
          if (left <= 0 || s.paidAmount >= s.amount) return s;
          const add = Math.min(left, s.amount - s.paidAmount);
          left -= add;
          return { ...s, paidAmount: s.paidAmount + add };
        });
        contracts[idx] = {
          ...c,
          status: remainingAmount === 0 ? "CLOSED" : c.status,
          paidAmount,
          remainingAmount,
          overdueAmount,
          isOverdue,
          daysOverdue,
          nextDueAmount,
          ...(nextSchedule ? { schedule: nextSchedule } : {}),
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
          cashboxId: op.payload.cashboxId,
          cashboxName: box?.name ?? op.meta?.cashboxName ?? null,
          userName: snapshot.user?.name ?? null,
          kind: "REGULAR",
          note: op.payload.comment ?? null,
        });
      }
    } else if (op.type === "cashbox_tx") {
      const signed = op.payload.direction === "IN" ? op.payload.amount : -op.payload.amount;
      const box = cashboxes.find((b) => b.id === op.payload.cashboxId);
      if (box) box.balance += signed;
      cashboxTransactions.unshift({
        id: `local-tx-${op.opId}`,
        cashboxId: op.payload.cashboxId,
        cashboxName: box?.name ?? op.meta?.cashboxName ?? null,
        type: op.payload.direction === "IN" ? "DEPOSIT" : "EXPENSE",
        amount: signed,
        category: op.payload.category ?? null,
        note: op.payload.note ?? null,
        date: op.payload.date,
      });
    } else if (op.type === "blacklist_add") {
      blacklist.unshift({
        id: `local-bl-${op.opId}`,
        fullName: op.payload.fullName ?? null,
        phone: op.payload.phone,
        reason: op.payload.reason,
        amountDue: op.payload.amountDue ?? null,
        createdAt: op.createdAt,
      });
    } else if (op.type === "debtor_contact") {
      contacts.unshift({
        id: `local-cnt-${op.opId}`,
        contractId: op.payload.contractId,
        type: op.payload.type,
        text: op.payload.text ?? null,
        promiseDate: op.payload.promiseDate ?? null,
        promiseAmount: op.payload.promiseAmount ?? null,
        userName: "Вы (офлайн)",
        createdAt: op.createdAt,
      });
    } else if (op.type === "product_create") {
      if (!products.some((p) => p.id === op.payload.localId)) {
        products.unshift({
          id: op.payload.localId,
          name: op.payload.name,
          description: op.payload.description ?? null,
          sku: op.payload.sku ?? null,
          purchasePrice: op.payload.purchasePrice ?? 0,
          price: op.payload.price,
          stock: op.payload.stock ?? null,
          inStorefront: op.payload.inStorefront ?? true,
          active: true,
        });
      }
    } else if (op.type === "supplier_create") {
      if (!suppliers.some((s) => s.id === op.payload.localId)) {
        suppliers.unshift({
          id: op.payload.localId,
          name: op.payload.name,
          phone: op.payload.phone ?? null,
          notes: op.payload.notes ?? null,
          debt: 0,
        });
      }
    } else if (op.type === "application_create") {
      if (!applications.some((a) => a.id === op.payload.localId)) {
        const bp = op.payload.markupBp ?? snapshot.org?.defaultMarkupBp ?? 1500;
        const calc = calcContract({
          price: op.payload.price,
          downPayment: op.payload.downPayment,
          termMonths: op.payload.termMonths,
          markupBp: bp,
          base: "REMAINDER",
          roundTo,
        });
        applications.unshift({
          id: op.payload.localId,
          source: "MANUAL",
          status: "NEW",
          fullName: op.payload.fullName,
          phone: op.payload.phone,
          monthlyIncome: op.payload.monthlyIncome ?? null,
          address: op.payload.address ?? null,
          workplace: op.payload.workplace ?? null,
          productName: op.payload.productName,
          price: op.payload.price,
          downPayment: op.payload.downPayment,
          termMonths: op.payload.termMonths,
          markupBp: bp,
          markup: calc.markup,
          monthly: calc.monthly,
          score: null,
          note: op.payload.note ?? null,
          createdAt: op.createdAt,
        });
      }
    } else if (op.type === "investor_create") {
      if (!investors.some((i) => i.id === op.payload.localId)) {
        investors.unshift({
          id: op.payload.localId,
          name: op.payload.name,
          phone: op.payload.phone ?? null,
          email: op.payload.email ?? null,
          profitShareBp: op.payload.profitShareBp,
          paused: false,
          autoReinvestProfit: op.payload.autoReinvestProfit ?? false,
          autoReinvestReturns: op.payload.autoReinvestReturns ?? true,
          notes: op.payload.notes ?? null,
          invested: 0,
          activePortfolio: 0,
          contractsCount: 0,
        });
      }
    }
  }

  return {
    ...snapshot,
    clients,
    contracts,
    cashboxes,
    cashboxTransactions: cashboxTransactions.slice(0, 200),
    blacklist,
    recentPayments: recentPayments.slice(0, 250),
    contacts: contacts.slice(0, 500),
    products,
    suppliers,
    applications,
    investors,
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

/**
 * Список запрещённых ключей, которые НИКОГДА не должны попадать в /api/offline/snapshot и IndexedDB.
 */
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

export function extractNextStaticAssets(html: string): string[] {
  const matches = html.match(/\/_next\/static\/[^"'\s<>)]+/g) ?? [];
  return Array.from(new Set(matches));
}

export const OFFLINE_TAB_IDS = [
  "dashboard",
  "today",
  "debtors",
  "contracts",
  "clients",
  "payment",
  "calculator",
  "reports",
  "profit",
  "investors",
  "products",
  "suppliers",
  "showcase",
  "cashboxes",
  "journal",
  "staff",
  "salary",
  "applications",
  "reminders",
  "blacklist",
  "settings",
  "developer",
  "audit",
  "export",
  "about",
  "more",
] as const;
export type OfflineTabId = (typeof OFFLINE_TAB_IDS)[number];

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
  if (clean === "/today" || clean.startsWith("/today/")) return "/offline?tab=today";
  if (clean === "/debtors" || clean.startsWith("/debtors/")) return "/offline?tab=debtors";
  if (clean === "/contracts" || clean.startsWith("/contracts/")) return "/offline?tab=contracts";
  if (clean === "/clients" || clean.startsWith("/clients/")) return "/offline?tab=clients";
  if (clean === "/payments" || clean.startsWith("/payments/")) return "/offline?tab=payment";
  if (clean === "/calculator" || clean.startsWith("/calculator/")) return "/offline?tab=calculator";
  if (clean === "/reports" || clean.startsWith("/reports/")) return "/offline?tab=reports";
  if (clean === "/profit" || clean.startsWith("/profit/")) return "/offline?tab=profit";
  if (clean === "/investors" || clean.startsWith("/investors/")) return "/offline?tab=investors";
  if (clean === "/products" || clean.startsWith("/products/")) return "/offline?tab=products";
  if (clean === "/suppliers" || clean.startsWith("/suppliers/")) return "/offline?tab=suppliers";
  if (clean === "/showcase" || clean.startsWith("/showcase/")) return "/offline?tab=showcase";
  if (clean === "/cashboxes" || clean.startsWith("/cashboxes/")) return "/offline?tab=cashboxes";
  if (clean === "/journal" || clean.startsWith("/journal/")) return "/offline?tab=journal";
  if (clean === "/staff" || clean.startsWith("/staff/")) return "/offline?tab=staff";
  if (clean === "/salary" || clean.startsWith("/salary/")) return "/offline?tab=salary";
  if (clean === "/applications" || clean.startsWith("/applications/")) return "/offline?tab=applications";
  if (clean === "/reminders" || clean.startsWith("/reminders/")) return "/offline?tab=reminders";
  if (clean === "/blacklist" || clean.startsWith("/blacklist/")) return "/offline?tab=blacklist";
  if (clean === "/settings" || clean.startsWith("/settings/")) return "/offline?tab=settings";
  if (clean === "/developer" || clean.startsWith("/developer/")) return "/offline?tab=developer";
  if (clean === "/audit" || clean.startsWith("/audit/")) return "/offline?tab=audit";
  if (clean === "/export" || clean.startsWith("/export/")) return "/offline?tab=export";
  if (clean === "/about" || clean.startsWith("/about/")) return "/offline?tab=about";
  return "/offline";
}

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
