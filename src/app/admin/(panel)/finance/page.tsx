import Link from "next/link";
import { prisma } from "@/lib/db";
import { requirePlatformAdmin } from "@/lib/adminAuth";
import { hasAdminPermission } from "@/lib/adminRbac";
import { AdminForbidden } from "@/components/AdminForbidden";
import { Badge, Card, Empty, Money, PageHeader, Stat, Table } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SectionTabs } from "@/components/SectionTabs";
import { SubmitButton } from "@/components/SubmitButton";
import {
  adminCreateCashbox,
  adminCreateInvestor,
  adminCreateProduct,
  adminCreateSupplier,
  adminDeleteCashbox,
  adminDeleteInvestor,
  adminDeleteProduct,
  adminDeleteSupplier,
  adminUpdateCashbox,
  adminUpdateInvestor,
  adminUpdateProduct,
  adminUpdateSupplier,
} from "../../actions";
import { formatDate } from "@/lib/dates";
import { formatRub } from "@/lib/money";
import { formatPhone } from "@/lib/normalize";
import {
  PAYMENT_REMINDER_CHANNEL_LABEL,
  PAYMENT_REMINDER_KIND_LABEL,
  type ReminderChannelCode,
  type ReminderKindCode,
} from "@/lib/remindersPure";

export const metadata = { title: "Кассы и активы" };

export default async function AdminFinancePage({
  searchParams,
}: {
  searchParams: Promise<{ orgId?: string; q?: string; tab?: string; ok?: string; err?: string }>;
}) {
  const sp = await searchParams;
  const admin = await requirePlatformAdmin();
  if (!hasAdminPermission(admin.role, "entities.read")) {
    return <AdminForbidden role={admin.role} section="Кассы и активы" />;
  }

  const canWrite = hasAdminPermission(admin.role, "companies.write");
  const canDelete = hasAdminPermission(admin.role, "companies.delete");

  const orgId = (sp.orgId ?? "").trim();
  const q = (sp.q ?? "").trim();
  const qLower = q.toLowerCase();

  const baseReturnParams = new URLSearchParams();
  if (orgId) baseReturnParams.set("orgId", orgId);
  if (q) baseReturnParams.set("q", q);
  const returnBase = "/admin/finance" + (baseReturnParams.toString() ? "?" + baseReturnParams.toString() : "");
  const returnFor = (hash: string) => returnBase + "#" + hash;

  const orgFilter = orgId ? { orgId } : {};

  const [orgs, cashboxes, cashSums, investors, investorTxs, suppliers, products, reminders] = await Promise.all([
    prisma.organization.findMany({ select: { id: true, name: true, code: true }, orderBy: { name: "asc" } }),
    prisma.cashbox.findMany({
      where: orgFilter,
      include: {
        org: { select: { id: true, name: true } },
        responsible: { select: { name: true } },
        _count: { select: { payments: true, txs: true } },
      },
      orderBy: [{ archived: "asc" }, { createdAt: "desc" }],
      take: 250,
    }),
    prisma.cashTransaction.groupBy({
      by: ["cashboxId"],
      where: orgFilter,
      _sum: { amount: true },
    }),
    prisma.investor.findMany({
      where: orgFilter,
      include: {
        org: { select: { id: true, name: true } },
        _count: { select: { contracts: true, fundings: true } },
      },
      orderBy: [{ archived: "asc" }, { createdAt: "desc" }],
      take: 250,
    }),
    prisma.cashTransaction.groupBy({
      by: ["investorId", "type"],
      where: {
        ...orgFilter,
        investorId: { not: null },
        type: { in: ["INVESTOR_IN", "INVESTOR_OUT"] },
      },
      _sum: { amount: true },
    }),
    prisma.supplier.findMany({
      where: orgFilter,
      include: {
        org: { select: { id: true, name: true } },
        _count: { select: { contracts: true, cashTxs: true } },
      },
      orderBy: [{ archived: "asc" }, { createdAt: "desc" }],
      take: 250,
    }),
    prisma.product.findMany({
      where: orgFilter,
      include: {
        org: { select: { id: true, name: true, code: true } },
      },
      orderBy: [{ active: "desc" }, { createdAt: "desc" }],
      take: 250,
    }),
    prisma.paymentReminderLog.findMany({
      where: orgFilter,
      include: {
        org: { select: { id: true, name: true } },
      },
      orderBy: { sentAt: "desc" },
      take: 150,
    }),
  ]);

  const cashBalanceMap = new Map(cashSums.map((s) => [s.cashboxId, s._sum.amount ?? 0]));
  const investorCapitalMap = new Map<string, number>();
  for (const row of investorTxs) {
    if (!row.investorId) continue;
    const prev = investorCapitalMap.get(row.investorId) ?? 0;
    investorCapitalMap.set(row.investorId, prev + (row._sum.amount ?? 0));
  }

  const filteredCashboxes = qLower
    ? cashboxes.filter(
        (c) =>
          c.name.toLowerCase().includes(qLower) ||
          c.org.name.toLowerCase().includes(qLower) ||
          (c.responsible?.name ?? "").toLowerCase().includes(qLower),
      )
    : cashboxes;

  const filteredInvestors = qLower
    ? investors.filter(
        (i) =>
          i.name.toLowerCase().includes(qLower) ||
          i.org.name.toLowerCase().includes(qLower) ||
          (i.phone ?? "").includes(q),
      )
    : investors;

  const filteredSuppliers = qLower
    ? suppliers.filter(
        (s) =>
          s.name.toLowerCase().includes(qLower) ||
          s.org.name.toLowerCase().includes(qLower) ||
          (s.phone ?? "").includes(q),
      )
    : suppliers;

  const filteredProducts = qLower
    ? products.filter(
        (p) =>
          p.name.toLowerCase().includes(qLower) ||
          p.org.name.toLowerCase().includes(qLower) ||
          (p.sku ?? "").toLowerCase().includes(qLower),
      )
    : products;

  const filteredReminders = qLower
    ? reminders.filter(
        (r) =>
          r.org.name.toLowerCase().includes(qLower) ||
          r.messageText.toLowerCase().includes(qLower) ||
          r.channel.toLowerCase().includes(qLower),
      )
    : reminders;

  const totalCashBalance = filteredCashboxes.filter((c) => !c.archived).reduce((sum, c) => sum + (cashBalanceMap.get(c.id) ?? 0), 0);
  const activeProductsCount = filteredProducts.filter((p) => p.active && p.inStorefront).length;
  const remindersSentCount = filteredReminders.filter((r) => r.status === "SENT").length;
  const remindersFailedCount = filteredReminders.filter((r) => r.status === "FAILED").length;
  const selectedOrgName = orgId ? orgs.find((o) => o.id === orgId)?.name : null;

  const cashboxesTab = (
    <Card
      title={"Кассы компаний (" + filteredCashboxes.length + ")"}
      actions={
        canWrite ? (
          <Modal trigger="+ Новая касса" title="Создать кассу" triggerClass="btn btn-sm">
            <form action={adminCreateCashbox} className="space-y-3">
              <input type="hidden" name="returnTo" value={returnFor("cashboxes")} />
              <div>
                <label className="lbl">Компания</label>
                <select name="orgId" className="inp" required defaultValue={orgId || orgs[0]?.id || ""}>
                  {orgs.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="lbl">Название кассы</label>
                <input name="name" className="inp" required placeholder="Основная касса (Грозный)" />
              </div>
              <SubmitButton className="btn w-full">Создать кассу</SubmitButton>
            </form>
          </Modal>
        ) : undefined
      }
    >
      {filteredCashboxes.length === 0 ? (
        <Empty>Касс по выбранным параметрам не найдено.</Empty>
      ) : (
        <Table>
          <thead>
            <tr>
              <th>Компания</th>
              <th>Касса</th>
              <th>Ответственный</th>
              <th className="text-right">Операций</th>
              <th className="text-right">Баланс</th>
              <th>Статус</th>
              <th className="text-right">Действия</th>
            </tr>
          </thead>
          <tbody>
            {filteredCashboxes.map((cb) => {
              const balance = cashBalanceMap.get(cb.id) ?? 0;
              return (
                <tr key={cb.id}>
                  <td>
                    <Link
                      href={"/admin/companies/" + cb.org.id}
                      className="font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                    >
                      {cb.org.name}
                    </Link>
                  </td>
                  <td className="font-semibold text-[#0d2118] dark:text-white">{cb.name}</td>
                  <td>{cb.responsible?.name ?? <span className="muted">Общая</span>}</td>
                  <td className="text-right tabular-nums">{cb._count.txs}</td>
                  <td className="whitespace-nowrap text-right tabular-nums">
                    <Money v={balance} className="font-semibold" />
                  </td>
                  <td>
                    <Badge tone={cb.archived ? "slate" : "green"}>{cb.archived ? "Архив" : "Активна"}</Badge>
                  </td>
                  <td className="text-right">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      {canWrite && (
                        <Modal trigger="Изм." title={"Касса: " + cb.name} triggerClass="btn-sec btn-sm">
                          <form action={adminUpdateCashbox.bind(null, cb.id)} className="space-y-3">
                            <input type="hidden" name="returnTo" value={returnFor("cashboxes")} />
                            <div>
                              <label className="lbl">Название</label>
                              <input name="name" className="inp" required defaultValue={cb.name} />
                            </div>
                            <label className="flex items-center gap-2 text-sm">
                              <input type="checkbox" name="archived" defaultChecked={cb.archived} />
                              В архиве
                            </label>
                            <SubmitButton className="btn w-full">Сохранить</SubmitButton>
                          </form>
                        </Modal>
                      )}
                      {canDelete && (
                        <Modal trigger="Удалить" title="Удалить кассу" triggerClass="btn-danger btn-sm">
                          <form action={adminDeleteCashbox.bind(null, cb.id, returnFor("cashboxes"))} className="space-y-3">
                            <p className="text-sm">
                              Удалить кассу <b>{cb.name}</b> ({cb.org.name})?
                            </p>
                            {(cb._count.payments > 0 || cb._count.txs > 0) && (
                              <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
                                В кассе есть операции ({cb._count.txs}). Для сохранности учёта система запретит удаление
                                — используйте перевод в архив.
                              </p>
                            )}
                            <SubmitButton className="btn-danger w-full">Подтвердить удаление</SubmitButton>
                          </form>
                        </Modal>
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
  );

  const investorsTab = (
    <Card
      title={"Инвесторы (" + filteredInvestors.length + ")"}
      actions={
        canWrite ? (
          <Modal trigger="+ Новый инвестор" title="Добавить инвестора" triggerClass="btn btn-sm">
            <form action={adminCreateInvestor} className="space-y-3">
              <input type="hidden" name="returnTo" value={returnFor("investors")} />
              <div>
                <label className="lbl">Компания</label>
                <select name="orgId" className="inp" required defaultValue={orgId || orgs[0]?.id || ""}>
                  {orgs.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="lbl">Имя / название инвестора</label>
                <input name="name" className="inp" required placeholder="Ахмедов Руслан" />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="lbl">Телефон</label>
                  <input name="phone" className="inp" placeholder="+7 (928) 000-00-00" />
                </div>
                <div>
                  <label className="lbl">Доля прибыли, %</label>
                  <input name="profitShare" type="number" step="0.01" className="inp" required defaultValue="50" />
                </div>
              </div>
              <div>
                <label className="lbl">Заметки</label>
                <textarea name="notes" rows={2} className="inp" />
              </div>
              <SubmitButton className="btn w-full">Добавить инвестора</SubmitButton>
            </form>
          </Modal>
        ) : undefined
      }
    >
      {filteredInvestors.length === 0 ? (
        <Empty>Инвесторов по выбранным параметрам нет.</Empty>
      ) : (
        <Table>
          <thead>
            <tr>
              <th>Компания</th>
              <th>Инвестор</th>
              <th className="text-right">Доля прибыли</th>
              <th className="text-right">Договоров</th>
              <th className="text-right">Сальдо капитала</th>
              <th>Статус</th>
              <th className="text-right">Действия</th>
            </tr>
          </thead>
          <tbody>
            {filteredInvestors.map((inv) => {
              const capital = investorCapitalMap.get(inv.id) ?? 0;
              return (
                <tr key={inv.id}>
                  <td>
                    <Link
                      href={"/admin/companies/" + inv.org.id}
                      className="font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                    >
                      {inv.org.name}
                    </Link>
                  </td>
                  <td>
                    <div className="font-semibold text-[#0d2118] dark:text-white">{inv.name}</div>
                    {inv.phone && <div className="muted text-xs tabular-nums">{formatPhone(inv.phone)}</div>}
                  </td>
                  <td className="text-right tabular-nums">{(inv.profitShareBp / 100).toFixed(2)}%</td>
                  <td className="text-right tabular-nums">{Math.max(inv._count.contracts, inv._count.fundings)}</td>
                  <td className="whitespace-nowrap text-right tabular-nums">
                    <Money v={capital} className="font-semibold" />
                  </td>
                  <td>
                    {inv.archived ? (
                      <Badge tone="slate">Архив</Badge>
                    ) : inv.paused ? (
                      <Badge tone="amber">Пауза</Badge>
                    ) : (
                      <Badge tone="green">Активен</Badge>
                    )}
                  </td>
                  <td className="text-right">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      {canWrite && (
                        <Modal trigger="Изм." title={"Инвестор: " + inv.name} triggerClass="btn-sec btn-sm">
                          <form action={adminUpdateInvestor.bind(null, inv.id)} className="space-y-3">
                            <input type="hidden" name="returnTo" value={returnFor("investors")} />
                            <div>
                              <label className="lbl">Имя</label>
                              <input name="name" className="inp" required defaultValue={inv.name} />
                            </div>
                            <div className="grid gap-3 sm:grid-cols-2">
                              <div>
                                <label className="lbl">Телефон</label>
                                <input name="phone" className="inp" defaultValue={inv.phone ?? ""} />
                              </div>
                              <div>
                                <label className="lbl">Доля прибыли, %</label>
                                <input
                                  name="profitShare"
                                  type="number"
                                  step="0.01"
                                  className="inp"
                                  required
                                  defaultValue={(inv.profitShareBp / 100).toString()}
                                />
                              </div>
                            </div>
                            <div>
                              <label className="lbl">Заметки</label>
                              <textarea name="notes" rows={2} className="inp" defaultValue={inv.notes ?? ""} />
                            </div>
                            <div className="flex flex-wrap gap-4 text-sm">
                              <label className="flex items-center gap-2">
                                <input type="checkbox" name="paused" defaultChecked={inv.paused} />
                                На паузе
                              </label>
                              <label className="flex items-center gap-2">
                                <input type="checkbox" name="archived" defaultChecked={inv.archived} />
                                В архиве
                              </label>
                            </div>
                            <SubmitButton className="btn w-full">Сохранить</SubmitButton>
                          </form>
                        </Modal>
                      )}
                      {canDelete && (
                        <Modal trigger="Удалить" title="Удалить инвестора" triggerClass="btn-danger btn-sm">
                          <form
                            action={adminDeleteInvestor.bind(null, inv.id, returnFor("investors"))}
                            className="space-y-3"
                          >
                            <p className="text-sm">
                              Удалить инвестора <b>{inv.name}</b> ({inv.org.name})?
                            </p>
                            <SubmitButton className="btn-danger w-full">Подтвердить удаление</SubmitButton>
                          </form>
                        </Modal>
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
  );

  const suppliersTab = (
    <Card
      title={"Поставщики (" + filteredSuppliers.length + ")"}
      actions={
        canWrite ? (
          <Modal trigger="+ Новый поставщик" title="Добавить поставщика" triggerClass="btn btn-sm">
            <form action={adminCreateSupplier} className="space-y-3">
              <input type="hidden" name="returnTo" value={returnFor("suppliers")} />
              <div>
                <label className="lbl">Компания</label>
                <select name="orgId" className="inp" required defaultValue={orgId || orgs[0]?.id || ""}>
                  {orgs.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="lbl">Название поставщика</label>
                <input name="name" className="inp" required placeholder="Магазин «Техника Грозный»" />
              </div>
              <div>
                <label className="lbl">Телефон</label>
                <input name="phone" className="inp" placeholder="+7 (928) 000-00-00" />
              </div>
              <div>
                <label className="lbl">Заметки</label>
                <textarea name="notes" rows={2} className="inp" />
              </div>
              <SubmitButton className="btn w-full">Добавить поставщика</SubmitButton>
            </form>
          </Modal>
        ) : undefined
      }
    >
      {filteredSuppliers.length === 0 ? (
        <Empty>Поставщиков по выбранным параметрам нет.</Empty>
      ) : (
        <Table>
          <thead>
            <tr>
              <th>Компания</th>
              <th>Поставщик</th>
              <th>Телефон</th>
              <th className="text-right">Договоров</th>
              <th>Статус</th>
              <th className="text-right">Действия</th>
            </tr>
          </thead>
          <tbody>
            {filteredSuppliers.map((sup) => (
              <tr key={sup.id}>
                <td>
                  <Link
                    href={"/admin/companies/" + sup.org.id}
                    className="font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                  >
                    {sup.org.name}
                  </Link>
                </td>
                <td>
                  <div className="font-semibold text-[#0d2118] dark:text-white">{sup.name}</div>
                  {sup.notes && <div className="muted text-xs">{sup.notes}</div>}
                </td>
                <td className="whitespace-nowrap tabular-nums">
                  {sup.phone ? formatPhone(sup.phone) : <span className="muted">—</span>}
                </td>
                <td className="text-right tabular-nums">{sup._count.contracts}</td>
                <td>
                  <Badge tone={sup.archived ? "slate" : "green"}>{sup.archived ? "Архив" : "Активен"}</Badge>
                </td>
                <td className="text-right">
                  <div className="flex flex-wrap justify-end gap-1.5">
                    {canWrite && (
                      <Modal trigger="Изм." title={"Поставщик: " + sup.name} triggerClass="btn-sec btn-sm">
                        <form action={adminUpdateSupplier.bind(null, sup.id)} className="space-y-3">
                          <input type="hidden" name="returnTo" value={returnFor("suppliers")} />
                          <div>
                            <label className="lbl">Название</label>
                            <input name="name" className="inp" required defaultValue={sup.name} />
                          </div>
                          <div>
                            <label className="lbl">Телефон</label>
                            <input name="phone" className="inp" defaultValue={sup.phone ?? ""} />
                          </div>
                          <div>
                            <label className="lbl">Заметки</label>
                            <textarea name="notes" rows={2} className="inp" defaultValue={sup.notes ?? ""} />
                          </div>
                          <label className="flex items-center gap-2 text-sm">
                            <input type="checkbox" name="archived" defaultChecked={sup.archived} />
                            В архиве
                          </label>
                          <SubmitButton className="btn w-full">Сохранить</SubmitButton>
                        </form>
                      </Modal>
                    )}
                    {canDelete && (
                      <Modal trigger="Удалить" title="Удалить поставщика" triggerClass="btn-danger btn-sm">
                        <form
                          action={adminDeleteSupplier.bind(null, sup.id, returnFor("suppliers"))}
                          className="space-y-3"
                        >
                          <p className="text-sm">
                            Удалить поставщика <b>{sup.name}</b> ({sup.org.name})?
                          </p>
                          <SubmitButton className="btn-danger w-full">Подтвердить удаление</SubmitButton>
                        </form>
                      </Modal>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Card>
  );

  const productsTab = (
    <Card
      title={"Товары и витрины (" + filteredProducts.length + ")"}
      actions={
        canWrite ? (
          <Modal trigger="+ Новый товар" title="Добавить товар на витрину" triggerClass="btn btn-sm">
            <form action={adminCreateProduct} className="space-y-3">
              <input type="hidden" name="returnTo" value={returnFor("products")} />
              <div>
                <label className="lbl">Компания</label>
                <select name="orgId" className="inp" required defaultValue={orgId || orgs[0]?.id || ""}>
                  {orgs.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="lbl">Название товара</label>
                <input name="name" className="inp" required placeholder="iPhone 16 Pro 256 ГБ" />
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="lbl">Цена продажи, ₽</label>
                  <input name="price" type="number" step="0.01" className="inp" required placeholder="115000" />
                </div>
                <div>
                  <label className="lbl">Закупочная, ₽</label>
                  <input name="purchasePrice" type="number" step="0.01" className="inp" placeholder="98000" />
                </div>
                <div>
                  <label className="lbl">Артикул (SKU)</label>
                  <input name="sku" className="inp" placeholder="IP16P-256" />
                </div>
              </div>
              <div>
                <label className="lbl">Описание</label>
                <textarea name="description" rows={2} className="inp" />
              </div>
              <div className="flex flex-wrap gap-4 text-sm">
                <label className="flex items-center gap-2">
                  <input type="checkbox" name="inStorefront" defaultChecked />
                  Показывать на витрине
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" name="active" defaultChecked />
                  Активен
                </label>
              </div>
              <SubmitButton className="btn w-full">Добавить товар</SubmitButton>
            </form>
          </Modal>
        ) : undefined
      }
    >
      {filteredProducts.length === 0 ? (
        <Empty>Товаров по выбранным параметрам нет.</Empty>
      ) : (
        <Table>
          <thead>
            <tr>
              <th>Компания и витрина</th>
              <th>Товар</th>
              <th className="text-right">Цена</th>
              <th className="text-right">Закупка</th>
              <th>Статус</th>
              <th className="text-right">Действия</th>
            </tr>
          </thead>
          <tbody>
            {filteredProducts.map((p) => (
              <tr key={p.id}>
                <td>
                  <Link
                    href={"/admin/companies/" + p.org.id}
                    className="font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                  >
                    {p.org.name}
                  </Link>
                  <div>
                    <Link
                      href={"/s/" + p.org.code}
                      target="_blank"
                      className="muted text-xs hover:text-emerald-700 hover:underline"
                    >
                      Витрина /s/{p.org.code} ↗
                    </Link>
                  </div>
                </td>
                <td>
                  <div className="font-semibold text-[#0d2118] dark:text-white">{p.name}</div>
                  <div className="muted text-xs">
                    {[p.sku ? "SKU: " + p.sku : null, p.description].filter(Boolean).join(" · ") || "Без описания"}
                  </div>
                </td>
                <td className="whitespace-nowrap text-right tabular-nums">
                  <Money v={p.price} className="font-semibold" />
                </td>
                <td className="whitespace-nowrap text-right tabular-nums">
                  {p.purchasePrice > 0 ? <Money v={p.purchasePrice} /> : <span className="muted">—</span>}
                </td>
                <td>
                  <div className="flex flex-wrap gap-1">
                    <Badge tone={p.active ? "green" : "slate"}>{p.active ? "Активен" : "Скрыт"}</Badge>
                    {p.inStorefront && <Badge tone="blue">Витрина</Badge>}
                  </div>
                </td>
                <td className="text-right">
                  <div className="flex flex-wrap justify-end gap-1.5">
                    {canWrite && (
                      <Modal trigger="Изм." title={"Товар: " + p.name} triggerClass="btn-sec btn-sm">
                        <form action={adminUpdateProduct.bind(null, p.id)} className="space-y-3">
                          <input type="hidden" name="returnTo" value={returnFor("products")} />
                          <div>
                            <label className="lbl">Название</label>
                            <input name="name" className="inp" required defaultValue={p.name} />
                          </div>
                          <div className="grid gap-3 sm:grid-cols-3">
                            <div>
                              <label className="lbl">Цена, ₽</label>
                              <input
                                name="price"
                                type="number"
                                step="0.01"
                                className="inp"
                                required
                                defaultValue={(p.price / 100).toString()}
                              />
                            </div>
                            <div>
                              <label className="lbl">Закупка, ₽</label>
                              <input
                                name="purchasePrice"
                                type="number"
                                step="0.01"
                                className="inp"
                                defaultValue={(p.purchasePrice / 100).toString()}
                              />
                            </div>
                            <div>
                              <label className="lbl">SKU</label>
                              <input name="sku" className="inp" defaultValue={p.sku ?? ""} />
                            </div>
                          </div>
                          <div>
                            <label className="lbl">Описание</label>
                            <textarea name="description" rows={2} className="inp" defaultValue={p.description ?? ""} />
                          </div>
                          <div className="flex flex-wrap gap-4 text-sm">
                            <label className="flex items-center gap-2">
                              <input type="checkbox" name="inStorefront" defaultChecked={p.inStorefront} />
                              На витрине
                            </label>
                            <label className="flex items-center gap-2">
                              <input type="checkbox" name="active" defaultChecked={p.active} />
                              Активен
                            </label>
                          </div>
                          <SubmitButton className="btn w-full">Сохранить товар</SubmitButton>
                        </form>
                      </Modal>
                    )}
                    {canDelete && (
                      <Modal trigger="Удалить" title="Удалить товар" triggerClass="btn-danger btn-sm">
                        <form
                          action={adminDeleteProduct.bind(null, p.id, returnFor("products"))}
                          className="space-y-3"
                        >
                          <p className="text-sm">
                            Удалить товар <b>{p.name}</b> ({p.org.name})?
                          </p>
                          <SubmitButton className="btn-danger w-full">Подтвердить удаление</SubmitButton>
                        </form>
                      </Modal>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Card>
  );

  const remindersTab = (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-3">
        <Stat label="Всего напоминаний" value={filteredReminders.length} hint="Последние 150 записей" accent="mint" />
        <Stat label="Отправлено" value={remindersSentCount} tone="good" />
        <Stat label="Ошибок доставки" value={remindersFailedCount} tone={remindersFailedCount > 0 ? "bad" : "good"} />
      </div>
      <Card title={"Журнал напоминаний о платежах (" + filteredReminders.length + ")"}>
        {filteredReminders.length === 0 ? (
          <Empty>Напоминаний по выбранным параметрам ещё не отправлялось.</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>Дата</th>
                <th>Компания</th>
                <th>Канал и тип</th>
                <th>Статус</th>
                <th>Сообщение</th>
              </tr>
            </thead>
            <tbody>
              {filteredReminders.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap tabular-nums">{formatDate(r.sentAt)}</td>
                  <td>
                    <Link
                      href={"/admin/companies/" + r.org.id}
                      className="font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                    >
                      {r.org.name}
                    </Link>
                  </td>
                  <td>
                    <div className="font-medium">
                      {PAYMENT_REMINDER_CHANNEL_LABEL[r.channel as ReminderChannelCode] ?? r.channel}
                    </div>
                    <div className="muted text-xs">
                      {PAYMENT_REMINDER_KIND_LABEL[r.kind as ReminderKindCode] ?? r.kind}
                    </div>
                  </td>
                  <td>
                    <Badge tone={r.status === "SENT" ? "green" : "red"}>
                      {r.status === "SENT" ? "Отправлено" : "Ошибка"}
                    </Badge>
                    {r.errorText && <div className="mt-0.5 text-xs text-rose-600">{r.errorText}</div>}
                  </td>
                  <td className="max-w-md text-xs text-[#2c473a] dark:text-emerald-100/80">{r.messageText}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );

  return (
    <div className="space-y-5">
      <Flash ok={sp.ok} err={sp.err} />

      <PageHeader
        title="Кассы и активы"
        subtitle={
          selectedOrgName
            ? "Кассы, инвесторы, поставщики, витрина и напоминания компании «" + selectedOrgName + "»"
            : "Сквозное управление кассами, инвесторами, поставщиками, витринами и напоминаниями всех компаний"
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Остаток в кассах"
          value={formatRub(totalCashBalance)}
          hint={filteredCashboxes.length + " касс"}
          accent="mint"
        />
        <Stat
          label="Инвесторы и поставщики"
          value={filteredInvestors.length + " / " + filteredSuppliers.length}
          hint="Инвесторов / поставщиков"
          accent="sky"
        />
        <Stat
          label="Товаров на витринах"
          value={activeProductsCount}
          hint={"Всего в каталоге: " + filteredProducts.length}
          accent="lavender"
        />
        <Stat
          label="Напоминаний отправлено"
          value={remindersSentCount}
          hint={"Ошибок: " + remindersFailedCount}
          tone={remindersFailedCount > 0 ? "warn" : "good"}
        />
      </div>

      <Card>
        <form method="get" className="flex flex-wrap items-center gap-2">
          <select name="orgId" defaultValue={orgId} className="inp w-full sm:w-56">
            <option value="">Все компании</option>
            {orgs.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
          <input
            name="q"
            defaultValue={q}
            placeholder="Поиск по названию, компании, телефону, SKU..."
            className="inp min-w-[200px] flex-1"
          />
          <button type="submit" className="btn btn-sm">
            Применить
          </button>
          {(orgId || q) && (
            <Link href="/admin/finance" className="btn-sec btn-sm">
              Сбросить
            </Link>
          )}
        </form>
      </Card>

      <SectionTabs
        ariaLabel="Разделы касс и активов"
        initialTab={sp.tab}
        defaultTab="cashboxes"
        tabs={[
          { id: "cashboxes", label: "Кассы", badge: filteredCashboxes.length, content: cashboxesTab },
          { id: "investors", label: "Инвесторы", badge: filteredInvestors.length, content: investorsTab },
          { id: "suppliers", label: "Поставщики", badge: filteredSuppliers.length, content: suppliersTab },
          { id: "products", label: "Товары и витрины", badge: filteredProducts.length, content: productsTab },
          { id: "reminders", label: "Напоминания", badge: filteredReminders.length, content: remindersTab },
        ]}
      />
    </div>
  );
}
