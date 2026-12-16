import QRCode from "qrcode";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { PageHeader, Card, Table, Empty, Money, Badge } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
import { CopyButton } from "@/components/CopyButton";
import { appUrl } from "@/lib/url";
import { getPlan } from "@/lib/plans";
import type { Product } from "@prisma/client";
import { createProduct, updateProduct, saveStorefront } from "./actions";

export const metadata = { title: "Товары и витрина" };

function ProductFields({ p, owner }: { p?: Product; owner: boolean }) {
  return (
    <div className="space-y-3">
      <input name="name" required defaultValue={p?.name} placeholder="Название" className="input" />
      <textarea name="description" defaultValue={p?.description ?? ""} placeholder="Описание" className="input" />
      <div className="grid grid-cols-2 gap-2">
        <input name="price" required inputMode="decimal" defaultValue={p ? String(p.price / 100) : ""} placeholder="Цена, ₽" className="input" />
        {owner ? <input name="purchasePrice" inputMode="decimal" defaultValue={p ? String(p.purchasePrice / 100) : ""} placeholder="Закупка, ₽" className="input" /> : <input type="hidden" name="purchasePrice" value="0" />}
        <input name="sku" defaultValue={p?.sku ?? ""} placeholder="Артикул / код 1С" className="input" />
        <input name="stock" type="number" defaultValue={p?.stock ?? ""} placeholder="Остаток (необяз.)" className="input" />
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="inStorefront" defaultChecked={p?.inStorefront ?? true} /> Показывать на витрине</label>
      {p && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={p.active} /> Активен</label>}
    </div>
  );
}

export default async function ProductsPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser(["OWNER", "MANAGER"]);
  const owner = u.role === "OWNER";
  const products = await prisma.product.findMany({ where: { orgId: u.orgId }, orderBy: [{ active: "desc" }, { name: "asc" }] });
  const link = appUrl("/apply/" + u.org.code);
  const qr = await QRCode.toDataURL(link, { margin: 1, width: 320, color: { dark: "#0f172a", light: "#ffffff" } });
  const planOk = getPlan(u.org.plan).storefront;
  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader title="Товары и витрина" subtitle="Каталог для договоров и страница заявок для клиентов"
        actions={<Modal trigger="+ Товар" title="Новый товар"><form action={createProduct}><ProductFields owner={owner} /><div className="mt-3"><SubmitButton>Добавить</SubmitButton></div></form></Modal>} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Каталог" className="lg:col-span-2">
          {products.length === 0 ? <Empty>Товаров нет — добавьте, чтобы выбирать их в договоре и показывать на витрине</Empty> : (
            <Table>
              <thead><tr><th>Товар</th><th>Цена</th>{owner && <th>Закупка</th>}<th>Остаток</th><th>Витрина</th><th></th></tr></thead>
              <tbody>{products.map((p) => (
                <tr key={p.id} className={p.active ? "" : "opacity-50"}>
                  <td className="font-medium">{p.name}{p.sku && <div className="muted text-xs">{p.sku}</div>}</td>
                  <td><Money v={p.price} /></td>
                  {owner && <td><Money v={p.purchasePrice} /></td>}
                  <td>{p.stock ?? "—"}</td>
                  <td>{p.inStorefront ? <Badge tone="green">да</Badge> : <Badge>нет</Badge>}</td>
                  <td className="text-right"><Modal trigger="Изменить" title={p.name} triggerClass="btn-sec btn-sm"><form action={updateProduct.bind(null, p.id)}><ProductFields p={p} owner={owner} /><div className="mt-3"><SubmitButton>Сохранить</SubmitButton></div></form></Modal></td>
                </tr>
              ))}</tbody>
            </Table>
          )}
        </Card>
        <Card title="Витрина магазина">
          {!planOk && <p className="mb-3 rounded-xl bg-amber-50 p-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">Витрина доступна на тарифе «Бизнес» и выше.</p>}
          <p className="muted mb-3 text-sm">Клиент выбирает товар, видит расчёт платежа и отправляет заявку. Повесьте QR-код в зале.</p>
          <img src={qr} alt="QR-код витрины" className="mx-auto mb-3 w-40 rounded-xl border border-slate-200 bg-white p-2" />
          <div className="mb-4 flex flex-wrap justify-center gap-2"><CopyButton text={link} label="Скопировать ссылку" /><a href={link} target="_blank" className="btn-sec btn-sm">Открыть</a><a href={qr} download="vitrina-qr.png" className="btn-sec btn-sm">Скачать QR</a></div>
          {owner && (
            <form action={saveStorefront} className="space-y-3">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="storefrontEnabled" defaultChecked={u.org.storefrontEnabled} /> Витрина включена</label>
              <input name="storefrontTitle" defaultValue={u.org.storefrontTitle ?? ""} placeholder={u.org.name} className="input" />
              <textarea name="storefrontText" defaultValue={u.org.storefrontText ?? ""} placeholder="Короткий текст: условия, адрес магазина" className="input" />
              <label className="flex items-center gap-2 text-sm">Цвет <input type="color" name="storefrontColor" defaultValue={u.org.storefrontColor} className="h-8 w-14 rounded" /></label>
              <SubmitButton className="btn-sec">Сохранить витрину</SubmitButton>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}
