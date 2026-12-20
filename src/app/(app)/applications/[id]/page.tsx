import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { applicationScope } from "@/lib/access";
import { checkBlacklist } from "@/lib/blacklist";
import { PageHeader, Card, Badge, Money } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { BlacklistAlert } from "@/components/BlacklistAlert";
import { SubmitButton } from "@/components/SubmitButton";
import { APP_STATUS_LABEL } from "@/lib/applications";
import { formatDateTime } from "@/lib/dates";
import { formatBp } from "@/lib/money";
import { formatPhone } from "@/lib/normalize";
import { changeApplicationStatus, convertApplicationToContract } from "../actions";
import type { ApplicationStatus } from "@prisma/client";

const TONE: Record<ApplicationStatus, "slate" | "green" | "red" | "amber" | "blue"> = {
  NEW: "blue",
  IN_REVIEW: "amber",
  NEEDS_INFO: "amber",
  APPROVED: "green",
  REJECTED: "red",
  CANCELLED: "slate",
  CONTRACTED: "green",
};

export default async function ApplicationDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const u = await requireUser(["OWNER", "MANAGER"]);
  const a = await prisma.application.findFirst({
    where: { id, ...applicationScope(u) },
    include: { contract: { select: { id: true, number: true } } },
  });
  if (!a) notFound();

  const hits = u.org.blacklistEnabled ? await checkBlacklist(u.orgId, a.phone, a.passport) : [];
  const open = ["NEW", "IN_REVIEW", "NEEDS_INFO", "APPROVED"].includes(a.status);
  const guarantors = (Array.isArray(a.guarantors) ? a.guarantors : []) as { fullName: string; phone: string; relation?: string }[];

  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <BlacklistAlert hits={hits} />
      <PageHeader
        title={a.fullName}
        subtitle={formatPhone(a.phone) + " · " + formatDateTime(a.createdAt)}
        actions={
          <div className="flex items-center gap-2">
            <Badge tone={TONE[a.status]}>{APP_STATUS_LABEL[a.status]}</Badge>
            <Link href="/applications" className="btn-sec btn-sm">К списку</Link>
          </div>
        }
      />

      <div className="grid gap-4 lg:grid-cols-[1.3fr_0.7fr]">
        <Card title="Данные заявки">
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div><dt className="muted text-xs">Товар</dt><dd className="font-medium">{a.productName}</dd></div>
            <div><dt className="muted text-xs">Цена товара</dt><dd className="font-semibold"><Money v={a.price} /></dd></div>
            <div><dt className="muted text-xs">Первый взнос</dt><dd><Money v={a.downPayment} /></dd></div>
            <div><dt className="muted text-xs">Срок и наценка</dt><dd>{a.termMonths} мес. · {formatBp(a.markupBp)} за весь срок</dd></div>
            <div><dt className="muted text-xs">Итого к оплате</dt><dd className="font-semibold"><Money v={a.price + a.markup} /></dd></div>
            <div><dt className="muted text-xs">Ежемесячный платёж</dt><dd className="font-semibold"><Money v={a.monthly} /></dd></div>
            {a.monthlyIncome != null && <div><dt className="muted text-xs">Доход в месяц</dt><dd><Money v={a.monthlyIncome} /></dd></div>}
            {a.passport && <div><dt className="muted text-xs">Паспорт</dt><dd>{a.passport}</dd></div>}
            {a.address && <div><dt className="muted text-xs">Адрес</dt><dd>{a.address}</dd></div>}
            {a.workplace && <div><dt className="muted text-xs">Место работы</dt><dd>{a.workplace}</dd></div>}
            {a.note && <div className="sm:col-span-2"><dt className="muted text-xs">Комментарий</dt><dd>{a.note}</dd></div>}
          </dl>

          {guarantors.length > 0 && (
            <div className="mt-4">
              <h3 className="mb-1 text-sm font-semibold">Поручители</h3>
              <ul className="space-y-1 text-sm">
                {guarantors.map((g, k) => (
                  <li key={k}>{g.fullName} · {formatPhone(g.phone)}{g.relation ? " · " + g.relation : ""}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-4">
            <div className="mb-1 flex items-center gap-2">
              <h3 className="text-sm font-semibold">Оценка риска (скоринг)</h3>
              {a.score != null && <Badge tone={a.score >= 70 ? "green" : a.score >= 40 ? "amber" : "red"}>{a.score} / 100</Badge>}
            </div>
            <ul className="muted list-inside list-disc text-sm">
              {a.scoreNotes.map((n, k) => <li key={k}>{n}</li>)}
            </ul>
          </div>
        </Card>

        <Card title="Решение">
          {a.contract ? (
            <p className="text-sm">
              Оформлен договор{" "}
              <Link className="link font-semibold" href={"/contracts/" + a.contract.id}>
                {u.org.contractPrefix}{a.contract.number}
              </Link>
            </p>
          ) : open ? (
            <div className="space-y-2.5">
              <form action={convertApplicationToContract.bind(null, a.id)}>
                <SubmitButton className="btn w-full">Одобрить и оформить договор</SubmitButton>
              </form>
              <form action={changeApplicationStatus.bind(null, a.id, "APPROVED")}>
                <SubmitButton className="btn-sec w-full">Одобрить</SubmitButton>
              </form>
              <form action={changeApplicationStatus.bind(null, a.id, "IN_REVIEW")}>
                <SubmitButton className="btn-sec w-full">На рассмотрение</SubmitButton>
              </form>
              <form action={changeApplicationStatus.bind(null, a.id, "NEEDS_INFO")} className="flex gap-2">
                <input name="reason" placeholder="Каких данных не хватает" className="input" />
                <SubmitButton className="btn-sec shrink-0">Запросить</SubmitButton>
              </form>
              <form action={changeApplicationStatus.bind(null, a.id, "REJECTED")} className="flex gap-2">
                <input name="reason" placeholder="Причина отказа" className="input" />
                <SubmitButton className="btn-danger shrink-0">Отказ</SubmitButton>
              </form>
            </div>
          ) : (
            <p className="muted text-sm">Заявка закрыта{a.reasonCode ? ": " + a.reasonCode : ""}.</p>
          )}
        </Card>
      </div>
    </div>
  );
}
