import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { PageHeader, Card } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { RuPhoneInput } from "@/components/RuPhoneInput";
import { SubmitButton } from "@/components/SubmitButton";
import { createManualApplication } from "../actions";

export const metadata = { title: "Новая заявка" };

export default async function NewApplicationPage({ searchParams }: { searchParams: Promise<{ err?: string }> }) {
  const sp = await searchParams;
  await requireUser(["OWNER", "MANAGER"]);

  return (
    <div>
      <Flash err={sp.err} />
      <PageHeader
        title="Новая заявка"
        subtitle="Автоматический расчёт платежа, скоринг и проверка по чёрному списку"
        actions={<Link href="/applications" className="btn-sec">К списку</Link>}
      />
      <Card>
        <form action={createManualApplication} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label">ФИО заявителя *</label>
              <input name="fullName" required className="input" placeholder="Иванов Иван Иванович" />
            </div>
            <div>
              <label className="label">Телефон *</label>
              <RuPhoneInput name="phone" required />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="label">Товар *</label>
              <input name="productName" required className="input" placeholder="Например, iPhone 16" />
            </div>
            <div>
              <label className="label">Цена товара, ₽ *</label>
              <input name="price" inputMode="decimal" required className="input" placeholder="50000" />
            </div>
            <div>
              <label className="label">Первый взнос, ₽</label>
              <input name="downPayment" inputMode="decimal" defaultValue="0" className="input" />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="label">Срок, мес. *</label>
              <input name="termMonths" type="number" min="1" max="60" defaultValue="6" required className="input" />
            </div>
            <div>
              <label className="label">Наценка за весь срок, %</label>
              <input name="markupBp" inputMode="decimal" placeholder="15 (по умолчанию)" className="input" />
            </div>
            <div>
              <label className="label">Доход в месяц, ₽</label>
              <input name="monthlyIncome" inputMode="decimal" className="input" placeholder="Для скоринга" />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="label">Паспорт</label>
              <input name="passport" className="input" />
            </div>
            <div>
              <label className="label">Адрес</label>
              <input name="address" className="input" />
            </div>
            <div>
              <label className="label">Место работы</label>
              <input name="workplace" className="input" />
            </div>
          </div>

          <div>
            <label className="label">Комментарий</label>
            <input name="note" className="input" />
          </div>

          <SubmitButton>Сохранить заявку</SubmitButton>
        </form>
      </Card>
    </div>
  );
}
