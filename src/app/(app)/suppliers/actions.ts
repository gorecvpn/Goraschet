"use server";
import { prisma } from "@/lib/db";
import { act } from "@/lib/action";
import { audit } from "@/lib/audit";
import { str, opt, money, date, bool } from "@/lib/form";
import { normalizePhone } from "@/lib/normalize";

export async function saveSupplier(id: string | null, fd: FormData) {
  return act("/suppliers", async (u) => {
    const data = { name: str(fd, "name"), phone: opt(fd, "phone") ? normalizePhone(opt(fd, "phone")) : null, notes: opt(fd, "notes") };
    if (id) {
      const s = await prisma.supplier.findFirstOrThrow({ where: { id, orgId: u.orgId } });
      await prisma.supplier.update({ where: { id: s.id }, data: { ...data, archived: bool(fd, "archived") } });
      await audit(u, "supplier.update", "supplier", s.id, { name: data.name });
    } else {
      const s = await prisma.supplier.create({ data: { orgId: u.orgId, ...data } });
      await audit(u, "supplier.create", "supplier", s.id, { name: s.name });
    }
  }, { roles: ["OWNER"], ok: "Сохранено" });
}

/** Оплата поставщику: расход из кассы, уменьшает долг. */
export async function paySupplier(id: string, fd: FormData) {
  return act("/suppliers", async (u) => {
    const s = await prisma.supplier.findFirstOrThrow({ where: { id, orgId: u.orgId } });
    const b = await prisma.cashbox.findFirstOrThrow({ where: { id: str(fd, "cashboxId"), orgId: u.orgId, archived: false } });
    const amount = money(fd, "amount");
    if (amount <= 0) throw new Error("Сумма должна быть больше нуля");
    const t = await prisma.cashTransaction.create({ data: { orgId: u.orgId, cashboxId: b.id, supplierId: s.id, type: "SUPPLIER_PAYMENT", amount: -amount, date: date(fd, "date"), note: opt(fd, "note") ?? "Оплата поставщику: " + s.name, userId: u.id } });
    await audit(u, "supplier.payment", "supplier", s.id, { amount, tx: t.id });
  }, { roles: ["OWNER"], ok: "Оплата поставщику записана" });
}
