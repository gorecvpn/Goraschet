import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { PageHeader, Card, Table, Badge, Money } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
import { ROLE_LABEL } from "@/lib/access";
import { getPlan, limitText } from "@/lib/plans";
import { formatPhone } from "@/lib/normalize";
import type { User } from "@prisma/client";
import { createUser, updateUser } from "./actions";

export const metadata = { title: "Сотрудники" };

function Fields({ x }: { x?: User }) {
  return (
    <div className="space-y-3">
      <input name="name" required defaultValue={x?.name} placeholder="Имя" className="input" />
      {!x && <input name="email" type="email" required placeholder="E-mail (логин)" className="input" />}
      <input name="phone" defaultValue={x?.phone ? formatPhone(x.phone) : ""} placeholder="Телефон" className="input" />
      <select name="role" defaultValue={x?.role ?? "MANAGER"} className="input">
        <option value="MANAGER">Менеджер — оформляет договоры своих клиентов</option>
        <option value="CASHIER">Кассир — принимает оплаты в своей кассе</option>
        <option value="COLLECTOR">Взыскатель — звонит должникам, записывает обещания, оплаты не принимает</option>
        <option value="OWNER">Владелец — полный доступ</option>
      </select>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="seeAllClients" defaultChecked={x?.seeAllClients} /> Видит всех клиентов (не только своих)</label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="canDelete" defaultChecked={x?.canDelete} /> Может удалять оплаты, клиентов и отменять договоры</label>
      <label className="block"><span className="label">Оклад в месяц, ₽</span><input name="monthlySalary" inputMode="decimal" defaultValue={x ? String(x.monthlySalary / 100) : ""} className="input" /></label>
      <input name="password" type="password" minLength={8} required={!x} placeholder={x ? "Новый пароль (если нужно сменить)" : "Пароль (от 8 символов)"} className="input" autoComplete="new-password" />
      {x && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={x.active} /> Активен (может входить)</label>}
    </div>
  );
}

export default async function StaffPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser(["OWNER"]);
  const users = await prisma.user.findMany({ where: { orgId: u.orgId }, orderBy: [{ active: "desc" }, { createdAt: "asc" }] });
  const plan = getPlan(u.org.plan);
  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader title="Сотрудники и права" subtitle={"По тарифу «" + plan.name + "»: сотрудников — " + limitText(plan.staff) + ". Закупочные цены, прибыль и инвесторов видит только владелец."}
        actions={<Modal trigger="+ Сотрудник" title="Новый сотрудник"><form action={createUser}><Fields /><div className="mt-3"><SubmitButton>Добавить</SubmitButton></div></form></Modal>} />
      <Card>
        <Table>
          <thead><tr><th>Имя</th><th>E-mail</th><th>Роль</th><th>Права</th><th>Оклад</th><th></th></tr></thead>
          <tbody>{users.map((x) => (
            <tr key={x.id} className={x.active ? "" : "opacity-50"}>
              <td className="font-medium">{x.name}{x.id === u.id && <span className="muted"> (вы)</span>}</td>
              <td>{x.email}</td>
              <td><Badge tone={x.role === "OWNER" ? "blue" : "slate"}>{ROLE_LABEL[x.role]}</Badge>{!x.active && <Badge tone="red">отключён</Badge>}</td>
              <td className="muted text-xs">{[x.seeAllClients && x.role === "MANAGER" ? "все клиенты" : "", x.canDelete && x.role !== "OWNER" ? "удаление" : ""].filter(Boolean).join(", ") || "—"}</td>
              <td><Money v={x.monthlySalary} /></td>
              <td className="text-right"><Modal trigger="Изменить" title={x.name} triggerClass="btn-sec btn-sm"><form action={updateUser.bind(null, x.id)}><Fields x={x} /><div className="mt-3"><SubmitButton>Сохранить</SubmitButton></div></form></Modal></td>
            </tr>
          ))}</tbody>
        </Table>
      </Card>
    </div>
  );
}
