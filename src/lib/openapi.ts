// Описание публичного API v1 в формате OpenAPI 3.1 (отдаётся по /api/v1/openapi.json).
export function openApiSpec(baseUrl: string) {
  const err = { $ref: "#/components/schemas/Error" };
  const person = {
    type: "object", required: ["full_name", "phone"],
    properties: {
      full_name: { type: "string", minLength: 3 }, phone: { type: "string", example: "+79001234567" },
      monthly_income: { type: "integer", description: "В копейках" }, passport_series: { type: "string" }, passport_number: { type: "string" },
      address: { type: "string" }, workplace: { type: "string" },
    },
  };
  const errResp = (d: string) => ({ description: d, content: { "application/json": { schema: err } } });
  return {
    openapi: "3.1.0",
    info: { title: "ГораСчёт API", version: "1.0.0", description: "Приём заявок на рассрочку из внешних систем (сайт, 1С, CRM). Все суммы — целые копейки." },
    servers: [{ url: baseUrl + "/api/v1" }],
    security: [{ bearer: [] }],
    components: {
      securitySchemes: { bearer: { type: "http", scheme: "bearer", description: "Ключ вида gr_live_… из «Настройки → API»" } },
      schemas: {
        Error: { type: "object", properties: { error: { type: "object", properties: { code: { type: "string", enum: ["unauthorized", "forbidden_scope", "ip_not_allowed", "subscription_locked", "not_found", "validation_failed", "application_exists", "application_closed", "conflict", "payload_too_large", "rate_limited", "internal"] }, message: { type: "string" } } } } },
        Person: person,
        ApplicationCreate: {
          type: "object", required: ["applicant", "deal"],
          properties: {
            external_id: { type: "string", description: "Ваш ID; уникален в пределах ключа (повтор → 409)" },
            applicant: { $ref: "#/components/schemas/Person" },
            deal: {
              type: "object", required: ["months"],
              properties: {
                product_name: { type: "string" }, purchase_price: { type: "integer" },
                items: { type: "array", maxItems: 100, items: { type: "object", required: ["product_name", "quantity", "purchase_price"], properties: { external_id: { type: "string" }, product_name: { type: "string" }, quantity: { type: "integer", minimum: 1 }, purchase_price: { type: "integer" } } } },
                down_payment: { type: "integer", default: 0 }, months: { type: "integer", minimum: 1, maximum: 120 },
                tariff_id: { type: "string" }, markup_percent: { type: "number", description: "Своя наценка: применяется, если тариф не задан и нет тарифа по умолчанию, или выбран тариф, разрешающий изменение" },
              },
            },
            guarantors: { type: "array", maxItems: 2, items: { allOf: [{ $ref: "#/components/schemas/Person" }, { type: "object", properties: { relation: { type: "string" } } }] } },
            meta: { type: "object", additionalProperties: true },
          },
        },
        Application: {
          type: "object",
          properties: {
            id: { type: "string" }, external_id: { type: ["string", "null"] },
            status: { type: "string", enum: ["new", "in_review", "needs_info", "approved", "rejected", "contracted", "cancelled"] },
            source: { type: "string" }, applicant: { type: "object" }, deal: { type: "object" }, guarantors: { type: "array" },
            decision: { type: "object", properties: { outcome: { type: ["string", "null"], enum: ["approved", "rejected", "cancelled", null] }, reason_code: { type: ["string", "null"] }, decided_at: { type: ["string", "null"] }, expires_at: { type: ["string", "null"] } } },
            contract: { type: ["object", "null"], properties: { id: { type: "string" }, number: { type: "integer" } } },
            created_at: { type: "string", format: "date-time" },
          },
        },
      },
    },
    paths: {
      "/me": { get: { summary: "Проверка ключа", responses: { 200: { description: "Организация и ключ" }, 401: errResp("Неверный ключ") } } },
      "/applications": {
        get: {
          summary: "Список заявок этого ключа",
          parameters: [
            { name: "status", in: "query", schema: { type: "string" }, description: "Через запятую: new,in_review,…" },
            { name: "limit", in: "query", schema: { type: "integer", maximum: 100, default: 50 } },
            { name: "cursor", in: "query", schema: { type: "string" } },
          ],
          responses: { 200: { description: "data[] и next_cursor" } },
        },
        post: {
          summary: "Создать заявку",
          parameters: [{ name: "Idempotency-Key", in: "header", schema: { type: "string" }, description: "Повтор с тем же ключом вернёт сохранённый ответ (24 часа)" }],
          requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/ApplicationCreate" } } } },
          responses: { 201: { description: "Создана", content: { "application/json": { schema: { $ref: "#/components/schemas/Application" } } } }, 400: errResp("Ошибка валидации"), 409: errResp("external_id уже есть"), 413: errResp("Больше 256 КБ"), 429: errResp("Лимит запросов") },
        },
      },
      "/applications/{id}": { get: { summary: "Заявка", parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { 200: { description: "Заявка", content: { "application/json": { schema: { $ref: "#/components/schemas/Application" } } } }, 404: errResp("Не найдена") } } },
      "/applications/{id}/cancel": { post: { summary: "Отозвать заявку (пока решение не принято)", parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], requestBody: { content: { "application/json": { schema: { type: "object", properties: { note: { type: "string" } } } } } }, responses: { 200: { description: "Отозвана" }, 409: errResp("Решение уже принято") } } },
    },
    webhooks: {
      application: { post: { summary: "События: application.created, application.status_changed, application.contracted, ping. Подпись: X-Goraschet-Signature: t=<unix>,v1=<hex HMAC-SHA256(secret, t + '.' + body)>", requestBody: { content: { "application/json": { schema: { type: "object", properties: { id: { type: "string" }, type: { type: "string" }, created_at: { type: "string" }, data: { type: "object" } } } } } }, responses: { 200: { description: "Любой 2xx — доставлено" } } } },
    },
  };
}
