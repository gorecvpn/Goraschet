"use client";

import { useMemo, useState, type FormEvent } from "react";
import { SearchBox } from "@/components/lists/ListKit";
import { ThemeToggle } from "@/components/ThemeToggle";
import {
  createOfflineApplicationCreateOp,
  createOfflineBlacklistAddOp,
  createOfflineTelegramBackupOp,
  createOfflineWhatsappReminderOp,
} from "@/lib/offlineSyncPure";
import { formatRub, parsePercentBp, parseRub } from "@/lib/money";
import {
  APP_STATUS_LABELS,
  formatIsoDateRu,
  formatSyncTimestamp,
  queueItemLabel,
  ROLE_LABELS,
  type OfflineViewCtx,
} from "./offlineHelpers";

export function OfflineApplicationsTab({ ctx }: { ctx: OfflineViewCtx }) {
  const { snapshot, enqueueOp, showNotice } = ctx;
  const canManage = snapshot.permissions?.canManageContracts ?? true;
  const apps = snapshot.applications ?? [];
  const [showForm, setShowForm] = useState(false);

  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [productName, setProductName] = useState("");
  const [priceStr, setPriceStr] = useState("");
  const [downStr, setDownStr] = useState("0");
  const [monthsStr, setMonthsStr] = useState("6");
  const [markupStr, setMarkupStr] = useState(String((snapshot.org?.defaultMarkupBp ?? 1500) / 100));
  const [incomeStr, setIncomeStr] = useState("");
  const [address, setAddress] = useState("");
  const [workplace, setWorkplace] = useState("");
  const [note, setNote] = useState("");

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    try {
      const op = createOfflineApplicationCreateOp({
        fullName,
        phone,
        productName,
        price: parseRub(priceStr),
        downPayment: parseRub(downStr),
        termMonths: Number(monthsStr) || 6,
        markupBp: parsePercentBp(markupStr),
        monthlyIncome: incomeStr.trim() ? parseRub(incomeStr) : undefined,
        address,
        workplace,
        note,
      });
      const ok = await enqueueOp(op, `Заявка от «${fullName.trim()}» создана`);
      if (ok) {
        setShowForm(false);
        setFullName("");
        setPhone("");
        setProductName("");
        setPriceStr("");
        setDownStr("0");
        setNote("");
      }
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : "Ошибка создания заявки");
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-emerald-50">Заявки ({apps.length})</h1>
          <p className="text-xs text-slate-500">Заявки с витрины, по API и добавленные вручную</p>
        </div>
        {canManage && (
          <button type="button" onClick={() => setShowForm((v) => !v)} className="btn px-3.5 py-2 text-xs">
            {showForm ? "Скрыть форму" : "+ Новая заявка"}
          </button>
        )}
      </div>

      {showForm && (
        <form onSubmit={onSubmit} className="card grid gap-3 p-4 sm:grid-cols-2">
          <label className="block sm:col-span-2">
            <span className="label">ФИО клиента *</span>
            <input required value={fullName} onChange={(e) => setFullName(e.target.value)} className="input" />
          </label>
          <label className="block">
            <span className="label">Телефон *</span>
            <input required type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className="input" />
          </label>
          <label className="block">
            <span className="label">Товар *</span>
            <input required value={productName} onChange={(e) => setProductName(e.target.value)} className="input" />
          </label>
          <label className="block">
            <span className="label">Цена, ₽ *</span>
            <input required inputMode="decimal" value={priceStr} onChange={(e) => setPriceStr(e.target.value)} className="input" />
          </label>
          <label className="block">
            <span className="label">Первый взнос, ₽</span>
            <input inputMode="decimal" value={downStr} onChange={(e) => setDownStr(e.target.value)} className="input" />
          </label>
          <label className="block">
            <span className="label">Срок, мес.</span>
            <input type="number" min={1} max={120} value={monthsStr} onChange={(e) => setMonthsStr(e.target.value)} className="input" />
          </label>
          <label className="block">
            <span className="label">Наценка, %</span>
            <input inputMode="decimal" value={markupStr} onChange={(e) => setMarkupStr(e.target.value)} className="input" />
          </label>
          <label className="block">
            <span className="label">Доход в месяц, ₽</span>
            <input inputMode="decimal" value={incomeStr} onChange={(e) => setIncomeStr(e.target.value)} className="input" />
          </label>
          <label className="block">
            <span className="label">Место работы</span>
            <input value={workplace} onChange={(e) => setWorkplace(e.target.value)} className="input" />
          </label>
          <label className="block sm:col-span-2">
            <span className="label">Адрес</span>
            <input value={address} onChange={(e) => setAddress(e.target.value)} className="input" />
          </label>
          <label className="block sm:col-span-2">
            <span className="label">Заметка</span>
            <input value={note} onChange={(e) => setNote(e.target.value)} className="input" />
          </label>
          <div className="sm:col-span-2">
            <button type="submit" className="btn px-4 py-2 text-xs">Создать заявку</button>
          </div>
        </form>
      )}

      <div className="card divide-y divide-emerald-100/70 dark:divide-emerald-900/40">
        {apps.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500">Заявок пока нет</p>
        ) : (
          apps.map((a) => (
            <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-medium text-slate-900 dark:text-emerald-50">{a.fullName}</span>
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-200">
                    {APP_STATUS_LABELS[a.status] ?? a.status}
                  </span>
                </div>
                <div className="text-xs text-slate-500">
                  {a.productName} · {a.phone} · {a.termMonths} мес. · {formatIsoDateRu(a.createdAt)}
                </div>
              </div>
              <div className="text-right text-xs">
                <div className="font-bold text-slate-900 dark:text-emerald-50">{formatRub(a.price)}</div>
                <div className="text-emerald-700 dark:text-emerald-300">{formatRub(a.monthly)}/мес</div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function OfflineStaffTab({ ctx }: { ctx: OfflineViewCtx }) {
  const staff = ctx.snapshot.staff ?? [];
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-emerald-50">Сотрудники ({staff.length})</h1>
        <p className="text-xs text-slate-500">Роли, права доступа и оклады команды</p>
      </div>
      <div className="card divide-y divide-emerald-100/70 dark:divide-emerald-900/40">
        {staff.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500">Нет данных о сотрудниках</p>
        ) : (
          staff.map((s) => (
            <div key={s.id} className="flex items-center justify-between gap-2 px-4 py-3">
              <div>
                <div className="font-medium text-slate-900 dark:text-emerald-50">
                  {s.name}{" "}
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-200">
                    {ROLE_LABELS[s.role] ?? s.role}
                  </span>
                </div>
                <div className="text-xs text-slate-500">{s.email}{s.phone ? ` · ${s.phone}` : ""}</div>
              </div>
              <div className="text-right text-xs">
                {s.monthlySalary > 0 && <div className="font-semibold">{formatRub(s.monthlySalary)}/мес</div>}
                <div className={s.active ? "text-emerald-600" : "text-slate-400"}>{s.active ? "Активен" : "Отключён"}</div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function OfflineSalaryTab({ ctx }: { ctx: OfflineViewCtx }) {
  const salaries = ctx.snapshot.salaries ?? [];
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-emerald-50">Зарплата</h1>
        <p className="text-xs text-slate-500">Начисления и выплаты сотрудникам ({salaries.length})</p>
      </div>
      <div className="card divide-y divide-emerald-100/70 dark:divide-emerald-900/40">
        {salaries.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500">Начислений пока нет</p>
        ) : (
          salaries.map((s) => (
            <div key={s.id} className="flex items-center justify-between gap-2 px-4 py-3">
              <div>
                <div className="font-medium text-slate-900 dark:text-emerald-50">{s.userName}</div>
                <div className="text-xs text-slate-500">
                  Период: {s.period.slice(0, 7)} · {s.type === "BONUS" ? "Премия" : "Оклад"}
                  {s.note ? ` · ${s.note}` : ""}
                </div>
              </div>
              <div className="text-right">
                <div className="text-sm font-bold text-slate-900 dark:text-emerald-50">{formatRub(s.amount)}</div>
                <div className={`text-[11px] ${s.paidAt ? "text-emerald-600" : "text-amber-600"}`}>
                  {s.paidAt ? `Выплачено ${formatIsoDateRu(s.paidAt)}` : "К выплате"}
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function OfflineRemindersTab({ ctx }: { ctx: OfflineViewCtx }) {
  const { snapshot, enqueueOp, showNotice } = ctx;
  const reminders = snapshot.reminders ?? [];
  const prefix = snapshot.org?.contractPrefix ?? "Д-";
  const [phone, setPhone] = useState("");
  const [clientName, setClientName] = useState("");
  const [text, setText] = useState("");

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    try {
      const op = createOfflineWhatsappReminderOp({ clientPhone: phone, clientName, text });
      const ok = await enqueueOp(op, "WhatsApp напоминание поставлено в очередь (отправится при появлении сети)");
      if (ok) {
        setPhone("");
        setClientName("");
        setText("");
      }
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : "Ошибка");
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-emerald-50">Напоминания</h1>
        <p className="text-xs text-slate-500">История отправок и отложенная отправка в WhatsApp</p>
      </div>

      <form onSubmit={onSubmit} className="card grid gap-3 p-4 sm:grid-cols-2">
        <h2 className="sm:col-span-2 text-sm font-semibold text-slate-900 dark:text-emerald-50">
          Отправить WhatsApp напоминание (в очередь офлайн)
        </h2>
        <label className="block">
          <span className="label">Телефон *</span>
          <input required type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className="input" placeholder="+7 900 000-00-00" />
        </label>
        <label className="block">
          <span className="label">Имя клиента</span>
          <input value={clientName} onChange={(e) => setClientName(e.target.value)} className="input" />
        </label>
        <label className="block sm:col-span-2">
          <span className="label">Текст сообщения *</span>
          <textarea required rows={2} value={text} onChange={(e) => setText(e.target.value)} className="input" />
        </label>
        <div className="sm:col-span-2">
          <button type="submit" className="btn px-4 py-2 text-xs">Поставить в очередь отправки</button>
        </div>
      </form>

      <div className="card divide-y divide-emerald-100/70 dark:divide-emerald-900/40">
        {reminders.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500">Истории напоминаний пока нет</p>
        ) : (
          reminders.map((r) => (
            <div key={r.id} className="px-4 py-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-900 dark:text-emerald-50">
                  {r.clientName} ({prefix}{r.contractNumber})
                </span>
                <span className="text-slate-400">{formatIsoDateRu(r.forDate)} · {r.status}</span>
              </div>
              <div className="mt-0.5 text-xs text-slate-500 line-clamp-2">{r.text}</div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function OfflineBlacklistTab({ ctx }: { ctx: OfflineViewCtx }) {
  const { snapshot, enqueueOp, showNotice } = ctx;
  const [q, setQ] = useState("");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [reason, setReason] = useState("");
  const [amountDueStr, setAmountDueStr] = useState("");

  const filtered = useMemo(() => {
    const list = snapshot.blacklist ?? [];
    const s = q.trim().toLowerCase();
    if (!s) return list;
    return list.filter(
      (b) =>
        (b.fullName ?? "").toLowerCase().includes(s) ||
        (b.phone ?? "").toLowerCase().includes(s) ||
        b.reason.toLowerCase().includes(s),
    );
  }, [snapshot.blacklist, q]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    try {
      const op = createOfflineBlacklistAddOp({
        fullName,
        phone,
        reason,
        amountDue: amountDueStr.trim() ? parseRub(amountDueStr) : undefined,
      });
      const ok = await enqueueOp(op, "Запись добавлена в чёрный список");
      if (ok) {
        setFullName("");
        setPhone("");
        setReason("");
        setAmountDueStr("");
      }
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : "Ошибка");
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-emerald-50">
          Чёрный список ({(snapshot.blacklist ?? []).length})
        </h1>
        <p className="text-xs text-slate-500">Проверка неблагонадёжных клиентов и добавление записей</p>
      </div>

      <form onSubmit={onSubmit} className="card grid gap-3 p-4 sm:grid-cols-2">
        <label className="block">
          <span className="label">ФИО</span>
          <input value={fullName} onChange={(e) => setFullName(e.target.value)} className="input" />
        </label>
        <label className="block">
          <span className="label">Телефон *</span>
          <input required type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className="input" />
        </label>
        <label className="block">
          <span className="label">Сумма долга, ₽</span>
          <input inputMode="decimal" value={amountDueStr} onChange={(e) => setAmountDueStr(e.target.value)} className="input" />
        </label>
        <label className="block">
          <span className="label">Причина *</span>
          <input required value={reason} onChange={(e) => setReason(e.target.value)} className="input" />
        </label>
        <div className="sm:col-span-2">
          <button type="submit" className="btn px-4 py-2 text-xs">Добавить в ЧС</button>
        </div>
      </form>

      <SearchBox value={q} onChange={setQ} placeholder="Поиск по ФИО, телефону, причине..." />

      <div className="card divide-y divide-emerald-100/70 dark:divide-emerald-900/40">
        {filtered.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500">Записей не найдено</p>
        ) : (
          filtered.map((b) => (
            <div key={b.id} className="flex items-center justify-between gap-2 px-4 py-3">
              <div>
                <div className="font-medium text-slate-900 dark:text-emerald-50">{b.fullName || b.phone}</div>
                <div className="text-xs text-slate-500">{b.phone} · {b.reason}</div>
              </div>
              <div className="text-right text-xs">
                {b.amountDue ? <div className="font-bold text-rose-600">{formatRub(b.amountDue)}</div> : null}
                <div className="text-slate-400">{formatIsoDateRu(b.createdAt)}</div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function OfflineAuditTab({ ctx }: { ctx: OfflineViewCtx }) {
  const { snapshot, queue } = ctx;
  const logs = snapshot.auditLogs ?? [];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-emerald-50">Журнал действий</h1>
        <p className="text-xs text-slate-500">Последние события на сервере и локальная очередь синхронизации</p>
      </div>

      {queue.length > 0 && (
        <div className="card p-4">
          <h2 className="mb-2 text-sm font-semibold text-amber-700 dark:text-amber-300">
            Локальная очередь на отправку ({queue.length})
          </h2>
          <div className="divide-y divide-emerald-100/70 dark:divide-emerald-900/40">
            {queue.map((op) => (
              <div key={op.opId} className="py-2 text-xs">
                <div className="font-medium text-slate-900 dark:text-emerald-50">{queueItemLabel(op)}</div>
                <div className="text-slate-400">
                  {formatSyncTimestamp(op.createdAt)} · {op.status === "error" ? `Ошибка: ${op.error}` : "Ожидает сеть"}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="card divide-y divide-emerald-100/70 dark:divide-emerald-900/40">
        {logs.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500">Журнал пуст</p>
        ) : (
          logs.map((a) => (
            <div key={a.id} className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs">
              <div>
                <span className="font-medium text-slate-900 dark:text-emerald-50">{a.action}</span>
                <span className="ml-1.5 text-slate-500">({a.entity})</span>
                {a.userName && <span className="ml-1.5 text-slate-400">· {a.userName}</span>}
              </div>
              <span className="shrink-0 text-slate-400">{formatSyncTimestamp(a.createdAt)}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function OfflineExportTab({ ctx }: { ctx: OfflineViewCtx }) {
  const { snapshot, downloadCsv, enqueueOp, showNotice } = ctx;
  const isOwner = snapshot.permissions?.isOwner ?? false;

  async function queueTelegramBackup() {
    try {
      const op = createOfflineTelegramBackupOp();
      await enqueueOp(op, "Запрос на бэкап в Telegram поставлен в очередь");
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : "Ошибка");
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-emerald-50">Выгрузка и экспорт</h1>
        <p className="text-xs text-slate-500">Формирование Excel / CSV файлов прямо на устройстве без интернета</p>
      </div>

      <div className="card grid gap-2.5 p-4 sm:grid-cols-2">
        <button type="button" onClick={() => downloadCsv("full")} className="btn py-2.5 text-xs">
          Полная выгрузка базы (Excel CSV)
        </button>
        <button type="button" onClick={() => downloadCsv("clients")} className="btn-sec py-2.5 text-xs">
          Выгрузить клиентов ({snapshot.clients.length})
        </button>
        <button type="button" onClick={() => downloadCsv("contracts")} className="btn-sec py-2.5 text-xs">
          Выгрузить договоры ({snapshot.contracts.length})
        </button>
        <button type="button" onClick={() => downloadCsv("payments")} className="btn-sec py-2.5 text-xs">
          Выгрузить оплаты ({(snapshot.recentPayments ?? []).length})
        </button>
        <button type="button" onClick={() => downloadCsv("debtors")} className="btn-sec py-2.5 text-xs">
          Выгрузить должников
        </button>
        {isOwner && (
          <button type="button" onClick={queueTelegramBackup} className="btn-sec py-2.5 text-xs">
            Отправить бэкап в Telegram (в очередь)
          </button>
        )}
      </div>
    </div>
  );
}

export function OfflineSettingsTab({ ctx }: { ctx: OfflineViewCtx }) {
  const { snapshot, queue, online, syncing, refreshing, triggerSyncNow, triggerRefreshSnapshot, triggerClearCache } = ctx;
  const org = snapshot.org;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-emerald-50">Настройки</h1>
        <p className="text-xs text-slate-500">Параметры организации, тема оформления и синхронизация</p>
      </div>

      <div className="card space-y-3 p-4 text-xs">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-sm text-slate-900 dark:text-emerald-50">Оформление</span>
          <ThemeToggle />
        </div>
        <div className="grid gap-2 border-t border-emerald-100/70 pt-3 sm:grid-cols-2 dark:border-emerald-900/40">
          <div><span className="text-slate-400">Организация:</span> <strong>{org?.name ?? snapshot.orgName}</strong></div>
          <div><span className="text-slate-400">Префикс договоров:</span> {org?.contractPrefix ?? "Д-"}</div>
          <div><span className="text-slate-400">Наценка по умолчанию:</span> {(org?.defaultMarkupBp ?? 1500) / 100}%</div>
          <div><span className="text-slate-400">Округление:</span> {(org?.roundTo ?? 100) / 100} ₽</div>
          {org?.city && <div><span className="text-slate-400">Город:</span> {org.city}</div>}
          {org?.phone && <div><span className="text-slate-400">Телефон:</span> {org.phone}</div>}
          {org?.legalName && <div className="sm:col-span-2"><span className="text-slate-400">Юр. лицо:</span> {org.legalName}</div>}
          {org?.inn && <div><span className="text-slate-400">ИНН:</span> {org.inn}</div>}
          {org?.bankName && <div><span className="text-slate-400">Банк:</span> {org.bankName}</div>}
        </div>
      </div>

      <div className="card space-y-3 p-4 text-xs">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-sm text-slate-900 dark:text-emerald-50">Синхронизация данных</span>
          <span className={`rounded-full px-2.5 py-0.5 font-medium ${online ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-800"}`}>
            {online ? "В сети" : "Автономно"}
          </span>
        </div>
        <div className="text-slate-500">
          Последнее обновление снимка: <strong>{formatSyncTimestamp(snapshot.syncedAt)}</strong> · Операций в очереди: <strong>{queue.length}</strong>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={syncing || !online} onClick={() => void triggerSyncNow()} className="btn px-4 py-2 text-xs disabled:opacity-50">
            {syncing ? "Синхронизация..." : "Синхронизировать очередь"}
          </button>
          <button type="button" disabled={refreshing || !online} onClick={() => void triggerRefreshSnapshot()} className="btn-sec px-4 py-2 text-xs disabled:opacity-50">
            {refreshing ? "Обновление..." : "Обновить данные"}
          </button>
          <button type="button" onClick={() => void triggerClearCache()} className="btn-sec px-4 py-2 text-xs text-rose-600">
            Очистить локальный кэш
          </button>
        </div>
      </div>
    </div>
  );
}

export function OfflineDeveloperTab() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-emerald-50">API и вебхуки</h1>
        <p className="text-xs text-slate-500">Управление ключами API и вебхуками</p>
      </div>
      <div className="card p-4 text-xs text-slate-600 dark:text-emerald-100/80">
        В целях безопасности секретные API-ключи не хранятся в локальном хранилище устройства. Создание и отзыв ключей доступны при подключении к сети в разделе <strong>API</strong>.
      </div>
    </div>
  );
}

export function OfflineAboutTab({ ctx }: { ctx: OfflineViewCtx }) {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-emerald-50">О приложении</h1>
        <p className="text-xs text-slate-500">ГораСчёт — учёт исламской рассрочки (мурабаха)</p>
      </div>
      <div className="card space-y-2 p-4 text-xs text-slate-600 dark:text-emerald-100/80">
        <div><strong>Приложение:</strong> ГораСчёт PWA</div>
        <div><strong>Организация:</strong> {ctx.snapshot.orgName}</div>
        <div><strong>Снимок данных:</strong> {formatSyncTimestamp(ctx.snapshot.syncedAt)}</div>
        <div><strong>Поддержка:</strong> goraschet.ru</div>
      </div>
    </div>
  );
}
