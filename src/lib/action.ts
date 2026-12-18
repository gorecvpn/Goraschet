import "server-only";
import { redirect } from "next/navigation";
import { isRedirectError } from "next/dist/client/components/redirect-error";
import { Prisma, type PlatformAdmin, type Role } from "@prisma/client";
import { requireUser, type CurrentUser } from "./auth";
import { requirePlatformAdmin } from "./adminAuth";
import { assertAdminPermission, type AdminPermission } from "./adminRbac";
import { assertWritable, assertRole } from "./access";

function withParam(url: string, k: string, v: string) {
  const [pathAndQuery, hash] = url.split("#");
  const [pathname, query = ""] = pathAndQuery.split("?");
  const sp = new URLSearchParams(query);
  sp.delete("ok");
  sp.delete("err");
  sp.set(k, v);
  const qs = sp.toString();
  return pathname + (qs ? "?" + qs : "") + (hash ? "#" + hash : "");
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
 * Обёртка для серверных действий: проверяет вход, роль и подписку,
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
    if (!opts.readonly) assertWritable(u);
    const r = await fn(u);
    dest = withParam(r ?? back, "ok", opts.ok ?? "Сохранено");
  } catch (e) {
    if (isRedirectError(e)) throw e;
    dest = withParam(back, "err", errorMessage(e));
  }
  redirect(dest);
}

/**
 * Обёртка для серверных действий панели супер-админа (PlatformAdmin).
 */
export async function adminAct(
  back: string,
  fn: (admin: PlatformAdmin) => Promise<string | void>,
  opts: { ok?: string; permission?: AdminPermission } = {},
): Promise<never> {
  const admin = await requirePlatformAdmin();
  let dest: string;
  try {
    if (opts.permission) assertAdminPermission(admin.role, opts.permission);
    const r = await fn(admin);
    dest = withParam(r ?? back, "ok", opts.ok ?? "Сохранено");
  } catch (e) {
    if (isRedirectError(e)) throw e;
    dest = withParam(back, "err", errorMessage(e));
  }
  redirect(dest);
}
