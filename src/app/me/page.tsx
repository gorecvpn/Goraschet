import Link from "next/link";
import { prisma } from "@/lib/db";
import { requirePerson } from "@/lib/personAuth";
import { appUrl } from "@/lib/url";
import { formatDate } from "@/lib/dates";
import { formatRub } from "@/lib/money";
import {
  formatPublicId,
  formatRuPhone,
  P2P_DEAL_STATUS_LABEL,
  P2P_DEAL_STATUS_TONE,
} from "@/lib/p2p";
import { Badge, Card, Empty, Progress } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { CopyButton } from "@/components/CopyButton";
import { QrCodeSvg } from "@/components/QrCodeSvg";
import { SubmitButton } from "@/components/SubmitButton";
import { updatePersonProfileAction } from "./actions";
import { PassportVerificationCard } from "@/components/PassportVerificationCard";
import { normalizeVerificationStatus } from "@/lib/passport";
import { contractPaidCents, isBuyerDealFinished, isContractPaidOff, isSellerDealFinished } from "@/lib/personDeals";

export const metadata = { title: "Личный кабинет · Покупаю / Продаю" };

export default async function MePage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; ok?: string; err?: string }>;
}) {
  const person = await requirePerson();
  const sp = await searchParams;
  const tab =
    sp.tab === "sell" || sp.tab === "profile" || sp.tab === "completed" ? sp.tab : "buy";

  const [buyDeals, sellDeals] = await Promise.all([
    prisma.p2pDeal.findMany({
      where: { buyerId: person.id },
      include: {
        seller: { select: { publicId: true, fullName: true } },
        selectedOrg: { select: { name: true, exchangeVerified: true } },
        offers: { where: { status: "PENDING" }, select: { id: true } },
        contract: {
          include: {
            client: { select: { publicToken: true } },
            schedule: { orderBy: { index: "asc" } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    prisma.p2pDeal.findMany({
      where: { sellerId: person.id },
      include: {
        buyer: { select: { publicId: true, fullName: true } },
        selectedOrg: { select: { name: true } },
        offers: { where: { status: "PENDING" }, select: { id: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
  ]);

  const passportSides = await prisma.personPassportPhoto.findMany({
    where: { personId: person.id },
    select: { side: true },
  });
  const passportUploaded = {
    main: passportSides.some((s) => s.side === "MAIN"),
    registration: passportSides.some((s) => s.side === "REGISTRATION"),
  };
  const verification = normalizeVerificationStatus(person.verificationStatus);

  const activeBuyDeals = buyDeals.filter((d) => !isBuyerDealFinished(d));
  const activeSellDeals = sellDeals.filter((d) => !isSellerDealFinished(d));
  const completedDeals = [
    ...buyDeals.filter(isBuyerDealFinished).map((d) => ({ role: "buy" as const, deal: d })),
    ...sellDeals.filter(isSellerDealFinished).map((d) => ({ role: "sell" as const, deal: d })),
  ].sort((a, b) => b.deal.updatedAt.getTime() - a.deal.updatedAt.getTime() || b.deal.createdAt.getTime() - a.deal.createdAt.getTime());

  const waitingSellerCount = sellDeals.filter((d) => d.status === "WAITING_SELLER").length;
  const qrLink = appUrl("/me/buy?seller=" + person.publicId);
  const formattedId = formatPublicId(person.publicId);

  return (
    <div className="space-y-6">
      <Flash ok={sp.ok} err={sp.err} />

      {/* Hero Sber Banner with 7-digit ID & QR */}
      <section className="sber-banner p-5 sm:p-7">
        <div className="relative z-10 flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-2">
            <span className="inline-flex items-center rounded-full bg-white/12 px-3 py-1 text-xs font-semibold text-emerald-200 backdrop-blur">
              Халяльная рассрочка Мурабаха · 0% штрафов
            </span>
            <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
              {person.fullName || "Личный кабинет"}
            </h1>
            <div className="text-xs text-emerald-100/80">
              {formatRuPhone(person.phone)}
              {person.city ? " · " + person.city : ""}
            </div>
            <div className="pt-1">
              {verification === "VERIFIED" ? (
                <span className="inline-flex items-center rounded-full bg-emerald-400/20 px-2.5 py-0.5 text-xs font-semibold text-emerald-100">
                  ✓ Верифицирован
                </span>
              ) : verification === "PENDING" ? (
                <span className="inline-flex items-center rounded-full bg-amber-300/20 px-2.5 py-0.5 text-xs font-semibold text-amber-100">
                  Паспорт на проверке
                </span>
              ) : (
                <Link
                  href="/me?tab=profile"
                  className="inline-flex items-center rounded-full bg-white/12 px-2.5 py-0.5 text-xs font-semibold text-white/90 backdrop-blur hover:bg-white/20"
                >
                  {verification === "REJECTED" ? "Верификация отклонена — загрузите паспорт заново" : "Загрузите паспорт в профиле"}
                </Link>
              )}
            </div>

            <div className="pt-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-200/80">
                Ваш уникальный 7-значный ID
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-3">
                <span className="text-3xl font-extrabold tracking-wider text-white tabular-nums sm:text-4xl">
                  {formattedId}
                </span>
                <CopyButton text={person.publicId} label="Скопировать ID" />
              </div>
              <p className="mt-1.5 text-xs text-emerald-100/75">
                Покажите этот ID или QR-код покупателю — он сразу оформит покупку у вас в рассрочку.
              </p>
            </div>
          </div>

          <div className="flex shrink-0 flex-col items-center gap-1.5 self-start sm:self-center">
            <QrCodeSvg value={qrLink} size={132} />
            <span className="text-[11px] text-emerald-100/75">QR для продажи</span>
          </div>
        </div>
      </section>

      {/* Two Prominent Action Cards: Покупаю / Продаю */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Link
          href="/me/buy"
          className="card card-hover sber-pastel-mint group flex items-center justify-between gap-4 p-5"
        >
          <div className="min-w-0">
            <div className="text-xs font-bold uppercase tracking-wider text-[#138a40] dark:text-emerald-300">Покупатель</div>
            <div className="mt-1 text-xl font-extrabold text-[#0d2118] dark:text-white">Покупаю</div>
            <p className="muted mt-1 text-xs leading-relaxed">
              Введите 7-значный ID продавца, товар и цену — компании рассрочки пришлют свои предложения.
            </p>
          </div>
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#19b965] text-xl font-bold text-white shadow-sm transition-transform duration-200 group-hover:translate-x-1">
            →
          </span>
        </Link>

        <Link
          href="/me?tab=sell"
          className="card card-hover sber-pastel-sky group flex items-center justify-between gap-4 p-5"
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-sky-700 dark:text-sky-300">Продавец</span>
              {waitingSellerCount > 0 && (
                <Badge tone="amber">Ждут подтверждения: {waitingSellerCount}</Badge>
              )}
            </div>
            <div className="mt-1 text-xl font-extrabold text-[#0d2118] dark:text-white">Продаю</div>
            <p className="muted mt-1 text-xs leading-relaxed">
              Подтверждайте входящие заявки от покупателей и получайте полную оплату от выбранной компании.
            </p>
          </div>
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-sky-600 text-xl font-bold text-white shadow-sm transition-transform duration-200 group-hover:translate-x-1">
            →
          </span>
        </Link>
      </div>

      {/* Tabs */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {[
          ["buy", `Мои покупки (${activeBuyDeals.length})`],
          ["sell", `Мои продажи (${activeSellDeals.length})`],
          ["completed", `Завершённые (${completedDeals.length})`],
          ["profile", "Профиль"],
        ].map(([k, label]) => (
          <Link
            key={k}
            href={"/me?tab=" + k}
            className={
              "whitespace-nowrap rounded-full px-4 py-2 text-sm font-semibold transition " +
              (tab === k
                ? "bg-[#138a40] text-white shadow-sm"
                : "bg-white/80 text-[#355245] hover:bg-emerald-50 dark:bg-[#121f1a]/80 dark:text-emerald-100/80 dark:hover:bg-emerald-950/60")
            }
          >
            {label}
          </Link>
        ))}
      </div>

      {/* Tab: Мои покупки */}
      {tab === "buy" && (
        <div className="space-y-3">
          {activeBuyDeals.length === 0 ? (
            <Card>
              <Empty>
                {buyDeals.length > 0 ? (
                  <>
                    Активных покупок нет. Завершённые покупки — во вкладке{" "}
                    <Link href="/me?tab=completed" className="link font-semibold">«Завершённые»</Link>.
                  </>
                ) : (
                  <>
                    У вас пока нет покупок. Нажмите <Link href="/me/buy" className="link font-semibold">«Покупаю»</Link>, чтобы оформить товар в рассрочку у друга или любого продавца.
                  </>
                )}
              </Empty>
            </Card>
          ) : (
            activeBuyDeals.map((d) => {
              const paid = d.contract
                ? d.contract.schedule.reduce((s, it) => s + it.paidAmount, 0) + d.contract.downPayment
                : 0;
              const nextDue = d.contract?.schedule.find((it) => it.paidAmount < it.amount);
              return (
                <Link key={d.id} href={"/me/deals/" + d.id} className="card card-hover block p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-[#567164] dark:text-emerald-300/70">{d.code}</span>
                        <Badge tone={P2P_DEAL_STATUS_TONE[d.status]}>{P2P_DEAL_STATUS_LABEL[d.status]}</Badge>
                        {d.status === "OPEN_FOR_OFFERS" && d.offers.length > 0 && (
                          <Badge tone="green">Одобрили компании: {d.offers.length}</Badge>
                        )}
                      </div>
                      <h3 className="mt-1.5 text-base font-bold text-[#0d2118] dark:text-white">{d.itemName}</h3>
                      <div className="muted mt-0.5 text-xs">
                        Продавец: {d.seller.fullName || "ID " + formatPublicId(d.seller.publicId)} · {d.city} · {formatDate(d.createdAt)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-lg font-extrabold text-[#0d2118] tabular-nums dark:text-white">
                        {formatRub(d.contract ? d.contract.total : d.itemPrice)}
                      </div>
                      <div className="muted text-xs">
                        {d.contract ? "Итого по договору" : `Цена товара · ${d.desiredTermMonths} мес.`}
                      </div>
                    </div>
                  </div>

                  {d.selectedOrg && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-[#355245] dark:text-emerald-200/80">
                      <span>Компания: <strong>{d.selectedOrg.name}</strong></span>
                      {d.selectedOrg.exchangeVerified && <Badge tone="green">✓ Верифицирована</Badge>}
                    </div>
                  )}

                  {d.contract && (
                    <div className="mt-3 space-y-1.5 rounded-2xl bg-[#f3f9f5] p-3 dark:bg-emerald-950/40">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-[#138a40] dark:text-emerald-300">
                          Оплачено {formatRub(paid)} из {formatRub(d.contract.total)}
                        </span>
                        {nextDue && (
                          <span className="muted">
                            Следующий платёж: {formatDate(nextDue.dueDate)} · {formatRub(nextDue.amount - nextDue.paidAmount)}
                          </span>
                        )}
                      </div>
                      <Progress value={paid} max={d.contract.total} />
                    </div>
                  )}
                </Link>
              );
            })
          )}
        </div>
      )}

      {/* Tab: Мои продажи */}
      {tab === "sell" && (
        <div className="space-y-3">
          {activeSellDeals.length === 0 ? (
            <Card>
              <Empty>
                {sellDeals.length > 0 ? (
                  <>
                    Активных продаж нет. Завершённые продажи — во вкладке{" "}
                    <Link href="/me?tab=completed" className="link font-semibold">«Завершённые»</Link>.
                  </>
                ) : (
                  <>Входящих заявок на продажу пока нет. Передайте покупателю ваш ID <strong>{formattedId}</strong> или покажите QR-код выше.
                  </>
                )}
              </Empty>
            </Card>
          ) : (
            activeSellDeals.map((d) => (
              <Link key={d.id} href={"/me/deals/" + d.id} className="card card-hover block p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#567164] dark:text-emerald-300/70">{d.code}</span>
                      <Badge tone={P2P_DEAL_STATUS_TONE[d.status]}>{P2P_DEAL_STATUS_LABEL[d.status]}</Badge>
                    </div>
                    <h3 className="mt-1.5 text-base font-bold text-[#0d2118] dark:text-white">{d.itemName}</h3>
                    <div className="muted mt-0.5 text-xs">
                      Покупатель: {d.buyerFullName} (ID {formatPublicId(d.buyer.publicId)}) · {d.city} · {formatDate(d.createdAt)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-lg font-extrabold text-[#138a40] tabular-nums dark:text-emerald-400">
                      {formatRub(d.itemPrice)}
                    </div>
                    <div className="muted text-xs">Выкуп продавцу</div>
                  </div>
                </div>
                {d.status === "WAITING_SELLER" && (
                  <div className="mt-3 rounded-2xl bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
                    ⚡ Требуется ваше подтверждение товара и цены → нажмите, чтобы открыть
                  </div>
                )}
              </Link>
            ))
          )}
        </div>
      )}

      {/* Tab: Завершённые */}
      {tab === "completed" && (
        <div className="space-y-3">
          {completedDeals.length === 0 ? (
            <Card>
              <Empty>Завершённых сделок пока нет. Сюда переходят погашенные покупки, завершённые продажи и отменённые сделки.</Empty>
            </Card>
          ) : (
            completedDeals.map(({ role, deal: d }) => {
              const isBuy = role === "buy";
              const contract = "contract" in d ? d.contract : null;
              const paidOff = isBuy && isContractPaidOff(contract);
              const cancelled = d.status === "CANCELLED" || contract?.status === "CANCELLED";
              const badge = cancelled
                ? { label: "Отменена", tone: "red" as const }
                : isBuy
                  ? paidOff
                    ? { label: "Погашен ✓", tone: "green" as const }
                    : { label: P2P_DEAL_STATUS_LABEL[d.status], tone: P2P_DEAL_STATUS_TONE[d.status] }
                  : d.status === "COMPLETED"
                    ? { label: "Продано ✓", tone: "green" as const }
                    : { label: P2P_DEAL_STATUS_LABEL[d.status], tone: P2P_DEAL_STATUS_TONE[d.status] };
              const counterparty =
                "seller" in d
                  ? "Продавец: " + (d.seller.fullName || "ID " + formatPublicId(d.seller.publicId))
                  : "Покупатель: " + (d.buyer.fullName || "ID " + formatPublicId(d.buyer.publicId));
              return (
                <Link key={role + d.id} href={"/me/deals/" + d.id} className="card card-hover block p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-[#567164] dark:text-emerald-300/70">{d.code}</span>
                        <Badge tone={isBuy ? "blue" : "slate"}>{isBuy ? "Покупка" : "Продажа"}</Badge>
                        <Badge tone={badge.tone}>{badge.label}</Badge>
                      </div>
                      <h3 className="mt-1.5 text-base font-bold text-[#0d2118] dark:text-white">{d.itemName}</h3>
                      <div className="muted mt-0.5 text-xs">
                        {counterparty} · {d.city} · {formatDate(d.createdAt)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-lg font-extrabold text-[#0d2118] tabular-nums dark:text-white">
                        {formatRub(contract ? contract.total : d.itemPrice)}
                      </div>
                      <div className="muted text-xs">
                        {contract ? "Итого по договору" : isBuy ? "Цена товара" : "Выкуп продавцу"}
                      </div>
                    </div>
                  </div>
                  {contract && (
                    <div className="mt-3 text-xs font-semibold text-[#138a40] dark:text-emerald-300">
                      Оплачено {formatRub(contractPaidCents(contract))} из {formatRub(contract.total)}
                    </div>
                  )}
                </Link>
              );
            })
          )}
        </div>
      )}

      {/* Tab: Профиль */}
      {tab === "profile" && (
        <>
        <Card title="Мой профиль и данные анкеты">
          <p className="muted mb-4 text-xs">
            Эти данные автоматически подставляются при создании новых заявок на покупку, чтобы не заполнять их каждый раз.
          </p>
          <form action={updatePersonProfileAction} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="label">ФИО</span>
                <input name="fullName" defaultValue={person.fullName ?? ""} className="input" />
              </label>
              <label className="block">
                <span className="label">Город</span>
                <input name="city" defaultValue={person.city ?? ""} className="input" />
              </label>
              <label className="block">
                <span className="label">Паспорт (серия и номер)</span>
                <input name="passport" defaultValue={person.passport ?? ""} className="input" />
              </label>
              <label className="block">
                <span className="label">Адрес проживания</span>
                <input name="address" defaultValue={person.address ?? ""} className="input" />
              </label>
              <div className="grid grid-cols-2 gap-2.5 sm:col-span-2 sm:gap-3">
                <label className="block min-w-0">
                  <span className="label">Работа <span className="font-normal opacity-70">(необязательно)</span></span>
                  <input name="workplace" defaultValue={person.workplace ?? ""} placeholder="Место работы" className="input w-full min-w-0" />
                </label>
                <label className="block min-w-0">
                  <span className="label">Доход, ₽ <span className="font-normal opacity-70">(необязательно)</span></span>
                  <input
                    name="monthlyIncome"
                    inputMode="decimal"
                    placeholder="В месяц"
                    defaultValue={person.monthlyIncome ? String(person.monthlyIncome / 100) : ""}
                    className="input w-full min-w-0 tabular-nums"
                  />
                </label>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <SubmitButton className="btn px-6 py-2.5 text-sm">Сохранить профиль</SubmitButton>
              <Link href="/me/reset-pin" className="btn-sec btn-sm">
                Сменить / сбросить PIN по звонку
              </Link>
            </div>
          </form>
        </Card>
        <PassportVerificationCard
          personId={person.id}
          status={verification}
          note={verification === "REJECTED" ? person.verificationNote : null}
          uploaded={passportUploaded}
        />
        </>
      )}
    </div>
  );
}
