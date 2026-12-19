"use server";
import { prisma } from "@/lib/db";
import { act } from "@/lib/action";
import { audit } from "@/lib/audit";
import { str, opt, money, bool } from "@/lib/form";

function data(fd: FormData) {
  const stock = opt(fd, "stock");
  return {
    name: str(fd, "name"),
    description: opt(fd, "description"),
    sku: opt(fd, "sku"),
    price: money(fd, "price"),
    purchasePrice: money(fd, "purchasePrice"),
    stock: stock == null ? null : parseInt(stock, 10),
    inStorefront: bool(fd, "inStorefront"),
    active: true,
  };
}

export async function createProduct(fd: FormData) {
  return act(
    "/products",
    async (u) => {
      const d = data(fd);
      if (d.price <= 0) throw new Error("Укажите цену");
      if (u.role !== "OWNER") d.purchasePrice = 0;
      const p = await prisma.product.create({ data: { ...d, orgId: u.orgId } });
      await audit(u, "settings.update", "product", p.id, { name: p.name });
    },
    { roles: ["OWNER", "MANAGER"], ok: "Товар добавлен" },
  );
}

export async function updateProduct(id: string, fd: FormData) {
  return act(
    "/products",
    async (u) => {
      const p = await prisma.product.findFirstOrThrow({ where: { id, orgId: u.orgId } });
      const d = data(fd);
      if (d.price <= 0) throw new Error("Укажите цену");
      if (u.role !== "OWNER") d.purchasePrice = p.purchasePrice;
      await prisma.product.update({ where: { id: p.id }, data: { ...d, active: bool(fd, "active") } });
    },
    { roles: ["OWNER", "MANAGER"], ok: "Товар обновлён" },
  );
}
