"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ControlledModal } from "./Modal";
import { filterMasterOrgs, type MasterOrgSummary } from "@/lib/masterOrg";

function SwitcherModal({
  open,
  onClose,
  activeOrgId,
}: {
  open: boolean;
  onClose: () => void;
  activeOrgId: string;
}) {
  const [orgs, setOrgs] = useState<MasterOrgSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [switchingId, setSwitchingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/master/orgs", { cache: "no-store" });
      if (!res.ok) throw new Error("Не удалось загрузить список компаний");
      const data = (await res.json()) as { orgs?: MasterOrgSummary[] };
      setOrgs(Array.isArray(data.orgs) ? data.orgs : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка загрузки");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setQuery("");
      void load();
    }
  }, [open, load]);

  const filtered = useMemo(() => filterMasterOrgs(orgs, query), [orgs, query]);

  const handleSwitch = async (org: MasterOrgSummary) => {
    if (switchingId) return;
    if (org.id === activeOrgId) {
      onClose();
      return;
    }
    setSwitchingId(org.id);
    setError(null);
    try {
      const res = await fetch("/api/master/switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId: org.isHome ? null : org.id }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error ?? "Не удалось переключить компанию");
      }
      window.location.href = "/dashboard";
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка переключения");
      setSwitchingId(null);
    }
  };

  return (
    <ControlledModal
      open={open}
      onClose={onClose}
      title="Переключение компании"
      subtitle="Кассы, клиенты и договоры каждой компании изолированы"
    >
      <div className="space-y-3">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Поиск по компании, владельцу, почте или телефону…"
          className="input w-full"
          autoFocus
        />

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-200">
            {error}
          </div>
        )}

        {loading ? (
          <div className="py-8 text-center text-sm muted">Загружаем компании…</div>
        ) : filtered.length === 0 ? (
          <div className="py-8 text-center text-sm muted">
            {orgs.length === 0 ? "Компании не найдены" : "Ничего не найдено по запросу"}
          </div>
        ) : (
          <div className="space-y-2">
            {filtered.map((o) => {
              const isCurrent = o.id === activeOrgId || o.isCurrent;
              const busy = switchingId === o.id;
              return (
                <button
                  key={o.id}
                  type="button"
                  disabled={Boolean(switchingId)}
                  onClick={() => void handleSwitch(o)}
                  className={
                    "w-full rounded-2xl border p-3 text-left transition " +
                    (isCurrent
                      ? "border-[#19b965]/50 bg-[#e9f8ef]/70 dark:border-emerald-400/40 dark:bg-emerald-950/40"
                      : "border-[#0f2d1e]/10 bg-white/80 hover:border-[#19b965]/40 hover:bg-[#f4fbf7] dark:border-emerald-400/15 dark:bg-[#101c17] dark:hover:border-emerald-400/35")
                  }
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate font-semibold text-[#0f241b] dark:text-white">{o.name}</span>
                        {o.isHome && (
                          <span className="rounded-full bg-[#e3f5ea] px-2 py-0.5 text-[10px] font-semibold text-[#148f47] dark:bg-emerald-500/20 dark:text-emerald-300">
                            Моя
                          </span>
                        )}
                        {isCurrent && (
                          <span className="rounded-full bg-[#19b965] px-2 py-0.5 text-[10px] font-semibold text-white">
                            Активна
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 truncate text-xs muted">
                        {[o.ownerName, o.city, o.ownerPhone || o.ownerEmail].filter(Boolean).join(" · ") || "Владелец не указан"}
                      </div>
                    </div>
                    <span className="shrink-0 text-xs font-medium text-[#148f47] dark:text-emerald-300">
                      {busy ? "Открываем…" : isCurrent ? "Открыта" : "Войти →"}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#567164] dark:text-emerald-100/70">
                    <span>Клиентов: <strong className="text-[#0f241b] dark:text-white">{o.clientsCount}</strong></span>
                    <span>Активных: <strong className="text-[#0f241b] dark:text-white">{o.activeContractsCount}</strong></span>
                    <span className={o.overdueContractsCount > 0 ? "text-rose-600 dark:text-rose-400" : ""}>
                      Задержек: <strong>{o.overdueContractsCount}</strong>
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </ControlledModal>
  );
}

export function CompanySwitcher({
  isMasterOwner,
  activeOrgId,
  activeOrgName,
  isActingInOtherOrg,
  compact = false,
}: {
  isMasterOwner: boolean;
  activeOrgId: string;
  activeOrgName: string;
  isActingInOtherOrg: boolean;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);

  if (!isMasterOwner) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={
          "flex w-full items-center justify-between gap-2 rounded-2xl border text-left transition active:scale-[0.99] " +
          (compact ? "mb-2 px-3 py-2 text-xs " : "px-3 py-2 text-xs ") +
          (isActingInOtherOrg
            ? "border-[#19b965]/45 bg-[#e9f8ef] text-[#0f241b] hover:bg-[#ddf4e6] dark:border-emerald-400/35 dark:bg-emerald-950/50 dark:text-emerald-50"
            : "border-[#0f2d1e]/10 bg-[#f6faf7] text-[#0f241b] hover:border-[#19b965]/35 hover:bg-[#eef7f1] dark:border-emerald-400/15 dark:bg-white/[0.04] dark:text-emerald-50 dark:hover:border-emerald-400/30")
        }
      >
        <div className="min-w-0">
          <div className="text-[10px] font-medium uppercase tracking-wide text-[#567164] dark:text-emerald-200/60">
            {isActingInOtherOrg ? "Управление компанией" : "Компания"}
          </div>
          <div className="truncate font-semibold">{activeOrgName}</div>
        </div>
        <span className="shrink-0 rounded-full bg-white/90 px-2 py-0.5 text-[11px] font-semibold text-[#148f47] shadow-xs dark:bg-emerald-500/20 dark:text-emerald-300">
          ⇄ Сменить
        </span>
      </button>

      <SwitcherModal open={open} onClose={() => setOpen(false)} activeOrgId={activeOrgId} />
    </>
  );
}

export function ActingOrgBanner({
  isMasterOwner,
  isActingInOtherOrg,
  activeOrgId,
  activeOrgName,
  homeOrgName,
}: {
  isMasterOwner: boolean;
  isActingInOtherOrg: boolean;
  activeOrgId: string;
  activeOrgName: string;
  homeOrgName: string;
}) {
  const [open, setOpen] = useState(false);
  const [returning, setReturning] = useState(false);

  if (!isMasterOwner || !isActingInOtherOrg) return null;

  const returnHome = async () => {
    if (returning) return;
    setReturning(true);
    try {
      const res = await fetch("/api/master/switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId: null }),
      });
      if (res.ok) {
        window.location.href = "/dashboard";
        return;
      }
    } finally {
      setReturning(false);
    }
  };

  return (
    <>
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#19b965]/35 bg-[#e9f8ef]/90 px-3.5 py-2.5 text-xs text-[#0f241b] shadow-xs dark:border-emerald-400/30 dark:bg-emerald-950/45 dark:text-emerald-50">
        <div className="min-w-0">
          <span className="text-[#4a6658] dark:text-emerald-200/75">Вы управляете компанией: </span>
          <strong className="font-semibold">«{activeOrgName}»</strong>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="btn-sec btn-sm rounded-full"
          >
            Сменить
          </button>
          <button
            type="button"
            disabled={returning}
            onClick={() => void returnHome()}
            title={"Вернуться в «" + homeOrgName + "»"}
            className="btn btn-sm rounded-full"
          >
            {returning ? "Возврат…" : "Вернуться в свою"}
          </button>
        </div>
      </div>

      <SwitcherModal open={open} onClose={() => setOpen(false)} activeOrgId={activeOrgId} />
    </>
  );
}
