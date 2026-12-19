import { requireUser } from "@/lib/auth";
import { PageHeader, Card, Badge } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { importContracts } from "./actions";

export const metadata = { title: "Выгрузка и импорт" };

const TYPES = [["full", "Вся база (все листы)"], ["clients", "Клиенты"], ["contracts", "Договоры"], ["schedule", "Графики платежей"], ["payments", "Оплаты"], ["debtors", "Должники"], ["cash", "Кассовые операции"]];

export default async function ExportPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const sp = await searchParams;
  await requireUser(["OWNER"]);
  return (
    <div className="space-y-4">
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader title="Выгрузка и импорт" subtitle="Ваши данные — ваши: выгрузка доступна всегда, даже после окончания подписки" />
      <Card
        title="Резервное копирование (бэкап)"
        actions={<Badge tone="green">Автобэкап БД: ежедневно (14 дн.)</Badge>}
      >
        <p className="muted mb-3 text-sm">
          Полная резервная копия организации в одном JSON-файле: клиенты, договоры, графики, платежи, кассы, инвесторы, товары, заявки и настройки (без хешей паролей и секретных токенов).
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <a href="/api/export/backup" className="btn">
            Скачать полный бэкап (JSON)
          </a>
        </div>
      </Card>
      <Card title="Выгрузить в таблицы">
        <div className="grid gap-2 sm:grid-cols-2">
          {TYPES.map(([k, l]) => (
            <div key={k} className="flex items-center justify-between rounded-xl border border-slate-100 p-3 text-sm dark:border-slate-800">
              <span>{l}</span>
              <span className="flex gap-1"><a className="btn btn-sm" href={"/api/export/" + k + "?format=xlsx"}>Excel</a>{k !== "full" && <a className="btn-sec btn-sm" href={"/api/export/" + k + "?format=csv"}>CSV</a>}</span>
            </div>
          ))}
        </div>
      </Card>
      <Card title="Перенос договоров из тетради или Excel">
        <p className="muted mb-3 text-sm">Заполните шаблон (CSV, разделитель «;») и загрузите. Для каждого договора создаётся график, уже внесённые деньги учитываются как «оплачено до переноса» — остатки сойдутся с вашими записями. Клиенты с тем же телефоном не дублируются.</p>
        <form action={importContracts} className="flex flex-wrap items-center gap-2">
          <input type="file" name="file" accept=".csv,text/csv" required className="max-w-full text-sm" />
          <SubmitButton>Импортировать</SubmitButton>
          <a href="/api/export/import-template" className="btn-sec">Скачать шаблон</a>
        </form>
        <p className="muted mt-3 text-xs">Колонки: ФИО, Телефон, Паспорт, Адрес, Товар, Цена, Закупка, Взнос, Наценка (суммой, ₽), Срок (мес.), Дата договора, Первый платёж, Оплачено (₽, кроме взноса). Даты — ДД.ММ.ГГГГ.</p>
      </Card>
    </div>
  );
}
