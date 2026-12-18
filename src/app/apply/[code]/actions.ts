"use server";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { isRedirectError } from "next/dist/client/components/redirect-error";
import { prisma } from "@/lib/db";
import { createApplication } from "@/lib/applications";
import { errorMessage } from "@/lib/action";
import { parseRub } from "@/lib/money";
import { canWrite } from "@/lib/subscription";
import { getPlan } from "@/lib/plans";

/** Срок с витрины: целое число месяцев от 1 до 60 (кнопки 4/6/12/24 или ручной ввод); пустое/неверное — 6. */
function clampTermMonths(n: number): number {
  if (!Number.isFinite(n) || n < 1) return 6;
  return Math.min(60, Math.round(n));
}

const hits = new Map<string, number[]>();

export async function submitStorefront(code: string, fd: FormData) {
  const back = "/apply/" + code;
  try {
    const org = await prisma.organization.findUnique({ where: { code } });
    if (!org || !org.storefrontEnabled || !canWrite(org) || !getPlan(org.plan).storefront) throw new Error("Витрина недоступна");
    const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
    const now = Date.now();
    const list = (hits.get(ip) ?? []).filter((t) => t > now - 3600000);
    if (list.length >= 5) throw new Error("Слишком много заявок. Попробуйте позже.");
    hits.set(ip, [...list, now]);
    if ((fd.get("website") ?? "").toString()) throw new Error("Ошибка отправки"); // ловушка для ботов
    if (fd.get("consent") !== "on") throw new Error("Нужно согласие на обработку персональных данных");
    const productId = (fd.get("productId") ?? "").toString();
    const product = productId ? await prisma.product.findFirst({ where: { id: productId, orgId: org.id, active: true, inStorefront: true } }) : null;
    const price = product ? product.price : parseRub((fd.get("price") ?? "").toString());
    await createApplication(org, {
      source: "FORM",
      fullName: (fd.get("fullName") ?? "").toString().slice(0, 200),
      phone: (fd.get("phone") ?? "").toString(),
      monthlyIncome: fd.get("income") ? parseRub(fd.get("income")!.toString()) : null,
      productName: product?.name ?? (fd.get("productName") ?? "").toString().slice(0, 200),
      items: product ? [{ name: product.name, quantity: 1, price: product.price, externalId: product.sku }] : [],
      price,
      downPayment: parseRub((fd.get("down") ?? "0").toString()),
      termMonths: clampTermMonths(parseInt((fd.get("term") ?? "6").toString(), 10)),
      note: (fd.get("note") ?? "").toString().slice(0, 1000) || null,
    });
  } catch (e) {
    if (isRedirectError(e)) throw e;
    redirect(back + "?err=" + encodeURIComponent(errorMessage(e)));
  }
  redirect(back + "?sent=1");
}
