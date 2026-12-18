import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { PageHeader, Card, Field } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { MonthsPicker } from "@/components/MonthsPicker";
import { createManualApplication } from "../actions";

export const metadata = { title: "Новая заявка" };

export default async function NewApplication({ searchParams }: { searchParams: Promise<{ err?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser(["OWNER", "MANAGER"]);
  const tariffs = await prisma.tariff.findMany({ where: { orgId: u.orgId, active: true } });
  return (
    <div className="max-w-3xl">
      <Flash err={sp.err} />
      <PageHeader title="Новая заявка" subtitle="Заявка проверяется по чёрному списку и получает оценку риска" />
      <Card>
        <form action={createManualApplication} className="grid gap-3 sm:grid-cols-2">
          <Field label="ФИО *" className="sm:col-span-2"><input name="fullName" required className="input" /></Field>
          <Field label="Телефон *"><input name="phone" required className="input" /></Field>
          <Field label="Паспорт"><input name="passport" className="input" /></Field>
          <Field label="Доход в месяц, ₽"><input name="monthlyIncome" inputMode="decimal" className="input" /></Field>
          <Field label="Место работы"><input name="workplace" className="input" /></Field>
          <Field label="Адрес" className="sm:col-span-2"><input name="address" className="input" /></Field>
          <Field label="Товар *" className="sm:col-span-2"><input name="productName" required className="input" /></Field>
          <Field label="Цена, ₽ *"><input name="price" required inputMode="decimal" className="input" /></Field>
          <Field label="Первый взнос, ₽"><input name="downPayment" inputMode="decimal" className="input" /></Field>
          <div className="sm:col-span-2"><MonthsPicker name="termMonths" label="Срок, мес. *" defaultValue={6} /></div>
          <Field label="Тариф"><select name="tariffId" className="input"><option value="">По умолчанию / автоматически</option>{tariffs.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
          <Field label="Или своя наценка за срок, %"><input name="markupPercent" inputMode="decimal" className="input" /></Field>
          {[1, 2].map((i) => (
            <div key={i} className="grid gap-2 sm:col-span-2 sm:grid-cols-3">
              <input name={"g" + i + "_name"} placeholder={"Поручитель " + i + ": ФИО"} className="input" />
              <input name={"g" + i + "_phone"} placeholder="Телефон" className="input" />
              <input name={"g" + i + "_relation"} placeholder="Кем приходится" className="input" />
            </div>
          ))}
          <Field label="Комментарий" className="sm:col-span-2"><textarea name="note" rows={2} className="input" /></Field>
          <div className="sm:col-span-2"><SubmitButton>Создать заявку</SubmitButton></div>
        </form>
      </Card>
    </div>
  );
}
