import type { Role } from "@prisma/client";
import { NavLink } from "./NavLink";
import { NavIcon } from "@/components/NavIcon";

export type NavItem = { href: string; label: string; icon: string; roles?: Role[]; external?: boolean; group: string };

export const NAV: NavItem[] = [
  { href: "/dashboard", label: "Главная", icon: "◎", group: "Работа" },
  { href: "/clients", label: "Клиенты", icon: "☺", group: "Работа" },
  { href: "/contracts", label: "Договоры", icon: "▤", group: "Работа" },
  { href: "/payments", label: "Оплаты", icon: "₽", roles: ["OWNER", "MANAGER", "CASHIER"], group: "Работа" },
  { href: "/calculator", label: "Калькулятор", icon: "∑", roles: ["OWNER", "MANAGER", "CASHIER"], group: "Работа" },

  { href: "/today", label: "Входящие", icon: "◫", group: "Сегодня" },
  { href: "/debtors", label: "Должники", icon: "⚑", group: "Сегодня" },

  { href: "/reports", label: "Отчёты", icon: "▦", roles: ["OWNER"], group: "Учёт" },
  { href: "/profit", label: "Прибыль", icon: "↗", roles: ["OWNER"], group: "Учёт" },
  { href: "/investors", label: "Инвесторы", icon: "◇", roles: ["OWNER"], group: "Учёт" },

  { href: "/products", label: "Товары", icon: "◰", roles: ["OWNER", "MANAGER"], group: "Каталог" },
  { href: "/suppliers", label: "Поставщики", icon: "⛟", roles: ["OWNER"], group: "Каталог" },
  { href: "/showcase", label: "Витрина", icon: "◈", roles: ["OWNER", "MANAGER"], group: "Каталог" },

  { href: "/cashboxes", label: "Кассы", icon: "▣", roles: ["OWNER", "MANAGER", "CASHIER"], group: "Деньги" },
  { href: "/journal", label: "Движение денег", icon: "⇅", roles: ["OWNER", "MANAGER"], group: "Деньги" },

  { href: "/staff", label: "Сотрудники", icon: "♟", roles: ["OWNER"], group: "Персонал" },
  { href: "/salary", label: "Зарплата", icon: "◷", roles: ["OWNER"], group: "Персонал" },

  { href: "/applications", label: "Заявки", icon: "✉", roles: ["OWNER", "MANAGER"], group: "Настройки" },
  { href: "/reminders", label: "Напоминания", icon: "✆", roles: ["OWNER", "MANAGER"], group: "Настройки" },
  { href: "/blacklist", label: "Чёрный список", icon: "⊘", roles: ["OWNER", "MANAGER"], group: "Настройки" },
  { href: "/settings", label: "Настройки", icon: "⚙", roles: ["OWNER"], group: "Настройки" },
  { href: "/developer", label: "API", icon: "⌘", roles: ["OWNER"], group: "Настройки" },
  { href: "/audit", label: "Журнал действий", icon: "≡", roles: ["OWNER"], group: "Настройки" },
  { href: "/export", label: "Выгрузка и импорт", icon: "⇵", roles: ["OWNER"], group: "Настройки" },
  { href: "/about", label: "О приложении", icon: "ℹ", group: "Настройки" },
];

export function navFor(role: Role) {
  return NAV.filter((n) => !n.roles || n.roles.includes(role));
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
                    <NavIcon icon={n.icon} className="h-[18px] w-[18px]" />
                  </span>
                  <span className="truncate">{n.label} ↗</span>
                </a>
              ) : (
                <NavLink key={n.href} href={n.href}>
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-emerald-500/[0.08] text-sm text-[#148f47] transition-colors dark:bg-emerald-400/10 dark:text-emerald-300" aria-hidden>
                    <NavIcon icon={n.icon} className="h-[18px] w-[18px]" />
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
