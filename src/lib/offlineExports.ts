// Чистые клиентские генераторы экспортов (Excel CSV + печатный PDF договора мурабахи) — 100% офлайн.
import { formatRub } from "./money";
import type { OfflineClient, OfflineContract, OfflineOrgMeta, OfflineSnapshot } from "./offlineSyncPure";

function escapeCsvCell(value: unknown): string {
  const raw = value == null ? "" : String(value);
  // Нейтрализация CSV-инъекций формул (=, +, -, @) в текстовых ячейках
  const safe = /^[=+\-@]/.test(raw) && !/^-?\d+([.,]\d+)?$/.test(raw) ? "'" + raw : raw;
  if (/[;"\r\n]/.test(safe)) {
    return '"' + safe.replace(/"/g, '""') + '"';
  }
  return safe;
}

function rubNumber(kopecks: number): string {
  return (kopecks / 100).toFixed(2).replace(".", ",");
}

function csvRow(cells: unknown[]): string {
  return cells.map(escapeCsvCell).join(";");
}

/**
 * Формирует UTF-8 BOM CSV-файл для Excel с кассами, договорами, клиентами и чёрным списком
 * прямо из локального снимка (без интернета).
 */
export function buildOfflineCsvExport(snapshot: OfflineSnapshot): string {
  const lines: string[] = [];

  lines.push(csvRow(["ГораСчёт — Офлайн-выгрузка", snapshot.orgName, snapshot.syncedAt.slice(0, 10)]));
  lines.push("");

  // 1. Кассы
  lines.push(csvRow(["=== КАССЫ ==="]));
  lines.push(csvRow(["Касса", "Остаток (₽)"]));
  for (const b of snapshot.cashboxes) {
    lines.push(csvRow([b.name, rubNumber(b.balance)]));
  }
  lines.push("");

  // 2. Договоры
  lines.push(csvRow(["=== ДОГОВОРЫ ==="]));
  lines.push(
    csvRow([
      "Номер",
      "Клиент",
      "Телефон",
      "Товар",
      "Статус",
      "Итого (₽)",
      "Оплачено (₽)",
      "Остаток (₽)",
      "Просрочка (₽)",
      "Дней просрочки",
      "Ближайший платёж",
    ]),
  );
  const prefix = snapshot.org?.contractPrefix ?? "Д-";
  for (const c of snapshot.contracts) {
    lines.push(
      csvRow([
        `${prefix}${c.number}`,
        c.clientName,
        c.clientPhone,
        c.productName,
        c.status === "ACTIVE" ? "Активный" : c.status === "CLOSED" ? "Закрыт" : c.status,
        rubNumber(c.totalAmount),
        rubNumber(c.paidAmount),
        rubNumber(c.remainingAmount),
        rubNumber(c.overdueAmount),
        c.daysOverdue,
        c.nextDueDate ?? "",
      ]),
    );
  }
  lines.push("");

  // 3. Клиенты
  lines.push(csvRow(["=== КЛИЕНТЫ ==="]));
  lines.push(csvRow(["ФИО", "Телефон", "Адрес", "Заметка"]));
  for (const cl of snapshot.clients) {
    lines.push(csvRow([cl.fullName, cl.phone, cl.address ?? "", cl.note ?? ""]));
  }

  // 4. Чёрный список
  if (snapshot.blacklist && snapshot.blacklist.length > 0) {
    lines.push("");
    lines.push(csvRow(["=== ЧЁРНЫЙ СПИСОК ==="]));
    lines.push(csvRow(["ФИО", "Телефон", "Причина", "Дата"]));
    for (const bl of snapshot.blacklist) {
      lines.push(csvRow([bl.fullName ?? "", bl.phone ?? "", bl.reason, bl.createdAt.slice(0, 10)]));
    }
  }

  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}

export function escapeHtml(str: string | null | undefined): string {
  if (!str) return "";
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatDateRu(iso: string | null | undefined): string {
  if (!iso) return "—";
  const parts = iso.slice(0, 10).split("-");
  if (parts.length !== 3) return escapeHtml(iso);
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

/**
 * Генерирует самодостаточный HTML-документ договора купли-продажи в рассрочку (мурабаха)
 * для печати / сохранения в PDF прямо на телефоне в авиарежиме.
 */
export function buildOfflineContractPrintHtml(params: {
  org?: OfflineOrgMeta;
  orgName: string;
  contract: OfflineContract;
  client?: OfflineClient;
}): string {
  const { org, orgName, contract, client } = params;
  const prefix = org?.contractPrefix ?? "Д-";
  const title = `Договор рассрочки (мурабаха) №${prefix}${contract.number}`;
  const sellerName = org?.legalName || org?.name || orgName;
  const city = org?.city || "";
  const startDateRu = formatDateRu(contract.startDate);

  const scheduleRows = (contract.schedule ?? [])
    .map((item, idx) => {
      const paid = item.paidAmount >= item.amount && item.amount > 0;
      const status = paid ? "Оплачен" : item.paidAmount > 0 ? "Частично" : "К оплате";
      return `<tr>
        <td>${idx + 1}</td>
        <td>${formatDateRu(item.dueDate)}</td>
        <td class="num">${escapeHtml(formatRub(item.amount))}</td>
        <td class="num">${escapeHtml(formatRub(item.paidAmount))}</td>
        <td>${status}</td>
      </tr>`;
    })
    .join("");

  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title)}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f241b; background: #fff; margin: 0; padding: 20px; line-height: 1.45; font-size: 13px; }
  .toolbar { display: flex; gap: 10px; justify-content: flex-end; margin-bottom: 16px; }
  .btn { background: #059669; color: #fff; border: 0; border-radius: 10px; padding: 10px 16px; font-weight: 600; cursor: pointer; font-size: 13px; }
  .btn-sec { background: #eef6f2; color: #0f241b; }
  h1 { font-size: 18px; margin: 0 0 4px; text-align: center; }
  .sub { text-align: center; color: #4a6659; font-size: 12px; margin-bottom: 18px; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 16px; }
  .box { border: 1px solid #d5e5dd; border-radius: 10px; padding: 10px 12px; }
  .box h2 { margin: 0 0 6px; font-size: 12px; text-transform: uppercase; letter-spacing: .04em; color: #059669; }
  .row { display: flex; justify-content: space-between; gap: 8px; padding: 3px 0; border-bottom: 1px dashed #e6efe9; }
  .row:last-child { border-bottom: 0; }
  .k { color: #4a6659; }
  .v { font-weight: 600; text-align: right; }
  table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 12px; }
  th, td { border: 1px solid #d5e5dd; padding: 6px 8px; text-align: left; }
  th { background: #eef6f2; font-weight: 600; }
  td.num { text-align: right; white-space: nowrap; }
  .signs { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-top: 28px; }
  .sign-line { border-top: 1px solid #0f241b; margin-top: 32px; padding-top: 4px; font-size: 11px; color: #4a6659; }
  @media print { .toolbar { display: none !important; } body { padding: 0; } }
</style>
</head>
<body>
  <div class="toolbar">
    <button class="btn" onclick="window.print()">Печать / Сохранить PDF</button>
    <button class="btn btn-sec" onclick="window.close()">Закрыть</button>
  </div>
  <h1>${escapeHtml(title)}</h1>
  <div class="sub">${city ? escapeHtml(city) + " · " : ""}Дата оформления: ${startDateRu}</div>

  <div class="grid">
    <div class="box">
      <h2>Продавец</h2>
      <div><strong>${escapeHtml(sellerName)}</strong></div>
      ${org?.phone ? `<div>Тел.: ${escapeHtml(org.phone)}</div>` : ""}
    </div>
    <div class="box">
      <h2>Покупатель</h2>
      <div><strong>${escapeHtml(client?.fullName || contract.clientName)}</strong></div>
      <div>Тел.: ${escapeHtml(client?.phone || contract.clientPhone)}</div>
      ${client?.address ? `<div>Адрес: ${escapeHtml(client.address)}</div>` : ""}
    </div>
  </div>

  <div class="box">
    <h2>Условия договора мурабахи</h2>
    <div class="row"><span class="k">Товар</span><span class="v">${escapeHtml(contract.productName)}</span></div>
    ${contract.price != null ? `<div class="row"><span class="k">Цена товара</span><span class="v">${escapeHtml(formatRub(contract.price))}</span></div>` : ""}
    ${contract.markup != null ? `<div class="row"><span class="k">Торговая наценка</span><span class="v">${escapeHtml(formatRub(contract.markup))}</span></div>` : ""}
    <div class="row"><span class="k">Итоговая сумма договора</span><span class="v">${escapeHtml(formatRub(contract.totalAmount))}</span></div>
    ${contract.downPayment != null ? `<div class="row"><span class="k">Первый взнос</span><span class="v">${escapeHtml(formatRub(contract.downPayment))}</span></div>` : ""}
    <div class="row"><span class="k">Оплачено</span><span class="v">${escapeHtml(formatRub(contract.paidAmount))}</span></div>
    <div class="row"><span class="k">Остаток к оплате</span><span class="v">${escapeHtml(formatRub(contract.remainingAmount))}</span></div>
    ${contract.months != null ? `<div class="row"><span class="k">Срок рассрочки</span><span class="v">${contract.months} мес.</span></div>` : ""}
    <div class="row"><span class="k">Ежемесячный платёж</span><span class="v">${escapeHtml(formatRub(contract.monthlyPayment))}</span></div>
  </div>

  ${
    scheduleRows
      ? `<h2 style="font-size:13px;margin:16px 0 4px;">График платежей</h2>
  <table>
    <thead><tr><th>№</th><th>Дата</th><th>Платёж</th><th>Оплачено</th><th>Статус</th></tr></thead>
    <tbody>${scheduleRows}</tbody>
  </table>`
      : ""
  }

  <div class="signs">
    <div>
      <div><strong>Продавец:</strong> ${escapeHtml(sellerName)}</div>
      <div class="sign-line">Подпись / М.П.</div>
    </div>
    <div>
      <div><strong>Покупатель:</strong> ${escapeHtml(client?.fullName || contract.clientName)}</div>
      <div class="sign-line">Подпись покупателя</div>
    </div>
  </div>
</body>
</html>`;
}
