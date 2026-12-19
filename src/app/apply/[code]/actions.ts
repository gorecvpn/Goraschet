"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { isRedirectError } from "next/dist/client/components/redirect-error";
import { prisma } from "@/lib/db";
import { createApplication, clampTermMonths } from "@/lib/applications";
import { parseRub } from "@/lib/money";

const hits = new Map<string, number[]>();

export async function submitStorefrontApplication(code: string, fd: FormData) {
  const back = "/apply/" + encodeURIComponent(code);
  try {
    const org = await prisma.organization.findUnique({ where: { code } });
    if (!org || !org.storefrontEnabled) throw new Error("Витрина сейчас закрыта");

    const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
    const now = Date.now();
    const list = (hits.get(ip) ?? []).filter((t) => t > now - 3600000);
    if (list.length >= 10) throw new Error("Слишком много заявок. Попробуйте позже.");
    hits.set(ip, [...list, now]);

    if ((fd.get("website") ?? "").toString()) throw new Error("Ошибка отправки");
    if (fd.get("consent") !== "on") throw new Error("Нужно согласие на обработку данных");

    const productId = (fd.get("productId") ?? "").toString();
    const product = productId
      ? await prisma.product.findFirst({ where: { id: productId, orgId: org.id, active: true, inStorefront: true } })
      : null;
    const price = product ? product.price : parseRub((fd.get("price") ?? "").toString());
    const downRaw = (fd.get("down") ?? "0").toString().trim();
    const downPayment = downRaw ? parseRub(downRaw) : 0;
    const incomeRaw = (fd.get("income") ?? "").toString().trim();
    const monthlyIncome = incomeRaw ? parseRub(incomeRaw) : null;

    await createApplication(org, {
      source: "FORM",
      fullName: (fd.get("fullName") ?? "").toString().slice(0, 200),
      phone: (fd.get("phone") ?? "").toString(),
      monthlyIncome,
      productName: product?.name ?? (fd.get("productName") ?? "").toString().slice(0, 200),
      items: product ? [{ name: product.name, quantity: 1, price: product.price, externalId: product.sku }] : [],
      price,
      downPayment,
      termMonths: clampTermMonths(parseInt((fd.get("term") ?? "6").toString(), 10)),
      note: (fd.get("note") ?? "").toString().slice(0, 1000) || null,
    });
  } catch (e) {
    if (isRedirectError(e)) throw e;
    redirect(back + "?err=" + encodeURIComponent(e instanceof Error ? e.message : "Ошибка отправки"));
  }
  redirect(back + "?sent=1");
}
