import "server-only";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isRedirectError } from "next/dist/client/components/redirect-error";
import { Prisma, type Role } from "@prisma/client";
import { requireUser, type CurrentUser } from "./auth";
import { assertRole } from "./access";

export function withParam(url: string, k: string, v: string) {
  const [pathAndQuery, hash] = url.split("#");
  const [pathname, query = ""] = pathAndQuery.split("?");
  const sp = new URLSearchParams(query);
  sp.delete("ok");
  sp.delete("err");
  sp.set(k, v);
  const qs = sp.toString();
  return pathname + (qs ? "?" + qs : "") + (hash ? "#" + hash : "");
}

function revalidateTargets(...urls: string[]) {
  const seen = new Set<string>();
  for (const url of urls) {
    const pathname = url.split("#")[0].split("?")[0];
    if (!pathname.startsWith("/") || seen.has(pathname)) continue;
    seen.add(pathname);
    try {
      revalidatePath(pathname);
    } catch {
      // вне контекста Next.js (например, в unit-тестах) пропускаем
    }
  }
}

export function errorMessage(e: unknown): string {
  if (e instanceof Prisma.PrismaClientKnownRequestError) {
    if (e.code === "P2002") return "Такая запись уже существует";
    if (e.code === "P2003") return "Запись связана с другими данными и не может быть удалена";
    if (e.code === "P2025") return "Запись не найдена";
    return "Ошибка базы данных";
  }
  if (e instanceof Error) return e.message;
  return "Неизвестная ошибка";
}

/**
 * Обёртка для серверных действий: проверяет вход и роль,
 * при ошибке возвращает на страницу с сообщением, при успехе — с «ok».
 */
export async function act(
  back: string,
  fn: (u: CurrentUser) => Promise<string | void>,
  opts: { roles?: Role[]; readonly?: boolean; ok?: string } = {},
): Promise<never> {
  const u = await requireUser();
  let dest: string;
  try {
    if (opts.roles) assertRole(u, opts.roles);
    const r = await fn(u);
    dest = withParam(r ?? back, "ok", opts.ok ?? "Сохранено");
  } catch (e) {
    if (isRedirectError(e)) throw e;
    dest = withParam(back, "err", errorMessage(e));
  }
  revalidateTargets(dest, back);
  redirect(dest);
}
