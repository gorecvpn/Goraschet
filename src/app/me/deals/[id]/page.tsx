import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requirePerson } from "@/lib/personAuth";
import { formatDate } from "@/lib/dates";
import { formatBp, formatRub } from "@/lib/money";
import {
  canBuyerCancel,
  canBuyerConfirmReceipt,
  canBuyerSignRemote,
  canSellerConfirmHandover,
  canSellerRespond,
  formatPublicId,
  formatRuPhone,
  intervalLabel,
  P2P_DEAL_STATUS_LABEL,
  P2P_DEAL_STATUS_TONE,
  P2P_FULFILLMENT_LABEL,
} from "@/lib/p2p";
import { Badge, Card, Progress, Table } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { SellerConfirmForm } from "@/components/SellerConfirmForm";
import {
  buyerConfirmReceiptAction,
  buyerSelectOfferAction,
  buyerSignRemoteAction,
  cancelP2pDealAction,
  sellerConfirmDealAction,
  sellerConfirmHandoverAction,
  sellerDeclineDealAction,
} from "../../actions";

export const metadata = { title: "P2P-сделка" };

export default async function MeDealDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const person = await requirePerson();
  const { id } = await params;
  const sp = await searchParams;

  const deal = await prisma.p2pDeal.findUnique({
    where: { id },
    include: {
      buyer: { select: { id: true, publicId: true, fullName: true, phone: true } },
      seller: { select: { id: true, publicId: true, fullName: true, phone: true } },
      selectedOrg: { select: { id: true, name: true, phone: true, exchangeVerified: true } },
      offers: {
        include: { org: { select: { id: true, name: true, phone: true, exchangeVerified: true } } },
        orderBy: { total: "asc" },
      },
      contract: {
        include: {
          client: { select: { publicToken: true } },
          schedule: { orderBy: { index: "asc" } },
        },
      },
    },
  });

  if (!deal || (deal.buyerId !== person.id && deal.sellerId !== person.id)) notFound();
  const isBuyer = deal.buyerId === person.id;
  const isSeller = deal.sellerId === person.id;
  const pendingOffers = deal.offers.filter((o) => o.status === "PENDING");
  const selectedOffer = deal.offers.find((o) => o.id === deal.selectedOfferId) ?? null;

  const stepIndex =
    deal.status === "WAITING_SELLER"
      ? 1
      : deal.status === "OPEN_FOR_OFFERS"
        ? 2
        : deal.status === "COMPANY_SELECTED"
          ? 3
          : deal.status === "COMPLETED"
            ? 4
            : 0;

  return (
    <div className="space-y-5">
      <Flash ok={sp.ok} err={sp.err} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-bold text-[#567164] dark:text-emerald-300/70">{deal.code}</span>
            <Badge tone={P2P_DEAL_STATUS_TONE[deal.status]}>{P2P_DEAL_STATUS_LABEL[deal.status]}</Badge>
            <Badge tone="slate">{isBuyer ? "Вы покупатель" : "Вы продавец"}</Badge>
          </div>
          <h1 className="mt-1.5 text-2xl font-extrabold tracking-tight text-[#0d2118] dark:text-white">
            {deal.itemName}
          </h1>
          <div className="muted mt-0.5 text-xs">
            {deal.city} · Цена товара: <strong>{formatRub(deal.itemPrice)}</strong> · Желаемый срок: {deal.desiredTermMonths} плат. ({intervalLabel(deal.desiredIntervalDays)})
          </div>
        </div>
        <Link href={isSeller ? "/me?tab=sell" : "/me?tab=buy"} className="btn-sec btn-sm">
          ← Назад
        </Link>
      </div>

      {/* Step progress */}
      {stepIndex > 0 && (
        <div className="card p-4">
          <div className="grid grid-cols-4 gap-2 text-center text-[11px] font-semibold">
            {[
              [1, "Подтверждение продавца"],
              [2, "Предложения компаний"],
              [3, "Выкуп и оформление"],
              [4, "Договор активен"],
            ].map(([n, label]) => (
              <div key={String(n)} className="space-y-1.5">
                <div
                  className={
                    "mx-auto flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold " +
                    (stepIndex >= Number(n)
                      ? "bg-[#19b965] text-white"
                      : "bg-[#edf4f0] text-[#567164] dark:bg-emerald-950/70 dark:text-emerald-200/50")
                  }
                >
                  {stepIndex > Number(n) ? "✓" : n}
                </div>
                <div className={stepIndex >= Number(n) ? "text-[#0d2118] dark:text-white" : "muted"}>{label}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Seller confirmation block */}
      {isSeller && canSellerRespond(deal.status) && (
        <Card title="Подтвердите сделку, чтобы отправить её на биржу компаний">
          <p className="muted mb-4 text-sm">
            Покупатель <strong>{deal.buyerFullName}</strong> хочет купить у вас <strong>{deal.itemName}</strong> за{" "}
            <strong>{formatRub(deal.itemPrice)}</strong>. После вашего подтверждения название товара и цена фиксируются, и заявку увидят компании рассрочки.
          </p>
          <SellerConfirmForm
            confirmAction={sellerConfirmDealAction.bind(null, deal.id)}
            declineAction={sellerDeclineDealAction.bind(null, deal.id)}
          />
        </Card>
      )}

      {/* Buyer waiting for seller */}
      {isBuyer && deal.status === "WAITING_SELLER" && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-bold text-[#0d2118] dark:text-white">Ожидаем подтверждения продавца</div>
              <p className="muted mt-1 text-xs">
                Продавец ({deal.seller.fullName || "ID " + formatPublicId(deal.seller.publicId)}) должен подтвердить товар и цену в своём кабинете, после чего заявка появится у компаний рассрочки.
              </p>
            </div>
            {canBuyerCancel(deal.status) && (
              <form action={cancelP2pDealAction.bind(null, deal.id)}>
                <SubmitButton className="btn-sec btn-sm">Отменить заявку</SubmitButton>
              </form>
            )}
          </div>
        </Card>
      )}

      {/* Buyer viewing approving companies' offers */}
      {deal.status === "OPEN_FOR_OFFERS" && (
        <Card
          title={
            isBuyer
              ? `Предложения от одобривших компаний (${pendingOffers.length})`
              : `Заявка на бирже · Предложений: ${pendingOffers.length}`
          }
          actions={
            isBuyer && canBuyerCancel(deal.status) ? (
              <form action={cancelP2pDealAction.bind(null, deal.id)}>
                <SubmitButton className="btn-sec btn-sm">Отменить заявку</SubmitButton>
              </form>
            ) : undefined
          }
        >
          {pendingOffers.length === 0 ? (
            <p className="muted py-4 text-sm">
              Заявка опубликована на бирже. Как только компании рассрочки проверят её и одобрят — здесь появятся их предложения с точной суммой, наценкой и графиком.
            </p>
          ) : (
            <div className="space-y-3">
              {pendingOffers.map((o) => (
                <div key={o.id} className="rounded-2xl border border-[#0f2d1e]/10 bg-[#f7fbf9] p-4 dark:border-emerald-400/15 dark:bg-emerald-950/30">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-extrabold text-[#0d2118] dark:text-white">{o.org.name}</span>
                        {o.org.exchangeVerified && <Badge tone="green">✓ Верифицирована</Badge>}
                        <Badge tone="blue">{P2P_FULFILLMENT_LABEL[o.fulfillmentMode]}</Badge>
                      </div>
                      {o.officeAddress && <div className="muted mt-1 text-xs">Офис: {o.officeAddress}</div>}
                      {o.comment && <div className="mt-1 text-xs text-[#355245] dark:text-emerald-100/80">{o.comment}</div>}
                    </div>
                    <div className="text-right">
                      <div className="text-xl font-extrabold text-[#138a40] tabular-nums dark:text-emerald-400">
                        {formatRub(o.total)}
                      </div>
                      <div className="muted text-xs">итого с наценкой (0% штрафов)</div>
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-white/90 p-3 text-xs dark:bg-[#121f1a]/80 sm:grid-cols-4">
                    <div>
                      <div className="muted">Цена товара</div>
                      <div className="font-bold tabular-nums">{formatRub(o.itemPrice)}</div>
                    </div>
                    <div>
                      <div className="muted">Наценка ({formatBp(o.markupBp)})</div>
                      <div className="font-bold tabular-nums">{formatRub(o.markup)}</div>
                    </div>
                    <div>
                      <div className="muted">Первый взнос</div>
                      <div className="font-bold tabular-nums">{formatRub(o.downPayment)}</div>
                    </div>
                    <div>
                      <div className="muted">Платёж ({o.termMonths}× {intervalLabel(o.intervalDays)})</div>
                      <div className="font-extrabold text-[#138a40] tabular-nums dark:text-emerald-300">{formatRub(o.paymentAmount)}</div>
                    </div>
                  </div>

                  {isBuyer && (
                    <form action={buyerSelectOfferAction.bind(null, deal.id, o.id)} className="mt-3 flex flex-wrap items-center justify-between gap-3">
                      {o.fulfillmentMode === "BOTH" ? (
                        <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
                          <span>Как оформить:</span>
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <input type="radio" name="chosenMode" value="OFFICE" defaultChecked />
                            <span>В офисе / при встрече</span>
                          </label>
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <input type="radio" name="chosenMode" value="REMOTE" />
                            <span>Дистанционно (PIN)</span>
                          </label>
                        </div>
                      ) : (
                        <input type="hidden" name="chosenMode" value={o.fulfillmentMode} />
                      )}
                      <SubmitButton className="btn btn-sm px-5 py-2.5">Выбрать эту компанию</SubmitButton>
                    </form>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* Company selected: Office or Remote closing */}
      {deal.status === "COMPANY_SELECTED" && selectedOffer && (
        <Card title="Выкуп товара и оформление договора мурабахи">
          <div className="mb-4 grid gap-3 rounded-2xl bg-[#f3f9f5] p-4 text-xs dark:bg-emerald-950/40 sm:grid-cols-3">
            <div>
              <div className="muted">Выбранная компания</div>
              <div className="mt-0.5 text-sm font-bold text-[#0d2118] dark:text-white">
                {deal.selectedOrg?.name}
                {deal.selectedOrg?.exchangeVerified ? " ✓" : ""}
              </div>
              {selectedOffer.managerContact && <div className="muted mt-0.5">Менеджер: {selectedOffer.managerContact}</div>}
            </div>
            <div>
              <div className="muted">Формат оформления</div>
              <div className="mt-0.5 text-sm font-bold text-[#138a40] dark:text-emerald-300">
                {deal.chosenFulfillmentMode ? P2P_FULFILLMENT_LABEL[deal.chosenFulfillmentMode] : "—"}
              </div>
              {selectedOffer.officeAddress && <div className="muted mt-0.5">Адрес: {selectedOffer.officeAddress}</div>}
            </div>
            <div>
              <div className="muted">Итого договор / Платёж</div>
              <div className="mt-0.5 text-sm font-extrabold tabular-nums">
                {formatRub(selectedOffer.total)} · {formatRub(selectedOffer.paymentAmount)} ({selectedOffer.termMonths}×)
              </div>
              <div className="muted mt-0.5">Первый взнос: {formatRub(selectedOffer.downPayment)}</div>
            </div>
          </div>

          {deal.chosenFulfillmentMode === "OFFICE" ? (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 text-sm dark:border-emerald-800/50 dark:bg-emerald-950/30">
              <div className="font-bold text-[#0d2118] dark:text-white">Оформление в офисе / при встрече</div>
              <p className="mt-1 text-xs leading-relaxed text-[#355245] dark:text-emerald-100/80">
                Назовите менеджеру код сделки <strong className="font-mono">{deal.code}</strong>. Менеджер осмотрит товар, рассчитается с продавцом ({formatRub(deal.itemPrice)}) и нажмёт «Завершить выкуп» — после этого договор и график платежей сразу появятся в вашем кабинете.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {/* Step 1: Buyer signs with PIN */}
              <div className="rounded-2xl border border-[#0f2d1e]/10 p-4 dark:border-emerald-400/15">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-sm font-bold">1. Подписание договора покупателем (6-значный PIN)</div>
                  <Badge tone={deal.buyerSignedAt ? "green" : "amber"}>{deal.buyerSignedAt ? "Подписано ✓" : "Ожидает"}</Badge>
                </div>
                {isBuyer && canBuyerSignRemote(deal) && (
                  <form action={buyerSignRemoteAction.bind(null, deal.id)} className="mt-3 flex flex-wrap items-end gap-2">
                    <label className="block">
                      <span className="label">Введите ваш 6-значный PIN для подписи</span>
                      <input
                        name="pin"
                        type="password"
                        inputMode="numeric"
                        pattern="\d{6}"
                        maxLength={6}
                        required
                        placeholder="••••••"
                        className="input w-40 text-center tracking-[0.3em] tabular-nums"
                      />
                    </label>
                    <SubmitButton className="btn py-2.5 text-sm">Подписать договор мурабахи</SubmitButton>
                  </form>
                )}
              </div>

              {/* Step 2: Company pays seller */}
              <div className="rounded-2xl border border-[#0f2d1e]/10 p-4 dark:border-emerald-400/15">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-sm font-bold">2. Оплата выкупа товара компанией продавцу ({formatRub(deal.itemPrice)})</div>
                  <Badge tone={deal.companyPaidSellerAt ? "green" : "slate"}>{deal.companyPaidSellerAt ? "Оплачено ✓" : "Ожидает компанию"}</Badge>
                </div>
              </div>

              {/* Step 3: Seller confirms money received & item handed over with PIN */}
              <div className="rounded-2xl border border-[#0f2d1e]/10 p-4 dark:border-emerald-400/15">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-sm font-bold">3. Продавец подтверждает получение денег и передачу товара (PIN)</div>
                  <Badge tone={deal.sellerHandoverAt ? "green" : "slate"}>{deal.sellerHandoverAt ? "Подтверждено ✓" : "Ожидает"}</Badge>
                </div>
                {isSeller && canSellerConfirmHandover(deal) && (
                  <form action={sellerConfirmHandoverAction.bind(null, deal.id)} className="mt-3 flex flex-wrap items-end gap-2">
                    <label className="block">
                      <span className="label">Ваш 6-значный PIN</span>
                      <input
                        name="pin"
                        type="password"
                        inputMode="numeric"
                        pattern="\d{6}"
                        maxLength={6}
                        required
                        placeholder="••••••"
                        className="input w-40 text-center tracking-[0.3em] tabular-nums"
                      />
                    </label>
                    <SubmitButton className="btn py-2.5 text-sm">Деньги получил, товар передал</SubmitButton>
                  </form>
                )}
              </div>

              {/* Step 4: Buyer confirms item received */}
              <div className="rounded-2xl border border-[#0f2d1e]/10 p-4 dark:border-emerald-400/15">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-sm font-bold">4. Покупатель подтверждает получение товара → запуск договора</div>
                  <Badge tone={deal.buyerReceivedAt ? "green" : "slate"}>{deal.buyerReceivedAt ? "Получен ✓" : "Ожидает"}</Badge>
                </div>
                {isBuyer && canBuyerConfirmReceipt(deal) && (
                  <form action={buyerConfirmReceiptAction.bind(null, deal.id)} className="mt-3">
                    <SubmitButton className="btn py-2.5 text-sm">Товар получил — активировать договор</SubmitButton>
                  </form>
                )}
              </div>
            </div>
          )}
        </Card>
      )}

      {/* Completed contract & live payment schedule */}
      {deal.status === "COMPLETED" && deal.contract && (
        <Card
          title={`Активный договор №${deal.contract.number}`}
          actions={
            isBuyer ? (
              <Link href={"/c/" + deal.contract.client.publicToken} className="btn-sec btn-sm">
                Полный кабинет клиента ↗
              </Link>
            ) : undefined
          }
        >
          {(() => {
            const paid = deal.contract.schedule.reduce((s, it) => s + it.paidAmount, 0) + deal.contract.downPayment;
            return (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div>
                    <div className="muted text-xs">Итого по договору</div>
                    <div className="text-base font-extrabold tabular-nums">{formatRub(deal.contract.total)}</div>
                  </div>
                  <div>
                    <div className="muted text-xs">Первый взнос</div>
                    <div className="text-base font-bold tabular-nums">{formatRub(deal.contract.downPayment)}</div>
                  </div>
                  <div>
                    <div className="muted text-xs">Оплачено</div>
                    <div className="text-base font-bold text-[#138a40] tabular-nums dark:text-emerald-400">{formatRub(paid)}</div>
                  </div>
                  <div>
                    <div className="muted text-xs">Остаток</div>
                    <div className="text-base font-bold tabular-nums">{formatRub(Math.max(0, deal.contract.total - paid))}</div>
                  </div>
                </div>
                <Progress value={paid} max={deal.contract.total} />

                {isBuyer && (
                  <Table>
                    <thead>
                      <tr>
                        <th>№</th>
                        <th>Дата платежа</th>
                        <th>Сумма</th>
                        <th>Оплачено</th>
                        <th>Статус</th>
                      </tr>
                    </thead>
                    <tbody>
                      {deal.contract.schedule.map((it) => {
                        const done = it.paidAmount >= it.amount;
                        return (
                          <tr key={it.id}>
                            <td>{it.index}</td>
                            <td>{formatDate(it.dueDate)}</td>
                            <td className="font-semibold tabular-nums">{formatRub(it.amount)}</td>
                            <td className="tabular-nums">{formatRub(it.paidAmount)}</td>
                            <td>
                              <Badge tone={done ? "green" : it.paidAmount > 0 ? "amber" : "slate"}>
                                {done ? "Оплачен" : it.paidAmount > 0 ? "Частично" : "Ожидает"}
                              </Badge>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </Table>
                )}
              </div>
            );
          })()}
        </Card>
      )}

      {/* Deal & item info card */}
      <Card title="Детали товара и сторон">
        <div className="grid gap-4 text-sm sm:grid-cols-2">
          <div className="space-y-1.5">
            <div className="muted text-xs font-bold uppercase">Товар</div>
            <div><strong>{deal.itemName}</strong> {deal.itemCategory ? `(${deal.itemCategory})` : ""}</div>
            {deal.itemDescription && <div className="muted text-xs">{deal.itemDescription}</div>}
            {deal.sellerSerialNumber && <div className="text-xs">Серийный № / IMEI: <span className="font-mono">{deal.sellerSerialNumber}</span></div>}
            {deal.sellerItemNotes && <div className="text-xs">Комментарий продавца: {deal.sellerItemNotes}</div>}
            {deal.sellerDeclineReason && (
              <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:bg-rose-950/50 dark:text-rose-200">
                Причина отклонения: {deal.sellerDeclineReason}
              </div>
            )}
            {deal.cancelReason && (
              <div className="rounded-xl bg-slate-100 px-3 py-2 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                Отмена: {deal.cancelReason}
              </div>
            )}
          </div>
          <div className="space-y-1.5">
            <div className="muted text-xs font-bold uppercase">Участники</div>
            <div className="text-xs">
              Покупатель: <strong>{deal.buyerFullName}</strong> · ID {formatPublicId(deal.buyer.publicId)} · {formatRuPhone(deal.buyerPhone)}
            </div>
            <div className="text-xs">
              Продавец: <strong>{deal.seller.fullName || "Без имени"}</strong> · ID {formatPublicId(deal.seller.publicId)} · {formatRuPhone(deal.seller.phone)}
            </div>
          </div>
        </div>
        {deal.sellerPhotoData && (
          <div className="mt-4">
            <div className="muted mb-1.5 text-xs font-bold uppercase">Фото товара от продавца</div>
            <img src={deal.sellerPhotoData} alt={deal.itemName} className="max-h-72 rounded-2xl border border-[#0f2d1e]/10 object-contain" />
          </div>
        )}
      </Card>
    </div>
  );
}
