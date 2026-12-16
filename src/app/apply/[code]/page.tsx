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
      <div className="mb-6 rounded-3xl p-6 text-white shadow-xl" style={{ background: "linear-gradient(135deg, " + org.storefrontColor + ", #0f172a)" }}>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Купить в рассрочку</h1>
        <p className="mt-2 text-sm opacity-90">{org.storefrontText || "Наценка известна сразу и не меняется. Без процентов и штрафов."}</p>
      </div>
      {sp.sent ? (
        <div className="card page-enter text-center">
          <div className="text-4xl">✓</div>
          <h2 className="mt-2 text-xl font-semibold">Заявка отправлена</h2>
          <p className="muted mt-1 text-sm">Мы свяжемся с вами в ближайшее время.</p>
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
