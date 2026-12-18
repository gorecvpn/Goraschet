import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { PublicShell } from "@/components/PublicShell";
import { Flash } from "@/components/Flash";
import { StorefrontForm } from "@/components/StorefrontForm";
import { canWrite } from "@/lib/subscription";
import { getPlan } from "@/lib/plans";
import { submitStorefront } from "./actions";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const org = await prisma.organization.findUnique({ where: { code } });
  return { title: org ? (org.storefrontTitle || org.name) + " — рассрочка" : "Витрина" };
}

export default async function Storefront({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ err?: string; sent?: string }> }) {
  const { code } = await params;
  const sp = await searchParams;
  const org = await prisma.organization.findUnique({ where: { code } });
  if (!org || !org.storefrontEnabled || !canWrite(org) || !getPlan(org.plan).storefront) notFound();
  const [products, tariffs] = await Promise.all([
    prisma.product.findMany({ where: { orgId: org.id, active: true, inStorefront: true }, select: { id: true, name: true, description: true, price: true }, orderBy: { name: "asc" } }),
    prisma.tariff.findMany({ where: { orgId: org.id, active: true } }),
  ]);
  return (
    <PublicShell org={org.storefrontTitle || org.name}>
      <div className="sber-banner mb-6 p-6 sm:p-8" style={{ background: "linear-gradient(135deg, #09241b 0%, " + org.storefrontColor + " 100%)" }}>
        <div className="relative z-10">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-block rounded-full bg-white/15 px-3 py-1 text-xs font-semibold text-emerald-100 backdrop-blur">
              Рассрочка Мурабаха · 0% · без штрафов и пеней
            </span>
            {org.phone && (
              <a href={"tel:+" + org.phone} className="inline-block rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-white/90 backdrop-blur hover:bg-white/20">
                +{org.phone}
              </a>
            )}
          </div>
          <h1 className="mt-3 text-2xl font-extrabold tracking-tight sm:text-3xl">Купить в рассрочку</h1>
          <p className="mt-2 max-w-xl text-sm text-white/85">{org.storefrontText || "Наценка фиксируется сразу при оформлении и не меняется. Ежемесячные платежи без процентов, штрафов и пеней."}</p>
        </div>
      </div>
      {sp.sent ? (
        <div className="card page-enter py-10 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#dcfce7] text-2xl font-bold text-[#138a40]">✓</div>
          <h2 className="mt-4 text-xl font-bold">Заявка отправлена</h2>
          <p className="muted mt-1 text-sm">Мы свяжемся с вами в ближайшее время для подтверждения условий.</p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            {org.phone && (
              <a href={"tel:+" + org.phone} className="btn-sec btn-sm">Позвонить: +{org.phone}</a>
            )}
            <a href={"/apply/" + code} className="btn btn-sm">Отправить ещё одну заявку</a>
          </div>
        </div>
      ) : (
        <div className="card">
          <Flash err={sp.err} />
          <StorefrontForm action={submitStorefront.bind(null, code)} products={products} tariffs={tariffs} roundTo={org.roundTo} color={org.storefrontColor} />
        </div>
      )}
    </PublicShell>
  );
}
