import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { PageHeader, Card, Table, Empty, Money, Badge } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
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

      <Card>
        {products.length === 0 ? (
          <Empty>Каталог пуст. Добавьте товары, чтобы быстро подставлять их в договоры и показывать на витрине.</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>Товар</th>
                <th>Артикул</th>
                <th className="text-right">Цена</th>
                {owner && <th className="hidden text-right sm:table-cell">Закупка</th>}
                <th className="hidden sm:table-cell">Остаток</th>
                <th>Статус</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {products.map((p) => (
                <tr key={p.id}>
                  <td>
                    <div className="font-medium">{p.name}</div>
                    {p.description ? <div className="muted text-xs">{p.description}</div> : null}
                  </td>
                  <td className="muted text-xs">{p.sku ?? "—"}</td>
                  <td className="text-right font-semibold"><Money v={p.price} /></td>
                  {owner && <td className="muted hidden text-right sm:table-cell"><Money v={p.purchasePrice} /></td>}
                  <td className="muted hidden sm:table-cell">{p.stock == null ? "—" : p.stock + " шт."}</td>
                  <td>
                    <div className="flex flex-wrap gap-1">
                      {!p.active ? <Badge tone="slate">архив</Badge> : <Badge tone="green">активен</Badge>}
                      {p.active && p.inStorefront ? <Badge tone="blue">витрина</Badge> : null}
                    </div>
                  </td>
                  <td className="text-right">
                    <Modal trigger="Изм." title="Редактировать товар" triggerClass="btn-sec btn-sm">
                      <form action={updateProduct.bind(null, p.id)} className="space-y-3">
                        <div>
                          <label className="label">Название *</label>
                          <input name="name" defaultValue={p.name} required className="input" />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="label">Цена продажи, ₽ *</label>
                            <input name="price" defaultValue={(p.price / 100).toString()} inputMode="decimal" required className="input" />
                          </div>
                          {owner && (
                            <div>
                              <label className="label">Закупочная, ₽</label>
                              <input name="purchasePrice" defaultValue={(p.purchasePrice / 100).toString()} inputMode="decimal" className="input" />
                            </div>
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="label">Артикул / категория</label>
                            <input name="sku" defaultValue={p.sku ?? ""} className="input" />
                          </div>
                          <div>
                            <label className="label">Остаток, шт.</label>
                            <input name="stock" type="number" min="0" defaultValue={p.stock ?? ""} className="input" />
                          </div>
                        </div>
                        <div>
                          <label className="label">Описание</label>
                          <input name="description" defaultValue={p.description ?? ""} className="input" />
                        </div>
                        <label className="flex items-center gap-2 text-sm">
                          <input type="checkbox" name="inStorefront" defaultChecked={p.inStorefront} /> Показывать на витрине
                        </label>
                        <label className="flex items-center gap-2 text-sm">
                          <input type="checkbox" name="active" defaultChecked={p.active} /> Активен
                        </label>
                        <SubmitButton>Сохранить</SubmitButton>
                      </form>
                    </Modal>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
