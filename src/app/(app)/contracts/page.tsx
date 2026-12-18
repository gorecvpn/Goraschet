import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { contractScope, canManageContracts } from "@/lib/access";
import { PageHeader, Card, Empty, Table, Money, Badge, Progress } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { todayDate, formatDate } from "@/lib/dates";
import { contractState } from "@/lib/stats";
import { CONTRACT_STATUS_LABEL } from "@/lib/contracts";
import type { Prisma } from "@prisma/client";
import { SubmitButton } from "@/components/SubmitButton";
import { moveStageAction, stageAction } from "./actions";

export const metadata = { title: "Договоры" };

export default async function ContractsPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; view?: string; ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser();
  const status = sp.status ?? "ACTIVE";
  const q = (sp.q ?? "").trim();
  const baseWhere: Prisma.ContractWhereInput = {
    ...contractScope(u),
    ...(q ? { OR: [{ productName: { contains: q, mode: "insensitive" } }, { client: { fullName: { contains: q, mode: "insensitive" } } }, ...(/^\d+$/.test(q) ? [{ number: parseInt(q, 10) }] : [])] } : {}),
  };
  const board = sp.view === "board";
  const [allMatching, stages] = await Promise.all([
    prisma.contract.findMany({ where: baseWhere, include: { client: true, schedule: true, payments: true, manager: true, stage: true }, orderBy: { number: "desc" }, take: 500 }),
    prisma.contractStage.findMany({ where: { orgId: u.orgId }, orderBy: { position: "asc" } }),
  ]);
  const viewQ = board ? "&view=board" : "";
  const canMove = canManageContracts(u);
  const today = todayDate();
  const allRows = allMatching.map((c) => ({ c, s: contractState(c, today) }));

  const counts = {
    ACTIVE: allRows.filter((r) => r.c.status === "ACTIVE").length,
    OVERDUE: allRows.filter((r) => r.c.status === "ACTIVE" && r.s.overdueAmount > 0).length,
    CLOSED: allRows.filter((r) => r.c.status === "CLOSED").length,
    CANCELLED: allRows.filter((r) => r.c.status === "CANCELLED").length,
    ALL: allRows.length,
  };

  const rows =
    status === "ALL"
      ? allRows
      : status === "OVERDUE"
        ? allRows.filter((r) => r.c.status === "ACTIVE" && r.s.overdueAmount > 0)
        : allRows.filter((r) => r.c.status === status);

  const sumTotal = rows.reduce((a, r) => a + (r.c.total - r.c.payoffDiscount), 0);
  const sumCollected = rows.reduce((a, r) => a + r.s.collected, 0);
  const sumRemaining = rows.reduce((a, r) => a + r.s.remaining, 0);

  const tabs = [
    ["ACTIVE", "Действующие", counts.ACTIVE],
    ["OVERDUE", "С просрочкой", counts.OVERDUE],
    ["CLOSED", "Закрытые", counts.CLOSED],
    ["CANCELLED", "Отменённые", counts.CANCELLED],
    ["ALL", "Все", counts.ALL],
  ] as const;

  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader title="Договоры" subtitle={rows.length + " в списке"} actions={canManageContracts(u) && <Link href="/contracts/new" className="btn">+ Договор</Link>} />
      <div className="no-print mb-3 flex flex-wrap items-center gap-1.5">
        {tabs.map(([k, l, n]) => (
          <Link
            key={k}
            href={"/contracts?status=" + k + viewQ + (q ? "&q=" + encodeURIComponent(q) : "")}
            className={
              "whitespace-nowrap rounded-xl px-3 py-1.5 text-sm font-medium transition " +
              (status === k
                ? "bg-brand-700 text-white shadow-sm"
                : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800")
            }
          >
            {l} <span className="ml-0.5 opacity-75">({n})</span>
          </Link>
        ))}
        <span className="flex-1" />
        <div className="flex gap-1 rounded-xl bg-slate-100 p-1 text-sm dark:bg-slate-800">
          <Link href={"/contracts?status=" + status + (q ? "&q=" + encodeURIComponent(q) : "")} className={"rounded-lg px-2.5 py-1 " + (!board ? "bg-white shadow-sm dark:bg-slate-700" : "text-slate-500")}>Список</Link>
          <Link href={"/contracts?status=" + status + "&view=board" + (q ? "&q=" + encodeURIComponent(q) : "")} className={"rounded-lg px-2.5 py-1 " + (board ? "bg-white shadow-sm dark:bg-slate-700" : "text-slate-500")}>Доска</Link>
        </div>
      </div>
      {board ? (
        <div>
          {stages.length === 0 ? (
            <Card>
              <p className="mb-3 text-sm">Доска показывает, на каком этапе каждая сделка: от новой до выданного товара. Стадии свои — назовите их как удобно.</p>
              {u.role === "OWNER" ? <form action={stageAction}><input type="hidden" name="op" value="seed" /><SubmitButton>Создать стадии: новая сделка → проверка → ждём товар → выдан</SubmitButton></form> : <p className="muted text-sm">Стадии настраивает владелец.</p>}
            </Card>
          ) : (
            <div className="flex gap-3 overflow-x-auto pb-2">
              {[{ id: "", name: "Без стадии", color: "#94a3b8" }, ...stages].map((st, si) => {
                const items = rows.filter((r) => (r.c.stageId ?? "") === st.id);
                const sum = items.reduce((a, r) => a + r.s.remaining, 0);
                return (
                  <div key={st.id || "none"} className="w-72 shrink-0 rounded-2xl bg-slate-100/70 p-2 dark:bg-slate-800/50">
                    <div className="mb-2 flex items-center gap-2 px-1">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ background: st.color }} />
                      <span className="font-medium">{st.name}</span>
                      <span className="muted text-xs">{items.length} · <Money v={sum} /></span>
                      {u.role === "OWNER" && st.id && (
                        <span className="ml-auto flex gap-0.5">
                          {si > 1 && <form action={stageAction}><input type="hidden" name="op" value="left" /><input type="hidden" name="stageId" value={st.id} /><button className="muted px-1 text-xs" title="Левее">◀</button></form>}
                          {si < stages.length && <form action={stageAction}><input type="hidden" name="op" value="right" /><input type="hidden" name="stageId" value={st.id} /><button className="muted px-1 text-xs" title="Правее">▶</button></form>}
                          <form action={stageAction}><input type="hidden" name="op" value="delete" /><input type="hidden" name="stageId" value={st.id} /><SubmitButton className="muted px-1 text-xs" confirm={"Удалить стадию «" + st.name + "»? Договоры останутся, без стадии."}>✕</SubmitButton></form>
                        </span>
                      )}
                    </div>
                    <div className="space-y-2">
                      {items.map(({ c, s }) => (
                        <div key={c.id} className="rounded-xl bg-white p-2.5 text-sm shadow-sm dark:bg-slate-900">
                          <div className="flex justify-between gap-2"><Link href={"/contracts/" + c.id} className="link font-medium">{u.org.contractPrefix}{c.number}</Link>{c.status === "ACTIVE" && s.overdueAmount > 0 ? <Badge tone="red">−{s.overdueDays} дн.</Badge> : <Badge tone={c.status === "ACTIVE" ? "green" : "slate"}>{CONTRACT_STATUS_LABEL[c.status]}</Badge>}</div>
                          <div className="truncate">{c.client.fullName}</div>
                          <div className="muted truncate text-xs">{c.productName} · остаток <Money v={s.remaining} />{c.manager ? " · " + c.manager.name : ""}</div>
                          {canMove && (
                            <form action={moveStageAction.bind(null, c.id)} className="mt-2 flex gap-1">
                              <input type="hidden" name="back" value={"/contracts?status=" + status + "&view=board"} />
                              <select name="stageId" defaultValue={c.stageId ?? ""} className="input py-1 text-xs"><option value="">Без стадии</option>{stages.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
                              <SubmitButton className="btn-sec btn-sm">→</SubmitButton>
                            </form>
                          )}
                        </div>
                      ))}
                      {items.length === 0 && <div className="muted px-1 py-4 text-center text-xs">пусто</div>}
                    </div>
                  </div>
                );
              })}
              {u.role === "OWNER" && (
                <form action={stageAction} className="w-60 shrink-0 space-y-2 rounded-2xl border border-dashed border-slate-300 p-2 dark:border-slate-700">
                  <input type="hidden" name="op" value="add" />
                  <input name="name" required placeholder="Новая стадия" className="input" />
                  <SubmitButton className="btn-sec btn-sm w-full">+ Стадия</SubmitButton>
                </form>
              )}
            </div>
          )}
        </div>
      ) : (
        <Card>
          <form className="mb-3 flex gap-2">
            <input type="hidden" name="status" value={status} />
            <input name="q" defaultValue={q} placeholder="№, клиент или товар" className="input" />
            <button className="btn-sec">Найти</button>
          </form>
          {rows.length === 0 ? <Empty>Договоров нет</Empty> : (
            <Table>
              <thead>
                <tr>
                  <th>№</th>
                  <th>Клиент</th>
                  <th className="hidden md:table-cell">Товар</th>
                  <th>Оплачено</th>
                  <th>Остаток</th>
                  <th className="hidden sm:table-cell">След. платёж</th>
                  <th>Статус</th>
                  {stages.length > 0 && <th className="hidden lg:table-cell">Стадия</th>}
                  <th className="hidden xl:table-cell">Менеджер</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ c, s }) => (
                  <tr key={c.id}>
                    <td><Link href={"/contracts/" + c.id} className="link font-medium">{u.org.contractPrefix}{c.number}</Link></td>
                    <td><Link href={"/clients/" + c.clientId} className="hover:text-[#148f47]">{c.client.fullName}</Link></td>
                    <td className="muted hidden md:table-cell">{c.productName}</td>
                    <td className="min-w-28"><Money v={s.collected} /><Progress value={s.collected} max={c.total - c.payoffDiscount} /></td>
                    <td><Money v={s.remaining} /></td>
                    <td className="hidden whitespace-nowrap sm:table-cell">{s.nextDue ? <>{formatDate(s.nextDue.dueDate)} · <Money v={s.nextDue.amount} /></> : "—"}</td>
                    <td>{c.status === "ACTIVE" && s.overdueAmount > 0 ? <Badge tone="red">−{s.overdueDays} дн.</Badge> : <Badge tone={c.status === "ACTIVE" ? "green" : c.status === "CLOSED" ? "blue" : "slate"}>{CONTRACT_STATUS_LABEL[c.status]}</Badge>}</td>
                    {stages.length > 0 && <td className="hidden lg:table-cell">{c.stage ? <span className="inline-flex items-center gap-1 text-xs"><span className="h-2 w-2 rounded-full" style={{ background: c.stage.color }} />{c.stage.name}</span> : <span className="muted">—</span>}</td>}
                    <td className="muted hidden text-xs xl:table-cell">{c.manager?.name ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-[#0f2d1e]/[0.1] bg-[#f4fbf7] font-semibold dark:border-emerald-400/15 dark:bg-emerald-950/35">
                  <td colSpan={2}>
                    Всего по выборке: {rows.length}
                    <span className="muted ml-2 text-xs font-normal">
                      (сумма договоров: <Money v={sumTotal} />)
                    </span>
                  </td>
                  <td className="hidden md:table-cell"></td>
                  <td><Money v={sumCollected} className="text-[#148f47] dark:text-emerald-300" /></td>
                  <td><Money v={sumRemaining} /></td>
                  <td className="hidden sm:table-cell"></td>
                  <td></td>
                  {stages.length > 0 && <td className="hidden lg:table-cell"></td>}
                  <td className="hidden xl:table-cell"></td>
                </tr>
              </tfoot>
            </Table>
          )}
        </Card>
      )}
    </div>
  );
}
