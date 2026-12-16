import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { PageHeader, Card } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { ClientForm } from "@/components/ClientForm";
import { createClient } from "../actions";

export const metadata = { title: "Новый клиент" };

export default async function NewClient({ searchParams }: { searchParams: Promise<{ err?: string; next?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser(["OWNER", "MANAGER"]);
  const managers = u.role === "OWNER" ? await prisma.user.findMany({ where: { orgId: u.orgId, active: true, role: { in: ["OWNER", "MANAGER"] } }, select: { id: true, name: true } }) : undefined;
  return (
    <div className="max-w-3xl">
      <Flash err={sp.err} />
      <PageHeader title="Новый клиент" subtitle="После сохранения проверим клиента по общему чёрному списку." />
      <Card><ClientForm action={createClient} managers={managers} next={sp.next} submit={sp.next === "contract" ? "Сохранить и оформить договор" : "Сохранить"} /></Card>
    </div>
  );
}
