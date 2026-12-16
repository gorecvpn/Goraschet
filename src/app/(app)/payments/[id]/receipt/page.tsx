import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { contractScope } from "@/lib/access";
import { formatRub, overdueInfo } from "@/lib/money";
import { formatDate, formatDateTime, todayDate } from "@/lib/dates";
import { PAYMENT_KIND_LABEL } from "@/lib/contracts";
import { PrintButton } from "@/components/PrintButton";
import { waLink } from "@/lib/normalize";

export const metadata = { title: "Квитанция" };

export default async function Receipt({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await requireUser();
  const p = await prisma.payment.findFirst({ where: { id, orgId: u.orgId, contract: contractScope(u) }, include: { contract: { include: { client: true, schedule: true } }, cashbox: true, user: true } });
  if (!p) notFound();
  const c = p.contract;
  const left = c.status === "ACTIVE" ? overdueInfo(c.schedule, todayDate()).remaining : 0;
  const rows: [string, string][] = [
    ["Договор", u.org.contractPrefix + c.number + " от " + formatDate(c.startDate)],
    ["Покупатель", c.client.fullName],
    ["Товар", c.productName],
    ["Вид платежа", PAYMENT_KIND_LABEL[p.kind]],
    ["Дата оплаты", formatDate(p.date)],
    ["Касса", p.cashbox?.name ?? "—"],
    ["Принял", p.user?.name ?? "—"],
    ["Остаток по договору", formatRub(left)],
  ];
  const text = "Квитанция: оплата " + formatRub(p.amount) + " по договору " + u.org.contractPrefix + c.number + " от " + formatDate(p.date) + ". Остаток: " + formatRub(left) + ". " + u.org.name;
  return (
    <div>
      <div className="no-print mb-4 flex flex-wrap gap-2"><PrintButton /><a href={waLink(c.client.phone, text)} target="_blank" rel="noreferrer" className="btn-sec">Отправить в WhatsApp</a><Link href={"/contracts/" + c.id} className="btn-sec">К договору</Link></div>
      <article className="mx-auto max-w-md rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-black shadow-sm print:border-0 print:shadow-none">
        <div className="text-center">
          <div className="text-lg font-semibold">{u.org.name}</div>
          <div className="text-xs text-slate-500">Квитанция № {p.id.slice(-8).toUpperCase()}</div>
        </div>
        <div className="my-5 text-center text-3xl font-bold tabular-nums">{formatRub(p.amount)}</div>
        <dl className="space-y-1.5 text-sm">
          {rows.map(([k, v]) => <div key={k} className="flex justify-between gap-3 border-b border-slate-100 pb-1"><dt className="text-slate-500">{k}</dt><dd className="text-right">{v}</dd></div>)}
        </dl>
        <p className="mt-6 text-center text-xs text-slate-400">Сформировано {formatDateTime(new Date())}</p>
      </article>
    </div>
  );
}
