import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { PageHeader, Card, Table, Empty, Badge, Money } from "@/components/ui";
import { Flash } from "@/components/Flash";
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
  const status = sp.status ?? "OPEN";
  const where =
    status === "OPEN"
      ? { status: { in: ["NEW", "IN_REVIEW", "NEEDS_INFO", "APPROVED"] as ApplicationStatus[] } }
      : status === "ALL"
        ? {}
        : { status: status as ApplicationStatus };

  const apps = await prisma.application.findMany({
    where: { orgId: u.orgId, ...where },
    orderBy: { createdAt: "desc" },
    take: 300,
  });

  const tabs = [
    ["OPEN", "В работе"],
    ["CONTRACTED", "Оформлены"],
    ["REJECTED", "Отказ"],
    ["CANCELLED", "Отозваны"],
    ["ALL", "Все"],
  ];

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

      <div className="no-print mb-3 flex flex-wrap gap-1.5">
        {tabs.map(([k, l]) => (
          <Link
            key={k}
            href={"/applications?status=" + k}
            className={
              "whitespace-nowrap rounded-xl px-3 py-1.5 text-sm font-medium transition " +
              (status === k
                ? "bg-brand-700 text-white shadow-sm"
                : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800")
            }
          >
            {l}
          </Link>
        ))}
      </div>

      <Card>
        {apps.length === 0 ? (
          <Empty>Заявок нет</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>Когда</th>
                <th>Заявитель</th>
                <th>Товар</th>
                <th>Платёж</th>
                <th>Скоринг</th>
                <th>Источник</th>
                <th>Статус</th>
              </tr>
            </thead>
            <tbody>
              {apps.map((a) => (
                <tr key={a.id}>
                  <td className="whitespace-nowrap text-xs">{formatDateTime(a.createdAt)}</td>
                  <td>
                    <Link className="link font-medium" href={"/applications/" + a.id}>{a.fullName}</Link>
                    <div className="muted text-xs">{formatPhone(a.phone)}</div>
                  </td>
                  <td>
                    {a.productName}
                    <div className="muted text-xs"><Money v={a.price} /> · {a.termMonths} мес.</div>
                  </td>
                  <td><Money v={a.monthly} /></td>
                  <td>
                    {a.score != null ? (
                      <Badge tone={a.score >= 70 ? "green" : a.score >= 40 ? "amber" : "red"}>{a.score}</Badge>
                    ) : "—"}
                  </td>
                  <td className="muted text-xs">
                    {a.source === "FORM" ? "витрина" : a.source === "API" ? "API" : "вручную"}
                  </td>
                  <td><Badge tone={TONE[a.status]}>{APP_STATUS_LABEL[a.status]}</Badge></td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
