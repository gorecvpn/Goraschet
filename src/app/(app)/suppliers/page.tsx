import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { PageHeader, Money, Stat } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
import { SuppliersList, type SupplierRow } from "@/components/lists/SuppliersList";
import { suppliersWithDebt } from "@/lib/suppliers";
import { formatPhone } from "@/lib/normalize";
import { formatDate, todayDate, toISODate } from "@/lib/dates";
import { saveSupplier, paySupplier } from "./actions";

export const metadata = { title: "Поставщики" };

export default async function SuppliersPage({ searchParams }: { searchParams: Promise<{ tab?: string; ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser(["OWNER"]);
  const [{ rows: rawRows, contracts, txs }, boxes] = await Promise.all([
    suppliersWithDebt(u.orgId),
    prisma.cashbox.findMany({ where: { orgId: u.orgId, archived: false }, select: { id: true, name: true } }),
  ]);
  const totalDebt = rawRows.reduce((a, r) => a + Math.max(0, r.debt), 0);
  const today = toISODate(todayDate());

  const rows: SupplierRow[] = rawRows.map(({ s, purchased, paid, debt }) => ({
    id: s.id,
    name: s.name,
    phone: s.phone ?? "",
    phoneFmt: s.phone ? formatPhone(s.phone) : "",
    notes: s.notes ?? "",
    archived: s.archived,
    purchased,
    paid,
    debt,
    ops: [
      ...contracts
        .filter((c) => c.supplierId === s.id && c.status !== "CANCELLED")
        .map((c) => ({
          id: c.id,
          date: c.startDate.getTime(),
          dateLabel: formatDate(c.startDate),
          text: u.org.contractPrefix + c.number + " · " + c.productName,
          amount: c.purchasePrice,
          href: "/contracts/" + c.id,
        })),
      ...txs
        .filter((t) => t.supplierId === s.id)
        .map((t) => ({
          id: t.id,
          date: t.date.getTime(),
          dateLabel: formatDate(t.date),
          text: t.type === "PURCHASE" ? "Закупка из кассы" : "Оплата поставщику",
          amount: t.amount,
          href: null as string | null,
        })),
    ]
      .sort((a, b) => b.date - a.date)
      .slice(0, 30)
      .map(({ date: _d, ...rest }) => rest),
  }));

  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader
        title="Поставщики"
        subtitle="Товар можно брать у поставщика с отсрочкой: закупка по договору без списания из кассы записывается как долг, оплаты его гасят"
        actions={
          <Modal trigger="+ Поставщик" title="Новый поставщик">
            <form action={saveSupplier.bind(null, null)} className="space-y-3">
              <input name="name" required placeholder="Название или имя" className="input" />
              <input name="phone" placeholder="Телефон" className="input" />
              <textarea name="notes" placeholder="Условия отсрочки, заметки" className="input" />
              <SubmitButton>Добавить</SubmitButton>
            </form>
          </Modal>
        }
      />
      <div className="stagger mb-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Stat label="Долг поставщикам" value={<Money v={totalDebt} />} tone={totalDebt ? "warn" : "default"} />
        <Stat label="Закуплено всего" value={<Money v={rawRows.reduce((a, r) => a + r.purchased, 0)} />} />
        <Stat label="Оплачено всего" value={<Money v={rawRows.reduce((a, r) => a + r.paid, 0)} />} />
      </div>

      <SuppliersList
        rows={rows}
        boxes={boxes}
        today={today}
        initialTab={sp.tab}
        saveSupplier={saveSupplier}
        paySupplier={paySupplier}
      />
    </div>
  );
}
