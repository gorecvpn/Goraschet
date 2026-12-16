import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { checkBlacklist } from "@/lib/blacklist";
import { PageHeader, Card, Money, Badge, Stat } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { BlacklistAlert } from "@/components/BlacklistAlert";
import { APP_STATUS_LABEL } from "@/lib/applications";
import { formatPhone } from "@/lib/normalize";
import { formatDateTime } from "@/lib/dates";
import { formatRub } from "@/lib/money";
import { changeStatus, toContract } from "../actions";

export default async function ApplicationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const u = await requireUser(["OWNER", "MANAGER"]);
  const a = await prisma.application.findFirst({ where: { id, orgId: u.orgId }, include: { contract: true, tariff: true } });
  if (!a) notFound();
  const hits = u.org.blacklistEnabled ? await checkBlacklist(u.orgId, a.phone, a.passport) : [];
  const items = (a.items as { name: string; quantity: number; price: number }[]) ?? [];
  const guarantors = (a.guarantors as { fullName: string; phone: string; relation?: string }[]) ?? [];
  const open = ["NEW", "IN_REVIEW", "NEEDS_INFO", "APPROVED"].includes(a.status);
  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <BlacklistAlert hits={hits} />
      <PageHeader title={"Заявка: " + a.fullName} subtitle={formatPhone(a.phone) + " · " + formatDateTime(a.createdAt) + " · " + (a.source === "FORM" ? "с витрины" : a.source === "API" ? "по API" : "вручную")}
        actions={<Badge tone={a.status === "REJECTED" ? "red" : a.status === "APPROVED" || a.status === "CONTRACTED" ? "green" : "amber"}>{APP_STATUS_LABEL[a.status]}</Badge>} />
      <div className="stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Цена" value={<Money v={a.price} />} hint={"взнос " + formatRub(a.downPayment)} />
        <Stat label="Срок" value={a.termMonths + " мес."} hint={a.tariff ? "тариф «" + a.tariff.name + "»" : "своя наценка"} />
        <Stat label="Платёж в месяц" value={<Money v={a.monthly} />} hint={"наценка " + formatRub(a.markup)} />
        <Stat label="Скоринг" value={a.score ?? "—"} tone={(a.score ?? 0) >= 70 ? "good" : (a.score ?? 0) >= 40 ? "warn" : "bad"} />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card title="Анкета" className="lg:col-span-2">
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div><dt className="muted text-xs">Товар</dt><dd>{a.productName}</dd></div>
            <div><dt className="muted text-xs">Доход</dt><dd>{a.monthlyIncome ? formatRub(a.monthlyIncome) : "—"}</dd></div>
            <div><dt className="muted text-xs">Паспорт</dt><dd>{a.passport ?? "—"}</dd></div>
            <div><dt className="muted text-xs">Работа</dt><dd>{a.workplace ?? "—"}</dd></div>
            <div className="sm:col-span-2"><dt className="muted text-xs">Адрес</dt><dd>{a.address ?? "—"}</dd></div>
            {a.externalId && <div><dt className="muted text-xs">Внешний ID</dt><dd>{a.externalId}</dd></div>}
            {a.note && <div className="sm:col-span-2"><dt className="muted text-xs">Комментарий</dt><dd>{a.note}</dd></div>}
          </dl>
          {items.length > 0 && <><h3 className="mb-1 mt-4 text-sm font-semibold">Позиции</h3><ul className="text-sm">{items.map((i, k) => <li key={k} className="flex justify-between"><span>{i.name} × {i.quantity}</span><Money v={i.price * i.quantity} /></li>)}</ul></>}
          {guarantors.length > 0 && <><h3 className="mb-1 mt-4 text-sm font-semibold">Поручители</h3><ul className="text-sm">{guarantors.map((g, k) => <li key={k}>{g.fullName} · {formatPhone(g.phone)}{g.relation ? " · " + g.relation : ""}</li>)}</ul></>}
          <h3 className="mb-1 mt-4 text-sm font-semibold">Оценка риска</h3>
          <ul className="muted list-inside list-disc text-sm">{a.scoreNotes.map((n, k) => <li key={k}>{n}</li>)}</ul>
        </Card>
        <Card title="Решение">
          {a.contract ? <p className="text-sm">Оформлен договор <Link className="link" href={"/contracts/" + a.contract.id}>{u.org.contractPrefix}{a.contract.number}</Link></p> : open ? (
            <div className="space-y-2">
              <form action={toContract.bind(null, a.id)}><SubmitButton className="btn w-full">Оформить договор</SubmitButton></form>
              <form action={changeStatus.bind(null, a.id, "APPROVED")}><SubmitButton className="btn-sec w-full">Одобрить</SubmitButton></form>
              <form action={changeStatus.bind(null, a.id, "IN_REVIEW")}><SubmitButton className="btn-sec w-full">На рассмотрение</SubmitButton></form>
              <form action={changeStatus.bind(null, a.id, "NEEDS_INFO")} className="flex gap-2"><input name="reason" placeholder="Каких данных не хватает" className="input" /><SubmitButton className="btn-sec">Запросить</SubmitButton></form>
              <form action={changeStatus.bind(null, a.id, "REJECTED")} className="flex gap-2"><input name="reason" placeholder="Причина отказа" className="input" /><SubmitButton className="btn-danger">Отказ</SubmitButton></form>
            </div>
          ) : <p className="muted text-sm">Заявка закрыта{a.reasonCode ? ": " + a.reasonCode : ""}.</p>}
        </Card>
      </div>
    </div>
  );
}
