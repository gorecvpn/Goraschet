import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
import { StaffList, type StaffRow } from "@/components/lists/StaffList";
import { ROLE_LABEL } from "@/lib/access";
import { formatPhone } from "@/lib/normalize";
import { createUser, updateUser } from "./actions";

export const metadata = { title: "Сотрудники" };

export default async function StaffPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser(["OWNER"]);
  const users = await prisma.user.findMany({ where: { orgId: u.orgId }, orderBy: [{ active: "desc" }, { createdAt: "asc" }] });

  const rows: StaffRow[] = users.map((x) => ({
    id: x.id,
    name: x.name,
    email: x.email,
    phone: x.phone ?? "",
    phoneFmt: x.phone ? formatPhone(x.phone) : "",
    role: x.role,
    roleLabel: ROLE_LABEL[x.role],
    seeAllClients: x.seeAllClients,
    canDelete: x.canDelete,
    monthlySalary: x.monthlySalary,
    active: x.active,
    isSelf: x.id === u.id,
  }));

  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader
        title="Сотрудники и права"
        subtitle="Закупочные цены, прибыль и инвесторов видит только владелец."
        actions={
          <Modal trigger="+ Сотрудник" title="Новый сотрудник">
            <form action={createUser} className="space-y-3">
              <input name="name" required placeholder="Имя" className="input" />
              <input name="email" type="email" required placeholder="E-mail (логин)" className="input" />
              <input name="phone" placeholder="Телефон" className="input" />
              <select name="role" defaultValue="MANAGER" className="input">
                <option value="MANAGER">Менеджер — оформляет договоры своих клиентов</option>
                <option value="CASHIER">Кассир — принимает оплаты в своей кассе</option>
                <option value="COLLECTOR">Взыскатель — звонит должникам, записывает обещания, оплаты не принимает</option>
                <option value="OWNER">Владелец — полный доступ</option>
              </select>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="seeAllClients" /> Видит всех клиентов (не только своих)</label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="canDelete" /> Может удалять оплаты, клиентов и отменять договоры</label>
              <label className="block"><span className="label">Оклад в месяц, ₽</span><input name="monthlySalary" inputMode="decimal" className="input" /></label>
              <input name="password" type="password" minLength={8} required placeholder="Пароль (от 8 символов)" className="input" autoComplete="new-password" />
              <SubmitButton>Добавить</SubmitButton>
            </form>
          </Modal>
        }
      />

      <StaffList rows={rows} updateUser={updateUser} />
    </div>
  );
}
