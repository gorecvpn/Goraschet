import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { checkBlacklist, CONSENT_TEMPLATE } from "@/lib/blacklist";
import { PageHeader, Card, Table, Empty, Money } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { BlacklistAlert } from "@/components/BlacklistAlert";
import { Modal } from "@/components/Modal";
import { formatDate } from "@/lib/dates";
import { formatPhone, renderTemplate } from "@/lib/normalize";
import { enableBlacklist, addToBlacklist, removeFromBlacklist } from "./actions";

export const metadata = { title: "Чёрный список" };

export default async function BlacklistPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string; phone?: string; passport?: string; fullName?: string; check?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser(["OWNER", "MANAGER"]);
  if (!u.org.blacklistEnabled) {
    return (
      <div className="max-w-2xl">
        <Flash ok={sp.ok} err={sp.err} />
        <PageHeader title="Общий чёрный список" />
        <Card>
          <p className="text-sm">Компании отмечают клиентов, которые не платят. При оформлении договора вы увидите, если клиент в списке у другой компании. Другие компании видят только причину, сумму и дату — без названия вашей компании.</p>
          <p className="muted mt-2 text-sm">Подключение добровольное. Для передачи данных клиента нужно его согласие — шаблон есть ниже.</p>
          {u.role === "OWNER" ? (
            <form action={enableBlacklist} className="mt-4 space-y-3">
              <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="consent" className="mt-1" /> Обязуюсь получать согласие клиентов на передачу их данных в общий список</label>
              <SubmitButton>Подключить</SubmitButton>
            </form>
          ) : <p className="mt-4 text-sm">Подключить может владелец компании.</p>}
        </Card>
      </div>
    );
  }
  const hits = sp.check ? await checkBlacklist(u.orgId, sp.phone, sp.passport) : [];
  const own = await prisma.blacklistEntry.findMany({ where: { orgId: u.orgId }, orderBy: { createdAt: "desc" } });
  const consent = renderTemplate(CONSENT_TEMPLATE, { client: sp.fullName ?? "________________", passport: sp.passport ?? "________", company: u.org.name });
  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader title="Общий чёрный список" subtitle="Проверка до сделки и отметка неплательщиков"
        actions={<Modal trigger="Шаблон согласия" title="Согласие клиента" triggerClass="btn-sec"><pre className="whitespace-pre-wrap text-sm">{consent}</pre></Modal>} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Проверить клиента">
          <form className="space-y-3">
            <input type="hidden" name="check" value="1" />
            <input name="phone" defaultValue={sp.phone} placeholder="Телефон" className="input" />
            <input name="passport" defaultValue={sp.passport} placeholder="Паспорт (серия и номер)" className="input" />
            <button className="btn">Проверить</button>
          </form>
          {sp.check && <div className="mt-4">{hits.length ? <BlacklistAlert hits={hits} /> : <p className="page-enter rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">✓ Записей не найдено</p>}</div>}
        </Card>
        <Card title="Добавить неплательщика">
          <form action={addToBlacklist} className="space-y-3">
            <input name="fullName" defaultValue={sp.fullName} placeholder="ФИО (видно только вам)" className="input" />
            <div className="grid grid-cols-2 gap-2"><input name="phone" defaultValue={sp.phone} placeholder="Телефон" className="input" /><input name="passport" defaultValue={sp.passport} placeholder="Паспорт" className="input" /></div>
            <input name="reason" required placeholder="Причина (например, не платит 3 месяца)" className="input" />
            <input name="amountDue" inputMode="decimal" placeholder="Сумма долга, ₽ (необязательно)" className="input" />
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="consent" className="mt-1" /> Согласие клиента на передачу данных получено</label>
            <SubmitButton>Добавить</SubmitButton>
          </form>
        </Card>
      </div>
      <Card title="Мои записи" className="mt-4">
        {own.length === 0 ? <Empty>Записей нет</Empty> : (
          <Table>
            <thead><tr><th>Дата</th><th>ФИО</th><th>Телефон</th><th>Паспорт</th><th>Причина</th><th>Долг</th><th></th></tr></thead>
            <tbody>{own.map((e) => (
              <tr key={e.id}>
                <td>{formatDate(e.createdAt)}</td><td>{e.fullName ?? "—"}</td><td>{e.phone ? formatPhone(e.phone) : "—"}</td><td>{e.passport ?? "—"}</td><td>{e.reason}</td><td>{e.amountDue ? <Money v={e.amountDue} /> : "—"}</td>
                <td><form action={removeFromBlacklist.bind(null, e.id)}><SubmitButton className="btn-sec btn-sm" confirm="Удалить запись (например, долг погашен)?">Убрать</SubmitButton></form></td>
              </tr>
            ))}</tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
