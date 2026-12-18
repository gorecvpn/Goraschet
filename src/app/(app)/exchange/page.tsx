import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canAccessExchange } from "@/lib/subscription";
import { formatDate } from "@/lib/dates";
import { formatRub } from "@/lib/money";
import {
  formatPublicId,
  P2P_DEAL_STATUS_LABEL,
  P2P_DEAL_STATUS_TONE,
  P2P_OFFER_STATUS_LABEL,
} from "@/lib/p2p";
import { Badge, Card, Empty, PageHeader, Stat } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { getFeatureFlags } from "@/lib/featureFlags";
import { FeatureDisabledNotice } from "@/components/MaintenanceScreen";

export const metadata = { title: "Биржа Мурабаха" };

export default async function ExchangePage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; city?: string; q?: string; ok?: string; err?: string }>;
}) {
  const [u, flags] = await Promise.all([requireUser(["OWNER", "MANAGER"]), getFeatureFlags()]);
  if (!flags.exchangeEnabled) {
    return (
      <div className="space-y-4">
        <PageHeader title="Биржа Мурабаха" />
        <FeatureDisabledNotice
          title="Биржа Мурабаха временно отключена администратором"
          message="Приём новых заявок и предложений на Бирже Мурабаха временно приостановлен. Все уже оформленные договоры работают в обычном режиме."
          backHref="/dashboard"
          backLabel="На главную"
        />
      </div>
    );
  }
  const sp = await searchParams;
  const tab = sp.tab === "offers" || sp.tab === "selected" ? sp.tab : "open";
  const city = (sp.city ?? "").trim();
  const q = (sp.q ?? "").trim();
  const allowed = canAccessExchange(u.org);

  const [openDeals, myOffers, selectedDeals] = await Promise.all([
    prisma.p2pDeal.findMany({
      where: {
        status: "OPEN_FOR_OFFERS",
        ...(city ? { city: { contains: city, mode: "insensitive" } } : {}),
        ...(q
          ? {
              OR: [
                { itemName: { contains: q, mode: "insensitive" } },
                { buyerFullName: { contains: q, mode: "insensitive" } },
                { code: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      include: {
        offers: { select: { id: true, orgId: true, status: true } },
        buyer: { select: { publicId: true } },
        seller: { select: { publicId: true, fullName: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    prisma.p2pOffer.findMany({
      where: { orgId: u.orgId },
      include: {
        deal: {
          include: {
            buyer: { select: { publicId: true } },
            seller: { select: { publicId: true } },
          },
        },
      },
      orderBy: { updatedAt: "desc" },
      take: 100,
    }),
    prisma.p2pDeal.findMany({
      where: { selectedOrgId: u.orgId },
      include: {
        buyer: { select: { publicId: true } },
        seller: { select: { publicId: true, fullName: true } },
        contract: { select: { id: true, number: true } },
      },
      orderBy: { updatedAt: "desc" },
      take: 100,
    }),
  ]);

  return (
    <div className="space-y-5">
      <Flash ok={sp.ok} err={sp.err} />

      <PageHeader
        title="Биржа Мурабаха"
        subtitle="Подтверждённые продавцами заявки на халяльную рассрочку (мурабаха)"
        actions={
          <form className="flex flex-wrap gap-2">
            <input type="hidden" name="tab" value={tab} />
            <input name="city" defaultValue={city} placeholder="Город..." className="input w-36" />
            <input name="q" defaultValue={q} placeholder="Товар, ФИО, код..." className="input w-44" />
            <button className="btn-sec">Фильтр</button>
          </form>
        }
      />

      {!allowed && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800 dark:border-rose-800/60 dark:bg-rose-950/50 dark:text-rose-200">
          Доступ вашей компании к бирже заявок ограничен (подписка неактивна или отключён доступ администратором платформы).
        </div>
      )}

      <div className="stagger grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Stat label="Открыто на бирже" value={openDeals.length} accent="mint" />
        <Stat label="Мои предложения" value={myOffers.length} accent="sky" />
        <Stat label="Выбрали нас" value={selectedDeals.length} tone="good" accent="lavender" />
      </div>

      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {[
          ["open", `Открытые заявки (${openDeals.length})`],
          ["offers", `Мои предложения (${myOffers.length})`],
          ["selected", `Выбранные / закрытые (${selectedDeals.length})`],
        ].map(([k, label]) => (
          <Link
            key={k}
            href={"/exchange?tab=" + k + (city ? "&city=" + encodeURIComponent(city) : "") + (q ? "&q=" + encodeURIComponent(q) : "")}
            className={
              "whitespace-nowrap rounded-full px-4 py-2 text-sm font-semibold transition " +
              (tab === k
                ? "bg-[#138a40] text-white shadow-sm"
                : "bg-white/80 text-[#355245] hover:bg-emerald-50 dark:bg-[#121f1a]/80 dark:text-emerald-100/80")
            }
          >
            {label}
          </Link>
        ))}
      </div>

      {tab === "open" && (
        <div className="space-y-3">
          {openDeals.length === 0 ? (
            <Card><Empty>Сейчас нет открытых заявок по выбранному фильтру.</Empty></Card>
          ) : (
            openDeals.map((d) => {
              const myOffer = d.offers.find((o) => o.orgId === u.orgId && o.status === "PENDING");
              const activeOffers = d.offers.filter((o) => o.status === "PENDING").length;
              return (
                <Link key={d.id} href={"/exchange/" + d.id} className="card card-hover block p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      {d.sellerPhotoData && (
                        <img
                          src={d.sellerPhotoData}
                          alt=""
                          className="h-14 w-14 shrink-0 rounded-2xl border border-[#0f2d1e]/10 object-cover"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-[#567164] dark:text-emerald-300/70">{d.code}</span>
                          <Badge tone="blue">{d.city}</Badge>
                          {myOffer && <Badge tone="green">Вы уже отправили предложение</Badge>}
                        </div>
                        <h3 className="mt-1 text-base font-bold text-[#0d2118] dark:text-white">{d.itemName}</h3>
                        <div className="muted mt-0.5 text-xs">
                          Покупатель: {d.buyerFullName} (ID {formatPublicId(d.buyer.publicId)}) · Продавец: ID {formatPublicId(d.seller.publicId)} · {formatDate(d.createdAt)}
                        </div>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-lg font-extrabold text-[#138a40] tabular-nums dark:text-emerald-400">
                        {formatRub(d.itemPrice)}
                      </div>
                      <div className="muted text-xs">
                        {d.desiredTermMonths} мес. · Предложений: {activeOffers}
                      </div>
                    </div>
                  </div>
                </Link>
              );
            })
          )}
        </div>
      )}

      {tab === "offers" && (
        <div className="space-y-3">
          {myOffers.length === 0 ? (
            <Card><Empty>Вы ещё не отправляли предложений на бирже.</Empty></Card>
          ) : (
            myOffers.map((o) => (
              <Link key={o.id} href={"/exchange/" + o.dealId} className="card card-hover block p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold">{o.deal.code}</span>
                      <Badge tone={o.status === "ACCEPTED" ? "green" : o.status === "PENDING" ? "blue" : "slate"}>
                        {P2P_OFFER_STATUS_LABEL[o.status]}
                      </Badge>
                    </div>
                    <h3 className="mt-1 text-base font-bold">{o.deal.itemName}</h3>
                    <div className="muted text-xs">{o.deal.buyerFullName} · {o.deal.city}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-lg font-extrabold tabular-nums">{formatRub(o.total)}</div>
                    <div className="muted text-xs">{o.termMonths} мес. × {formatRub(o.paymentAmount)}/мес.</div>
                  </div>
                </div>
              </Link>
            ))
          )}
        </div>
      )}

      {tab === "selected" && (
        <div className="space-y-3">
          {selectedDeals.length === 0 ? (
            <Card><Empty>Пока нет сделок, где покупатель выбрал вашу компанию.</Empty></Card>
          ) : (
            selectedDeals.map((d) => (
              <Link key={d.id} href={"/exchange/" + d.id} className="card card-hover block p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold">{d.code}</span>
                      <Badge tone={P2P_DEAL_STATUS_TONE[d.status]}>{P2P_DEAL_STATUS_LABEL[d.status]}</Badge>
                      {d.contract && <Badge tone="green">Договор №{d.contract.number}</Badge>}
                    </div>
                    <h3 className="mt-1 text-base font-bold">{d.itemName}</h3>
                    <div className="muted text-xs">{d.buyerFullName} · {d.city}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-lg font-extrabold tabular-nums">{formatRub(d.itemPrice)}</div>
                    <div className="muted text-xs">Цена выкупа</div>
                  </div>
                </div>
              </Link>
            ))
          )}
        </div>
      )}
    </div>
  );
}
