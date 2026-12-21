"use client";

import { useMemo, useState, type FormEvent } from "react";
import { SearchBox } from "@/components/lists/ListKit";
import {
  createOfflineClientCreateOp,
  createOfflineClientUpdateOp,
  type OfflineClient,
} from "@/lib/offlineSyncPure";
import { formatRub } from "@/lib/money";
import { formatIsoDateRu, type OfflineViewCtx } from "./offlineHelpers";

export function OfflineClientsTab({ ctx }: { ctx: OfflineViewCtx }) {
  const { snapshot, enqueueOp, showNotice, startPaymentFor } = ctx;
  const canManage = snapshot.permissions?.canManageContracts ?? true;
  const staff = snapshot.staff ?? [];
  const prefix = snapshot.org?.contractPrefix ?? "Д-";

  const [q, setQ] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<OfflineClient | null>(null);
  const [selected, setSelected] = useState<OfflineClient | null>(null);

  // Full ClientForm.tsx field parity
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [phone2, setPhone2] = useState("");
  const [telegramChatId, setTelegramChatId] = useState("");
  const [passport, setPassport] = useState("");
  const [passportIssued, setPassportIssued] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [workplace, setWorkplace] = useState("");
  const [address, setAddress] = useState(snapshot.org?.city ? `${snapshot.org.city}, ` : "");
  const [guarantor, setGuarantor] = useState("");
  const [note, setNote] = useState("");
  const [managerId, setManagerId] = useState("");

  function openNew() {
    setEditing(null);
    setFullName("");
    setPhone("");
    setPhone2("");
    setTelegramChatId("");
    setPassport("");
    setPassportIssued("");
    setBirthDate("");
    setWorkplace("");
    setAddress(snapshot.org?.city || "");
    setGuarantor("");
    setNote("");
    setManagerId("");
    setShowForm(true);
  }

  function openEdit(c: OfflineClient) {
    setEditing(c);
    setFullName(c.fullName);
    setPhone(c.phone);
    setPhone2(c.phone2 ?? "");
    setTelegramChatId(c.telegramChatId ?? "");
    setPassport("");
    setPassportIssued("");
    setBirthDate(c.birthDate ?? "");
    setWorkplace(c.workplace ?? "");
    setAddress(c.address ?? "");
    setGuarantor(c.guarantor ?? "");
    setNote(c.note ?? "");
    setManagerId(c.managerId ?? "");
    setShowForm(true);
  }

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return snapshot.clients;
    return snapshot.clients.filter(
      (c) =>
        c.fullName.toLowerCase().includes(s) ||
        c.phone.toLowerCase().includes(s) ||
        (c.phone2 ?? "").toLowerCase().includes(s) ||
        (c.address ?? "").toLowerCase().includes(s) ||
        (c.guarantor ?? "").toLowerCase().includes(s),
    );
  }, [snapshot.clients, q]);

  const contractsByClient = useMemo(() => {
    const map = new Map<string, OfflineViewCtx["snapshot"]["contracts"]>();
    for (const ct of snapshot.contracts) {
      const arr = map.get(ct.clientId) ?? [];
      arr.push(ct);
      map.set(ct.clientId, arr);
    }
    return map;
  }, [snapshot.contracts]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    try {
      if (editing) {
        const op = createOfflineClientUpdateOp({
          clientId: editing.id,
          fullName,
          phone,
          phone2,
          telegramChatId,
          ...(passport.trim() ? { passport } : {}),
          ...(passportIssued.trim() ? { passportIssued } : {}),
          birthDate,
          workplace,
          address,
          guarantor,
          note,
          managerId,
        });
        const ok = await enqueueOp(op, `Клиент «${fullName.trim()}» обновлён`);
        if (ok) {
          setShowForm(false);
          setEditing(null);
        }
      } else {
        const op = createOfflineClientCreateOp({
          fullName,
          phone,
          phone2,
          telegramChatId,
          passport,
          passportIssued,
          birthDate,
          workplace,
          address,
          guarantor,
          note,
          managerId,
        });
        const ok = await enqueueOp(op, `Клиент «${fullName.trim()}» добавлен`);
        if (ok) setShowForm(false);
      }
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : "Ошибка сохранения клиента");
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-emerald-50">
            Клиенты ({snapshot.clients.length})
          </h1>
          <p className="text-xs text-slate-500">Полная база клиентов, редактирование и добавление</p>
        </div>
        {canManage && (
          <button type="button" onClick={showForm ? () => setShowForm(false) : openNew} className="btn px-3.5 py-2 text-xs">
            {showForm ? "Скрыть форму" : "+ Новый клиент"}
          </button>
        )}
      </div>

      {showForm && (
        <form onSubmit={onSubmit} className="card grid gap-3 p-4 sm:grid-cols-2">
          <div className="sm:col-span-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-emerald-50">
              {editing ? `Редактирование: ${editing.fullName}` : "Новый клиент"}
            </h2>
            <button type="button" onClick={() => setShowForm(false)} className="text-xs text-slate-500">
              Отмена
            </button>
          </div>
          <label className="block sm:col-span-2">
            <span className="label">ФИО *</span>
            <input required value={fullName} onChange={(e) => setFullName(e.target.value)} className="input" placeholder="Иванов Иван Иванович" />
          </label>
          <label className="block">
            <span className="label">Телефон *</span>
            <input required type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className="input" placeholder="+7 900 000-00-00" />
          </label>
          <label className="block">
            <span className="label">Доп. телефон</span>
            <input type="tel" value={phone2} onChange={(e) => setPhone2(e.target.value)} className="input" placeholder="+7 900 000-00-00" />
          </label>
          <label className="block">
            <span className="label">Telegram Chat ID (автонапоминания)</span>
            <input value={telegramChatId} onChange={(e) => setTelegramChatId(e.target.value)} className="input" placeholder="123456789" />
          </label>
          <label className="block">
            <span className="label">Дата рождения</span>
            <input type="date" value={birthDate} onChange={(e) => setBirthDate(e.target.value)} className="input" />
          </label>
          <label className="block">
            <span className="label">Паспорт (серия и номер)</span>
            <input value={passport} onChange={(e) => setPassport(e.target.value)} className="input" placeholder="0000 000000" />
          </label>
          <label className="block">
            <span className="label">Кем и когда выдан</span>
            <input value={passportIssued} onChange={(e) => setPassportIssued(e.target.value)} className="input" />
          </label>
          <label className="block">
            <span className="label">Место работы</span>
            <input value={workplace} onChange={(e) => setWorkplace(e.target.value)} className="input" />
          </label>
          {staff.length > 0 && (
            <label className="block">
              <span className="label">Ответственный менеджер</span>
              <select value={managerId} onChange={(e) => setManagerId(e.target.value)} className="input">
                <option value="">— не назначен —</option>
                {staff.map((m) => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </select>
            </label>
          )}
          <label className="block sm:col-span-2">
            <span className="label">Адрес</span>
            <input value={address} onChange={(e) => setAddress(e.target.value)} className="input" placeholder="Город, улица, дом" />
          </label>
          <label className="block sm:col-span-2">
            <span className="label">Контакт родственника / поручителя</span>
            <input value={guarantor} onChange={(e) => setGuarantor(e.target.value)} className="input" placeholder="ФИО и телефон" />
          </label>
          <label className="block sm:col-span-2">
            <span className="label">Заметки</span>
            <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} className="input" />
          </label>
          <div className="sm:col-span-2 flex gap-2">
            <button type="submit" className="btn px-4 py-2 text-sm">
              {editing ? "Сохранить изменения" : "Создать клиента"}
            </button>
            <button type="button" onClick={() => setShowForm(false)} className="btn-sec px-4 py-2 text-sm">
              Отмена
            </button>
          </div>
        </form>
      )}

      {selected && (
        <div className="card space-y-3 p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-emerald-50">{selected.fullName}</h2>
              <div className="text-xs text-slate-500">
                {selected.phone}
                {selected.phone2 ? ` · ${selected.phone2}` : ""}
              </div>
            </div>
            <div className="flex gap-2">
              {canManage && (
                <button type="button" onClick={() => openEdit(selected)} className="btn-sec px-2.5 py-1 text-xs">
                  Изменить
                </button>
              )}
              <button type="button" onClick={() => setSelected(null)} className="btn-sec px-2.5 py-1 text-xs">
                Закрыть
              </button>
            </div>
          </div>
          <div className="grid gap-2 text-xs sm:grid-cols-2">
            {selected.address && <div><span className="text-slate-400">Адрес:</span> {selected.address}</div>}
            {selected.birthDate && <div><span className="text-slate-400">Дата рожд.:</span> {formatIsoDateRu(selected.birthDate)}</div>}
            {selected.workplace && <div><span className="text-slate-400">Работа:</span> {selected.workplace}</div>}
            {selected.guarantor && <div><span className="text-slate-400">Поручитель:</span> {selected.guarantor}</div>}
            {selected.managerName && <div><span className="text-slate-400">Менеджер:</span> {selected.managerName}</div>}
            {selected.note && <div className="sm:col-span-2"><span className="text-slate-400">Заметка:</span> {selected.note}</div>}
          </div>
          <div className="border-t border-emerald-100/70 pt-2 dark:border-emerald-900/40">
            <div className="mb-1.5 text-xs font-semibold text-slate-700 dark:text-emerald-100">
              Договоры клиента ({(contractsByClient.get(selected.id) ?? []).length})
            </div>
            {(contractsByClient.get(selected.id) ?? []).length === 0 ? (
              <p className="text-xs text-slate-400">Договоров пока нет</p>
            ) : (
              <div className="space-y-1.5">
                {(contractsByClient.get(selected.id) ?? []).map((ct) => (
                  <div key={ct.id} className="flex items-center justify-between rounded-xl bg-emerald-50/60 px-3 py-2 text-xs dark:bg-emerald-950/30">
                    <div>
                      <span className="font-semibold">{prefix}{ct.number}</span> · {ct.productName}
                      <span className="ml-2 text-slate-500">Остаток: {formatRub(ct.remainingAmount)}</span>
                    </div>
                    {ct.status === "ACTIVE" && snapshot.canTakePayments && (
                      <button type="button" onClick={() => startPaymentFor(ct.id, ct.overdueAmount || ct.nextDueAmount)} className="btn px-2 py-1 text-[11px]">
                        Оплата
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <SearchBox value={q} onChange={setQ} placeholder="Поиск клиента по ФИО, телефону, адресу, поручителю..." />

      <div className="card divide-y divide-emerald-100/70 dark:divide-emerald-900/40">
        {filtered.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500">Клиенты не найдены</p>
        ) : (
          filtered.slice(0, 150).map((c) => {
            const cts = contractsByClient.get(c.id) ?? [];
            const activeCnt = cts.filter((x) => x.status === "ACTIVE").length;
            const overdueCnt = cts.filter((x) => x.isOverdue).length;
            return (
              <div
                key={c.id}
                onClick={() => setSelected(c)}
                className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3 transition hover:bg-emerald-50/50 dark:hover:bg-emerald-950/30"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-medium text-slate-900 dark:text-emerald-50">{c.fullName}</span>
                    {c.id.startsWith("local-") && (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800">
                        В очереди
                      </span>
                    )}
                    {overdueCnt > 0 && (
                      <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-medium text-rose-700">
                        Просрочка
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500">
                    {c.phone}
                    {c.address ? ` · ${c.address}` : ""}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-xs text-slate-500">Договоров: {activeCnt}/{cts.length}</span>
                  {canManage && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openEdit(c);
                      }}
                      className="btn-sec px-2.5 py-1 text-xs"
                    >
                      Изм.
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
