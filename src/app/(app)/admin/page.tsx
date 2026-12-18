import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireSuperAdmin } from "@/lib/auth";
import { Badge, Card, Empty, PageHeader, Stat, Table } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
import { daysLeft, effectiveStatus, STATUS_LABEL } from "@/lib/subscription";
import { getPlan, PLANS } from "@/lib/plans";
import { formatDate, toISODate } from "@/lib/dates";
import { formatBp, formatRub } from "@/lib/money";
import { formatPhone } from "@/lib/normalize";
import { ROLE_LABEL } from "@/lib/access";
import {
  BILLING_MODEL_LABEL,
  formatPublicId,
  formatRuPhone,
  P2P_DEAL_STATUS_LABEL,
  P2P_DEAL_STATUS_TONE,
  PLATFORM_FEE_STATUS_LABEL,
  SALES_FEE_BASE_LABEL,
} from "@/lib/p2p";
import { PassportVerificationInfo } from "@/components/PassportPhotoThumbs";
import { normalizeVerificationStatus, VERIFICATION_LABEL, VERIFICATION_TONE } from "@/lib/passport";
import {
  adminBlockPerson,
  adminCancelP2pDeal,
  adminDeletePerson,
  adminEditPerson,
  adminResetPersonPin,
  adminUnblockPerson,
  adminUnlockPersonPin,
  adminVerifyPerson,
  adminRejectPersonVerification,
  adminUpdateFeeStatus,
  adminUpdateStaffUser,
  toggleOrgStatus,
  updateSubscription,
} from "./actions";

export const metadata = { title: "Админ платформы" };

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; ok?: string; err?: string; q?: string; f?: string }>;
}) {
  const sp = await searchParams;
  await requireSuperAdmin();
  const tab = sp.tab === "people" || sp.tab === "deals" || sp.tab === "fees" ? sp.tab : "orgs";
  const q = (sp.q ?? "").trim();
  const f = sp.f ?? "all";

  const [orgs, peopleCount, dealsCount, feeSummary] = await Promise.all([
    prisma.organization.findMany({
      where:
        tab === "orgs" && q
          ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }, { phone: { contains: q } }] }
          : {},
      include: {
        _count: { select: { users: true, clients: true, investors: true, p2pOffers: true } },
        contracts: { where: { status: "ACTIVE" }, select: { id: true } },
        users: { select: { id: true, name: true, email: true, role: true, active: true }, orderBy: { createdAt: "asc" } },
        selectedP2pDeals: { where: { status: "COMPLETED" }, select: { itemPrice: true } },
        platformFees: { select: { status: true, feeAmount: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 300,
    }),
    prisma.personAccount.count(),
    prisma.p2pDeal.count(),
    prisma.platformFeeAccrual.groupBy({
      by: ["status"],
      _sum: { feeAmount: true, baseAmount: true },
    }),
  ]);

  const unpaidFeesTotal = feeSummary.find((x) => x.status === "UNPAID")?._sum.feeAmount ?? 0;
  const paidFeesTotal = feeSummary.find((x) => x.status === "PAID")?._sum.feeAmount ?? 0;

  const lastSeen =
    tab === "orgs"
      ? new Map(
          (
            await prisma.auditLog.groupBy({
              by: ["orgId"],
              _max: { createdAt: true },
              where: { orgId: { in: orgs.map((o) => o.id) } },
            })
          ).map((g) => [g.orgId, g._max.createdAt]),
        )
      : new Map<string, Date | null>();

  const people =
    tab === "people"
      ? await prisma.personAccount.findMany({
          where: q
            ? {
                OR: [
                  { phone: { contains: q.replace(/\D/g, "") || q } },
                  { publicId: { contains: q.replace(/\D/g, "") || q } },
                  { fullName: { contains: q, mode: "insensitive" } },
                  { city: { contains: q, mode: "insensitive" } },
                ],
              }
            : {},
          include: {
            _count: { select: { buyDeals: true, sellDeals: true } },
            passportPhotos: { select: { side: true } },
          },
          orderBy: { createdAt: "desc" },
          take: 300,
        })
      : [];

  const deals =
    tab === "deals"
      ? await prisma.p2pDeal.findMany({
          where: {
            ...(f !== "all" ? { status: f as never } : {}),
            ...(q
              ? {
                  OR: [
                    { code: { contains: q, mode: "insensitive" } },
                    { itemName: { contains: q, mode: "insensitive" } },
                    { buyerFullName: { contains: q, mode: "insensitive" } },
                    { city: { contains: q, mode: "insensitive" } },
                  ],
                }
              : {}),
          },
          include: {
            buyer: { select: { publicId: true, phone: true } },
            seller: { select: { publicId: true, phone: true, fullName: true } },
            selectedOrg: { select: { name: true } },
          },
          orderBy: { createdAt: "desc" },
          take: 200,
        })
      : [];

  const fees =
    tab === "fees"
      ? await prisma.platformFeeAccrual.findMany({
          where: f !== "all" ? { status: f as never } : {},
          include: {
            org: { select: { name: true } },
            deal: { select: { code: true, itemName: true } },
          },
          orderBy: { createdAt: "desc" },
          take: 200,
        })
      : [];

  const now = new Date();
  const filteredPeople = people.filter((p) => {
    const locked = Boolean(p.pinLockedUntil && p.pinLockedUntil > now);
    if (f === "blocked") return Boolean(p.blockedAt);
    if (f === "locked") return locked;
    if (f === "active") return !p.blockedAt && !locked;
    return true;
  });

  const withSt = orgs.map((o) => ({ o, st: effectiveStatus(o), left: daysLeft(o) }));
  const shownOrgs = withSt.filter((x) =>
    f === "all"
      ? true
      : f === "expiring"
        ? x.left !== null && x.left <= 5 && (x.st === "TRIAL" || x.st === "ACTIVE")
        : f === "trial"
          ? x.st === "TRIAL"
          : f === "active"
            ? x.st === "ACTIVE"
            : x.st === "EXPIRED" || x.st === "BLOCKED",
  );

  return (
    <div className="space-y-5">
      <Flash ok={sp.ok} err={sp.err} />

      <PageHeader
        title="Админ платформы"
        subtitle="Управление компаниями, тарифами / % с продаж, участниками Мурабаха и сделками"
        actions={
          <form className="flex gap-2">
            <input type="hidden" name="tab" value={tab} />
            <input name="q" defaultValue={q} placeholder="Поиск..." className="input" />
            <button className="btn-sec">Найти</button>
          </form>
        }
      />

      <div className="stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Компаний" value={orgs.length} accent="mint" />
        <Stat label="Физлиц (Мурабаха)" value={peopleCount} accent="sky" />
        <Stat label="Сделок Мурабаха" value={dealsCount} accent="lavender" />
        <Stat
          label="Комиссии к оплате"
          value={formatRub(unpaidFeesTotal)}
          hint={"Оплачено: " + formatRub(paidFeesTotal)}
          tone={unpaidFeesTotal > 0 ? "warn" : "good"}
          accent="peach"
        />
      </div>

      {/* Main section tabs */}
      <div className="no-print flex gap-1.5 overflow-x-auto pb-1">
        {[
          ["orgs", `Компании (${orgs.length})`],
          ["people", `Физлица (Мурабаха) (${peopleCount})`],
          ["deals", `Сделки Мурабаха (${dealsCount})`],
          ["fees", `Комиссии платформы`],
        ].map(([k, label]) => (
          <Link
            key={k}
            href={"/admin?tab=" + k}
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

      {/* TAB 1: COMPANIES */}
      {tab === "orgs" && (
        <Card>
          <div className="no-print mb-3 flex gap-1 overflow-x-auto">
            {[
              ["all", "Все", withSt.length],
              ["active", "Активные", withSt.filter((x) => x.st === "ACTIVE").length],
              ["trial", "Пробный", withSt.filter((x) => x.st === "TRIAL").length],
              ["off", "Истекла / блок", withSt.filter((x) => x.st === "EXPIRED" || x.st === "BLOCKED").length],
            ].map(([k, l, n]) => (
              <Link
                key={String(k)}
                href={"/admin?tab=orgs&f=" + k + (q ? "&q=" + encodeURIComponent(q) : "")}
                className={
                  "whitespace-nowrap rounded-xl px-3 py-1.5 text-xs font-semibold " +
                  (f === k ? "bg-[#138a40] text-white" : "text-[#355245] hover:bg-emerald-50 dark:text-emerald-100/75")
                }
              >
                {l} <span className="opacity-75">{n}</span>
              </Link>
            ))}
          </div>

          <Table>
            <thead>
              <tr>
                <th>Компания</th>
                <th>Статус</th>
                <th>Биллинг / %</th>
                <th>Биржа Мурабаха</th>
                <th>Объём Мурабаха / комиссия</th>
                <th>Активность</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {shownOrgs.map(({ o, st }) => {
                const plan = getPlan(o.plan);
                const p2pVol = o.selectedP2pDeals.reduce((s, d) => s + d.itemPrice, 0);
                const feeUnpaid = o.platformFees.filter((x) => x.status === "UNPAID").reduce((s, x) => s + x.feeAmount, 0);
                return (
                  <tr key={o.id}>
                    <td className="font-medium">
                      <div className="flex items-center gap-1.5">
                        <span>{o.name}</span>
                        {o.exchangeVerified && <Badge tone="green">✓ Вериф.</Badge>}
                      </div>
                      <div className="muted text-xs">{o.email} {o.phone ? "· " + formatPhone(o.phone) : ""}</div>
                    </td>
                    <td>
                      <Badge tone={st === "ACTIVE" ? "green" : st === "TRIAL" ? "amber" : "red"}>{STATUS_LABEL[st]}</Badge>
                      {daysLeft(o) !== null && <div className="muted text-xs">ещё {daysLeft(o)} дн.</div>}
                    </td>
                    <td className="text-xs">
                      <div className="font-semibold">{BILLING_MODEL_LABEL[o.billingModel]}</div>
                      <div className="muted">
                        {o.billingModel !== "SALES_PERCENT" ? plan.name : ""}
                        {o.billingModel !== "SUBSCRIPTION" ? ` · ${formatBp(o.salesFeeBps)} (${SALES_FEE_BASE_LABEL[o.salesFeeBase]})` : ""}
                      </div>
                    </td>
                    <td className="text-xs">
                      <Badge tone={o.exchangeEnabled ? "green" : "red"}>{o.exchangeEnabled ? "Вкл" : "Откл"}</Badge>
                      <div className="muted mt-0.5">Предл.: {o._count.p2pOffers} · Сделок: {o.selectedP2pDeals.length}</div>
                    </td>
                    <td className="text-xs tabular-nums">
                      <div>{formatRub(p2pVol)}</div>
                      {feeUnpaid > 0 && <div className="font-semibold text-amber-600">Долг: {formatRub(feeUnpaid)}</div>}
                    </td>
                    <td className="muted text-xs">{lastSeen.get(o.id) ? formatDate(lastSeen.get(o.id)!) : "—"}</td>
                    <td className="text-right">
                      <div className="flex justify-end gap-1.5">
                        <Modal trigger="Настройки" title={o.name} triggerClass="btn-sec btn-sm">
                          <form action={updateSubscription.bind(null, o.id)} className="space-y-3">
                            <div className="grid grid-cols-2 gap-2">
                              <label className="block"><span className="label">Статус</span><select name="status" defaultValue={o.subscriptionStatus} className="input">{Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
                              <label className="block"><span className="label">Тариф</span><select name="plan" defaultValue={o.plan} className="input">{Object.values(PLANS).map((p) => <option key={p.id} value={p.id}>{p.name} — {p.priceRub} ₽</option>)}</select></label>
                              <label className="block"><span className="label">Оплачено до</span><input type="date" name="paidUntil" defaultValue={o.paidUntil ? toISODate(o.paidUntil) : ""} className="input" /></label>
                              <label className="block"><span className="label">Пробный до</span><input type="date" name="trialEndsAt" defaultValue={toISODate(o.trialEndsAt)} className="input" /></label>
                            </div>
                            <div className="rounded-2xl bg-[#f3f9f5] p-3 space-y-2.5 dark:bg-emerald-950/40">
                              <div className="text-xs font-bold">Биллинг и процент с продаж (симсара)</div>
                              <label className="block">
                                <span className="label">Модель оплаты платформе</span>
                                <select name="billingModel" defaultValue={o.billingModel} className="input">
                                  {Object.entries(BILLING_MODEL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                                </select>
                              </label>
                              <div className="grid grid-cols-2 gap-2">
                                <label className="block">
                                  <span className="label">Процент с продаж, %</span>
                                  <input name="salesFeePercent" inputMode="decimal" defaultValue={(o.salesFeeBps / 100).toString()} className="input tabular-nums" />
                                </label>
                                <label className="block">
                                  <span className="label">От какой суммы считать %</span>
                                  <select name="salesFeeBase" defaultValue={o.salesFeeBase} className="input">
                                    {Object.entries(SALES_FEE_BASE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                                  </select>
                                </label>
                              </div>
                            </div>
                            <div className="flex flex-col gap-2 text-sm">
                              <label className="flex items-center gap-2">
                                <input type="checkbox" name="exchangeEnabled" defaultChecked={o.exchangeEnabled} />
                                <span>Доступ к бирже заявок (/exchange)</span>
                              </label>
                              <label className="flex items-center gap-2">
                                <input type="checkbox" name="exchangeVerified" defaultChecked={o.exchangeVerified} />
                                <span>Верифицированная компания (бейдж для покупателей)</span>
                              </label>
                            </div>
                            <SubmitButton className="btn w-full">Сохранить</SubmitButton>
                          </form>
                        </Modal>

                        <Modal trigger={"Сотр. (" + o.users.length + ")"} title={"Сотрудники · " + o.name} triggerClass="btn-sec btn-sm">
                          <div className="space-y-3">
                            {o.users.map((su) => (
                              <form key={su.id} action={adminUpdateStaffUser.bind(null, su.id)} className="rounded-2xl border border-[#0f2d1e]/10 p-3 space-y-2 dark:border-emerald-400/15">
                                <div className="flex items-center justify-between text-xs">
                                  <strong>{su.name}</strong>
                                  <span className="muted">{su.email}</span>
                                </div>
                                <div className="grid grid-cols-2 gap-2">
                                  <select name="role" defaultValue={su.role} className="input text-xs">
                                    {Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                                  </select>
                                  <input name="newPassword" type="password" placeholder="Новый пароль (опц.)" className="input text-xs" />
                                </div>
                                <div className="flex items-center justify-between">
                                  <label className="flex items-center gap-1.5 text-xs">
                                    <input type="checkbox" name="active" defaultChecked={su.active} />
                                    <span>Активен</span>
                                  </label>
                                  <SubmitButton className="btn-sec btn-sm">Сохранить</SubmitButton>
                                </div>
                              </form>
                            ))}
                          </div>
                        </Modal>

                        <form action={toggleOrgStatus.bind(null, o.id, o.subscriptionStatus === "BLOCKED" ? "ACTIVE" : "BLOCKED")}>
                          <SubmitButton className={o.subscriptionStatus === "BLOCKED" ? "btn btn-sm" : "btn-danger btn-sm"}>
                            {o.subscriptionStatus === "BLOCKED" ? "Активировать" : "Блок"}
                          </SubmitButton>
                        </form>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </Card>
      )}

      {/* TAB 2: MURABAHA INDIVIDUALS */}
      {tab === "people" && (
        <Card>
          <div className="no-print mb-3 flex gap-1 overflow-x-auto">
            {[
              ["all", "Все"],
              ["active", "Активные"],
              ["blocked", "Заблокированные"],
              ["locked", "Блокировка PIN"],
            ].map(([k, l]) => (
              <Link
                key={k}
                href={"/admin?tab=people&f=" + k + (q ? "&q=" + encodeURIComponent(q) : "")}
                className={
                  "whitespace-nowrap rounded-xl px-3 py-1.5 text-xs font-semibold " +
                  (f === k ? "bg-[#138a40] text-white" : "text-[#355245] hover:bg-emerald-50 dark:text-emerald-100/75")
                }
              >
                {l}
              </Link>
            ))}
          </div>

          {filteredPeople.length === 0 ? (
            <Empty>Физлица по фильтру не найдены.</Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <th>ID / Телефон</th>
                  <th>ФИО / Город</th>
                  <th>Статус</th>
                  <th>Верификация</th>
                  <th>Сделки (Пок. / Прод.)</th>
                  <th>Заметка</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {filteredPeople.map((p) => {
                  const locked = Boolean(p.pinLockedUntil && p.pinLockedUntil > now);
                  return (
                    <tr key={p.id}>
                      <td>
                        <div className="font-mono font-bold">{formatPublicId(p.publicId)}</div>
                        <div className="muted text-xs tabular-nums">{formatRuPhone(p.phone)}</div>
                      </td>
                      <td>
                        <div className="font-semibold">{p.fullName || "—"}</div>
                        <div className="muted text-xs">{p.city || "—"} · рег. {formatDate(p.createdAt)}</div>
                      </td>
                      <td>
                        {p.blockedAt ? (
                          <div>
                            <Badge tone="red">Заблокирован</Badge>
                            {p.blockReason && <div className="muted text-[11px]">{p.blockReason}</div>}
                          </div>
                        ) : locked ? (
                          <Badge tone="amber">PIN заблокирован ({p.pinFailedAttempts})</Badge>
                        ) : p.mustResetPin ? (
                          <Badge tone="amber">Ждёт сброса PIN</Badge>
                        ) : (
                          <Badge tone="green">Активен</Badge>
                        )}
                      </td>
                      <td>
                        {(() => {
                          const vs = normalizeVerificationStatus(p.verificationStatus);
                          const n = p.passportPhotos.length;
                          return (
                            <div className="space-y-0.5">
                              <Badge tone={VERIFICATION_TONE[vs]}>{VERIFICATION_LABEL[vs]}</Badge>
                              <div className="muted text-[11px]">Фото: {n}/2</div>
                            </div>
                          );
                        })()}
                      </td>
                      <td className="text-xs font-semibold tabular-nums">
                        {p._count.buyDeals} / {p._count.sellDeals}
                      </td>
                      <td className="muted max-w-[180px] truncate text-xs">{p.adminNote || "—"}</td>
                      <td className="text-right">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          <Modal trigger="Управлять" title={"Физлицо · ID " + formatPublicId(p.publicId)} triggerClass="btn-sec btn-sm">
                            <div className="space-y-4">
                              <form action={adminEditPerson.bind(null, p.id)} className="space-y-2.5">
                                <div className="text-xs font-bold">Редактировать профиль</div>
                                <input name="fullName" defaultValue={p.fullName ?? ""} placeholder="ФИО" className="input" />
                                <input name="city" defaultValue={p.city ?? ""} placeholder="Город" className="input" />
                                <input name="adminNote" defaultValue={p.adminNote ?? ""} placeholder="Заметка администратора" className="input" />
                                <SubmitButton className="btn btn-sm">Сохранить профиль</SubmitButton>
                              </form>

                              <div className="border-t border-[#0f2d1e]/10 pt-3 space-y-2 dark:border-emerald-400/10">
                                <div className="text-xs font-bold">Верификация по паспорту</div>
                                <PassportVerificationInfo
                                  personId={p.id}
                                  status={p.verificationStatus}
                                  note={p.verificationNote}
                                  verifiedAt={p.verifiedAt}
                                  sides={p.passportPhotos.map((ph) => ph.side)}
                                />
                                <div className="flex flex-wrap items-start gap-2">
                                  {p.verificationStatus !== "VERIFIED" && (
                                    <form action={adminVerifyPerson.bind(null, p.id)}>
                                      <SubmitButton className="btn btn-sm">Верифицировать</SubmitButton>
                                    </form>
                                  )}
                                  {p.verificationStatus !== "REJECTED" && (
                                    <form action={adminRejectPersonVerification.bind(null, p.id)} className="flex flex-1 flex-wrap gap-2">
                                      <input name="verificationNote" maxLength={300} placeholder="Причина отказа (необязательно)" className="input min-w-0 flex-1 text-xs" />
                                      <SubmitButton className="btn-danger btn-sm">Отклонить</SubmitButton>
                                    </form>
                                  )}
                                </div>
                              </div>

                              <div className="border-t border-[#0f2d1e]/10 pt-3 space-y-2 dark:border-emerald-400/10">
                                <div className="text-xs font-bold">Управление PIN-кодом</div>
                                {locked && (
                                  <form action={adminUnlockPersonPin.bind(null, p.id)}>
                                    <SubmitButton className="btn-sec btn-sm">Снять блокировку PIN</SubmitButton>
                                  </form>
                                )}
                                <form action={adminResetPersonPin.bind(null, p.id)} className="flex flex-wrap gap-2">
                                  <input name="tempPin" inputMode="numeric" maxLength={6} placeholder="Врем. 6-знач. PIN (или пусто = сброс)" className="input flex-1 text-xs" />
                                  <SubmitButton className="btn-sec btn-sm">Сбросить / задать PIN</SubmitButton>
                                </form>
                              </div>

                              <div className="border-t border-[#0f2d1e]/10 pt-3 space-y-2 dark:border-emerald-400/10">
                                <div className="text-xs font-bold">Блокировка и удаление</div>
                                {p.blockedAt ? (
                                  <form action={adminUnblockPerson.bind(null, p.id)}>
                                    <SubmitButton className="btn btn-sm">Разблокировать аккаунт</SubmitButton>
                                  </form>
                                ) : (
                                  <form action={adminBlockPerson.bind(null, p.id)} className="flex gap-2">
                                    <input name="blockReason" placeholder="Причина блокировки" className="input flex-1 text-xs" />
                                    <SubmitButton className="btn-danger btn-sm">Заблокировать</SubmitButton>
                                  </form>
                                )}
                                {p._count.buyDeals === 0 && p._count.sellDeals === 0 && (
                                  <form action={adminDeletePerson.bind(null, p.id)}>
                                    <SubmitButton className="btn-sec btn-sm">Удалить аккаунт (нет сделок)</SubmitButton>
                                  </form>
                                )}
                              </div>
                            </div>
                          </Modal>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          )}
        </Card>
      )}

      {/* TAB 3: MURABAHA DEALS MODERATION */}
      {tab === "deals" && (
        <Card>
          <div className="no-print mb-3 flex gap-1 overflow-x-auto">
            {[["all", "Все"], ...Object.entries(P2P_DEAL_STATUS_LABEL)].map(([k, l]) => (
              <Link
                key={k}
                href={"/admin?tab=deals&f=" + k + (q ? "&q=" + encodeURIComponent(q) : "")}
                className={
                  "whitespace-nowrap rounded-xl px-3 py-1.5 text-xs font-semibold " +
                  (f === k ? "bg-[#138a40] text-white" : "text-[#355245] hover:bg-emerald-50 dark:text-emerald-100/75")
                }
              >
                {l}
              </Link>
            ))}
          </div>
          {deals.length === 0 ? (
            <Empty>Сделок Мурабаха пока нет.</Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <th>Код / Дата</th>
                  <th>Товар / Город</th>
                  <th>Покупатель</th>
                  <th>Продавец</th>
                  <th>Компания</th>
                  <th>Сумма</th>
                  <th>Статус</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {deals.map((d) => (
                  <tr key={d.id}>
                    <td className="text-xs"><div className="font-mono font-bold">{d.code}</div><div className="muted">{formatDate(d.createdAt)}</div></td>
                    <td className="text-xs font-semibold">{d.itemName}<div className="muted font-normal">{d.city}</div></td>
                    <td className="text-xs">{d.buyerFullName}<div className="muted">ID {formatPublicId(d.buyer.publicId)} · {formatRuPhone(d.buyer.phone)}</div></td>
                    <td className="text-xs">{d.seller.fullName || "—"}<div className="muted">ID {formatPublicId(d.seller.publicId)} · {formatRuPhone(d.seller.phone)}</div></td>
                    <td className="text-xs">{d.selectedOrg?.name || "—"}</td>
                    <td className="font-bold tabular-nums">{formatRub(d.itemPrice)}</td>
                    <td><Badge tone={P2P_DEAL_STATUS_TONE[d.status]}>{P2P_DEAL_STATUS_LABEL[d.status]}</Badge></td>
                    <td className="text-right">
                      {d.status !== "COMPLETED" && d.status !== "CANCELLED" && (
                        <Modal trigger="Отменить" title={"Отмена сделки " + d.code} triggerClass="btn-danger btn-sm">
                          <form action={adminCancelP2pDeal.bind(null, d.id)} className="space-y-3">
                            <input name="reason" placeholder="Причина отмены (спор, нарушение...)" className="input" />
                            <SubmitButton className="btn-danger w-full">Подтвердить отмену сделки</SubmitButton>
                          </form>
                        </Modal>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      )}

      {/* TAB 4: PLATFORM FEES */}
      {tab === "fees" && (
        <Card title="Начисления комиссии платформы (симсара с продаж)">
          <div className="no-print mb-3 flex gap-1 overflow-x-auto">
            {[
              ["all", "Все"],
              ["UNPAID", "К оплате"],
              ["PAID", "Оплачены"],
              ["WAIVED", "Списаны"],
            ].map(([k, l]) => (
              <Link
                key={k}
                href={"/admin?tab=fees&f=" + k}
                className={
                  "whitespace-nowrap rounded-xl px-3 py-1.5 text-xs font-semibold " +
                  (f === k ? "bg-[#138a40] text-white" : "text-[#355245] hover:bg-emerald-50 dark:text-emerald-100/75")
                }
              >
                {l}
              </Link>
            ))}
          </div>
          {fees.length === 0 ? (
            <Empty>Начислений комиссий пока нет. Они создаются автоматически при завершении сделок Мурабаха у компаний с моделью «Процент с продаж» или «Гибрид».</Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <th>Дата</th>
                  <th>Компания</th>
                  <th>Сделка</th>
                  <th>База расчёта</th>
                  <th>Ставка</th>
                  <th>Комиссия</th>
                  <th>Статус</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {fees.map((fe) => (
                  <tr key={fe.id}>
                    <td className="text-xs">{formatDate(fe.createdAt)}</td>
                    <td className="font-semibold text-xs">{fe.org.name}</td>
                    <td className="text-xs">{fe.deal ? `${fe.deal.code} · ${fe.deal.itemName}` : fe.note || "—"}</td>
                    <td className="text-xs tabular-nums">{formatRub(fe.baseAmount)} <span className="muted">({SALES_FEE_BASE_LABEL[fe.feeBase]})</span></td>
                    <td className="text-xs tabular-nums">{formatBp(fe.feeBps)}</td>
                    <td className="font-extrabold tabular-nums">{formatRub(fe.feeAmount)}</td>
                    <td><Badge tone={fe.status === "PAID" ? "green" : fe.status === "UNPAID" ? "amber" : "slate"}>{PLATFORM_FEE_STATUS_LABEL[fe.status]}</Badge></td>
                    <td className="text-right">
                      {fe.status === "UNPAID" && (
                        <div className="flex justify-end gap-1.5">
                          <form action={adminUpdateFeeStatus.bind(null, fe.id, "PAID")}>
                            <SubmitButton className="btn btn-sm">Оплачена</SubmitButton>
                          </form>
                          <form action={adminUpdateFeeStatus.bind(null, fe.id, "WAIVED")}>
                            <SubmitButton className="btn-sec btn-sm">Списать</SubmitButton>
                          </form>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      )}
    </div>
  );
}
