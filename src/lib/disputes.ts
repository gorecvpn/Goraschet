export const DISPUTE_STATUSES = ["OPEN", "IN_REVIEW", "RESOLVED", "REJECTED"] as const;
export type DisputeStatus = (typeof DISPUTE_STATUSES)[number];

export const DISPUTE_STATUS_LABEL: Record<DisputeStatus, string> = {
  OPEN: "Открыт",
  IN_REVIEW: "В работе",
  RESOLVED: "Решён",
  REJECTED: "Отклонён",
};

export const DISPUTE_STATUS_TONE: Record<DisputeStatus, "rose" | "amber" | "emerald" | "slate"> = {
  OPEN: "rose",
  IN_REVIEW: "amber",
  RESOLVED: "emerald",
  REJECTED: "slate",
};

export const DISPUTE_OPENED_BY_OPTIONS = [
  "Администратор",
  "Покупатель",
  "Продавец",
  "Компания",
] as const;

export function normalizeDisputeStatus(raw: string | null | undefined): DisputeStatus {
  if (raw && (DISPUTE_STATUSES as readonly string[]).includes(raw)) {
    return raw as DisputeStatus;
  }
  return "OPEN";
}

export function isDisputeActive(status: string): boolean {
  return status === "OPEN" || status === "IN_REVIEW";
}

export function frozenDealErrorMessage(reason?: string | null): string {
  const r = reason?.trim();
  return r
    ? "Сделка Мурабаха заморожена арбитражем: " + r
    : "Сделка Мурабаха заморожена арбитражем. Обратитесь в поддержку ГораСчёт.";
}
