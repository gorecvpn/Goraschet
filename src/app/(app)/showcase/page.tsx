import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { PageHeader, Card, Badge, Money, Empty } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { CopyButton } from "@/components/CopyButton";
import { QrCodeSvg } from "@/components/QrCodeSvg";
import { SubmitButton } from "@/components/SubmitButton";
import { appUrl } from "@/lib/url";
import { saveStorefront, rotateRequisite } from "./actions";

export const metadata = { title: "Витрина" };

export default async function ShowcasePage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser(["OWNER", "MANAGER"]);
  const products = await prisma.product.findMany({
    where: { orgId: u.orgId, active: true, inStorefront: true },
    orderBy: { name: "asc" },
  });

  const link = appUrl("/apply/" + u.org.code);
  const reqs = u.org.requisites;
  const activeIdx = reqs.length ? u.org.requisitesIndex % reqs.length : -1;

  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader
        title="Витрина"
        subtitle="Публичная страница заявок на рассрочку для клиентов"
        actions={
          <div className="flex gap-2">
            <CopyButton text={link} label="Скопировать ссылку" />
            <a href={link} target="_blank" rel="noopener noreferrer" className="btn">Открыть витрину</a>
          </div>
        }
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Страница для клиентов">
          <p className="muted mb-4 text-sm">
            Заявки с витрины сразу попадают в раздел «Заявки» со скорингом и проверкой по чёрному списку.
          </p>
          <div className="mb-4 flex flex-col items-center gap-2 rounded-2xl border border-[#0f2d1e]/[0.07] bg-[#f7faf8] p-4 dark:border-emerald-400/10 dark:bg-white/[0.02]">
            <QrCodeSvg value={link} size={140} />
            <div className="muted break-all text-center text-xs">{link}</div>
          </div>
          <form action={saveStorefront} className="space-y-3">
            <label className="flex items-center gap-2 text-sm font-medium">
              <input type="checkbox" name="storefrontEnabled" defaultChecked={u.org.storefrontEnabled} />
              Витрина открыта для клиентов
            </label>
            <div>
              <label className="label">Заголовок</label>
              <input name="storefrontTitle" defaultValue={u.org.storefrontTitle ?? ""} placeholder={u.org.name} className="input" />
            </div>
            <div>
              <label className="label">Пояснение / условия</label>
              <textarea name="storefrontText" rows={3} defaultValue={u.org.storefrontText ?? ""} placeholder="Рассрочка без процентов и штрафов. Одобрение за 10 минут." className="input" />
            </div>
            <SubmitButton>Сохранить витрину</SubmitButton>
          </form>
        </Card>

        <div className="space-y-4">
          <Card
            title="Товары на витрине"
            actions={<Link href="/products" className="link text-sm">Каталог</Link>}
          >
            {products.length === 0 ? (
              <Empty>Нет товаров с отметкой «на витрине». Клиенты всё равно смогут указать товар вручную.</Empty>
            ) : (
              <ul className="divide-y divide-[#0f2d1e]/[0.07] dark:divide-emerald-400/10">
                {products.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-2 py-2.5 text-sm first:pt-0 last:pb-0">
                    <span className="font-medium">{p.name}</span>
                    <Money v={p.price} className="font-semibold" />
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card
            title="Ротация реквизитов для оплаты"
            actions={<Link href="/reminders" className="link text-sm">Настроить</Link>}
          >
            <p className="muted mb-3 text-sm">
              Реквизиты по очереди подставляются в напоминания и кабинет клиента.
            </p>
            {reqs.length === 0 ? (
              <Empty>Реквизиты для оплаты ещё не добавлены (настраиваются в разделе «Напоминания»).</Empty>
            ) : (
              <div className="space-y-3">
                <ul className="divide-y divide-[#0f2d1e]/[0.07] dark:divide-emerald-400/10">
                  {reqs.map((r, i) => (
                    <li key={i} className="flex items-center justify-between gap-2 py-2 text-sm first:pt-0 last:pb-0">
                      <span className={i === activeIdx ? "font-semibold" : "muted"}>{r}</span>
                      {i === activeIdx ? <Badge tone="green">сейчас</Badge> : null}
                    </li>
                  ))}
                </ul>
                {reqs.length > 1 && (
                  <form action={rotateRequisite}>
                    <SubmitButton className="btn-sec btn-sm">Следующий реквизит</SubmitButton>
                  </form>
                )}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
