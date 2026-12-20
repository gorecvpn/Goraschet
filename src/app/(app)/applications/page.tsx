import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { applicationScope } from "@/lib/access";
import { PageHeader } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { ApplicationsList, type ApplicationRow } from "@/components/lists/ApplicationsList";
import { APP_STATUS_LABEL } from "@/lib/applications";
import { formatDateTime } from "@/lib/dates";
import { formatPhone } from "@/lib/normalize";
import type { ApplicationStatus } from "@prisma/client";

export const metadata = { title: "Заявки" };

const TONE: Record<ApplicationStatus, "slate" | "green" | "red" | "amber" | "blue"> = {
  NEW: "blue",
  IN_REVIEW: "amber",
  NEEDS_INFO: "amber",
  APPROVED: "green",
  REJECTED: "red",
  CANCELLED: "slate",
  CONTRACTED: "green",
};

export default async function ApplicationsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; ok?: string; err?: string }>;
}) {
  const sp = await searchParams;
  const u = await requireUser(["OWNER", "MANAGER"]);

  const apps = await prisma.application.findMany({
    where: applicationScope(u),
    orderBy: { createdAt: "desc" },
    take: 500,
  });

  const rows: ApplicationRow[] = apps.map((a) => ({
    id: a.id,
    createdAtLabel: formatDateTime(a.createdAt),
    createdAtMs: a.createdAt.getTime(),
    fullName: a.fullName,
    phone: a.phone,
    phoneFmt: formatPhone(a.phone),
    productName: a.productName,
    price: a.price,
    termMonths: a.termMonths,
    monthly: a.monthly,
    score: a.score,
    sourceLabel: a.source === "FORM" ? "витрина" : a.source === "API" ? "API" : "вручную",
    status: a.status,
    statusLabel: APP_STATUS_LABEL[a.status],
    statusTone: TONE[a.status],
  }));

  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader
        title="Заявки"
        subtitle="С витрины, по API и вручную"
        actions={
          <div className="flex gap-2">
            <Link href="/showcase" className="btn-sec">Витрина</Link>
            <Link href="/applications/new" className="btn">+ Заявка</Link>
          </div>
        }
      />

      <ApplicationsList rows={rows} initialStatus={sp.status ?? "OPEN"} />
    </div>
  );
}
