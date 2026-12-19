import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
import { canSeeFinance } from "@/lib/access";
import { ProductsList, type ProductRow } from "@/components/lists/ProductsList";
import { createProduct, updateProduct } from "./actions";

export const metadata = { title: "Товары" };

export default async function ProductsPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser(["OWNER", "MANAGER"]);
  const owner = u.role === "OWNER";
  const products = await prisma.product.findMany({
    where: { orgId: u.orgId },
    orderBy: [{ active: "desc" }, { name: "asc" }],
  });

  const rows: ProductRow[] = products.map((p) => ({
    id: p.id,
    name: p.name,
    sku: p.sku ?? "",
    description: p.description ?? "",
    price: p.price,
    purchasePrice: canSeeFinance(u) ? p.purchasePrice : 0,
    stock: p.stock,
    inStorefront: p.inStorefront,
    active: p.active,
  }));

  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader
        title="Товары"
        subtitle={products.filter((p) => p.active).length + " активных в каталоге"}
        actions={
          <div className="flex gap-2">
            <Link href="/showcase" className="btn-sec">Витрина</Link>
            <Modal trigger="+ Товар" title="Новый товар">
              <form action={createProduct} className="space-y-3">
                <div>
                  <label className="label">Название *</label>
                  <input name="name" required className="input" placeholder="Например, iPhone 16 Pro 256 ГБ" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="label">Цена продажи, ₽ *</label>
                    <input name="price" inputMode="decimal" required className="input" />
                  </div>
                  {owner && (
                    <div>
                      <label className="label">Закупочная, ₽</label>
                      <input name="purchasePrice" inputMode="decimal" defaultValue="0" className="input" />
                    </div>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="label">Артикул / категория</label>
                    <input name="sku" className="input" />
                  </div>
                  <div>
                    <label className="label">Остаток, шт.</label>
                    <input name="stock" type="number" min="0" className="input" />
                  </div>
                </div>
                <div>
                  <label className="label">Описание</label>
                  <input name="description" className="input" />
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="inStorefront" defaultChecked /> Показывать на витрине
                </label>
                <SubmitButton>Добавить товар</SubmitButton>
              </form>
            </Modal>
          </div>
        }
      />

      <ProductsList rows={rows} owner={owner} updateProduct={updateProduct} />
    </div>
  );
}
