import Link from "next/link";
import { PublicHeader } from "@/components/PublicHeader";
import { appUrl } from "@/lib/url";

export const dynamic = "force-dynamic";

export const metadata = { title: "API для разработчиков — Горасчёт", description: "Приём заявок на рассрочку из сайта, 1С и CRM: REST API, вебхуки с подписью HMAC." };

function Code({ children }: { children: string }) {
  return <pre className="overflow-x-auto rounded-xl bg-slate-900 p-4 text-xs leading-relaxed text-slate-100"><code>{children}</code></pre>;
}

const ERRORS: [string, string, string][] = [
  ["400", "validation_failed", "Неверное тело запроса; в message — какое поле"],
  ["401", "unauthorized", "Нет ключа, ключ отозван или истёк"],
  ["402", "subscription_locked", "Подписка организации закончилась"],
  ["403", "forbidden_scope / ip_not_allowed", "Не хватает прав ключа или запрос не с разрешённого IP"],
  ["404", "not_found", "Заявка не найдена (или создана другим ключом)"],
  ["409", "application_exists", "Заявка с таким external_id уже есть — в ответе её id"],
  ["409", "application_closed", "Отозвать нельзя: решение уже принято"],
  ["413", "payload_too_large", "Тело больше 256 КБ"],
  ["422", "conflict", "Idempotency-Key повторён с другим телом"],
  ["429", "rate_limited", "Больше 120 запросов в минуту; смотрите Retry-After"],
];

export default function Developers() {
  const base = appUrl("/api/v1");
  return (
    <div className="min-h-screen">
      <PublicHeader />
      <main className="page-enter mx-auto max-w-4xl space-y-8 px-4 py-10">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">API для разработчиков</h1>
          <p className="muted mt-2">Передавайте заявки на рассрочку с сайта, из 1С или CRM прямо в Горасчёт и получайте решение вебхуком. Доступно на тарифах «Про» и «Сеть».</p>
          <p className="mt-2 text-sm">Спецификация OpenAPI: <a className="link" href="/api/v1/openapi.json">/api/v1/openapi.json</a></p>
        </div>

        <section className="card space-y-3">
          <h2 className="text-lg font-semibold">1. Ключ и авторизация</h2>
          <p className="text-sm">Владелец создаёт ключ в «Настройки → API и вебхуки». Ключ показывается один раз, в базе хранится только его хеш. Можно ограничить срок действия и список IP.</p>
          <ul className="muted list-inside list-disc text-sm"><li><b>applications:read</b> — чтение своих заявок</li><li><b>applications:write</b> — создание и отзыв (включает чтение)</li></ul>
          <Code>{"curl " + base + "/me \\\n  -H \"Authorization: Bearer gr_live_…\""}</Code>
        </section>

        <section className="card space-y-3">
          <h2 className="text-lg font-semibold">2. Создать заявку</h2>
          <p className="text-sm">Все суммы — <b>целые копейки</b>. Товаров — до 100, поручителей — до 2. Если тариф не указан, применяется тариф по умолчанию организации; своя наценка учитывается, когда тарифа нет или выбранный тариф это разрешает. Наценка фиксируется и больше не меняется — никаких процентов и штрафов.</p>
          <Code>{"curl -X POST " + base + "/applications \\\n  -H \"Authorization: Bearer gr_live_…\" \\\n  -H \"Content-Type: application/json\" \\\n  -H \"Idempotency-Key: 6f1c…\" \\\n  -d '{\n    \"external_id\": \"order-1042\",\n    \"applicant\": { \"full_name\": \"Иванов Иван\", \"phone\": \"+79001234567\", \"monthly_income\": 9000000 },\n    \"deal\": {\n      \"items\": [{ \"product_name\": \"Холодильник\", \"quantity\": 1, \"purchase_price\": 4500000 }],\n      \"down_payment\": 1000000,\n      \"months\": 6\n    },\n    \"guarantors\": [{ \"full_name\": \"Петров Пётр\", \"phone\": \"+79007654321\", \"relation\": \"брат\" }]\n  }'"}</Code>
          <p className="muted text-sm">Повтор с тем же <code>Idempotency-Key</code> в течение суток вернёт тот же ответ без новой заявки. Повтор <code>external_id</code> даст 409 с id уже созданной заявки.</p>
        </section>

        <section className="card space-y-3">
          <h2 className="text-lg font-semibold">3. Получить и отозвать</h2>
          <Code>{"GET  /applications?status=new,in_review&limit=50&cursor=…\nGET  /applications/{id}\nPOST /applications/{id}/cancel   { \"note\": \"клиент передумал\" }"}</Code>
          <p className="muted text-sm">Статусы: new → in_review / needs_info → approved / rejected → contracted; cancelled — отозвана. Отозвать можно, пока решение не принято. Список листается курсором <code>next_cursor</code>.</p>
        </section>

        <section className="card space-y-3">
          <h2 className="text-lg font-semibold">4. Вебхуки</h2>
          <p className="text-sm">Добавьте адрес в настройках — получите секрет (показывается один раз). События: <code>application.created</code>, <code>application.status_changed</code>, <code>application.contracted</code>, <code>ping</code>. События одного адреса приходят по порядку; при ошибке повторяем через 1, 5, 30, 120 и 720 минут. Можно включить Basic-авторизацию.</p>
          <Code>{"X-Goraschet-Event: application.status_changed\nX-Goraschet-Signature: t=1765880000,v1=<hex>\n\n{ \"id\": \"evt_…\", \"type\": \"application.status_changed\", \"created_at\": \"…\",\n  \"data\": { \"application_id\": \"…\", \"external_id\": \"order-1042\", \"from\": \"in_review\", \"to\": \"approved\" } }"}</Code>
          <p className="text-sm">Проверка подписи (Node.js):</p>
          <Code>{"const [t, v1] = header.split(\",\").map((p) => p.split(\"=\")[1]);\nconst expected = crypto.createHmac(\"sha256\", secret).update(t + \".\" + rawBody).digest(\"hex\");\nconst valid = crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(v1))\n  && Math.abs(Date.now() / 1000 - Number(t)) < 300;"}</Code>
        </section>

        <section className="card space-y-3">
          <h2 className="text-lg font-semibold">5. Витрина без программирования</h2>
          <p className="text-sm">Если API не нужен — включите витрину: страница <code>/apply/&lt;код&gt;</code> с каталогом и расчётом платежа, ссылка и QR-код для зала. Заявки приходят в раздел «Заявки».</p>
        </section>

        <section className="card">
          <h2 className="mb-3 text-lg font-semibold">Ошибки</h2>
          <p className="muted mb-3 text-sm">Формат: <code>{"{ \"error\": { \"code\": \"…\", \"message\": \"…\" } }"}</code></p>
          <div className="overflow-x-auto"><table className="tbl"><thead><tr><th>HTTP</th><th>code</th><th>Когда</th></tr></thead><tbody>{ERRORS.map(([s, c, d]) => <tr key={s + c}><td>{s}</td><td><code>{c}</code></td><td>{d}</td></tr>)}</tbody></table></div>
        </section>
        <p className="muted text-center text-sm"><Link className="link" href="/register">Зарегистрироваться</Link> · <Link className="link" href="/">На главную</Link></p>
      </main>
    </div>
  );
}
