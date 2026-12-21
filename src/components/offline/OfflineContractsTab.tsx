"use client";

import { useEffect, useMemo, useState } from "react";
import { createOfflineClientCreateOp, createOfflineContractCreateOp } from "@/lib/offlineSyncPure";
import { formatRub, parseRub } from "@/lib/money";
import { Card } from "@/components/ui";
import { ClientForm } from "@/components/ClientForm";
import { ContractForm, type ContractFormProps } from "@/components/ContractForm";
import {
  buildContractClientsFromSnapshot,
  buildContractTariffsFromSnapshot,
  buildManagerOptionsFromSnapshot,
  offlineClientInputFromForm,
  offlineContractInputFromForm,
} from "@/lib/offlineViewAdapters";
import { AppLink } from "@/components/AppNavigationContext";
import { Badge, Money, PageHeader } from "@/components/ui";
import { Avatar, ListCard, ListEmpty } from "@/components/lists/ListKit";
import { ContractsList } from "@/components/lists/ContractsList";
import { ContractDetailView, ContractTabButton } from "@/components/details/ContractDetailView";
import { buildContractRowsFromSnapshot } from "@/lib/offlineViewAdapters";
import {
  CONTACT_TYPE_LABELS,
  daysDeltaLabel,
  formatIsoDateRu,
  formatPhoneRu,
  lastEditedLabelFor,
  todayLocalIso,
  type OfflineContractPrefill,
  type OfflineViewCtx,
} from "./offlineHelpers";

export function OfflineContractsTab({
  ctx,
  prefill,
  onPrefillConsumed,
  initialContractId,
  onClearInitial,
}: {
  ctx: OfflineViewCtx;
  prefill: OfflineContractPrefill | null;
  onPrefillConsumed: () => void;
  initialContractId?: string | null;
  onClearInitial?: () => void;
}) {
  const {
    snapshot,
    enqueueOp,
    startPaymentFor,
    printContract,
    openClientDetail,
  } = ctx;
  const canManage = snapshot.permissions?.canManageContracts ?? true;
  const canFinance = snapshot.permissions?.canSeeFinance ?? false;
  const prefix = snapshot.org?.contractPrefix ?? "№";
  const roundTo = snapshot.org?.roundTo ?? 100;
  const today = todayLocalIso();

  const [showForm, setShowForm] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(initialContractId ?? null);

  const [formClientId, setFormClientId] = useState<string | undefined>(undefined);
  const [formPrefill, setFormPrefill] = useState<ContractFormProps["prefill"]>(undefined);
  const [formKey, setFormKey] = useState(0);
  const [creatingClient, setCreatingClient] = useState(false);
  const [clientFormKey, setClientFormKey] = useState(0);

  useEffect(() => {
    setSelectedId(initialContractId ?? null);
  }, [initialContractId]);

  useEffect(() => {
    if (!prefill) return;
    setSelectedId(null);
    setShowForm(true);
    setCreatingClient(false);
    setFormClientId(prefill.clientId || undefined);
    const rub = (v?: string) => {
      if (!v) return undefined;
      try { return parseRub(v); } catch { return undefined; }
    };
    const months = prefill.months ? parseInt(prefill.months, 10) : undefined;
    const markupBp = prefill.markup ? Math.round((parseFloat(prefill.markup.replace(",", ".")) || 0) * 100) : undefined;
    setFormPrefill({
      price: rub(prefill.price),
      downPayment: rub(prefill.down),
      termMonths: months && months > 0 ? months : undefined,
      markupBp: markupBp || undefined,
    });
    setFormKey((k) => k + 1);
    onPrefillConsumed();
    onClearInitial?.();
  }, [prefill, onPrefillConsumed, onClearInitial]);

  async function handleOfflineContractCreate(fd: FormData) {
    try {
      const input = offlineContractInputFromForm(fd, snapshot);
      const client = snapshot.clients.find((c) => c.id === input.clientId);
      const box = input.cashboxId ? snapshot.cashboxes.find((b) => b.id === input.cashboxId) : undefined;
      const op = createOfflineContractCreateOp({ ...input, clientName: client?.fullName, cashboxName: box?.name });
      const ok = await enqueueOp(op, "Договор «" + input.productName.trim() + "» оформлен");
      if (!ok) return { ok: false as const, error: "Не удалось сохранить договор" };
      return { ok: true as const, contractId: op.payload.localId };
    } catch (err) {
      return { ok: false as const, error: err instanceof Error ? err.message : "Ошибка оформления договора" };
    }
  }

  async function handleOfflineClientCreate(fd: FormData) {
    const input = offlineClientInputFromForm(fd);
    const op = createOfflineClientCreateOp(input);
    const ok = await enqueueOp(op, "Клиент " + input.fullName.trim() + " добавлен");
    if (ok) {
      setFormClientId(op.payload.localId);
      setCreatingClient(false);
      if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
    }
    return ok;
  }

  const contractClients = useMemo(() => buildContractClientsFromSnapshot(snapshot), [snapshot]);
  const contractTariffs = useMemo(() => buildContractTariffsFromSnapshot(snapshot), [snapshot]);
  const managers = useMemo(() => buildManagerOptionsFromSnapshot(snapshot), [snapshot]);

  const detail = useMemo(
    () => snapshot.contracts.find((c) => c.id === selectedId) ?? null,
    [snapshot.contracts, selectedId],
  );

  // ==================== CONTRACT DETAIL VIEW (/contracts/[id]) ====================

  const contractRows = useMemo(
    () => buildContractRowsFromSnapshot(snapshot),
    [snapshot],
  );

  // ==================== CONTRACT DETAIL VIEW (/contracts/[id]) ====================
  if (detail) {
    const num = prefix + detail.number;
    const schedule = detail.schedule ?? [];
    const detailPayments = (snapshot.recentPayments ?? []).filter((p) => p.contractId === detail.id);
    const detailContacts = (snapshot.contacts ?? []).filter((cnt) => cnt.contractId === detail.id);
    const paidPct =
      detail.totalAmount > 0 ? Math.min(100, Math.round((detail.paidAmount * 100) / detail.totalAmount)) : 0;
    const lastEdited = lastEditedLabelFor(snapshot, "Contract", detail.id);
    const phoneDigits = detail.clientPhone.replace(/\D/g, "");
    const statusLabel =
      detail.status === "CLOSED"
        ? "Закрыт"
        : detail.status === "CANCELLED"
          ? "Отменён"
          : detail.isOverdue
            ? "Просрочка"
            : "Активен";
    const statusTone: "green" | "red" | "blue" | "slate" =
      detail.status === "CLOSED"
        ? "blue"
        : detail.status === "CANCELLED"
          ? "slate"
          : detail.isOverdue
            ? "red"
            : "green";
    const paidInstallments = schedule.filter((s) => s.paidAmount >= s.amount).length;
    const overdueInstallments = schedule.filter((s) => s.paidAmount < s.amount && s.dueDate < today).length;
    const nextItem = schedule.find((s) => s.paidAmount < s.amount) ?? null;
    const nextDelta = nextItem ? daysDeltaLabel(nextItem.dueDate, today) : null;
    const canPay = snapshot.canTakePayments && detail.status === "ACTIVE";

    const paymentFormNode = canPay ? (
      <div className="space-y-3">
        <p className="muted text-sm">
          Остаток долга: <strong className="text-[#0d2118] dark:text-white">{formatRub(detail.remainingAmount)}</strong>
        </p>
        <button
          type="button"
          onClick={() =>
            startPaymentFor(
              detail.id,
              detail.overdueAmount > 0 ? detail.overdueAmount : detail.nextDueAmount || detail.remainingAmount,
            )
          }
          className="btn w-full rounded-full py-3"
        >
          Перейти к приёму оплаты
        </button>
      </div>
    ) : undefined;

    const detailsNode = (
      <div className="card space-y-2.5 text-sm">
        <div className="flex justify-between gap-2">
          <span className="muted">Товар</span>
          <span className="font-semibold text-right">{detail.productName}</span>
        </div>
        {detail.productDetails && (
          <div className="flex justify-between gap-2">
            <span className="muted">Описание</span>
            <span className="text-right">{detail.productDetails}</span>
          </div>
        )}
        <div className="flex justify-between gap-2">
          <span className="muted">Итого по договору</span>
          <span className="font-semibold">{formatRub(detail.totalAmount)}</span>
        </div>
        <div className="flex justify-between gap-2">
          <span className="muted">Оплачено</span>
          <span className="font-semibold text-[#148f47] dark:text-emerald-400">{formatRub(detail.paidAmount)}</span>
        </div>
        {detail.startDate && (
          <div className="flex justify-between gap-2">
            <span className="muted">Дата договора</span>
            <span>{formatIsoDateRu(detail.startDate)}</span>
          </div>
        )}
        {detail.managerName && (
          <div className="flex justify-between gap-2">
            <span className="muted">Менеджер</span>
            <span>{detail.managerName}</span>
          </div>
        )}
        {detail.investorName && (
          <div className="flex justify-between gap-2">
            <span className="muted">Инвестор</span>
            <span>{detail.investorName}</span>
          </div>
        )}
        {detail.supplierName && (
          <div className="flex justify-between gap-2">
            <span className="muted">Поставщик</span>
            <span>{detail.supplierName}</span>
          </div>
        )}
        {detail.note && (
          <div className="border-t border-[#0f2d1e]/[0.06] pt-2 dark:border-emerald-400/10">
            <span className="muted block text-xs">Примечание</span>
            <p className="mt-0.5">{detail.note}</p>
          </div>
        )}
      </div>
    );

    return (
      <ContractDetailView
        key={detail.id}
        syncUrl={false}
        onPrint={() => printContract(detail)}
        contractId={detail.id}
        contractNumber={num}
        statusLabel={statusLabel}
        statusTone={statusTone}
        clientId={detail.clientId}
        clientName={detail.clientName}
        clientPhoneFormatted={formatPhoneRu(detail.clientPhone)}
        clientPhoneRaw={phoneDigits}
        waUrl={"https://wa.me/" + phoneDigits}
        productName={detail.productName}
        canPay={canPay}
        canPayoff={false}
        canCancel={false}
        paymentsCount={detailPayments.length}
        counts={{
          schedule: schedule.length,
          payments: detailPayments.length,
          work: detailContacts.length,
        }}
        paymentForm={paymentFormNode}
        overview={
          <div className="space-y-3.5">
            <section className="card overflow-hidden !p-0">
              <div className="p-4 sm:p-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="muted text-xs font-medium">Остаток долга</span>
                  <span className="rounded-full bg-[#e6f3ec] px-2.5 py-0.5 text-xs font-semibold text-[#148f47] dark:bg-emerald-950/80 dark:text-emerald-300">
                    {paidPct}% оплачено
                  </span>
                </div>
                <Money v={detail.remainingAmount} className="mt-1 block text-3xl font-bold tracking-tight" />
                <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#19b965] to-[#16a34a] transition-all"
                    style={{ width: paidPct + "%" }}
                  />
                </div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="muted">
                    оплачено <Money v={detail.paidAmount} className="font-semibold text-slate-700 dark:text-slate-200" /> из{" "}
                    <Money v={detail.totalAmount} />
                  </span>
                  {detail.overdueAmount > 0 && (
                    <Badge tone="red">
                      просрочено <Money v={detail.overdueAmount} /> · {detail.daysOverdue} дн.
                    </Badge>
                  )}
                </div>
                {lastEdited && (
                  <p className="mt-2 text-[11px] text-[#567164] dark:text-emerald-200/55">{lastEdited}</p>
                )}
              </div>
              <div className="grid grid-cols-2 divide-x divide-[#0f2d1e]/[0.07] border-t border-[#0f2d1e]/[0.07] dark:divide-emerald-400/15 dark:border-emerald-400/15">
                <div className="p-4">
                  <div className="muted text-xs">Следующий платёж</div>
                  {detail.nextDueDate && detail.nextDueAmount > 0 ? (
                    <>
                      <Money v={detail.nextDueAmount} className="mt-1 block text-lg font-bold tracking-tight sm:text-xl" />
                      <p
                        className={
                          "mt-0.5 truncate text-xs " +
                          (nextDelta?.overdue ? "font-medium text-rose-600 dark:text-rose-400" : "muted")
                        }
                      >
                        {formatIsoDateRu(detail.nextDueDate)} · {nextDelta?.text}
                      </p>
                    </>
                  ) : (
                    <>
                      <div className="mt-1 text-lg font-bold sm:text-xl">—</div>
                      <p className="muted mt-0.5 text-xs">график закрыт</p>
                    </>
                  )}
                </div>
                <div className="p-4">
                  <div className="muted text-xs">Взносы</div>
                  <div className="mt-1 text-lg font-bold tracking-tight sm:text-xl">
                    {paidInstallments} из {schedule.length}
                  </div>
                  <p
                    className={
                      "mt-0.5 truncate text-xs " +
                      (overdueInstallments > 0 ? "font-medium text-rose-600 dark:text-rose-400" : "muted")
                    }
                  >
                    {overdueInstallments > 0 ? "просрочено " + overdueInstallments : "без штрафов"}
                  </p>
                </div>
              </div>
            </section>

            {/* 1-tap Pay CTA */}
            {snapshot.canTakePayments && detail.status === "ACTIVE" && (
              <section className="card space-y-3">
                <div>
                  <div className="text-sm font-semibold text-[#0d2118] dark:text-white">
                    {detail.overdueAmount > 0 ? "Есть просрочка к оплате" : "Быстрый приём оплаты"}
                  </div>
                  <p className="muted text-xs">
                    Рекомендуемая сумма:{" "}
                    <span className="font-semibold text-[#0d2118] dark:text-white">
                      {formatRub(detail.overdueAmount > 0 ? detail.overdueAmount : detail.nextDueAmount || detail.remainingAmount)}
                    </span>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      startPaymentFor(
                        detail.id,
                        detail.overdueAmount > 0 ? detail.overdueAmount : detail.nextDueAmount || detail.remainingAmount,
                      )
                    }
                    className="btn flex-1 rounded-full py-2.5"
                  >
                    Принять оплату
                  </button>
                  <ContractTabButton
                    to="schedule"
                    className="btn-sec rounded-full px-4 py-2.5"
                  >
                    График
                  </ContractTabButton>
                </div>
              </section>
            )}

            {/* Participants & product card */}
            <section className="card overflow-hidden !p-0">
              <div className="px-4 py-3">
                <h2 className="text-sm font-semibold text-[#0d2118] dark:text-white">Участники и товар</h2>
              </div>
              <button
                type="button"
                onClick={() => openClientDetail(detail.clientId)}
                className="flex w-full items-center gap-3 border-t border-[#0f2d1e]/[0.06] px-4 py-3 text-left transition hover:bg-[#f4fbf7] dark:border-emerald-400/10 dark:hover:bg-emerald-950/30"
              >
                <Avatar name={detail.clientName} />
                <div className="min-w-0 flex-1">
                  <div className="muted text-[11px]">Клиент</div>
                  <div className="truncate text-sm font-semibold text-[#0d2118] dark:text-white">
                    {detail.clientName}
                  </div>
                  <div className="muted text-xs">{formatPhoneRu(detail.clientPhone)}</div>
                </div>
                <svg viewBox="0 0 24 24" className="size-4 text-slate-400" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="m9 18 6-6-6-6" />
                </svg>
              </button>
              <div className="border-t border-[#0f2d1e]/[0.06] px-4 py-3 dark:border-emerald-400/10">
                <div className="muted text-[11px]">Товар</div>
                <div className="text-sm font-semibold text-[#0d2118] dark:text-white">{detail.productName}</div>
                <div className="muted mt-0.5 text-xs">
                  от {formatIsoDateRu(detail.startDate)} · {detail.months ?? schedule.length} мес. · итого{" "}
                  {formatRub(detail.totalAmount)}
                </div>
                {detail.productDetails && (
                  <div className="muted mt-1 text-xs">{detail.productDetails}</div>
                )}
              </div>
            </section>
          </div>
        }
        schedule={
          <ListCard>
            {schedule.length === 0 ? (
              <ListEmpty>График платежей отсутствует</ListEmpty>
            ) : (
              <div className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
                {schedule.map((row, idx) => {
                  const done = row.paidAmount >= row.amount;
                  const late = !done && row.dueDate < today;
                  return (
                    <div key={idx} className="flex items-center justify-between gap-3 px-4 py-3">
                      <div>
                        <div className="text-sm font-semibold text-[#0d2118] dark:text-white">
                          #{idx + 1} · {formatIsoDateRu(row.dueDate)}
                        </div>
                        <div className="muted text-xs">
                          оплачено {formatRub(row.paidAmount)} из {formatRub(row.amount)}
                        </div>
                      </div>
                      <div className="text-right">
                        <Money v={row.amount} className="text-sm font-bold" />
                        <div className="mt-0.5">
                          {done ? (
                            <Badge tone="green">Оплачен</Badge>
                          ) : late ? (
                            <Badge tone="red">Просрочка</Badge>
                          ) : (
                            <Badge tone="slate">Ожидается</Badge>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </ListCard>
        }
        payments={
          <ListCard>
            {detailPayments.length === 0 ? (
              <ListEmpty>Платежей по этому договору пока нет</ListEmpty>
            ) : (
              <div className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
                {detailPayments.map((p) => (
                  <AppLink
                    key={p.id}
                    href={"/payments/" + p.id + "/receipt"}
                    className="flex items-center justify-between gap-3 px-4 py-3 transition hover:bg-[#f4fbf7] dark:hover:bg-emerald-950/30"
                  >
                    <div>
                      <div className="text-sm font-semibold text-[#0d2118] dark:text-white">
                        {formatIsoDateRu(p.date)}
                      </div>
                      <div className="muted text-xs">{p.cashboxName ?? "Касса"}</div>
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-bold text-[#148f47] dark:text-emerald-400">
                        +{formatRub(p.amount)}
                      </div>
                      <div className="muted text-[11px]">
                        {p.kind === "DOWN_PAYMENT" ? "первый взнос" : p.kind === "EARLY_PAYOFF" ? "досрочное" : "платёж"} · чек ›
                      </div>
                    </div>
                  </AppLink>
                ))}
              </div>
            )}
          </ListCard>
        }
        work={
          <ListCard>
            {detailContacts.length === 0 ? (
              <ListEmpty>Контактов по договору пока нет</ListEmpty>
            ) : (
              <div className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
                {detailContacts.map((cnt) => (
                  <div key={cnt.id} className="px-4 py-3 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#0d2118] dark:text-white">
                        {CONTACT_TYPE_LABELS[cnt.type] ?? cnt.type}
                      </span>
                      <span className="muted text-xs">{formatIsoDateRu(cnt.createdAt)}</span>
                    </div>
                    {cnt.text && <p className="mt-1 text-xs text-slate-600 dark:text-emerald-100/75">{cnt.text}</p>}
                    {cnt.promiseDate && (
                      <p className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-300">
                        Обещал {formatIsoDateRu(cnt.promiseDate)}
                        {cnt.promiseAmount ? ` · ${formatRub(cnt.promiseAmount)}` : ""}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </ListCard>
        }
        details={detailsNode}
      />
    );
  }
  // ==================== CONTRACTS LIST VIEW (/contracts) ====================
  if (showForm && canManage) {
    const selectedClient = formClientId ? snapshot.clients.find((c) => c.id === formClientId) ?? null : null;
    return (
      <div>
        <div className={creatingClient ? "" : "hidden"}>
          <div className="max-w-3xl">
            <PageHeader
              title="Новый клиент"
              subtitle="После сохранения проверим клиента по общему чёрному списку."
              actions={
                <button type="button" onClick={() => setCreatingClient(false)} className="btn-sec">
                  ← К договору
                </button>
              }
            />
            <Card>
              <ClientForm
                key={clientFormKey}
                offlineMode
                submit="Сохранить и оформить договор"
                managers={managers}
                onCancel={() => setCreatingClient(false)}
                onOfflineSubmit={handleOfflineClientCreate}
              />
            </Card>
          </div>
        </div>
        <div className={creatingClient ? "hidden" : ""}>
          <PageHeader
            title="Новый договор"
            subtitle={selectedClient ? "Клиент: " + selectedClient.fullName : "Выберите клиента или создайте нового"}
            actions={
              <div className="flex flex-wrap gap-2">
                {!selectedClient && (
                  <button
                    type="button"
                    onClick={() => {
                      setClientFormKey((k) => k + 1);
                      setCreatingClient(true);
                      if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                    className="btn-sec"
                  >
                    + Новый клиент
                  </button>
                )}
                <button type="button" onClick={() => { setShowForm(false); setCreatingClient(false); }} className="btn-sec">
                  К списку
                </button>
              </div>
            }
          />
          <ContractForm
            key={formKey}
            offlineMode
            onOfflineSubmit={handleOfflineContractCreate}
            onOfflineDone={(id) => {
              setShowForm(false);
              setCreatingClient(false);
              setSelectedId(id);
            }}
            onCancel={() => {
              setShowForm(false);
              setCreatingClient(false);
            }}
            clients={contractClients}
            clientId={formClientId}
            tariffs={contractTariffs}
            cashboxes={snapshot.cashboxes.map((b) => ({ id: b.id, name: b.name }))}
            investors={canFinance ? (snapshot.investors ?? []).map((i) => ({ id: i.id, name: i.name })) : []}
            suppliers={canFinance ? (snapshot.suppliers ?? []).map((s) => ({ id: s.id, name: s.name })) : []}
            investorMode={snapshot.org?.investorMode}
            managers={managers}
            products={(snapshot.products ?? [])
              .filter((x) => x.active)
              .map((x) => ({ id: x.id, name: x.name, price: x.price, purchasePrice: x.purchasePrice ?? 0 }))}
            finance={canFinance}
            roundTo={roundTo}
            today={today}
            blacklistWarning={false}
            prefill={formPrefill}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Договоры"
        subtitle={snapshot.contracts.length + " в списке"}
        actions={
          canManage ? (
            <button
              type="button"
              onClick={() => {
                setFormClientId(undefined);
                setFormPrefill(undefined);
                setFormKey((k) => k + 1);
                setCreatingClient(false);
                setShowForm(true);
              }}
              className="btn rounded-full px-4"
            >
              + Договор
            </button>
          ) : undefined
        }
      />

      <ContractsList
        rows={contractRows}
        canPay={snapshot.canTakePayments}
        boardHref="/contracts"
      />
    </div>
  );
}
