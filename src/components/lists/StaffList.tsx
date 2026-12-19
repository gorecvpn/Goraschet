"use client";
import { useMemo, useState } from "react";
import { ListRowButton,
  ActionSheet, Avatar, ListCard, ListEmpty, ListFooter, Pill, PillRow, RowMenuButton, SearchBox,
  SheetLink, matchQuery, rub, type SheetItem,
} from "./ListKit";
import { SubmitButton } from "@/components/SubmitButton";

export type StaffRow = {
  id: string;
  name: string;
  email: string;
  phone: string;
  phoneFmt: string;
  role: string;
  roleLabel: string;
  seeAllClients: boolean;
  canDelete: boolean;
  monthlySalary: number;
  active: boolean;
  isSelf: boolean;
};

type Tab = "all" | "active" | "disabled";

export function StaffList({
  rows: all,
  updateUser,
}: {
  rows: StaffRow[];
  updateUser: (id: string, fd: FormData) => Promise<void>;
}) {
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<Tab>("all");
  const [menu, setMenu] = useState<StaffRow | null>(null);
  const [editing, setEditing] = useState<StaffRow | null>(null);

  const counts = useMemo(
    () => ({
      all: all.length,
      active: all.filter((x) => x.active).length,
      disabled: all.filter((x) => !x.active).length,
    }),
    [all],
  );

  const rows = useMemo(
    () =>
      all.filter((x) => {
        if (tab === "active" && !x.active) return false;
        if (tab === "disabled" && x.active) return false;
        return matchQuery(q, [x.name, x.email, x.phone, x.phoneFmt, x.roleLabel]);
      }),
    [all, tab, q],
  );

  const waDigits = (p: string) => {
    const d = p.replace(/D/g, "");
    return d.length === 11 && d.startsWith("8") ? "7" + d.slice(1) : d;
  };

  const menuItems = (x: StaffRow): SheetItem[] => {
    const items: SheetItem[] = [
      {
        label: "Изменить права и данные",
        icon: "✏️",
        onClick: () => {
          setMenu(null);
          setEditing(x);
        },
      },
    ];
    if (x.phone) {
      const digits = waDigits(x.phone);
      items.push(
        { label: "Позвонить", hint: x.phoneFmt, href: "tel:+" + digits, external: true, icon: "📞" },
        { label: "Написать в WhatsApp", href: "https://wa.me/" + digits, external: true, icon: "💬" },
      );
    }
    return items;
  };

  return (
    <div className="space-y-3">
      <div className="no-print flex items-center gap-2">
        <SearchBox value={q} onChange={setQ} placeholder="Имя, e-mail, телефон или роль" />
      </div>

      <PillRow>
        <Pill active={tab === "all"} onClick={() => setTab("all")} count={counts.all}>Все</Pill>
        <Pill active={tab === "active"} onClick={() => setTab("active")} count={counts.active}>Активные</Pill>
        <Pill active={tab === "disabled"} onClick={() => setTab("disabled")} count={counts.disabled}>Отключённые</Pill>
      </PillRow>

      <ListCard>
        {rows.length === 0 ? (
          <ListEmpty>Сотрудников не найдено</ListEmpty>
        ) : (
          <div className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
            {rows.map((x) => {
              const perms = [
                x.seeAllClients && x.role === "MANAGER" ? "все клиенты" : "",
                x.canDelete && x.role !== "OWNER" ? "удаление" : "",
              ].filter(Boolean);
              return (
                <div key={x.id} className={"flex items-center " + (x.active ? "" : "opacity-60")}>
                  <ListRowButton
                    type="button"
                    onClick={() => setEditing(x)}
                    className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 pr-1 text-left transition hover:bg-[#f4fbf7] dark:hover:bg-emerald-950/30"
                  >
                    <Avatar name={x.name} tone={x.active ? "default" : "red"} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-[15px] font-medium text-[#0d2118] dark:text-white">
                          {x.name}
                          {x.isSelf && <span className="muted font-normal"> (вы)</span>}
                        </span>
                        <span
                          className={
                            "shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold " +
                            (x.role === "OWNER"
                              ? "bg-sky-50 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300"
                              : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300")
                          }
                        >
                          {x.roleLabel}
                        </span>
                      </div>
                      <div className="muted truncate text-xs">
                        {[x.email, ...perms].filter(Boolean).join(" · ")}
                      </div>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <div className="text-sm font-semibold text-[#0d2118] dark:text-white">
                        {x.monthlySalary > 0 ? rub(x.monthlySalary) : "—"}
                      </div>
                      <div
                        className={
                          "text-xs font-medium " +
                          (x.active ? "text-[#148f47] dark:text-emerald-400" : "text-rose-600 dark:text-rose-400")
                        }
                      >
                        {x.active ? "Активен" : "Отключён"}
                      </div>
                    </div>
                  </ListRowButton>
                  <RowMenuButton label={"Действия: " + x.name} onClick={() => setMenu(x)} />
                </div>
              );
            })}
          </div>
        )}
        <ListFooter left={"Сотрудников: " + rows.length} />
      </ListCard>

      <ActionSheet
        open={Boolean(menu)}
        title={menu?.name ?? ""}
        subtitle={menu ? menu.roleLabel + " · " + menu.email : undefined}
        onClose={() => setMenu(null)}
      >
        {menu && menuItems(menu).map((item) => <SheetLink key={item.label} item={item} onDone={() => setMenu(null)} />)}
      </ActionSheet>

      <ActionSheet
        open={Boolean(editing)}
        title={editing ? editing.name : ""}
        subtitle={editing?.email}
        onClose={() => setEditing(null)}
      >
        {editing && (
          <form
            action={updateUser.bind(null, editing.id)}
            onSubmit={() => setEditing(null)}
            className="max-h-[75vh] space-y-3 overflow-y-auto border-t border-[#0f2d1e]/[0.06] px-4 pt-3 pb-2 dark:border-emerald-400/10"
          >
            <input name="name" required defaultValue={editing.name} placeholder="Имя" className="input" />
            <input name="phone" defaultValue={editing.phoneFmt} placeholder="Телефон" className="input" />
            <select name="role" defaultValue={editing.role} className="input">
              <option value="MANAGER">Менеджер — оформляет договоры своих клиентов</option>
              <option value="CASHIER">Кассир — принимает оплаты в своей кассе</option>
              <option value="COLLECTOR">Взыскатель — звонит должникам, записывает обещания, оплаты не принимает</option>
              <option value="OWNER">Владелец — полный доступ</option>
            </select>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="seeAllClients" defaultChecked={editing.seeAllClients} /> Видит всех клиентов (не только своих)
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="canDelete" defaultChecked={editing.canDelete} /> Может удалять оплаты, клиентов и отменять договоры
            </label>
            <label className="block">
              <span className="label">Оклад в месяц, ₽</span>
              <input name="monthlySalary" inputMode="decimal" defaultValue={String(editing.monthlySalary / 100)} className="input" />
            </label>
            <input name="password" type="password" minLength={8} placeholder="Новый пароль (если нужно сменить)" className="input" autoComplete="new-password" />
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="active" defaultChecked={editing.active} /> Активен (может входить)
            </label>
            <SubmitButton className="btn w-full">Сохранить</SubmitButton>
          </form>
        )}
      </ActionSheet>
    </div>
  );
}
