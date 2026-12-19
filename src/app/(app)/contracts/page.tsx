import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { contractScope, canManageContracts, canTakePayments } from "@/lib/access";
import { PageHeader, Card, Money, Badge } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { todayDate, formatDate } from "@/lib/dates";
import { contractState } from "@/lib/stats";
import { CONTRACT_STATUS_LABEL } from "@/lib/contracts";
import type { Prisma } from "@prisma/client";
import { SubmitButton } from "@/components/SubmitButton";
import { moveStageAction, stageAction } from "./actions";
import { ContractsList } from "@/components/lists/ContractsList";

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
      {board ? (
        <div>
          <div className="no-print mb-3 flex items-center gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {tabs.map(([k, l, n]) => (
                <Link key={k} href={"/contracts?status=" + k + "&view=board" + (q ? "&q=" + encodeURIComponent(q) : "")} className={"h-9 shrink-0 whitespace-nowrap rounded-full px-4 text-sm font-medium leading-9 transition " + (status === k ? "bg-brand-700 text-white shadow-sm" : "bg-white text-slate-600 dark:bg-[#121f1a]/95 dark:text-slate-300")}>
                  {l} <span className="ml-0.5 text-xs opacity-70">{n}</span>
                </Link>
              ))}
            </div>
            <Link href={"/contracts?status=" + status + (q ? "&q=" + encodeURIComponent(q) : "")} className="btn-sec btn-sm shrink-0">← Список</Link>
          </div>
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
        <ContractsList
          rows={allRows.map(({ c, s }) => ({
            id: c.id,
            number: u.org.contractPrefix + c.number,
            clientId: c.clientId,
            clientName: c.client.fullName,
            clientPhone: c.client.phone,
            product: c.productName,
            status: c.status,
            statusLabel: CONTRACT_STATUS_LABEL[c.status],
            total: c.total - c.payoffDiscount,
            collected: s.collected,
            remaining: s.remaining,
            overdueAmount: s.overdueAmount,
            overdueDays: s.overdueDays,
            nextDue: s.nextDue ? formatDate(s.nextDue.dueDate) : null,
            nextAmount: s.nextDue ? s.nextDue.amount : 0,
            createdAt: c.createdAt.toISOString(),
            stage: c.stage?.name ?? null,
            manager: c.manager?.name ?? null,
          }))}
          initialQ={q}
          initialStatus={status}
          canPay={canTakePayments(u)}
          boardHref={"/contracts?status=" + status + "&view=board" + (q ? "&q=" + encodeURIComponent(q) : "")}
        />
      )}
    </div>
  );
}
