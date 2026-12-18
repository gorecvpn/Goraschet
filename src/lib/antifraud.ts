import "server-only";
import { prisma } from "./db";
import { sendAdminTelegramAlert } from "./telegramAlerts";
import {
  antifraudMessage,
  blacklistLookupPairs,
  matchBlacklist,
  type AntifraudQuery,
  type AntifraudResult,
} from "./antifraudPure";

export * from "./antifraudPure";

/**
 * Проверка по антифрод-чёрному списку платформы (активные записи PlatformBlacklistEntry).
 * Если таблица ещё не создана или БД недоступна — не блокируем (fail-open), чтобы не остановить работу сервиса.
 */
export async function checkBlacklist(q: AntifraudQuery): Promise<AntifraudResult> {
  const pairs = blacklistLookupPairs(q);
  if (!pairs.length) return { blocked: false };
  try {
    const rows = await prisma.platformBlacklistEntry.findMany({
      where: { active: true, OR: pairs.map((p) => ({ type: p.type, normalizedValue: p.normalizedValue })) },
      select: { type: true, normalizedValue: true, rawValue: true, reason: true, active: true },
    });
    return matchBlacklist(rows, q);
  } catch (e) {
    console.error("[antifraud] проверка чёрного списка не удалась", e);
    return { blocked: false };
  }
}

/** Бросает ошибку с понятным русским текстом, если телефон / паспорт / ИНН в чёрном списке платформы. */
export async function assertNotBlacklisted(q: AntifraudQuery, action?: string): Promise<void> {
  const res = await checkBlacklist(q);
  if (res.blocked) {
    if (res.entry) {
      void sendAdminTelegramAlert("blacklistHit", {
        type: res.entry.type,
        value: res.entry.rawValue,
        reason: res.entry.reason,
        context: action ?? "Проверка антифрода",
      }).catch(() => {});
    }
    throw new Error(antifraudMessage(res.entry, action));
  }
}
