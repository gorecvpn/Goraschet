import Link from "next/link";
import { prisma } from "@/lib/db";
import { requirePlatformAdmin } from "@/lib/adminAuth";
import { hasAdminPermission } from "@/lib/adminRbac";
import { AdminForbidden } from "@/components/AdminForbidden";
import { Badge, Card, Empty, Money, PageHeader, Stat } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
import { formatDateTime } from "@/lib/dates";
import { formatRuPhone, P2P_DEAL_STATUS_LABEL, P2P_DEAL_STATUS_TONE } from "@/lib/p2p";
import {
  DISPUTE_OPENED_BY_OPTIONS,
  DISPUTE_STATUSES,
  DISPUTE_STATUS_LABEL,
  isDisputeActive,
  normalizeDisputeStatus,
  type DisputeStatus,
} from "@/lib/disputes";
import {
  adminDeleteDispute,
  adminOpenDealDispute,
  adminRejectDispute,
  adminReopenDispute,
  adminResolveDispute,
  adminStartDisputeReview,
  adminToggleDealFreeze,
  adminUpdateDisputeNotes,
} from "../../actions";

export const metadata = { title: "Арбитраж и споры" };

const STATUS_BADGE_TONE: Record<DisputeStatus, "red" | "amber" | "green" | "slate"> = {
  OPEN: "red",
  IN_REVIEW: "amber",
  RESOLVED: "green",
  REJECTED: "slate",
};

export default async function AdminDisputesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; dealCode?: string; q?: string; ok?: string; err?: string }>;
}) {
  const sp = await searchParams;
  const admin = await requirePlatformAdmin();
  if (!hasAdminPermission(admin.role, "disputes.read")) {
    return <AdminForbidden role={admin.role} section="Арбитраж по сделкам Мурабаха" />;
  }

  const canWrite = hasAdminPermission(admin.role, "disputes.write");
  const statusFilter = sp.status && (DISPUTE_STATUSES as readonly string[]).includes(sp.status) ? sp.status : "all";
  const q = (sp.q ?? "").trim();
  const prefillDealCode = (sp.dealCode ?? "").trim().toUpperCase();

  const [statusGroups, frozenDealsCount, disputes, recentDeals] = await Promise.all([
    prisma.dealDispute.groupBy({ by: ["status"], _count: { id: true } }),
    prisma.p2pDeal.count({ where: { frozen: true } }),
    prisma.dealDispute.findMany({
      where: {
        ...(statusFilter !== "all" ? { status: statusFilter } : {}),
        ...(q
          ? {
              OR: [
                { reason: { contains: q, mode: "insensitive" } },
                { openedBy: { contains: q, mode: "insensitive" } },
                { adminNotes: { contains: q, mode: "insensitive" } },
                { deal: { code: { contains: q, mode: "insensitive" } } },
                { deal: { itemName: { contains: q, mode: "insensitive" } } },
                { deal: { buyerFullName: { contains: q, mode: "insensitive" } } },
              ],
            }
          : {}),
      },
      include: {
        deal: {
          include: {
            buyer: { select: { fullName: true, phone: true } },
            seller: { select: { fullName: true, phone: true } },
            selectedOrg: { select: { id: true, name: true } },
          },
        },
      },
      orderBy: [{ createdAt: "desc" }],
      take: 150,
    }),
    prisma.p2pDeal.findMany({
      select: { id: true, code: true, itemName: true, status: true, frozen: true },
      orderBy: { createdAt: "desc" },
      take: 40,
    }),
  ]);

  const countsByStatus = Object.fromEntries(statusGroups.map((g) => [g.status, g._count.id]));
  const openCount = countsByStatus.OPEN ?? 0;
  const inReviewCount = countsByStatus.IN_REVIEW ?? 0;
  const resolvedCount = countsByStatus.RESOLVED ?? 0;
  const rejectedCount = countsByStatus.REJECTED ?? 0;
  const totalCount = openCount + inReviewCount + resolvedCount + rejectedCount;

  const filterHref = (st: string) => {
    const p = new URLSearchParams();
    if (st !== "all") p.set("status", st);
    if (q) p.set("q", q);
    const qs = p.toString();
    return "/admin/disputes" + (qs ? "?" + qs : "");
  };

  return (
    <div className="space-y-6">
      <Flash ok={sp.ok} err={sp.err} />

      <PageHeader
        title="Арбитраж по сделкам Мурабаха"
        subtitle="Разбор спорных сделок, заморозка на время разбирательства, внутренние заметки админа и фиксация итогового решения"
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/admin/deals" className="btn-sec btn-sm">
              Все сделки Мурабаха
            </Link>
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Открытые споры" value={openCount} hint="Требуют внимания" accent="peach" />
        <Stat label="В работе" value={inReviewCount} hint="На разборе у арбитража" accent="lavender" />
        <Stat label="Решённые" value={resolvedCount} hint={"Отклонённых: " + rejectedCount} accent="mint" />
        <Stat label="Замороженные сделки" value={frozenDealsCount} hint="Заблокированы до решения" accent="sky" />
      </div>

      {canWrite && (
        <Card title="Открыть спор по сделке Мурабаха">
          <p className="muted mb-3 text-xs">
            Укажите код сделки (MS-...) или выберите из последних сделок. Замороженную сделку нельзя завершить или изменить до разморозки.
          </p>
          <form action={adminOpenDealDispute} className="grid gap-3 md:grid-cols-12">
            <label className="text-xs md:col-span-3">
              <span className="muted">Код сделки (MS-...) *</span>
              <input
                name="dealCode"
                required
                list="recent-murabaha-deals"
                defaultValue={prefillDealCode}
                placeholder="MS-2026-0001"
                className="input mt-1 font-mono uppercase"
              />
              <datalist id="recent-murabaha-deals">
                {recentDeals.map((d) => (
                  <option key={d.id} value={d.code}>
                    {d.code} · {d.itemName} ({P2P_DEAL_STATUS_LABEL[d.status]}){d.frozen ? " [заморожена]" : ""}
                  </option>
                ))}
              </datalist>
            </label>

            <label className="text-xs md:col-span-3">
              <span className="muted">Кто инициировал спор</span>
              <select name="openedBy" defaultValue="Администратор" className="input mt-1">
                {DISPUTE_OPENED_BY_OPTIONS.map((optLabel) => (
                  <option key={optLabel} value={optLabel}>
                    {optLabel}
                  </option>
                ))}
              </select>
            </label>

            <label className="text-xs md:col-span-6">
              <span className="muted">Причина спора *</span>
              <input
                name="reason"
                required
                minLength={3}
                placeholder="Например: расхождение по комплектации товара или задержка передачи"
                className="input mt-1"
              />
            </label>

            <label className="text-xs md:col-span-7">
              <span className="muted">Внутренние заметки админа (видны только команде)</span>
              <input
                name="adminNotes"
                placeholder="Первичная проверка, контакты сторон, что запросили..."
                className="input mt-1"
              />
            </label>

            <div className="flex flex-wrap items-end justify-between gap-3 md:col-span-5">
              <label className="flex items-center gap-2 text-xs font-medium text-[#0f241b] dark:text-emerald-100">
                <input type="checkbox" name="freezeDeal" defaultChecked className="h-4 w-4 rounded accent-rose-600" />
                <span>Заморозить сделку на время разбирательства</span>
              </label>
              <SubmitButton className="btn btn-sm">Открыть спор</SubmitButton>
            </div>
          </form>
        </Card>
      )}

      {/* Фильтры и поиск */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {[
            { key: "all", label: "Все (" + totalCount + ")" },
            { key: "OPEN", label: "Открытые (" + openCount + ")" },
            { key: "IN_REVIEW", label: "В работе (" + inReviewCount + ")" },
            { key: "RESOLVED", label: "Решённые (" + resolvedCount + ")" },
            { key: "REJECTED", label: "Отклонённые (" + rejectedCount + ")" },
          ].map((tab) => {
            const active = statusFilter === tab.key;
            return (
              <Link
                key={tab.key}
                href={filterHref(tab.key)}
                className={
                  "rounded-2xl px-3.5 py-1.5 text-xs font-semibold transition " +
                  (active
                    ? "bg-[#116b35] text-white shadow-sm"
                    : "bg-white/80 text-[#345443] hover:bg-emerald-50 dark:bg-emerald-950/40 dark:text-emerald-200")
                }
              >
                {tab.label}
              </Link>
            );
          })}
        </div>

        <form method="GET" action="/admin/disputes" className="flex items-center gap-2">
          {statusFilter !== "all" && <input type="hidden" name="status" value={statusFilter} />}
          <input
            name="q"
            defaultValue={q}
            placeholder="Код MS-..., товар, причина..."
            className="input w-56 text-xs"
          />
          <button type="submit" className="btn-sec btn-sm">
            Найти
          </button>
        </form>
      </div>

      {/* Список споров */}
      {disputes.length === 0 ? (
        <Card>
          <Empty>Споров по выбранному фильтру нет</Empty>
        </Card>
      ) : (
        <div className="space-y-4">
          {disputes.map((dsp) => {
            const st = normalizeDisputeStatus(dsp.status);
            const active = isDisputeActive(st);
            const d = dsp.deal;
            return (
              <Card key={dsp.id}>
                <div className="space-y-4">
                  {/* Заголовок спора */}
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold text-[#0f241b] dark:text-white">{d.code}</span>
                        <Badge tone={STATUS_BADGE_TONE[st]}>{DISPUTE_STATUS_LABEL[st]}</Badge>
                        <Badge tone={P2P_DEAL_STATUS_TONE[d.status]}>{P2P_DEAL_STATUS_LABEL[d.status]}</Badge>
                        {d.frozen && <Badge tone="red">Сделка заморожена</Badge>}
                      </div>
                      <div className="text-sm font-semibold text-[#0f241b] dark:text-white">
                        {d.itemName} · <Money v={d.itemPrice} />
                      </div>
                      <div className="muted text-xs">
                        Инициатор: <span className="font-medium">{dsp.openedBy}</span> · Открыт{" "}
                        {formatDateTime(dsp.createdAt)}
                      </div>
                    </div>

                    {canWrite && (
                      <div className="flex flex-wrap gap-2">
                        {st === "OPEN" && (
                          <form action={adminStartDisputeReview.bind(null, dsp.id)}>
                            <SubmitButton className="btn-sec btn-sm">Взять в работу</SubmitButton>
                          </form>
                        )}
                        <form action={adminToggleDealFreeze.bind(null, d.id)}>
                          <input type="hidden" name="returnTo" value="/admin/disputes" />
                          <input type="hidden" name="frozenReason" value={dsp.reason.slice(0, 300)} />
                          <SubmitButton className={d.frozen ? "btn-sec btn-sm" : "btn-danger btn-sm"}>
                            {d.frozen ? "Разморозить сделку" : "Заморозить сделку"}
                          </SubmitButton>
                        </form>
                      </div>
                    )}
                  </div>

                  {/* Участники сделки */}
                  <div className="grid gap-2 rounded-2xl bg-[#f7fbf8] p-3 text-xs sm:grid-cols-3 dark:bg-emerald-950/35">
                    <div>
                      <div className="muted text-[11px]">Покупатель</div>
                      <div className="font-semibold text-[#0f241b] dark:text-white">{d.buyerFullName}</div>
                      <div className="muted">{formatRuPhone(d.buyerPhone)}</div>
                    </div>
                    <div>
                      <div className="muted text-[11px]">Продавец</div>
                      <div className="font-semibold text-[#0f241b] dark:text-white">{d.seller.fullName}</div>
                      <div className="muted">{formatRuPhone(d.seller.phone)}</div>
                    </div>
                    <div>
                      <div className="muted text-[11px]">Компания</div>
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
                      {d.frozen && d.frozenReason && (
                        <div className="mt-1 text-[11px] text-rose-600 dark:text-rose-400">
                          Заморозка: {d.frozenReason}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Причина спора */}
                  <div className="rounded-2xl border border-rose-200/70 bg-rose-50/50 p-3 text-xs dark:border-rose-500/20 dark:bg-rose-950/20">
                    <div className="font-semibold text-rose-800 dark:text-rose-300">Причина спора</div>
                    <p className="mt-1 whitespace-pre-wrap text-[#0f241b] dark:text-emerald-50">{dsp.reason}</p>
                  </div>

                  {/* Внутренние заметки админа */}
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-[#0f241b] dark:text-white">
                      Внутренние заметки админа
                    </div>
                    {canWrite ? (
                      <form action={adminUpdateDisputeNotes.bind(null, dsp.id)} className="space-y-2">
                        <textarea
                          name="adminNotes"
                          rows={2}
                          defaultValue={dsp.adminNotes ?? ""}
                          placeholder="Внутренний ход разбирательства, доказательства, звонки сторонам..."
                          className="input text-xs"
                        />
                        <div className="flex justify-end">
                          <SubmitButton className="btn-sec btn-sm">Сохранить заметки</SubmitButton>
                        </div>
                      </form>
                    ) : (
                      <div className="rounded-2xl bg-[#f7fbf8] p-3 text-xs dark:bg-emerald-950/35">
                        {dsp.adminNotes || <span className="muted">Заметок пока нет</span>}
                      </div>
                    )}
                  </div>

                  {/* Итоговое решение или формы закрытия */}
                  {!active ? (
                    <div className="rounded-2xl border border-emerald-200/70 bg-emerald-50/50 p-3 text-xs dark:border-emerald-500/20 dark:bg-emerald-950/20">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-emerald-900 dark:text-emerald-300">
                          {st === "RESOLVED" ? "Итоговое решение арбитража" : "Причина отклонения спора"}
                        </span>
                        <span className="muted text-[11px]">
                          {dsp.resolvedByAdminEmail ? dsp.resolvedByAdminEmail + " · " : ""}
                          {dsp.resolvedAt ? formatDateTime(dsp.resolvedAt) : ""}
                        </span>
                      </div>
                      <p className="mt-1 whitespace-pre-wrap text-[#0f241b] dark:text-emerald-50">
                        {dsp.resolution || "—"}
                      </p>
                    </div>
                  ) : (
                    canWrite && (
                      <div className="flex flex-wrap gap-2 border-t border-[#0f2d1e]/[0.07] pt-3 dark:border-emerald-400/10">
                        <Modal
                          trigger="Зафиксировать решение и разморозить"
                          title={"Решение по спору · " + d.code}
                          triggerClass="btn btn-sm"
                        >
                          <form action={adminResolveDispute.bind(null, dsp.id)} className="space-y-3">
                            <p className="muted text-xs">
                              Опишите итоговое решение арбитража. Оно сохранится в карточке спора и в журнале аудита.
                            </p>
                            <label className="block text-xs">
                              <span className="muted">Итоговое решение *</span>
                              <textarea
                                name="resolution"
                                required
                                minLength={3}
                                rows={3}
                                placeholder="Например: стороны согласовали передачу, претензия снята..."
                                className="input mt-1"
                              />
                            </label>
                            <label className="flex items-center gap-2 text-xs">
                              <input type="checkbox" name="unfreeze" defaultChecked className="h-4 w-4 accent-emerald-600" />
                              <span>Разморозить сделку Мурабаха после фиксации решения</span>
                            </label>
                            <SubmitButton className="btn w-full">Зафиксировать решение</SubmitButton>
                          </form>
                        </Modal>

                        <Modal
                          trigger="Отклонить спор"
                          title={"Отклонить спор · " + d.code}
                          triggerClass="btn-danger btn-sm"
                        >
                          <form action={adminRejectDispute.bind(null, dsp.id)} className="space-y-3">
                            <label className="block text-xs">
                              <span className="muted">Причина отклонения *</span>
                              <textarea
                                name="resolution"
                                required
                                minLength={3}
                                rows={3}
                                placeholder="Например: нарушений условий сделки не выявлено"
                                className="input mt-1"
                              />
                            </label>
                            <label className="flex items-center gap-2 text-xs">
                              <input type="checkbox" name="unfreeze" defaultChecked className="h-4 w-4 accent-emerald-600" />
                              <span>Разморозить сделку после отклонения</span>
                            </label>
                            <SubmitButton className="btn-danger w-full">Отклонить спор</SubmitButton>
                          </form>
                        </Modal>
                        <form action={adminDeleteDispute.bind(null, dsp.id)}>
                          <SubmitButton
                            className="btn-sec btn-sm text-rose-600"
                            confirm={"Удалить спор по сделке " + d.code + "?"}
                          >
                            Удалить
                          </SubmitButton>
                        </form>
                      </div>
                    )
                  )}
                  {!active && canWrite && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <form action={adminReopenDispute.bind(null, dsp.id)}>
                        <SubmitButton
                          className="btn-sec btn-sm"
                          confirm={"Вернуть спор по сделке " + d.code + " в работу?"}
                        >
                          Вернуть в работу
                        </SubmitButton>
                      </form>
                      <form action={adminDeleteDispute.bind(null, dsp.id)}>
                        <SubmitButton
                          className="btn-danger btn-sm"
                          confirm={"Удалить закрытый спор по сделке " + d.code + "?"}
                        >
                          Удалить спор
                        </SubmitButton>
                      </form>
                    </div>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
