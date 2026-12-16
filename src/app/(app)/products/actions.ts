"use server";
import { prisma } from "@/lib/db";
import { act } from "@/lib/action";
import { audit } from "@/lib/audit";
import { str, opt, money, bool } from "@/lib/form";

function data(fd: FormData) {
  const stock = opt(fd, "stock");
  return { name: str(fd, "name"), description: opt(fd, "description"), sku: opt(fd, "sku"), price: money(fd, "price"), purchasePrice: money(fd, "purchasePrice"), stock: stock == null ? null : parseInt(stock, 10), inStorefront: bool(fd, "inStorefront"), active: true };
}

export async function createProduct(fd: FormData) {
  return act("/products", async (u) => {
    const d = data(fd);
    if (d.price <= 0) throw new Error("Укажите цену");
    if (u.role !== "OWNER") d.purchasePrice = 0;
    const p = await prisma.product.create({ data: { ...d, orgId: u.orgId } });
    await audit(u, "settings.update", "product", p.id, { name: p.name });
  }, { roles: ["OWNER", "MANAGER"], ok: "Товар добавлен" });
}

export async function updateProduct(id: string, fd: FormData) {
  return act("/products", async (u) => {
    const p = await prisma.product.findFirstOrThrow({ where: { id, orgId: u.orgId } });
    const d = data(fd);
    if (u.role !== "OWNER") d.purchasePrice = p.purchasePrice;
    await prisma.product.update({ where: { id: p.id }, data: { ...d, active: bool(fd, "active") } });
  }, { roles: ["OWNER", "MANAGER"] });
}

export async function saveStorefront(fd: FormData) {
  return act("/products", async (u) => {
    const color = opt(fd, "storefrontColor") ?? "#0f766e";
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) throw new Error("Цвет — в формате #RRGGBB");
    await prisma.organization.update({ where: { id: u.orgId }, data: { storefrontEnabled: bool(fd, "storefrontEnabled"), storefrontTitle: opt(fd, "storefrontTitle"), storefrontText: opt(fd, "storefrontText"), storefrontColor: color } });
    await audit(u, "settings.update", "organization", u.orgId, { storefront: true });
  }, { roles: ["OWNER"], ok: "Витрина сохранена" });
}
