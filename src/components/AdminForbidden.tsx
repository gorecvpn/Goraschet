import Link from "next/link";
import { ADMIN_ROLE_LABEL, normalizeAdminRole } from "@/lib/adminRbac";
import { Card } from "./ui";

export function AdminForbidden({ role, section }: { role: string | null | undefined; section?: string }) {
  const label = ADMIN_ROLE_LABEL[normalizeAdminRole(role)];
  return (
    <div className="mx-auto max-w-xl py-10">
      <Card>
        <div className="space-y-3 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-100 text-xl font-bold text-rose-700 dark:bg-rose-500/20 dark:text-rose-300">
            403
          </div>
          <h1 className="text-lg font-bold text-[#0f241b] dark:text-white">Недостаточно прав</h1>
          <p className="muted text-sm">
            {section
              ? "Раздел «" + section + "» недоступен для вашей роли (" + label + ")."
              : "Этот раздел недоступен для вашей роли (" + label + ")."}
          </p>
          <div className="pt-2">
            <Link href="/admin" className="btn btn-sm">
              Вернуться на дашборд
            </Link>
          </div>
        </div>
      </Card>
    </div>
  );
}
