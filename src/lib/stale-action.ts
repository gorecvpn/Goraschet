/**
 * После обновления приложения открытая вкладка/PWA может отправить серверное действие
 * со старым идентификатором. Next.js тогда отвечает «Failed to find Server Action»,
 * и пользователь видит «Что-то пошло не так». Действие при этом не выполнялось,
 * поэтому страницу можно безопасно перезагрузить, чтобы получить свежую версию.
 */
export function isStaleServerActionError(e: { name?: string; message?: string } | null | undefined): boolean {
  if (!e) return false;
  if (e.name === "UnrecognizedActionError") return true;
  const m = e.message ?? "";
  return /Server Action .* was not found on the server/i.test(m) || /Failed to find Server Action/i.test(m);
}

export const STALE_RELOAD_KEY = "goraschet:stale-action-reload";
export const STALE_RELOAD_WINDOW_MS = 30_000;

/** Перезагружаемся не чаще одного раза за окно, чтобы не уйти в цикл. */
export function shouldAutoReload(lastReloadAt: number | null, now: number): boolean {
  if (lastReloadAt == null || !Number.isFinite(lastReloadAt)) return true;
  return now - lastReloadAt > STALE_RELOAD_WINDOW_MS;
}
