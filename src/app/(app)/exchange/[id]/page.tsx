import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canAccessExchange } from "@/lib/subscription";
import { checkBlacklist } from "@/lib/blacklist";
import { cashboxScope } from "@/lib/access";
import { formatDate } from "@/lib/dates";
import { formatBp, formatRub } from "@/lib/money";
import {
  canCompanyMarkPaid,
  canCompanyOffer,
  canFinalizeDeal,
  formatPublicId,
  formatRuPhone,
  P2P_DEAL_STATUS_LABEL,
  P2P_DEAL_STATUS_TONE,
  P2P_FULFILLMENT_LABEL,
} from "@/lib/p2p";
import { Badge, Card, PageHeader } from "@/components/ui";
import { PassportVerificationInfo } from "@/components/PassportPhotoThumbs";
import { Flash } from "@/components/Flash";
import { getFeatureFlags } from "@/lib/featureFlags";
import { FeatureDisabledNotice } from "@/components/MaintenanceScreen";
import { SubmitButton } from "@/components/SubmitButton";
import { OfferCalcForm } from "@/components/OfferCalcForm";
import {
  finalizeP2pDealAction,
  markCompanyPaidSellerAction,
  submitP2pOfferAction,
  withdrawP2pOfferAction,
} from "../actions";

export const metadata = { title: "Заявка на бирже" };

export default async function ExchangeDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const [u, flags] = await Promise.all([requireUser(["OWNER", "MANAGER"]), getFeatureFlags()]);
  if (!flags.exchangeEnabled) {
    return (
      <div className="space-y-4">
        <PageHeader title="Биржа Мурабаха" />
        <FeatureDisabledNotice
          title="Биржа Мурабаха временно отключена администратором"
          message="Доступ к заявкам на Бирже Мурабаха временно приостановлен администратором платформы."
          backHref="/dashboard"
          backLabel="На главную"
        />
      </div>
    );
  }
  const { id } = await params;
  const sp = await searchParams;
  const allowed = canAccessExchange(u.org);

  const deal = await prisma.p2pDeal.findUnique({
    where: { id },
    include: {
      buyer: { include: { passportPhotos: { select: { side: true } } } },
      seller: true,
      offers: { where: { orgId: u.orgId } },
      contract: { select: { id: true, number: true } },
    },
  });
  if (!deal) notFound();
  if (deal.status === "WAITING_SELLER" || deal.status === "DECLINED_BY_SELLER") notFound();

  const myOffer = deal.offers[0] ?? null;
  const isSelectedByBuyer = deal.selectedOrgId === u.orgId;
  const [blacklistHits, cashboxes] = await Promise.all([
    checkBlacklist(u.orgId, deal.buyerPhone, deal.buyerPassport),
    isSelectedByBuyer
      ? prisma.cashbox.findMany({ where: { ...cashboxScope(u), archived: false }, orderBy: { name: "asc" } })
      : Promise.resolve([]),
  ]);

  const finalizeCheck = canFinalizeDeal({
    status: deal.status,
    chosenFulfillmentMode: deal.chosenFulfillmentMode,
    buyerSignedAt: deal.buyerSignedAt,
    companyPaidSellerAt: deal.companyPaidSellerAt,
    sellerHandoverAt: deal.sellerHandoverAt,
  });

  return (
    <div className="space-y-5">
      <Flash ok={sp.ok} err={sp.err} />

      <PageHeader
        title={deal.itemName}
        subtitle={`Код ${deal.code} · ${deal.city} · Цена товара ${formatRub(deal.itemPrice)}`}
        actions={
          <div className="flex items-center gap-2">
            <Badge tone={P2P_DEAL_STATUS_TONE[deal.status]}>{P2P_DEAL_STATUS_LABEL[deal.status]}</Badge>
            <Link href="/exchange" className="btn-sec btn-sm">← К бирже</Link>
          </div>
        }
      />

      {blacklistHits.length > 0 && (
        <div className="rounded-2xl border border-rose-300 bg-rose-50 p-4 text-sm text-rose-900 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200">
          <div className="font-extrabold">⚠ Внимание: покупатель найден в чёрном списке ({blacklistHits.length})</div>
          <ul className="mt-1 list-disc pl-5 text-xs">
            {blacklistHits.map((h) => (
              <li key={h.id}>
                {h.reason} {h.amountDue ? "· долг " + formatRub(h.amountDue) : ""} ({h.own ? "ваша организация" : "общий список"})
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Full verification data for buyer & seller */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Анкета покупателя (для проверки)">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
            <div><dt className="muted text-xs">ФИО</dt><dd className="font-semibold">{deal.buyerFullName}</dd></div>
            <div><dt className="muted text-xs">Телефон</dt><dd className="font-semibold tabular-nums">{formatRuPhone(deal.buyerPhone)}</dd></div>
            <div><dt className="muted text-xs">ID в системе</dt><dd className="font-mono font-bold">{formatPublicId(deal.buyer.publicId)}</dd></div>
            <div><dt className="muted text-xs">Город</dt><dd>{deal.city}</dd></div>
            <div><dt className="muted text-xs">Паспорт</dt><dd className="font-mono">{deal.buyerPassport || "—"}</dd></div>
            <div><dt className="muted text-xs">Доход / мес.</dt><dd className="font-semibold tabular-nums">{deal.buyerMonthlyIncome ? formatRub(deal.buyerMonthlyIncome) : "—"}</dd></div>
            <div className="col-span-2"><dt className="muted text-xs">Адрес</dt><dd>{deal.buyerAddress || "—"}</dd></div>
            <div className="col-span-2"><dt className="muted text-xs">Место работы</dt><dd>{deal.buyerWorkplace || "—"}</dd></div>
            {deal.buyerGuarantor && <div className="col-span-2"><dt className="muted text-xs">Поручитель</dt><dd>{deal.buyerGuarantor}</dd></div>}
            {deal.buyerComment && <div className="col-span-2"><dt className="muted text-xs">Комментарий</dt><dd>{deal.buyerComment}</dd></div>}
          </dl>
          <div className="mt-3 border-t border-[#0f2d1e]/10 pt-3 dark:border-emerald-400/10">
            <div className="muted mb-1.5 text-xs">Верификация по паспорту</div>
            <PassportVerificationInfo
              personId={deal.buyer.id}
              status={deal.buyer.verificationStatus}
              note={deal.buyer.verificationNote}
              verifiedAt={deal.buyer.verifiedAt}
              sides={deal.buyer.passportPhotos.map((ph) => ph.side)}
            />
          </div>
        </Card>

        <Card title="Товар и продавец">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
            <div><dt className="muted text-xs">Цена выкупа</dt><dd className="text-base font-extrabold text-[#138a40] tabular-nums dark:text-emerald-400">{formatRub(deal.itemPrice)}</dd></div>
            <div><dt className="muted text-xs">Желаемый срок</dt><dd className="font-semibold">{deal.desiredTermMonths} мес. (ежемесячно)</dd></div>
            <div><dt className="muted text-xs">Продавец</dt><dd className="font-semibold">{deal.seller.fullName || "Без имени"}</dd></div>
            <div><dt className="muted text-xs">Телефон / ID продавца</dt><dd className="tabular-nums">{formatRuPhone(deal.seller.phone)} · <span className="font-mono">{formatPublicId(deal.seller.publicId)}</span></dd></div>
            {deal.sellerSerialNumber && <div className="col-span-2"><dt className="muted text-xs">Серийный № / IMEI</dt><dd className="font-mono">{deal.sellerSerialNumber}</dd></div>}
            {deal.itemDescription && <div className="col-span-2"><dt className="muted text-xs">Описание товара</dt><dd>{deal.itemDescription}</dd></div>}
            {deal.sellerItemNotes && <div className="col-span-2"><dt className="muted text-xs">Подтверждение продавца</dt><dd>{deal.sellerItemNotes} ({deal.sellerConfirmedAt ? formatDate(deal.sellerConfirmedAt) : ""})</dd></div>}
          </dl>
          {deal.sellerPhotoData && (
            <div className="mt-4">
              <img src={deal.sellerPhotoData} alt={deal.itemName} className="max-h-60 rounded-2xl border border-[#0f2d1e]/10 object-contain" />
            </div>
          )}
        </Card>
      </div>

      {/* Submit / update offer when OPEN_FOR_OFFERS */}
      {canCompanyOffer(deal.status) && allowed && (
        <Card
          title={myOffer && myOffer.status === "PENDING" ? "Ваше предложение на бирже" : "Одобрить и отправить предложение"}
          actions={
            myOffer && myOffer.status === "PENDING" ? (
              <form action={withdrawP2pOfferAction.bind(null, deal.id)}>
                <SubmitButton className="btn-sec btn-sm">Отозвать предложение</SubmitButton>
              </form>
            ) : undefined
          }
        >
          <OfferCalcForm
            action={submitP2pOfferAction.bind(null, deal.id)}
            itemPriceKopecks={deal.itemPrice}
            defaultTermMonths={deal.desiredTermMonths}
            existing={myOffer && myOffer.status === "PENDING" ? myOffer : null}
          />
        </Card>
      )}

      {/* Selected company closing panel */}
      {deal.status === "COMPANY_SELECTED" && isSelectedByBuyer && myOffer && (
        <Card title="Покупатель выбрал вашу компанию — оформление выкупа">
          <div className="mb-4 grid gap-3 rounded-2xl bg-[#f3f9f5] p-4 text-xs dark:bg-emerald-950/40 sm:grid-cols-4">
            <div><div className="muted">Формат</div><div className="font-bold">{deal.chosenFulfillmentMode ? P2P_FULFILLMENT_LABEL[deal.chosenFulfillmentMode] : "—"}</div></div>
            <div><div className="muted">Итого договор</div><div className="font-extrabold tabular-nums">{formatRub(myOffer.total)}</div></div>
            <div><div className="muted">Наценка ({formatBp(myOffer.markupBp)})</div><div className="font-bold tabular-nums">{formatRub(myOffer.markup)}</div></div>
            <div><div className="muted">Первый взнос / Платёж</div><div className="font-bold tabular-nums">{formatRub(myOffer.downPayment)} / {formatRub(myOffer.paymentAmount)}</div></div>
          </div>

          {deal.chosenFulfillmentMode === "REMOTE" && (
            <div className="mb-4 space-y-2 rounded-2xl border border-[#0f2d1e]/10 p-4 text-xs dark:border-emerald-400/15">
              <div className="font-bold text-sm">Статус дистанционной сделки:</div>
              <div className="flex items-center justify-between"><span>1. Покупатель подписал договор PIN-кодом</span><Badge tone={deal.buyerSignedAt ? "green" : "amber"}>{deal.buyerSignedAt ? "Да ✓" : "Ждём"}</Badge></div>
              <div className="flex items-center justify-between"><span>2. Компания оплатила выкуп продавцу ({formatRub(deal.itemPrice)})</span><Badge tone={deal.companyPaidSellerAt ? "green" : "amber"}>{deal.companyPaidSellerAt ? "Да ✓" : "Не отмечено"}</Badge></div>
              <div className="flex items-center justify-between"><span>3. Продавец подтвердил деньги и передачу (PIN)</span><Badge tone={deal.sellerHandoverAt ? "green" : "slate"}>{deal.sellerHandoverAt ? "Да ✓" : "Ждём"}</Badge></div>
              <div className="flex items-center justify-between"><span>4. Покупатель подтвердил получение товара</span><Badge tone={deal.buyerReceivedAt ? "green" : "slate"}>{deal.buyerReceivedAt ? "Да ✓" : "Ждём"}</Badge></div>

              {canCompanyMarkPaid(deal) && (
                <form action={markCompanyPaidSellerAction.bind(null, deal.id)} className="pt-2">
                  <SubmitButton className="btn btn-sm">Подтвердить оплату выкупа продавцу ({formatRub(deal.itemPrice)})</SubmitButton>
                </form>
              )}
            </div>
          )}

          {finalizeCheck.ok ? (
            <form action={finalizeP2pDealAction.bind(null, deal.id)} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                {myOffer.downPayment > 0 && (
                  <label className="block">
                    <span className="label">Касса для первого взноса ({formatRub(myOffer.downPayment)})</span>
                    <select name="downPaymentCashboxId" className="input">
                      <option value="">Без проводки по кассе</option>
                      {cashboxes.map((cb) => <option key={cb.id} value={cb.id}>{cb.name}</option>)}
                    </select>
                  </label>
                )}
                <label className="block">
                  <span className="label">Списать выкуп товара ({formatRub(deal.itemPrice)}) из кассы</span>
                  <select name="buyoutCashboxId" className="input">
                    <option value="">Не списывать из кассы</option>
                    {cashboxes.map((cb) => <option key={cb.id} value={cb.id}>{cb.name}</option>)}
                  </select>
                </label>
              </div>
              <SubmitButton className="btn w-full py-3 text-sm">
                Завершить выкуп и оформить договор рассрочки в CRM
              </SubmitButton>
            </form>
          ) : (
            <div className="rounded-2xl bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              {finalizeCheck.reason}
            </div>
          )}
        </Card>
      )}

      {deal.status === "COMPLETED" && isSelectedByBuyer && deal.contract && (
        <Card title="Договор оформлен в CRM">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm">Сделка успешно переведена в договор рассрочки №{deal.contract.number} с графиком платежей.</p>
            <Link href={"/contracts/" + deal.contract.id} className="btn btn-sm">Открыть договор №{deal.contract.number} →</Link>
          </div>
        </Card>
      )}
    </div>
  );
}
