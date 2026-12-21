import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { clientScope, cashboxScope, canSeeFinance } from "@/lib/access";
import { checkBlacklist } from "@/lib/blacklist";
import { PageHeader } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { BlacklistAlert } from "@/components/BlacklistAlert";
import { ContractForm } from "@/components/ContractForm";
import { toISODate, todayDate } from "@/lib/dates";
import { parseRub } from "@/lib/money";
import { createContractResultAction } from "../actions";

export const metadata = { title: "Новый договор" };

type SP = { clientId?: string; applicationId?: string; err?: string; price?: string; down?: string; term?: string; markup?: string };

export default async function NewContract({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const u = await requireUser(["OWNER", "MANAGER"]);
  const finance = canSeeFinance(u);
  const app = sp.applicationId ? await prisma.application.findFirst({ where: { id: sp.applicationId, orgId: u.orgId } }) : null;
  let clientId = sp.clientId || undefined;
  if (app && !clientId) {
    const existing = await prisma.client.findFirst({ where: { orgId: u.orgId, phone: app.phone } });
    clientId = existing?.id;
  }
  const [client, clients, tariffs, cashboxes, investors, managers, products, suppliers, stages] = await Promise.all([
    clientId ? prisma.client.findFirst({ where: { id: clientId, ...clientScope(u) } }) : null,
    prisma.client.findMany({ where: clientScope(u), orderBy: { fullName: "asc" }, select: { id: true, fullName: true, phone: true }, take: 2000 }),
    prisma.tariff.findMany({ where: { orgId: u.orgId, active: true }, orderBy: { minMonths: "asc" } }),
    prisma.cashbox.findMany({ where: cashboxScope(u), select: { id: true, name: true } }),
    finance ? prisma.investor.findMany({ where: { orgId: u.orgId, archived: false }, select: { id: true, name: true } }) : [],
    u.role === "OWNER" ? prisma.user.findMany({ where: { orgId: u.orgId, active: true, role: { in: ["OWNER", "MANAGER"] } }, select: { id: true, name: true } }) : [],
    prisma.product.findMany({ where: { orgId: u.orgId, active: true }, select: { id: true, name: true, price: true, purchasePrice: true }, orderBy: { name: "asc" } }),
    finance ? prisma.supplier.findMany({ where: { orgId: u.orgId, archived: false }, select: { id: true, name: true }, orderBy: { name: "asc" } }) : [],
    prisma.contractStage.findMany({ where: { orgId: u.orgId }, select: { id: true, name: true }, orderBy: { position: "asc" } }),
  ]);
  const hits = client && u.org.blacklistEnabled ? await checkBlacklist(u.orgId, client.phone, client.passport) : [];
  const safe = (s?: string) => { try { return s ? parseRub(s) : undefined; } catch { return undefined; } };
  const prefill = app
    ? { productName: app.productName, price: app.price, downPayment: app.downPayment, termMonths: app.termMonths, markupBp: app.markupBp || undefined, applicationId: app.id, items: JSON.stringify(app.items), guarantors: (app.guarantors as { fullName: string; phone: string; relation?: string }[]) ?? [] }
    : { price: safe(sp.price), downPayment: safe(sp.down), termMonths: sp.term ? parseInt(sp.term, 10) : undefined, markupBp: sp.markup ? Math.round(parseFloat(sp.markup) * 100) : undefined };
  return (
    <div>
      <Flash err={sp.err} />
      <BlacklistAlert hits={hits} />
      <PageHeader
        title="Новый договор"
        subtitle={client ? <>Клиент: <Link className="link" href={"/clients/" + client.id}>{client.fullName}</Link></> : app ? "По заявке: " + app.fullName + " — сначала создайте клиента" : "Выберите клиента или создайте нового"}
        actions={!client && <Link href="/clients/new?next=contract" className="btn-sec">+ Новый клиент</Link>}
      />
      <ContractForm
        action={createContractResultAction}
        clients={(() => {
          const list = clients.map((c) => ({ id: c.id, name: c.fullName, phone: c.phone }));
          if (client && !list.some((c) => c.id === client.id)) list.unshift({ id: client.id, name: client.fullName, phone: client.phone });
          return list;
        })()}
        clientId={client?.id}
        tariffs={tariffs}
        cashboxes={cashboxes}
        investors={investors}
        suppliers={suppliers}
        stages={stages}
        investorMode={u.org.investorMode}
        managers={managers}
        products={products}
        finance={finance}
        roundTo={u.org.roundTo}
        today={toISODate(todayDate())}
        blacklistWarning={hits.some((h) => !h.own)}
        prefill={prefill}
      />
    </div>
  );
}
