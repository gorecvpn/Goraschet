import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { clientScope, canDelete, canManageContracts } from "@/lib/access";
import { checkBlacklist } from "@/lib/blacklist";
import { PageHeader, Card, Money, Badge, Empty, Table } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { ClientForm } from "@/components/ClientForm";
import { BlacklistAlert } from "@/components/BlacklistAlert";
import { CopyButton } from "@/components/CopyButton";
import { SubmitButton } from "@/components/SubmitButton";
import { formatPhone, waLink } from "@/lib/normalize";
import { formatDate, todayDate } from "@/lib/dates";
import { contractState } from "@/lib/stats";
import { CONTRACT_STATUS_LABEL } from "@/lib/contracts";
import { appUrl } from "@/lib/url";
import { updateClient, deleteClient } from "../actions";

export default async function ClientPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const u = await requireUser();
  const c = await prisma.client.findFirst({
    where: { id, ...clientScope(u) },
    include: { manager: true, contracts: { include: { schedule: true, payments: true }, orderBy: { createdAt: "desc" } } },
  });
  if (!c) notFound();
  const hits = u.org.blacklistEnabled ? await checkBlacklist(u.orgId, c.phone, c.passport) : [];
  const managers = u.role === "OWNER" ? await prisma.user.findMany({ where: { orgId: u.orgId, active: true, role: { in: ["OWNER", "MANAGER"] } }, select: { id: true, name: true } }) : undefined;
  const today = todayDate();
  const cabinet = appUrl("/c/" + c.publicToken);
  const update = updateClient.bind(null, c.id);
  const del = deleteClient.bind(null, c.id);
  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <BlacklistAlert hits={hits} />
      <PageHeader
        title={c.fullName}
        subtitle={<span>{formatPhone(c.phone)}{c.manager ? " · менеджер " + c.manager.name : ""}</span>}
        actions={canManageContracts(u) && (
          <>
            <Link href={"/contracts/new?clientId=" + c.id} className="btn">+ Договор</Link>
            <Modal trigger="Изменить" title="Карточка клиента" triggerClass="btn-sec"><ClientForm action={update} client={c} managers={managers} /></Modal>
          </>
        )}
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Данные" className="lg:col-span-1">
          <dl className="space-y-2 text-sm">
            {[
              ["Телефон", formatPhone(c.phone)],
              ["Доп. телефон", c.phone2 ? formatPhone(c.phone2) : "—"],
              ["Паспорт", c.passport ?? "—"],
              ["Выдан", c.passportIssued ?? "—"],
              ["Дата рождения", formatDate(c.birthDate)],
              ["Адрес", c.address ?? "—"],
              ["Работа", c.workplace ?? "—"],
              ["Поручитель / родственник", c.guarantor ?? "—"],
              ["Заметки", c.notes ?? "—"],
            ].map(([k, v]) => (
              <div key={k}><dt className="muted text-xs">{k}</dt><dd className="whitespace-pre-wrap">{v}</dd></div>
            ))}
          </dl>
          <div className="mt-4 flex flex-wrap gap-2">
            <a href={"tel:+" + c.phone} className="btn-sec btn-sm">Позвонить</a>
            <a href={waLink(c.phone, "Здравствуйте, " + c.fullName.split(" ")[1] + "!")} target="_blank" rel="noreferrer" className="btn-sec btn-sm">WhatsApp</a>
            {canManageContracts(u) && <Link href={"/blacklist?phone=" + c.phone + "&passport=" + (c.passport ?? "") + "&fullName=" + encodeURIComponent(c.fullName)} className="btn-sec btn-sm">В чёрный список</Link>}
          </div>
        </Card>
        <div className="space-y-4 lg:col-span-2">
          <Card title="Договоры">
            {c.contracts.length === 0 ? <Empty>Договоров пока нет</Empty> : (
              <Table>
                <thead><tr><th>№</th><th>Товар</th><th>Сумма</th><th>Остаток</th><th>Статус</th></tr></thead>
                <tbody>
                  {c.contracts.map((k) => {
                    const s = contractState(k, today);
                    return (
                      <tr key={k.id}>
                        <td><Link href={"/contracts/" + k.id} className="link">{u.org.contractPrefix}{k.number}</Link></td>
                        <td>{k.productName}</td>
                        <td><Money v={k.total} /></td>
                        <td><Money v={s.remaining} /></td>
                        <td>{s.overdueAmount > 0 && k.status === "ACTIVE" ? <Badge tone="red">просрочка {s.overdueDays} дн.</Badge> : <Badge tone={k.status === "ACTIVE" ? "green" : "slate"}>{CONTRACT_STATUS_LABEL[k.status]}</Badge>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            )}
          </Card>
          <Card title="Кабинет клиента">
            <p className="muted mb-2 text-sm">Клиент открывает по ссылке свой график и оплаты — без пароля. Не публикуйте ссылку открыто.</p>
            <div className="flex flex-wrap items-center gap-2">
              <code className="max-w-full truncate rounded-lg bg-slate-100 px-2 py-1 text-xs dark:bg-slate-800">{cabinet}</code>
              <CopyButton text={cabinet} />
              <a className="btn-sec btn-sm" target="_blank" rel="noreferrer" href={waLink(c.phone, "Ваш график платежей: " + cabinet)}>Отправить в WhatsApp</a>
            </div>
          </Card>
          {canDelete(u) && c.contracts.length === 0 && (
            <form action={del}><SubmitButton className="btn-danger btn-sm" confirm="Удалить клиента?">Удалить клиента</SubmitButton></form>
          )}
        </div>
      </div>
    </div>
  );
}
