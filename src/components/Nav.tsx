import type { Role } from "@prisma/client";
import { NavLink } from "./NavLink";

export type NavItem = { href: string; label: string; icon: string; roles?: Role[]; super?: boolean; external?: boolean; group: string };

export const NAV: NavItem[] = [
  { href: "/dashboard", label: "Главная", icon: "◎", group: "Работа" },
  { href: "/clients", label: "Клиенты", icon: "☺", group: "Работа" },
  { href: "/contracts", label: "Договоры", icon: "▤", group: "Работа" },
  { href: "/applications", label: "Заявки", icon: "✉", roles: ["OWNER", "MANAGER"], group: "Работа" },
  { href: "/exchange", label: "Биржа заявок", icon: "⇄", roles: ["OWNER", "MANAGER"], group: "Работа" },
  { href: "/inbox", label: "Обращения", icon: "✎", roles: ["OWNER", "MANAGER", "COLLECTOR"], group: "Работа" },
  { href: "/payments", label: "Оплаты", icon: "₽", roles: ["OWNER", "MANAGER", "CASHIER"], group: "Работа" },
  { href: "/debtors", label: "Должники", icon: "⚑", group: "Работа" },
  { href: "/calculator", label: "Калькулятор", icon: "∑", roles: ["OWNER", "MANAGER", "CASHIER"], group: "Работа" },
  { href: "/cashboxes", label: "Кассы", icon: "▣", roles: ["OWNER", "MANAGER", "CASHIER"], group: "Деньги" },
  { href: "/profit", label: "Прибыль", icon: "↗", roles: ["OWNER"], group: "Деньги" },
  { href: "/reports", label: "Отчёты", icon: "▦", roles: ["OWNER"], group: "Деньги" },
  { href: "/investors", label: "Инвесторы", icon: "◇", roles: ["OWNER"], group: "Деньги" },
  { href: "/suppliers", label: "Поставщики", icon: "⛟", roles: ["OWNER"], group: "Деньги" },
  { href: "/salary", label: "Зарплата", icon: "◷", roles: ["OWNER"], group: "Деньги" },
  { href: "/reminders", label: "Напоминания", icon: "✆", roles: ["OWNER", "MANAGER"], group: "Сервис" },
  { href: "/blacklist", label: "Чёрный список", icon: "⊘", roles: ["OWNER", "MANAGER"], group: "Сервис" },
  { href: "/products", label: "Товары и витрина", icon: "▧", roles: ["OWNER", "MANAGER"], group: "Сервис" },
  { href: "/staff", label: "Сотрудники", icon: "♟", roles: ["OWNER"], group: "Управление" },
  { href: "/audit", label: "Журнал действий", icon: "≡", roles: ["OWNER"], group: "Управление" },
  { href: "/export", label: "Выгрузка и импорт", icon: "⇅", roles: ["OWNER"], group: "Управление" },
  { href: "/settings", label: "Настройки", icon: "⚙", roles: ["OWNER"], group: "Управление" },
  { href: "/admin", label: "Админ платформы", icon: "★", super: true, group: "Управление" },
];

/**
 * adminDomain — значение ADMIN_DOMAIN. Если панель супер-админа вынесена на отдельный домен,
 * ссылка «Админ платформы» ведёт туда (внешняя), иначе — на внутренний /admin.
 */
export function navFor(role: Role, isSuper: boolean, adminDomain?: string | null) {
  const domain = (adminDomain ?? "").trim().toLowerCase();
  return NAV.filter((n) => (n.super ? isSuper : !n.roles || n.roles.includes(role))).map((n) =>
    n.super && domain ? { ...n, href: "https://" + domain + "/admin", external: true } : n,
  );
}

export function NavLinks({ items, badges = {} }: { items: NavItem[]; badges?: Record<string, number> }) {
  const groups = [...new Set(items.map((i) => i.group))];
  return (
    <nav className="flex flex-col gap-3.5">
      {groups.map((g) => (
        <div key={g}>
          <div className="px-3.5 pb-1.5 text-[10px] font-bold uppercase tracking-widest text-[#6b8577] dark:text-emerald-200/45">{g}</div>
          <div className="flex flex-col gap-0.5">
            {items.filter((i) => i.group === g).map((n) => (
              n.external ? (
              <a key={n.href} href={n.href} target="_blank" rel="noopener noreferrer" className="nav-link">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-emerald-500/[0.08] text-sm text-[#148f47] transition-colors dark:bg-emerald-400/10 dark:text-emerald-300" aria-hidden>
                  {n.icon}
                </span>
                <span className="truncate">{n.label} ↗</span>
              </a>
              ) : (
              <NavLink key={n.href} href={n.href}>
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-emerald-500/[0.08] text-sm text-[#148f47] transition-colors dark:bg-emerald-400/10 dark:text-emerald-300" aria-hidden>
                  {n.icon}
                </span>
                <span className="truncate">{n.label}</span>
                {badges[n.href] ? (
                  <span className="ml-auto rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white shadow-sm">
                    {badges[n.href]}
                  </span>
                ) : null}
              </NavLink>
              )
            ))}
          </div>
        </div>
      ))}
    </nav>
  );
}
