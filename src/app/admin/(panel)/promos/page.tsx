import Link from "next/link";
import { prisma } from "@/lib/db";
import { requirePlatformAdmin } from "@/lib/adminAuth";
import { hasAdminPermission } from "@/lib/adminRbac";
import { AdminForbidden } from "@/components/AdminForbidden";
import { Badge, Card, Empty, PageHeader, Stat, Table } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
import { formatDate, formatDateTime } from "@/lib/dates";
import { formatPromoBenefit, PROMO_TYPE_LABEL, validatePromoForUse } from "@/lib/promosPure";
import {
  adminCreatePromoCode,
  adminDeletePromoCode,
  adminTogglePromoCode,
  adminUpdatePromoCode,
} from "../../actions";

export const metadata = { title: "Промокоды и партнёры" };

export default async function AdminPromosPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const admin = await requirePlatformAdmin();
  if (!hasAdminPermission(admin.role, "billing.read")) {
    return <AdminForbidden role={admin.role} section="Промокоды и партнёры" />;
  }
  const canWrite = hasAdminPermission(admin.role, "billing.write");
  const sp = await searchParams;
  const now = new Date();

  const [promos, redemptions] = await Promise.all([
    prisma.promoCode.findMany({
      orderBy: [{ active: "desc" }, { createdAt: "desc" }],
    }),
    prisma.promoRedemption.findMany({
      include: {
        org: { select: { id: true, name: true, plan: true, subscriptionStatus: true } },
        promoCode: { select: { id: true, code: true, type: true, value: true, partnerName: true } },
      },
      orderBy: { appliedAt: "desc" },
      take: 100,
    }),
  ]);

  const activePromosCount = promos.filter((p) => validatePromoForUse(p, now).ok).length;
  const totalRedemptions = redemptions.length;
  const partnerOrgIds = new Set(
    redemptions.filter((r) => Boolean(r.promoCode.partnerName?.trim())).map((r) => r.orgId),
  );
  const totalDiscountRub = redemptions.reduce((sum, r) => sum + r.discountRub, 0);
  const totalBonusDays = redemptions.reduce((sum, r) => sum + r.bonusDays, 0);

  // Сводка по партнёрам (кто кого привёл)
  const partnerMap = new Map<
    string,
    { partnerName: string; codes: Set<string>; orgIds: Set<string>; discountRub: number; bonusDays: number; count: number }
  >();
  for (const p of promos) {
    const name = p.partnerName?.trim();
    if (!name) continue;
    const entry = partnerMap.get(name) ?? {
      partnerName: name,
      codes: new Set<string>(),
      orgIds: new Set<string>(),
      discountRub: 0,
      bonusDays: 0,
      count: 0,
    };
    entry.codes.add(p.code);
    partnerMap.set(name, entry);
  }
  for (const r of redemptions) {
    const name = r.promoCode.partnerName?.trim();
    if (!name) continue;
    const entry = partnerMap.get(name) ?? {
      partnerName: name,
      codes: new Set<string>(),
      orgIds: new Set<string>(),
      discountRub: 0,
      bonusDays: 0,
      count: 0,
    };
    entry.codes.add(r.promoCode.code);
    entry.orgIds.add(r.orgId);
    entry.discountRub += r.discountRub;
    entry.bonusDays += r.bonusDays;
    entry.count += 1;
    partnerMap.set(name, entry);
  }
  const partnerSummary = [...partnerMap.values()].sort(
    (a, b) => b.orgIds.size - a.orgIds.size || b.count - a.count,
  );

  return (
    <div className="space-y-6">
      <Flash ok={sp.ok} err={sp.err} />

      <PageHeader
        title="Промокоды и партнёры"
        subtitle="Скидки на подписку, бонусные дни триала и учёт компаний, приведённых партнёрами"
        actions={
          <Link href="/admin/billing?tab=invoices" className="btn-sec btn-sm">
            ← Тарифы и счета
          </Link>
        }
      />

      {/* KPI */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Активные промокоды" value={activePromosCount} hint={"всего кодов: " + promos.length} />
        <Stat label="Всего активаций" value={totalRedemptions} hint="применений компаниями" />
        <Stat
          label="Компаний по партнёрам"
          value={partnerOrgIds.size}
          hint={"партнёров: " + partnerSummary.length}
        />
        <Stat
          label="Скидки и бонусы"
          value={totalDiscountRub.toLocaleString("ru-RU") + " ₽"}
          hint={"бонусных дней триала: +" + totalBonusDays}
        />
      </div>

      {/* Create form */}
      {canWrite && (
        <Card title="Создать промокод или партнёрский код">
          <form action={adminCreatePromoCode} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block text-xs">
              <span className="muted">Код (латиница / цифры) *</span>
              <input
                name="code"
                required
                minLength={3}
                maxLength={32}
                placeholder="GROZNY30"
                className="input mt-1 font-mono uppercase"
              />
            </label>

            <label className="block text-xs">
              <span className="muted">Тип *</span>
              <select name="type" defaultValue="DISCOUNT_PERCENT" className="input mt-1">
                <option value="DISCOUNT_PERCENT">Скидка %</option>
                <option value="DISCOUNT_RUB">Скидка ₽</option>
                <option value="BONUS_TRIAL_DAYS">Бонусные дни триала</option>
              </select>
            </label>

            <label className="block text-xs">
              <span className="muted">Значение (%, ₽ или дней) *</span>
              <input
                name="value"
                type="number"
                min={1}
                step={1}
                required
                placeholder="15"
                className="input mt-1 tabular-nums"
              />
            </label>

            <label className="block text-xs">
              <span className="muted">Партнёр / кто привёл (опционально)</span>
              <input
                name="partnerName"
                maxLength={120}
                placeholder="Например: Магомед (Грозный)"
                className="input mt-1"
              />
            </label>

            <label className="block text-xs">
              <span className="muted">Лимит использований (пусто = безлимит)</span>
              <input
                name="maxUses"
                type="number"
                min={1}
                step={1}
                placeholder="Безлимит"
                className="input mt-1 tabular-nums"
              />
            </label>

            <label className="block text-xs">
              <span className="muted">Действует до (опционально)</span>
              <input name="expiresAt" type="date" className="input mt-1" />
            </label>

            <label className="block text-xs sm:col-span-2">
              <span className="muted">Описание / заметка (опционально)</span>
              <input
                name="description"
                maxLength={300}
                placeholder="Например: акция для новых магазинов электроники"
                className="input mt-1"
              />
            </label>

            <div className="sm:col-span-2 lg:col-span-4 flex items-center justify-between gap-3 pt-1">
              <span className="muted text-xs">
                Коды работают при регистрации новой компании, в разделе «Настройки → Подписка» и при выставлении счёта в биллинге.
              </span>
              <SubmitButton className="btn btn-sm shrink-0">Создать промокод</SubmitButton>
            </div>
          </form>
        </Card>
      )}

      {/* All promo codes */}
      <Card title={"Все промокоды (" + promos.length + ")"}>
        {promos.length === 0 ? (
          <Empty>Промокодов пока нет. Создайте первый код выше.</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>Код</th>
                <th>Тип и выгода</th>
                <th>Партнёр</th>
                <th>Использований</th>
                <th>Срок действия</th>
                <th>Статус</th>
                {canWrite && <th className="text-right">Действия</th>}
              </tr>
            </thead>
            <tbody>
              {promos.map((p) => {
                const check = validatePromoForUse(p, now);
                const expired = p.expiresAt != null && p.expiresAt.getTime() <= now.getTime();
                const exhausted = p.maxUses != null && p.usedCount >= p.maxUses;
                return (
                  <tr key={p.id}>
                    <td>
                      <div className="font-mono text-sm font-bold text-[#0f241b] dark:text-white">{p.code}</div>
                      {p.description && <div className="muted text-xs">{p.description}</div>}
                    </td>
                    <td>
                      <div className="text-xs font-semibold text-[#116b35] dark:text-emerald-300">
                        {formatPromoBenefit(p)}
                      </div>
                      <div className="muted text-[11px]">
                        {PROMO_TYPE_LABEL[p.type as keyof typeof PROMO_TYPE_LABEL] ?? p.type}
                      </div>
                    </td>
                    <td className="text-xs">
                      {p.partnerName ? (
                        <span className="font-medium text-[#0f241b] dark:text-white">{p.partnerName}</span>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                    <td className="text-xs tabular-nums">
                      <span className="font-semibold">{p.usedCount}</span>
                      <span className="muted"> / {p.maxUses != null ? p.maxUses : "∞"}</span>
                    </td>
                    <td className="muted text-xs whitespace-nowrap">
                      {p.expiresAt ? formatDate(p.expiresAt) : "Бессрочно"}
                    </td>
                    <td>
                      {check.ok ? (
                        <Badge tone="green">Активен</Badge>
                      ) : !p.active ? (
                        <Badge tone="slate">Выключен</Badge>
                      ) : expired ? (
                        <Badge tone="amber">Истёк</Badge>
                      ) : exhausted ? (
                        <Badge tone="amber">Лимит исчерпан</Badge>
                      ) : (
                        <Badge tone="slate">Неактивен</Badge>
                      )}
                    </td>
                    {canWrite && (
                      <td className="text-right">
                        <div className="flex justify-end gap-1.5">
                          <form action={adminTogglePromoCode.bind(null, p.id)}>
                            <SubmitButton className="btn-sec btn-sm">
                              {p.active ? "Выключить" : "Включить"}
                            </SubmitButton>
                          </form>
<Modal
                            trigger="Изменить"
                            title={"Редактировать промокод " + p.code}
                            triggerClass="btn-sec btn-sm"
                          >
                            <form action={adminUpdatePromoCode.bind(null, p.id)} className="space-y-3">
                              <div className="grid grid-cols-2 gap-2">
                                <label className="block text-xs">
                                  <span className="muted">
                                    {p.type === "DISCOUNT_PERCENT"
                                      ? "Скидка, % *"
                                      : p.type === "DISCOUNT_RUB"
                                        ? "Скидка, ₽ *"
                                        : "Бонусных дней *"}
                                  </span>
                                  <input
                                    name="value"
                                    type="number"
                                    min={1}
                                    max={p.type === "DISCOUNT_PERCENT" ? 100 : undefined}
                                    required
                                    defaultValue={p.value}
                                    className="input mt-1 tabular-nums"
                                  />
                                </label>
                                <label className="block text-xs">
                                  <span className="muted">Лимит активаций</span>
                                  <input
                                    name="maxUses"
                                    type="number"
                                    min={1}
                                    defaultValue={p.maxUses ?? ""}
                                    placeholder="Безлимит"
                                    className="input mt-1 tabular-nums"
                                  />
                                </label>
                              </div>
                              <div className="grid grid-cols-2 gap-2">
                                <label className="block text-xs">
                                  <span className="muted">Партнёр / источник</span>
                                  <input
                                    name="partnerName"
                                    defaultValue={p.partnerName ?? ""}
                                    className="input mt-1"
                                  />
                                </label>
                                <label className="block text-xs">
                                  <span className="muted">Действует до</span>
                                  <input
                                    name="expiresAt"
                                    type="date"
                                    defaultValue={p.expiresAt ? p.expiresAt.toISOString().slice(0, 10) : ""}
                                    className="input mt-1"
                                  />
                                </label>
                              </div>
                              <label className="block text-xs">
                                <span className="muted">Описание</span>
                                <input
                                  name="description"
                                  defaultValue={p.description ?? ""}
                                  className="input mt-1"
                                />
                              </label>
                              <label className="flex items-center gap-2 text-xs">
                                <input type="checkbox" name="active" defaultChecked={p.active} />
                                <span>Промокод активен</span>
                              </label>
                              <SubmitButton className="btn w-full">Сохранить изменения</SubmitButton>
                            </form>
                          </Modal>
                          <form action={adminDeletePromoCode.bind(null, p.id)}>
                            <SubmitButton
                              className="btn-danger btn-sm"
                              confirm={"Удалить промокод «" + p.code + "» и историю его активаций?"}
                            >
                              Удалить
                            </SubmitButton>
                          </form>
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>

      {/* Partner summary */}
      <Card title="Кто кого привёл (сводка по партнёрам)">
        {partnerSummary.length === 0 ? (
          <Empty>Партнёрских промокодов пока нет. Укажите поле «Партнёр» при создании промокода.</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>Партнёр</th>
                <th>Коды</th>
                <th>Приведено компаний</th>
                <th>Активаций</th>
                <th>Скидок выдано</th>
                <th>Бонусных дней</th>
              </tr>
            </thead>
            <tbody>
              {partnerSummary.map((ps) => (
                <tr key={ps.partnerName}>
                  <td className="font-semibold text-[#0f241b] dark:text-white">{ps.partnerName}</td>
                  <td className="font-mono text-xs">{[...ps.codes].join(", ")}</td>
                  <td className="font-semibold tabular-nums">{ps.orgIds.size}</td>
                  <td className="tabular-nums">{ps.count}</td>
                  <td className="tabular-nums whitespace-nowrap">{ps.discountRub.toLocaleString("ru-RU")} ₽</td>
                  <td className="tabular-nums">{ps.bonusDays > 0 ? "+" + ps.bonusDays + " дн." : "—"}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {/* Redemption history */}
      <Card title={"История активаций (" + redemptions.length + ")"}>
        {redemptions.length === 0 ? (
          <Empty>Пока ни одна компания не активировала промокод.</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>Компания</th>
                <th>Промокод</th>
                <th>Партнёр</th>
                <th>Выгода / применено</th>
                <th>Дата активации</th>
              </tr>
            </thead>
            <tbody>
              {redemptions.map((r) => (
                <tr key={r.id}>
                  <td>
                    <Link
                      href={"/admin/companies/" + r.org.id}
                      className="font-medium text-[#116b35] hover:underline dark:text-emerald-300"
                    >
                      {r.org.name}
                    </Link>
                  </td>
                  <td className="font-mono text-xs font-semibold">{r.promoCode.code}</td>
                  <td className="text-xs">{r.promoCode.partnerName ?? <span className="muted">—</span>}</td>
                  <td className="text-xs">
                    {r.discountRub > 0 && (
                      <Badge tone="green">−{r.discountRub.toLocaleString("ru-RU")} ₽</Badge>
                    )}{" "}
                    {r.bonusDays > 0 && <Badge tone="amber">+{r.bonusDays} дн. триала</Badge>}
                    {r.discountRub === 0 && r.bonusDays === 0 && (
                      <span className="muted">{formatPromoBenefit(r.promoCode)}</span>
                    )}
                  </td>
                  <td className="muted whitespace-nowrap text-xs">{formatDateTime(r.appliedAt)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
