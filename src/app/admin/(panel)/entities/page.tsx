import { redirect } from "next/navigation";

export default async function AdminEntitiesRedirectPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; orgId?: string; q?: string }>;
}) {
  const sp = await searchParams;
  const params = new URLSearchParams();
  if (sp.orgId) params.set("orgId", sp.orgId);
  if (sp.q) params.set("q", sp.q);
  const qs = params.toString() ? "?" + params.toString() : "";

  if (sp.tab === "clients") redirect("/admin/clients" + qs);
  if (sp.tab === "payments") redirect("/admin/payments" + qs);
  if (sp.tab === "investors") redirect("/admin/finance" + qs + "#investors");
  if (sp.tab === "suppliers") redirect("/admin/finance" + qs + "#suppliers");
  if (sp.tab === "cashboxes") redirect("/admin/finance" + qs + "#cashboxes");
  redirect("/admin/finance" + qs);
}
