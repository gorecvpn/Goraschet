import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentPlatformAdmin } from "@/lib/adminAuth";
import { hasAdminPermission } from "@/lib/adminRbac";
import { toCsv } from "@/lib/csv";
import { formatDate, formatDateTime } from "@/lib/dates";
import { ACTION_LABEL } from "@/lib/audit";
import { buildAuditWhere, extractAuditActor, formatAuditDetails, parseAuditActorFilter, parseAuditCategoryFilter } from "@/lib/auditFormat";
import { getPlan } from "@/lib/plans";
import { INVOICE_STATUS_LABEL } from "@/lib/billing";
import { effectiveStatus, STATUS_LABEL } from "@/lib/subscription";
import { BILLING_MODEL_LABEL, P2P_DEAL_STATUS_LABEL, PLATFORM_FEE_STATUS_LABEL, formatPublicId, formatRuPhone } from "@/lib/p2p";
import { VERIFICATION_LABEL, normalizeVerificationStatus } from "@/lib/passport";
import { ROLE_LABEL } from "@/lib/access";

export const dynamic = "force-dynamic";

function rub(kopecks: number | null | undefined): string {
  return ((kopecks ?? 0) / 100).toFixed(2).replace(".", ",");
}

export async function GET(req: Request, { params }: { params: Promise<{ type: string }> }) {
  const admin = await getCurrentPlatformAdmin();
  if (!admin) {
    return NextResponse.json({ error: "Доступ только для супер-админа" }, { status: 403 });
  }

  const { type } = await params;
  const billingExportTypes = new Set(["invoices", "fees", "companies", "contracts", "revenue", "billing"]);
  const canExport =
    hasAdminPermission(admin.role, "export.all") ||
    (billingExportTypes.has(type) && hasAdminPermission(admin.role, "export.billing"));
  if (!canExport) {
    return NextResponse.json({ error: "Недостаточно прав для экспорта этого раздела" }, { status: 403 });
  }
  let rows: (string | number | null | undefined)[][] = [];
  const filename = "goraschet-" + type + ".csv";

  if (type === "companies") {
    const orgs = await prisma.organization.findMany({
      include: {
        _count: { select: { users: true, clients: true, contracts: true, investors: true, cashboxes: true } },
        platformFees: { select: { status: true, feeAmount: true } },
        selectedP2pDeals: { where: { status: "COMPLETED" }, select: { itemPrice: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    rows = [
      [
        "ID",
        "Компания",
        "Код",
        "Email",
        "Телефон",
        "Статус",
        "Тариф",
        "Модель биллинга",
        "Комиссия %",
        "Биржа Мурабаха",
        "Верифицирована",
        "Оплачено до",
        "Триал до",
        "Сотрудников",
        "Клиентов",
        "Договоров",
        "Инвесторов",
        "Касс",
        "Выкуп Мурабаха (₽)",
        "Комиссии к оплате (₽)",
        "Комиссии оплачено (₽)",
        "Создана",
      ],
      ...orgs.map((o) => {
        const st = effectiveStatus(o);
        const unpaid = o.platformFees.filter((f) => f.status === "UNPAID").reduce((a, b) => a + b.feeAmount, 0);
        const paid = o.platformFees.filter((f) => f.status === "PAID").reduce((a, b) => a + b.feeAmount, 0);
        const buyout = o.selectedP2pDeals.reduce((a, b) => a + b.itemPrice, 0);
        return [
          o.id,
          o.name,
          o.code,
          o.email ?? "",
          o.phone ?? "",
          STATUS_LABEL[st],
          getPlan(o.plan).name,
          BILLING_MODEL_LABEL[o.billingModel],
          (o.salesFeeBps / 100).toFixed(2).replace(".", ","),
          o.exchangeEnabled ? "Да" : "Нет",
          o.exchangeVerified ? "Да" : "Нет",
          formatDate(o.paidUntil),
          formatDate(o.trialEndsAt),
          o._count.users,
          o._count.clients,
          o._count.contracts,
          o._count.investors,
          o._count.cashboxes,
          rub(buyout),
          rub(unpaid),
          rub(paid),
          formatDate(o.createdAt),
        ];
      }),
    ];
  } else if (type === "deals") {
    const deals = await prisma.p2pDeal.findMany({
      include: {
        buyer: { select: { publicId: true, phone: true } },
        seller: { select: { publicId: true, phone: true, fullName: true } },
        selectedOrg: { select: { name: true } },
        _count: { select: { offers: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    rows = [
      [
        "Код",
        "Статус",
        "Товар",
        "Цена (₽)",
        "Срок (мес.)",
        "Город",
        "Покупатель",
        "ID покупателя",
        "Телефон покупателя",
        "Продавец",
        "ID продавца",
        "Телефон продавца",
        "Предложений",
        "Выбранная компания",
        "Создана",
      ],
      ...deals.map((d) => [
        d.code,
        P2P_DEAL_STATUS_LABEL[d.status],
        d.itemName,
        rub(d.itemPrice),
        d.desiredTermMonths,
        d.city,
        d.buyerFullName,
        formatPublicId(d.buyer.publicId),
        formatRuPhone(d.buyer.phone),
        d.seller.fullName ?? "",
        formatPublicId(d.seller.publicId),
        formatRuPhone(d.seller.phone),
        d._count.offers,
        d.selectedOrg?.name ?? "",
        formatDate(d.createdAt),
      ]),
    ];
  } else if (type === "fees") {
    const fees = await prisma.platformFeeAccrual.findMany({
      include: {
        org: { select: { name: true } },
        deal: { select: { code: true, itemName: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    rows = [
      ["Дата", "Компания", "Сделка", "Товар", "База (₽)", "Ставка %", "Комиссия (₽)", "Статус", "Оплачено"],
      ...fees.map((f) => [
        formatDate(f.createdAt),
        f.org.name,
        f.deal?.code ?? "",
        f.deal?.itemName ?? "",
        rub(f.baseAmount),
        (f.feeBps / 100).toFixed(2).replace(".", ","),
        rub(f.feeAmount),
        PLATFORM_FEE_STATUS_LABEL[f.status],
        formatDate(f.paidAt),
      ]),
    ];
  } else if (type === "people") {
    const people = await prisma.personAccount.findMany({
      include: {
        _count: { select: { buyDeals: true, sellDeals: true, passportPhotos: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    rows = [
      ["ID", "ФИО", "Телефон", "Город", "Верификация", "Фото паспорта", "Покупок", "Продаж", "Заблокирован", "Создан"],
      ...people.map((p) => [
        formatPublicId(p.publicId),
        p.fullName ?? "",
        formatRuPhone(p.phone),
        p.city ?? "",
        VERIFICATION_LABEL[normalizeVerificationStatus(p.verificationStatus)],
        p._count.passportPhotos + "/2",
        p._count.buyDeals,
        p._count.sellDeals,
        p.blockedAt ? "Да" : "Нет",
        formatDate(p.createdAt),
      ]),
    ];
  } else if (type === "contracts") {
    const contracts = await prisma.contract.findMany({
      include: {
        org: { select: { name: true, contractPrefix: true } },
        client: { select: { fullName: true, phone: true } },
        payments: { select: { amount: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 2000,
    });
    rows = [
      ["Номер", "Компания", "Клиент", "Телефон", "Товар", "Цена (₽)", "Наценка (₽)", "Итого (₽)", "Оплачено (₽)", "Остаток (₽)", "Срок (мес.)", "Статус", "Дата"],
      ...contracts.map((c) => {
        const paid = c.payments.reduce((a, b) => a + b.amount, 0) + c.downPayment;
        const left = Math.max(0, c.total - c.payoffDiscount - paid);
        return [
          c.org.contractPrefix + c.number,
          c.org.name,
          c.client.fullName,
          c.client.phone,
          c.productName,
          rub(c.price),
          rub(c.markup),
          rub(c.total),
          rub(paid),
          rub(left),
          c.termMonths,
          c.status,
          formatDate(c.startDate),
        ];
      }),
    ];
  } else if (type === "users") {
    const users = await prisma.user.findMany({
      include: { org: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
    });
    rows = [
      ["Имя", "Email", "Телефон", "Компания", "Роль", "Активен", "Создан"],
      ...users.map((x) => [
        x.name,
        x.email,
        x.phone ?? "",
        x.org.name,
        ROLE_LABEL[x.role],
        x.active ? "Да" : "Нет",
        formatDate(x.createdAt),
      ]),
    ];
  } else if (type === "invoices") {
    const invoices = await prisma.subscriptionInvoice.findMany({
      include: { org: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
    });
    rows = [
      [
        "Номер",
        "Компания",
        "Тариф",
        "Период (мес.)",
        "Сумма (₽)",
        "Статус",
        "Способ оплаты",
        "Оплатить до",
        "Оплачен",
        "Комментарий",
        "Создал админ",
        "Создан",
      ],
      ...invoices.map((inv) => [
        inv.number,
        inv.org.name,
        inv.planCode,
        inv.periodMonths,
        inv.amountRub,
        INVOICE_STATUS_LABEL[inv.status] ?? inv.status,
        inv.paymentMethod ?? "",
        inv.dueAt ? formatDate(inv.dueAt) : "",
        inv.paidAt ? formatDate(inv.paidAt) : "",
        inv.comment ?? "",
        inv.createdByAdminEmail ?? "",
        formatDate(inv.createdAt),
      ]),
    ];
  } else if (type === "blacklist") {
    const entries = await prisma.platformBlacklistEntry.findMany({ orderBy: { createdAt: "desc" } });
    const typeLabel: Record<string, string> = { PHONE: "Телефон", PASSPORT: "Паспорт", INN: "ИНН" };
    rows = [
      ["Тип", "Значение", "Нормализованное значение", "Причина", "Активна", "Добавил админ", "Создана", "Изменена"],
      ...entries.map((e) => [
        typeLabel[e.type] ?? e.type,
        e.rawValue,
        e.normalizedValue,
        e.reason,
        e.active ? "Да" : "Нет",
        e.createdByAdminEmail ?? "",
        formatDate(e.createdAt),
        formatDate(e.updatedAt),
      ]),
    ];
  } else if (type === "audit") {
    const sp = new URL(req.url).searchParams;
    const where = buildAuditWhere({
      q: sp.get("q") ?? undefined,
      orgId: sp.get("orgId") ?? undefined,
      actor: parseAuditActorFilter(sp.get("actor")),
      category: parseAuditCategoryFilter(sp.get("category")),
      from: sp.get("from") ?? undefined,
      to: sp.get("to") ?? undefined,
    });
    const logs = await prisma.auditLog.findMany({
      where,
      include: {
        org: { select: { name: true } },
        user: { select: { name: true, email: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 5000,
    });
    const actorKindRu = { admin: "Платформа", company: "Компания", system: "Система" } as const;
    rows = [
      ["Время (МСК)", "Тип исполнителя", "Исполнитель", "Компания", "Действие", "Код действия", "Объект", "ID объекта", "Детали"],
      ...logs.map((l) => {
        const actor = extractAuditActor(l);
        const actorText = actor.email ? `${actor.label} (${actor.email})` : actor.label;
        return [
          formatDateTime(l.createdAt),
          actorKindRu[actor.kind],
          actorText,
          l.org.name,
          ACTION_LABEL[l.action] ?? l.action,
          l.action,
          l.entity,
          l.entityId ?? "",
          formatAuditDetails(l.details),
        ];
      }),
    ];
  } else {
    return NextResponse.json({ error: "Неизвестный тип выгрузки" }, { status: 400 });
  }

  const csv = toCsv(rows);
  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="' + filename + '"',
      "Cache-Control": "private, no-store",
    },
  });
}
