import type { Role } from "@prisma/client";
import { NavLink } from "./NavLink";

export type NavItem = { href: string; label: string; icon: string; roles?: Role[]; super?: boolean; group: string };

export const NAV: NavItem[] = [
  { href: "/dashboard", label: "Главная", icon: "◎", group: "Работа" },
  { href: "/clients", label: "Клиенты", icon: "☺", group: "Работа" },
  { href: "/contracts", label: "Договоры", icon: "▤", group: "Работа" },
  { href: "/applications", label: "Заявки", icon: "✉", roles: ["OWNER", "MANAGER"], group: "Работа" },
  { href: "/payments", label: "Оплаты", icon: "₽", group: "Работа" },
  { href: "/debtors", label: "Должники", icon: "⚑", group: "Работа" },
  { href: "/calculator", label: "Калькулятор", icon: "∑", group: "Работа" },
  { href: "/cashboxes", label: "Кассы", icon: "▣", group: "Деньги" },
  { href: "/profit", label: "Прибыль", icon: "↗", roles: ["OWNER"], group: "Деньги" },
  { href: "/reports", label: "Отчёты", icon: "▦", roles: ["OWNER"], group: "Деньги" },
  { href: "/investors", label: "Инвесторы", icon: "◇", roles: ["OWNER"], group: "Деньги" },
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

export function navFor(role: Role, isSuper: boolean) {
  return NAV.filter((n) => (n.super ? isSuper : !n.roles || n.roles.includes(role)));
}

export function NavLinks({ items }: { items: NavItem[] }) {
  const groups = [...new Set(items.map((i) => i.group))];
  return (
    <nav className="flex flex-col gap-3">
      {groups.map((g) => (
        <div key={g}>
          <div className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{g}</div>
          <div className="flex flex-col gap-0.5">
            {items.filter((i) => i.group === g).map((n) => (
              <NavLink key={n.href} href={n.href}>
                <span className="w-5 text-center text-base opacity-70" aria-hidden>{n.icon}</span>
                {n.label}
              </NavLink>
            ))}
          </div>
        </div>
      ))}
    </nav>
  );
}
