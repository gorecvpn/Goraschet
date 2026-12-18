import { randomUUID } from "crypto";
import { normalizeRuPhone, isValidRuPhone } from "./p2p";

export interface CallcheckStartResult {
  checkId: string;
  callPhone: string;
  callPhonePretty: string;
  isMock: boolean;
}

export type CallcheckPollStatus = "PENDING" | "VERIFIED" | "EXPIRED";

export function isSmsRuConfigured(): boolean {
  return Boolean(process.env.SMSRU_API_ID && process.env.SMSRU_API_ID.trim().length > 0);
}

/**
 * Запускает проверку номера по звонку через SMS.RU Callcheck.
 * Если переменная окружения SMSRU_API_ID не задана — возвращает безопасный тестовый режим.
 */
export async function startSmsRuCallcheck(
  phoneInput: string,
  fetchImpl: typeof fetch = fetch,
): Promise<CallcheckStartResult> {
  const phone = normalizeRuPhone(phoneInput);
  if (!isValidRuPhone(phone)) {
    throw new Error("Введите корректный российский номер телефона (+7 9XX XXX-XX-XX)");
  }

  const apiId = process.env.SMSRU_API_ID?.trim();
  if (!apiId) {
    return {
      checkId: "mock_" + randomUUID(),
      callPhone: "88000000000",
      callPhonePretty: "Тестовый режим (ключ SMSRU_API_ID не задан)",
      isMock: true,
    };
  }

  const url = `https://sms.ru/callcheck/add?api_id=${encodeURIComponent(apiId)}&phone=${encodeURIComponent(phone)}&json=1`;
  const res = await fetchImpl(url, { method: "GET", cache: "no-store" });
  if (!res.ok) {
    throw new Error("Сервис SMS.RU временно недоступен (HTTP " + res.status + ")");
  }
  const data = (await res.json()) as {
    status?: string;
    status_code?: number;
    status_text?: string;
    check_id?: string;
    call_phone?: string;
    call_phone_pretty?: string;
  };
  if (data.status !== "OK" || !data.check_id || !data.call_phone) {
    throw new Error(data.status_text || "Не удалось запросить номер для звонка в SMS.RU");
  }
  return {
    checkId: data.check_id,
    callPhone: data.call_phone,
    callPhonePretty: data.call_phone_pretty || data.call_phone,
    isMock: false,
  };
}

/**
 * Проверяет статус звонка в SMS.RU:
 * 401 — подтверждён, 400 — ожидает звонка, 402 — истёк.
 */
export async function checkSmsRuCallcheck(
  checkId: string,
  isMock: boolean,
  fetchImpl: typeof fetch = fetch,
): Promise<CallcheckPollStatus> {
  if (isMock) return "PENDING";
  const apiId = process.env.SMSRU_API_ID?.trim();
  if (!apiId) return "EXPIRED";

  const url = `https://sms.ru/callcheck/status?api_id=${encodeURIComponent(apiId)}&check_id=${encodeURIComponent(checkId)}&json=1`;
  const res = await fetchImpl(url, { method: "GET", cache: "no-store" });
  if (!res.ok) return "PENDING";
  const data = (await res.json()) as { check_status?: string | number };
  const code = String(data.check_status ?? "");
  if (code === "401") return "VERIFIED";
  if (code === "402") return "EXPIRED";
  return "PENDING";
}
