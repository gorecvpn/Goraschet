import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { PublicShell } from "@/components/PublicShell";
import { Card, Money } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { RuPhoneInput } from "@/components/RuPhoneInput";
import { SubmitButton } from "@/components/SubmitButton";
import { submitStorefrontApplication } from "./actions";

export const dynamic = "force-dynamic";

export default async function PublicStorefrontPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ sent?: string; err?: string; product?: string }>;
}) {
  const { code } = await params;
  const sp = await searchParams;
  const org = await prisma.organization.findUnique({ where: { code } });
  if (!org) notFound();

  const products = org.storefrontEnabled
    ? await prisma.product.findMany({
        where: { orgId: org.id, active: true, inStorefront: true },
        orderBy: { name: "asc" },
      })
    : [];

  const picked = sp.product ? products.find((p) => p.id === sp.product) ?? null : null;

  return (
    <PublicShell org={org.storefrontTitle || org.name}>
      <Flash err={sp.err} ok={sp.sent ? "Заявка отправлена! Мы скоро свяжемся с вами." : undefined} />

      <div className="mb-5">
        <h1 className="text-2xl font-bold tracking-tight">{org.storefrontTitle || org.name}</h1>
        <p className="muted mt-1 text-sm">
          {org.storefrontText || "Заявка на рассрочку без процентов и штрафов (Мурабаха)."}
        </p>
      </div>

      {!org.storefrontEnabled ? (
        <Card>
          <p className="muted text-sm">Приём заявок через витрину временно закрыт. Обратитесь к менеджеру напрямую.</p>
        </Card>
      ) : (
        <div className="space-y-4">
          {products.length > 0 && (
            <Card title="Выберите товар">
              <div className="grid gap-2 sm:grid-cols-2">
                {products.map((p) => (
                  <a
                    key={p.id}
                    href={"/apply/" + encodeURIComponent(code) + "?product=" + encodeURIComponent(p.id)}
                    className={
                      "flex items-center justify-between rounded-2xl border p-3 text-sm transition " +
                      (picked?.id === p.id
                        ? "border-emerald-600 bg-emerald-50/70 dark:border-emerald-400 dark:bg-emerald-950/30"
                        : "border-[#0f2d1e]/10 hover:border-emerald-500/40 dark:border-emerald-400/15")
                    }
                  >
                    <span className="font-medium">{p.name}</span>
                    <Money v={p.price} className="shrink-0 font-semibold" />
                  </a>
                ))}
              </div>
            </Card>
          )}

          <Card title="Заявка на рассрочку">
            <form action={submitStorefrontApplication.bind(null, code)} className="space-y-3">
              <input type="text" name="website" tabIndex={-1} autoComplete="off" className="hidden" />
              {picked && <input type="hidden" name="productId" value={picked.id} />}
              <div>
                <label className="label">Ваше ФИО *</label>
                <input name="fullName" required className="input" placeholder="Иванов Иван Иванович" />
              </div>
              <div>
                <label className="label">Телефон *</label>
                <RuPhoneInput name="phone" required />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="label">Товар *</label>
                  <input
                    name="productName"
                    required={!picked}
                    defaultValue={picked?.name ?? ""}
                    readOnly={Boolean(picked)}
                    className="input"
                    placeholder="Название товара"
                  />
                </div>
                <div>
                  <label className="label">Цена товара, ₽ *</label>
                  <input
                    name="price"
                    inputMode="decimal"
                    required={!picked}
                    defaultValue={picked ? (picked.price / 100).toString() : ""}
                    readOnly={Boolean(picked)}
                    className="input"
                    placeholder="50000"
                  />
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="label">Первый взнос, ₽</label>
                  <input name="down" inputMode="decimal" defaultValue="0" className="input" />
                </div>
                <div>
                  <label className="label">Срок, мес. *</label>
                  <input name="term" type="number" min="1" max="60" defaultValue="6" required className="input" />
                </div>
                <div>
                  <label className="label">Доход в месяц, ₽</label>
                  <input name="income" inputMode="decimal" className="input" placeholder="Необязательно" />
                </div>
              </div>
              <div>
                <label className="label">Комментарий</label>
                <input name="note" className="input" placeholder="Удобное время для звонка или детали" />
              </div>
              <label className="flex items-start gap-2 text-xs">
                <input type="checkbox" name="consent" required className="mt-0.5" />
                <span>Даю согласие на обработку персональных данных и проверку по списку неплательщиков.</span>
              </label>
              <SubmitButton className="btn w-full">Отправить заявку</SubmitButton>
            </form>
          </Card>
        </div>
      )}
    </PublicShell>
  );
}
