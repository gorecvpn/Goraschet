import Link from "next/link";
import { prisma } from "@/lib/db";
import { requirePlatformAdmin } from "@/lib/adminAuth";
import { hasAdminPermission } from "@/lib/adminRbac";
import { AdminForbidden } from "@/components/AdminForbidden";
import { Badge, Card, Empty, Money, PageHeader, Stat, Table } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
import { daysLeft, effectiveStatus, STATUS_LABEL } from "@/lib/subscription";
import { getPlanMap } from "@/lib/billing";
import { getPlan, PLANS } from "@/lib/plans";
import { formatDate, toISODate } from "@/lib/dates";
import { formatBp } from "@/lib/money";
import { formatPhone } from "@/lib/normalize";
import { ROLE_LABEL } from "@/lib/access";
import { BILLING_MODEL_LABEL, SALES_FEE_BASE_LABEL } from "@/lib/p2p";
import { adminCreateCompany, adminDeleteCompany, adminUpdateStaffUser, toggleOrgStatus, updateSubscription } from "../../actions";

export const metadata = { title: "Компании" };

export default async function AdminCompaniesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; f?: string; ok?: string; err?: string }>;
}) {
  const sp = await searchParams;
  const admin = await requirePlatformAdmin();
  if (!hasAdminPermission(admin.role, "companies.read")) {
    return <AdminForbidden role={admin.role} section="Компании" />;
  }

  const q = (sp.q ?? "").trim();
  const f = sp.f ?? "all";
  const now = new Date();

  const [planMap, orgs] = await Promise.all([
    getPlanMap(),
    prisma.organization.findMany({
    where: q
      ? {
          OR: [
            { name: { contains: q, mode: "insensitive" } },
            { legalName: { contains: q, mode: "insensitive" } },
            { inn: { contains: q } },
            { code: { contains: q, mode: "insensitive" } },
            { email: { contains: q, mode: "insensitive" } },
            { phone: { contains: q } },
            { users: { some: { email: { contains: q, mode: "insensitive" } } } },
          ],
        }
      : {},
    include: {
      _count: { select: { users: true, clients: true, contracts: true, investors: true, cashboxes: true, p2pOffers: true } },
      contracts: { where: { status: "ACTIVE" }, select: { total: true } },
      users: { select: { id: true, name: true, email: true, role: true, active: true }, orderBy: { createdAt: "asc" } },
      selectedP2pDeals: { where: { status: "COMPLETED" }, select: { itemPrice: true } },
      platformFees: { select: { status: true, feeAmount: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 300,
  }),
  ]);
  const planName = (code: string) => {
    const key = (code || "business").trim().toLowerCase();
    return planMap.get(key === "start" ? "standard" : key)?.name ?? planMap.get(key)?.name ?? getPlan(code).name;
  };

  const lastSeen = new Map(
    (
      await prisma.auditLog.groupBy({
        by: ["orgId"],
        _max: { createdAt: true },
        where: { orgId: { in: orgs.map((o) => o.id) } },
      })
    ).map((g) => [g.orgId, g._max.createdAt]),
  );

  const withSt = orgs.map((o) => ({ o, st: effectiveStatus(o, now), left: daysLeft(o, now) }));

  const counts = {
    all: withSt.length,
    active: withSt.filter((x) => x.st === "ACTIVE").length,
    trial: withSt.filter((x) => x.st === "TRIAL").length,
    expiring: withSt.filter((x) => x.left !== null && x.left <= 14 && (x.st === "TRIAL" || x.st === "ACTIVE")).length,
    blocked: withSt.filter((x) => x.st === "EXPIRED" || x.st === "BLOCKED").length,
    exchange: withSt.filter((x) => x.o.exchangeEnabled).length,
    verified: withSt.filter((x) => x.o.exchangeVerified).length,
  };

  const shown = withSt.filter((x) => {
    if (f === "active") return x.st === "ACTIVE";
    if (f === "trial") return x.st === "TRIAL";
    if (f === "expiring") return x.left !== null && x.left <= 14 && (x.st === "TRIAL" || x.st === "ACTIVE");
    if (f === "blocked") return x.st === "EXPIRED" || x.st === "BLOCKED";
    if (f === "exchange") return x.o.exchangeEnabled;
    if (f === "verified") return x.o.exchangeVerified;
    return true;
  });

  const filters: [string, string, number][] = [
    ["all", "Все", counts.all],
    ["active", "Активные", counts.active],
    ["trial", "Триал", counts.trial],
    ["expiring", "Истекают (14 дн.)", counts.expiring],
    ["blocked", "Истекли / блок", counts.blocked],
    ["exchange", "Биржа Мурабаха", counts.exchange],
    ["verified", "Верифицированы", counts.verified],
  ];

  return (
    <div className="space-y-5">
      <Flash ok={sp.ok} err={sp.err} />

      <PageHeader
        title="Компании"
        subtitle="Управление организациями, тарифами, биллингом и доступом к Бирже Мурабаха"
        actions={
          <div className="flex flex-wrap gap-2">
            <a href="/api/admin/export/companies" className="btn-sec btn-sm">
              Скачать CSV
            </a>
            <Modal trigger="+ Создать компанию" title="Новая компания и владелец" triggerClass="btn btn-sm">
              <form action={adminCreateCompany} className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs">
                    <span className="muted">Название компании *</span>
                    <input name="companyName" required className="input mt-1" />
                  </label>
                  <label className="text-xs">
                    <span className="muted">Код (slug) для витрины</span>
                    <input name="slug" placeholder="авто, если пусто" className="input mt-1" />
                  </label>
                </div>
                <label className="block text-xs">
                  <span className="muted">ФИО владельца *</span>
                  <input name="ownerName" required className="input mt-1" />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs">
                    <span className="muted">E-mail владельца *</span>
                    <input name="email" type="email" required className="input mt-1" />
                  </label>
                  <label className="text-xs">
                    <span className="muted">Пароль владельца *</span>
                    <input name="password" type="password" required minLength={6} placeholder="Минимум 6 символов" className="input mt-1" />
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs">
                    <span className="muted">Телефон</span>
                    <input name="phone" className="input mt-1" />
                  </label>
                  <label className="text-xs">
                    <span className="muted">ИНН (10 или 12 цифр)</span>
                    <input name="inn" inputMode="numeric" maxLength={12} placeholder="необязательно" className="input mt-1 font-mono" />
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs">
                    <span className="muted">Тариф</span>
                    <select name="plan" defaultValue="start" className="input mt-1">
                      {Object.values(PLANS).map((pl) => (
                        <option key={pl.id} value={pl.id}>
                          {pl.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-xs">
                    <span className="muted">Статус</span>
                    <select name="status" defaultValue="TRIAL" className="input mt-1">
                      <option value="TRIAL">Пробный</option>
                      <option value="ACTIVE">Активна</option>
                      <option value="EXPIRED">Истекла</option>
                      <option value="BLOCKED">Заблокирована</option>
                    </select>
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs">
                    <span className="muted">Модель биллинга</span>
                    <select name="billingModel" defaultValue="SUBSCRIPTION" className="input mt-1">
                      <option value="SUBSCRIPTION">Подписка</option>
                      <option value="SALES_PERCENT">% с продаж</option>
                      <option value="HYBRID">Гибрид</option>
                    </select>
                  </label>
                  <label className="text-xs">
                    <span className="muted">Комиссия с продаж, %</span>
                    <input name="salesFeePercent" defaultValue="0" className="input mt-1" />
                  </label>
                </div>
                <div className="flex flex-wrap gap-4 pt-1 text-xs">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" name="exchangeEnabled" defaultChecked />
                    Доступ к Бирже Мурабаха
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" name="exchangeVerified" />
                    Верифицирована на бирже
                  </label>
                </div>
                <p className="muted text-[11px]">Будут созданы стандартные кассы «Наличные» и «Карта», тарифы наценки и категории расходов.</p>
                <SubmitButton className="btn w-full">Создать компанию</SubmitButton>
              </form>
            </Modal>
            <form className="flex gap-2">
              {f !== "all" && <input type="hidden" name="f" value={f} />}
              <input name="q" defaultValue={q} placeholder="Название, код, email..." className="input" />
              <button className="btn-sec">Найти</button>
            </form>
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Всего компаний" value={counts.all} accent="mint" />
        <Stat label="Активные подписки" value={counts.active} hint={"Триал: " + counts.trial} accent="sky" />
        <Stat label="На Бирже Мурабаха" value={counts.exchange} hint={"Верифицировано: " + counts.verified} accent="lavender" />
        <Stat label="Истекают за 14 дн." value={counts.expiring} tone={counts.expiring > 0 ? "warn" : "default"} accent="peach" />
      </div>

      <div className="flex flex-wrap gap-1.5">
        {filters.map(([k, label, cnt]) => (
          <Link
            key={k}
            href={"/admin/companies?f=" + k + (q ? "&q=" + encodeURIComponent(q) : "")}
            className={
              "rounded-full px-3.5 py-1.5 text-xs font-semibold transition " +
              (f === k
                ? "bg-[#0e3627] text-white dark:bg-emerald-500 dark:text-[#071a12]"
                : "bg-white/80 text-[#355245] hover:bg-white dark:bg-emerald-950/50 dark:text-emerald-200/80")
            }
          >
            {label} ({cnt})
          </Link>
        ))}
      </div>

      <Card>
        {shown.length === 0 ? (
          <Empty>Компании по фильтру не найдены</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>Компания</th>
                <th>Тариф и статус</th>
                <th>Биллинг и Биржа</th>
                <th>Портфель и база</th>
                <th>Мурабаха и комиссии</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {shown.map(({ o, st, left }) => {
                const activePortfolio = o.contracts.reduce((a, b) => a + b.total, 0);
                const buyoutSum = o.selectedP2pDeals.reduce((a, b) => a + b.itemPrice, 0);
                const unpaidFee = o.platformFees.filter((x) => x.status === "UNPAID").reduce((a, b) => a + b.feeAmount, 0);
                const paidFee = o.platformFees.filter((x) => x.status === "PAID").reduce((a, b) => a + b.feeAmount, 0);
                const seen = lastSeen.get(o.id);

                return (
                  <tr key={o.id}>
                    <td>
                      <Link
                        href={"/admin/companies/" + o.id}
                        className="font-semibold text-[#116b35] hover:underline dark:text-emerald-300"
                      >
                        {o.name}
                      </Link>
                      <div className="muted text-xs">
                        Код: <span className="font-mono">{o.code}</span>
                        {o.inn ? <> · ИНН <span className="font-mono">{o.inn}</span></> : ""}
                        {o.email ? " · " + o.email : ""}
                        {o.phone ? " · " + formatPhone(o.phone) : ""}
                      </div>
                      {o.legalName && o.legalName !== o.name && (
                        <div className="muted text-[11px]">{o.legalName}</div>
                      )}
                      <div className="muted text-[11px]">
                        Создана: {formatDate(o.createdAt)}
                        {seen ? " · Активность: " + formatDate(seen) : ""}
                      </div>
                    </td>
                    <td>
                      <div className="flex flex-wrap items-center gap-1">
                        <Badge tone={st === "ACTIVE" ? "green" : st === "TRIAL" ? "blue" : "red"}>
                          {STATUS_LABEL[st]}
                        </Badge>
                        <Badge tone="slate">{planName(o.plan)}</Badge>
                      </div>
                      <div className="muted mt-1 text-xs">
                        {st === "ACTIVE" && o.paidUntil
                          ? "до " + formatDate(o.paidUntil) + (left !== null ? " (" + left + " дн.)" : "")
                          : st === "TRIAL"
                            ? "триал до " + formatDate(o.trialEndsAt) + (left !== null ? " (" + left + " дн.)" : "")
                            : o.billingModel === "SALES_PERCENT"
                              ? "без срока (% с продаж)"
                              : "—"}
                      </div>
                    </td>
                    <td>
                      <div className="text-xs font-medium">{BILLING_MODEL_LABEL[o.billingModel]}</div>
                      {o.billingModel !== "SUBSCRIPTION" && (
                        <div className="muted text-[11px]">
                          {formatBp(o.salesFeeBps)} · {SALES_FEE_BASE_LABEL[o.salesFeeBase]}
                        </div>
                      )}
                      <div className="mt-1 flex flex-wrap gap-1">
                        {o.exchangeEnabled && <Badge tone="blue">Биржа</Badge>}
                        {o.exchangeVerified && <Badge tone="green">Вериф.</Badge>}
                      </div>
                    </td>
                    <td className="text-xs">
                      <div className="font-semibold">
                        <Money v={activePortfolio} />
                      </div>
                      <div className="muted">
                        Договоров: {o._count.contracts} (акт. {o.contracts.length}) · Клиентов: {o._count.clients}
                      </div>
                      <div className="muted">
                        Сотрудн.: {o._count.users} · Касс: {o._count.cashboxes} · Инвест.: {o._count.investors}
                      </div>
                    </td>
                    <td className="text-xs">
                      <div>
                        Выкуп: <Money v={buyoutSum} className="font-semibold" /> ({o.selectedP2pDeals.length} сд.)
                      </div>
                      <div className="muted">
                        Комиссия к оплате:{" "}
                        <span className={unpaidFee > 0 ? "font-semibold text-amber-600 dark:text-amber-400" : ""}>
                          <Money v={unpaidFee} />
                        </span>
                      </div>
                      <div className="muted">
                        Оплачено: <Money v={paidFee} />
                      </div>
                    </td>
                    <td className="text-right">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        <Link href={"/admin/companies/" + o.id} className="btn-sec btn-sm">
                          Карточка
                        </Link>
                        <Modal trigger="Настройки" title={"Компания: " + o.name} triggerClass="btn-sec btn-sm">
                          <form action={updateSubscription.bind(null, o.id)} className="space-y-3">
                            <input type="hidden" name="returnTo" value={"/admin/companies?f=" + f + (q ? "&q=" + encodeURIComponent(q) : "")} />
                            <div className="grid grid-cols-2 gap-2">
                              <label className="text-xs">
                                <span className="muted">Статус</span>
                                <select name="status" defaultValue={o.subscriptionStatus} className="input mt-1">
                                  <option value="TRIAL">Пробный</option>
                                  <option value="ACTIVE">Активна</option>
                                  <option value="EXPIRED">Истекла</option>
                                  <option value="BLOCKED">Заблокирована</option>
                                </select>
                              </label>
                              <label className="text-xs">
                                <span className="muted">Тариф</span>
                                <select name="plan" defaultValue={o.plan in PLANS ? o.plan : "business"} className="input mt-1">
                                  {Object.values(PLANS).map((pl) => (
                                    <option key={pl.id} value={pl.id}>
                                      {pl.name} ({pl.priceRub.toLocaleString("ru-RU")} ₽/мес)
                                    </option>
                                  ))}
                                </select>
                              </label>
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <label className="text-xs">
                                <span className="muted">Оплачено до</span>
                                <input name="paidUntil" type="date" defaultValue={o.paidUntil ? toISODate(o.paidUntil) : ""} className="input mt-1" />
                              </label>
                              <label className="text-xs">
                                <span className="muted">Триал до</span>
                                <input name="trialEndsAt" type="date" defaultValue={toISODate(o.trialEndsAt)} className="input mt-1" />
                              </label>
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <label className="text-xs">
                                <span className="muted">Модель биллинга</span>
                                <select name="billingModel" defaultValue={o.billingModel} className="input mt-1">
                                  <option value="SUBSCRIPTION">Подписка</option>
                                  <option value="SALES_PERCENT">% с продаж</option>
                                  <option value="HYBRID">Гибрид</option>
                                </select>
                              </label>
                              <label className="text-xs">
                                <span className="muted">Комиссия с продаж, %</span>
                                <input name="salesFeePercent" defaultValue={String(o.salesFeeBps / 100)} className="input mt-1" />
                              </label>
                            </div>
                            <label className="block text-xs">
                              <span className="muted">База комиссии</span>
                              <select name="salesFeeBase" defaultValue={o.salesFeeBase} className="input mt-1">
                                <option value="TOTAL_WITH_MARKUP">Сумма договора с наценкой</option>
                                <option value="ITEM_PRICE">Цена товара</option>
                                <option value="MARKUP_ONLY">Только наценка</option>
                              </select>
                            </label>
                            <div className="flex flex-wrap gap-4 pt-1 text-xs">
                              <label className="flex items-center gap-2">
                                <input type="checkbox" name="exchangeEnabled" defaultChecked={o.exchangeEnabled} />
                                Доступ к Бирже Мурабаха
                              </label>
                              <label className="flex items-center gap-2">
                                <input type="checkbox" name="exchangeVerified" defaultChecked={o.exchangeVerified} />
                                Верифицирована на бирже
                              </label>
                            </div>
                            <SubmitButton className="btn w-full">Сохранить</SubmitButton>
                          </form>
                        </Modal>
                        <Modal trigger={"Люди (" + o.users.length + ")"} title={"Сотрудники: " + o.name} triggerClass="btn-sec btn-sm">
                          <div className="space-y-3">
                            {o.users.map((usr) => (
                              <form
                                key={usr.id}
                                action={adminUpdateStaffUser.bind(null, usr.id)}
                                className="space-y-2 rounded-2xl border border-[#0f2d1e]/10 p-3 text-xs dark:border-emerald-400/15"
                              >
                                <input type="hidden" name="returnTo" value="/admin/companies" />
                                <div className="flex items-center justify-between gap-2">
                                  <div>
                                    <div className="font-semibold text-[#0f241b] dark:text-white">{usr.name}</div>
                                    <div className="muted">{usr.email}</div>
                                  </div>
                                  <Badge tone={usr.active ? "green" : "red"}>{usr.active ? ROLE_LABEL[usr.role] : "Отключён"}</Badge>
                                </div>
                                <div className="grid grid-cols-2 gap-2">
                                  <select name="role" defaultValue={usr.role} className="input">
                                    <option value="OWNER">Владелец</option>
                                    <option value="MANAGER">Менеджер</option>
                                    <option value="CASHIER">Кассир</option>
                                    <option value="COLLECTOR">Сборщик</option>
                                  </select>
                                  <input name="newPassword" type="password" placeholder="Новый пароль (необяз.)" className="input" />
                                </div>
                                <div className="flex items-center justify-between">
                                  <label className="flex items-center gap-1.5">
                                    <input type="checkbox" name="active" defaultChecked={usr.active} /> Активен
                                  </label>
                                  <SubmitButton className="btn-sec btn-sm">Обновить</SubmitButton>
                                </div>
                              </form>
                            ))}
                          </div>
                        </Modal>
                        {st === "BLOCKED" ? (
                          <form action={toggleOrgStatus.bind(null, o.id, "ACTIVE", "/admin/companies")}>
                            <SubmitButton className="btn-sec btn-sm">Активировать</SubmitButton>
                          </form>
                        ) : (
                          <form action={toggleOrgStatus.bind(null, o.id, "BLOCKED", "/admin/companies")}>
                            <SubmitButton className="btn-danger btn-sm">Блок</SubmitButton>
                          </form>
                        )}
                        <form action={adminDeleteCompany.bind(null, o.id)}>
                          <SubmitButton
                            className="btn-danger btn-sm"
                            confirm={"Удалить компанию «" + o.name + "» вместе со всеми её сотрудниками, клиентами, договорами, оплатами и кассами? Это действие необратимо."}
                          >
                            Удалить
                          </SubmitButton>
                        </form>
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
