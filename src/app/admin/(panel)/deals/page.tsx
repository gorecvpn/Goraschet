import Link from "next/link";
import { prisma } from "@/lib/db";
import { requirePlatformAdmin } from "@/lib/adminAuth";
import { hasAdminPermission } from "@/lib/adminRbac";
import { AdminForbidden } from "@/components/AdminForbidden";
import { Badge, Card, Empty, Money, PageHeader, Stat, Table } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
import { formatDate } from "@/lib/dates";
import { formatBp, formatRub } from "@/lib/money";
import {
  formatPublicId,
  formatRuPhone,
  P2P_DEAL_STATUS_LABEL,
  P2P_DEAL_STATUS_TONE,
  P2P_OFFER_STATUS_LABEL,
} from "@/lib/p2p";
import { adminCancelP2pDeal, adminDeleteP2pDeal, adminOpenDealDispute, adminToggleDealFreeze, adminUpdateDealStatus } from "../../actions";
import type { P2pDealStatus, P2pFulfillmentMode } from "@prisma/client";

export const metadata = { title: "Сделки Мурабаха" };

const FULFILLMENT_LABEL: Record<P2pFulfillmentMode, string> = {
  OFFICE: "В офисе",
  REMOTE: "Дистанционно",
  BOTH: "Офис / дистанционно",
};

const ALL_STATUSES: P2pDealStatus[] = [
  "WAITING_SELLER",
  "OPEN_FOR_OFFERS",
  "COMPANY_SELECTED",
  "COMPLETED",
  "DECLINED_BY_SELLER",
  "CANCELLED",
];

export default async function AdminDealsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; f?: string; ok?: string; err?: string }>;
}) {
  const sp = await searchParams;
  const admin = await requirePlatformAdmin();
  if (!hasAdminPermission(admin.role, "deals.read")) {
    return <AdminForbidden role={admin.role} section="Сделки Мурабаха" />;
  }
  const canWriteDeals = hasAdminPermission(admin.role, "deals.write");
  const canWriteDisputes = hasAdminPermission(admin.role, "disputes.write");

  const q = (sp.q ?? "").trim();
  const f = sp.f ?? "all";
  const digits = q.replace(/\D/g, "");

  const [statusGroups, completedAgg, deals] = await Promise.all([
    prisma.p2pDeal.groupBy({ by: ["status"], _count: { id: true } }),
    prisma.p2pDeal.aggregate({ where: { status: "COMPLETED" }, _sum: { itemPrice: true } }),
    prisma.p2pDeal.findMany({
      where: {
        ...(f !== "all" && ALL_STATUSES.includes(f as P2pDealStatus) ? { status: f as P2pDealStatus } : {}),
        ...(q
          ? {
              OR: [
                { code: { contains: q, mode: "insensitive" } },
                { itemName: { contains: q, mode: "insensitive" } },
                { buyerFullName: { contains: q, mode: "insensitive" } },
                { city: { contains: q, mode: "insensitive" } },
                { buyer: { phone: { contains: digits || q } } },
                { seller: { phone: { contains: digits || q } } },
                { seller: { fullName: { contains: q, mode: "insensitive" } } },
                { selectedOrg: { name: { contains: q, mode: "insensitive" } } },
              ],
            }
          : {}),
      },
      include: {
        disputes: { where: { status: { in: ["OPEN", "IN_REVIEW"] } }, select: { id: true } },
        buyer: { select: { publicId: true, phone: true } },
        seller: { select: { publicId: true, phone: true, fullName: true } },
        selectedOrg: { select: { id: true, name: true } },
        contract: { select: { number: true, org: { select: { contractPrefix: true } } } },
        offers: {
          include: { org: { select: { id: true, name: true } } },
          orderBy: { createdAt: "desc" },
        },
        platformFees: { select: { feeAmount: true, status: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
  ]);

  const countByStatus = new Map(statusGroups.map((g) => [g.status, g._count.id]));
  const totalDeals = statusGroups.reduce((a, b) => a + b._count.id, 0);
  const activeCount =
    (countByStatus.get("WAITING_SELLER") ?? 0) +
    (countByStatus.get("OPEN_FOR_OFFERS") ?? 0) +
    (countByStatus.get("COMPANY_SELECTED") ?? 0);
  const completedCount = countByStatus.get("COMPLETED") ?? 0;

  return (
    <div className="space-y-5">
      <Flash ok={sp.ok} err={sp.err} />

      <PageHeader
        title="Сделки Мурабаха"
        subtitle="Все трёхсторонние сделки на Бирже Мурабаха (MS-…), предложения компаний и модерация"
        actions={
          <div className="flex flex-wrap gap-2">
            <a href="/api/admin/export/deals" className="btn-sec btn-sm">
              Скачать CSV
            </a>
            <form className="flex gap-2">
              {f !== "all" && <input type="hidden" name="f" value={f} />}
              <input name="q" defaultValue={q} placeholder="Код MS-, товар, телефон, компания..." className="input" />
              <button className="btn-sec">Найти</button>
            </form>
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Всего сделок" value={totalDeals} accent="mint" />
        <Stat label="В работе" value={activeCount} accent="sky" />
        <Stat label="Завершено" value={completedCount} tone="good" accent="lavender" />
        <Stat label="Объём выкупа" value={formatRub(completedAgg._sum.itemPrice ?? 0)} accent="peach" />
      </div>

      <div className="flex flex-wrap gap-1.5">
        <Link
          href={"/admin/deals" + (q ? "?q=" + encodeURIComponent(q) : "")}
          className={
            "rounded-full px-3.5 py-1.5 text-xs font-semibold transition " +
            (f === "all"
              ? "bg-[#0e3627] text-white dark:bg-emerald-500 dark:text-[#071a12]"
              : "bg-white/80 text-[#355245] hover:bg-white dark:bg-emerald-950/50 dark:text-emerald-200/80")
          }
        >
          Все ({totalDeals})
        </Link>
        {ALL_STATUSES.map((st) => (
          <Link
            key={st}
            href={"/admin/deals?f=" + st + (q ? "&q=" + encodeURIComponent(q) : "")}
            className={
              "rounded-full px-3.5 py-1.5 text-xs font-semibold transition " +
              (f === st
                ? "bg-[#0e3627] text-white dark:bg-emerald-500 dark:text-[#071a12]"
                : "bg-white/80 text-[#355245] hover:bg-white dark:bg-emerald-950/50 dark:text-emerald-200/80")
            }
          >
            {P2P_DEAL_STATUS_LABEL[st]} ({countByStatus.get(st) ?? 0})
          </Link>
        ))}
      </div>

      <Card>
        {deals.length === 0 ? (
          <Empty>Сделки Мурабаха не найдены</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>Код и дата</th>
                <th>Товар и условия</th>
                <th>Покупатель / Продавец</th>
                <th>Компания и предложения</th>
                <th>Статус</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {deals.map((d) => {
                const feeSum = d.platformFees.reduce((a, b) => a + b.feeAmount, 0);
                return (
                  <tr key={d.id}>
                    <td>
                      <div className="font-mono text-xs font-bold text-[#0f241b] dark:text-white">{d.code}</div>
                      <div className="muted text-[11px]">{formatDate(d.createdAt)}</div>
                      <div className="muted text-[11px]">{d.city}</div>
                    </td>
                    <td className="text-xs">
                      <div className="font-semibold text-[#0f241b] dark:text-white">{d.itemName}</div>
                      <div>
                        <Money v={d.itemPrice} className="font-semibold" /> · {d.desiredTermMonths} мес.
                      </div>
                      {d.chosenFulfillmentMode && (
                        <div className="muted text-[11px]">Формат: {FULFILLMENT_LABEL[d.chosenFulfillmentMode]}</div>
                      )}
                      {d.contract && (
                        <div className="text-[11px] font-medium text-[#148f47] dark:text-emerald-400">
                          Договор {d.contract.org.contractPrefix + d.contract.number}
                        </div>
                      )}
                    </td>
                    <td className="text-xs">
                      <div>
                        <span className="muted">Пок.:</span> <b>{d.buyerFullName}</b>{" "}
                        <span className="muted">({formatPublicId(d.buyer.publicId)} · {formatRuPhone(d.buyer.phone)})</span>
                      </div>
                      <div className="mt-0.5">
                        <span className="muted">Прод.:</span> <b>{d.seller.fullName || "—"}</b>{" "}
                        <span className="muted">({formatPublicId(d.seller.publicId)} · {formatRuPhone(d.seller.phone)})</span>
                      </div>
                    </td>
                    <td className="text-xs">
                      {d.selectedOrg ? (
                        <Link
                          href={"/admin/companies/" + d.selectedOrg.id}
                          className="font-semibold text-[#116b35] hover:underline dark:text-emerald-300"
                        >
                          {d.selectedOrg.name}
                        </Link>
                      ) : (
                        <span className="muted">Компания не выбрана</span>
                      )}
                      <div className="muted mt-0.5">
                        Предложений: {d.offers.length}
                        {feeSum > 0 && (
                          <>
                            {" "}· Комиссия: <Money v={feeSum} />
                          </>
                        )}
                      </div>
                      {d.offers.length > 0 && (
                        <div className="mt-1">
                          <Modal
                            trigger={"Предложения (" + d.offers.length + ")"}
                            title={"Предложения по сделке " + d.code}
                            triggerClass="btn-sec btn-sm"
                          >
                            <div className="space-y-2 text-xs">
                              {d.offers.map((off) => (
                                <div
                                  key={off.id}
                                  className="rounded-2xl border border-[#0f2d1e]/10 p-3 dark:border-emerald-400/15"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <Link
                                      href={"/admin/companies/" + off.org.id}
                                      className="font-semibold text-[#116b35] hover:underline dark:text-emerald-300"
                                    >
                                      {off.org.name}
                                    </Link>
                                    <Badge tone={off.status === "ACCEPTED" ? "green" : off.status === "PENDING" ? "blue" : "slate"}>
                                      {P2P_OFFER_STATUS_LABEL[off.status]}
                                    </Badge>
                                  </div>
                                  <div className="mt-1">
                                    Итого: <Money v={off.total} className="font-semibold" /> · Наценка:{" "}
                                    <Money v={off.markup} /> ({formatBp(off.markupBp)}) · Платёж:{" "}
                                    <Money v={off.paymentAmount} /> × {off.termMonths} мес.
                                  </div>
                                  <div className="muted mt-0.5">
                                    Формат: {FULFILLMENT_LABEL[off.fulfillmentMode]}
                                    {off.comment ? " · " + off.comment : ""}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </Modal>
                        </div>
                      )}
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-1">
                        <Badge tone={P2P_DEAL_STATUS_TONE[d.status]}>{P2P_DEAL_STATUS_LABEL[d.status]}</Badge>
                        {d.frozen && <Badge tone="red">Заморожена</Badge>}
                        {d.disputes.length > 0 && (
                          <Link href={"/admin/disputes?q=" + encodeURIComponent(d.code)}>
                            <Badge tone="amber">Споров: {d.disputes.length}</Badge>
                          </Link>
                        )}
                      </div>
                      {d.frozen && d.frozenReason && (
                        <div className="mt-1 max-w-[180px] text-[11px] text-rose-600 dark:text-rose-400">
                          {d.frozenReason}
                        </div>
                      )}
                      {d.cancelReason && <div className="muted mt-1 max-w-[180px] text-[11px]">{d.cancelReason}</div>}
                    </td>
                    <td className="text-right">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {canWriteDisputes && (
                          <Link
                            href={"/admin/disputes?dealCode=" + encodeURIComponent(d.code)}
                            className="btn-sec btn-sm"
                          >
                            Открыть спор
                          </Link>
                        )}
                        {canWriteDisputes && (
                          <form action={adminToggleDealFreeze.bind(null, d.id)}>
                            <input type="hidden" name="returnTo" value="/admin/deals" />
                            <input type="hidden" name="frozenReason" value="Заморожено администратором" />
                            <SubmitButton className="btn-sec btn-sm">
                              {d.frozen ? "Разморозить" : "Заморозить"}
                            </SubmitButton>
                          </form>
                        )}
                        {canWriteDisputes && (
                          <Modal trigger="Спор" title={"Открыть спор · " + d.code} triggerClass="btn-sec btn-sm">
                            <form action={adminOpenDealDispute} className="space-y-3">
                              <input type="hidden" name="dealCode" value={d.code} />
                              <label className="block text-xs">
                                <span className="muted">Инициатор</span>
                                <select name="openedBy" defaultValue="Администратор" className="input mt-1">
                                  <option value="Администратор">Администратор</option>
                                  <option value="Покупатель">Покупатель</option>
                                  <option value="Продавец">Продавец</option>
                                  <option value="Компания">Компания</option>
                                </select>
                              </label>
                              <label className="block text-xs">
                                <span className="muted">Причина спора *</span>
                                <textarea name="reason" required minLength={3} rows={3} placeholder="Опишите суть спора..." className="input mt-1" />
                              </label>
                              <label className="flex items-center gap-2 text-xs">
                                <input type="checkbox" name="freezeDeal" defaultChecked />
                                <span>Заморозить сделку на время разбирательства</span>
                              </label>
                              <SubmitButton className="btn w-full">Открыть спор</SubmitButton>
                            </form>
                          </Modal>
                        )}
                        {canWriteDeals && (
                          <Modal trigger="Статус" title={"Статус сделки " + d.code} triggerClass="btn-sec btn-sm">
                            <form action={adminUpdateDealStatus.bind(null, d.id)} className="space-y-3">
                              <label className="block text-xs">
                                <span className="muted">Новый статус *</span>
                                <select name="status" defaultValue={d.status} className="input mt-1">
                                  {Object.entries(P2P_DEAL_STATUS_LABEL).map(([k, lbl]) => (
                                    <option key={k} value={k}>{lbl}</option>
                                  ))}
                                </select>
                              </label>
                              <label className="block text-xs">
                                <span className="muted">Комментарий (для аудита)</span>
                                <input name="note" placeholder="Причина изменения статуса..." className="input mt-1" />
                              </label>
                              <SubmitButton className="btn w-full">Обновить статус</SubmitButton>
                            </form>
                          </Modal>
                        )}
                        {canWriteDeals && d.status !== "COMPLETED" && d.status !== "CANCELLED" && (
                          <Modal trigger="Отменить" title={"Отменить сделку " + d.code} triggerClass="btn-danger btn-sm">
                            <form action={adminCancelP2pDeal.bind(null, d.id)} className="space-y-3">
                              <p className="muted text-xs">
                                Сделка будет переведена в статус «Отменена», а все активные предложения компаний будут закрыты.
                              </p>
                              <input
                                name="reason"
                                required
                                placeholder="Причина отмены..."
                                className="input"
                              />
                              <SubmitButton className="btn-danger w-full">Отменить сделку</SubmitButton>
                            </form>
                          </Modal>
                        )}
                        {canWriteDeals && (
                          <form action={adminDeleteP2pDeal.bind(null, d.id)}>
                            <SubmitButton
                              className="btn-danger btn-sm"
                              confirm={"Удалить сделку Мурабаха " + d.code + " и все связанные предложения/споры навсегда?"}
                            >
                              Удалить
                            </SubmitButton>
                          </form>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
