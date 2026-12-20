"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Badge, Card, Field } from "@/components/ui";

const FORMAT_OPTIONS = [
  { code: "JSON", label: "JSON (полный снимок)" },
  { code: "EXCEL", label: "Excel (.xlsx)" },
  { code: "1C", label: "1С (.xml)" },
];

export function TelegramBackupCard(props: {
  enabled: boolean;
  chatId: string;
  schedule: string;
  hour: number;
  formats: string[];
  hasBackupBotToken: boolean;
  hasOrgBotToken: boolean;
  hasOwnerChatId: boolean;
  lastSentLabel: string | null;
  lastError: string | null;
}) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(props.enabled);
  const [chatId, setChatId] = useState(props.chatId);
  const [schedule, setSchedule] = useState(props.schedule);
  const [hour, setHour] = useState(props.hour);
  const [formats, setFormats] = useState<string[]>(props.formats.length ? props.formats : ["JSON"]);
  const toggleFormat = (f: string, on: boolean) => setFormats((prev) => (on ? FORMAT_OPTIONS.map((o) => o.code).filter((c) => c === f || prev.includes(c)) : prev.filter((c) => c !== f)));
  const [botToken, setBotToken] = useState("");
  const [clearToken, setClearToken] = useState(false);
  const [hasToken, setHasToken] = useState(props.hasBackupBotToken);
  const [busy, setBusy] = useState<"save" | "send" | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const save = async () => {
    if (!formats.length) { setMsg({ ok: false, text: "Выберите хотя бы один формат бэкапа" }); return; }
    setBusy("save");
    setMsg(null);
    try {
      const res = await fetch("/api/settings/telegram-backup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled, chatId, schedule, hour, botToken, clearBotToken: clearToken, formats }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; hasBackupBotToken?: boolean };
      if (!res.ok || !data.ok) {
        setMsg({ ok: false, text: data.error ?? "Не удалось сохранить настройки" });
        return;
      }
      setHasToken(Boolean(data.hasBackupBotToken));
      setBotToken("");
      setClearToken(false);
      setMsg({ ok: true, text: "Настройки сохранены" });
      router.refresh();
    } catch {
      setMsg({ ok: false, text: "Ошибка сети при сохранении" });
    } finally {
      setBusy(null);
    }
  };

  const sendNow = async () => {
    if (!formats.length) { setMsg({ ok: false, text: "Выберите хотя бы один формат бэкапа" }); return; }
    setBusy("send");
    setMsg(null);
    try {
      const res = await fetch("/api/export/backup/telegram", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ formats }) });
      const data = (await res.json()) as { ok?: boolean; error?: string; filename?: string; stats?: { clients: number; contracts: number; payments: number } };
      if (!res.ok || !data.ok) {
        setMsg({ ok: false, text: data.error ?? "Не удалось отправить бэкап" });
      } else {
        setMsg({ ok: true, text: "Бэкап отправлен в Telegram: " + (data.filename ?? "") + (data.stats ? " (клиентов " + data.stats.clients + ", договоров " + data.stats.contracts + ", платежей " + data.stats.payments + ")" : "") });
      }
      router.refresh();
    } catch {
      setMsg({ ok: false, text: "Ошибка сети при отправке" });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card
      title="Бэкап в Telegram"
      actions={enabled && schedule !== "MANUAL" ? <Badge tone="green">Автоотправка включена</Badge> : <Badge>Выключено</Badge>}
    >
      <p className="muted mb-3 text-sm">
        Данные вашей компании в форматах JSON, Excel (.xlsx) и 1С (.xml) — без паролей и токенов — могут автоматически приходить в ваш Telegram по расписанию или по кнопке.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> Автоматически отправлять бэкапы в Telegram
        </label>
        <Field label="Chat ID в Telegram">
          <input className="input" value={chatId} onChange={(e) => setChatId(e.target.value)} placeholder={props.hasOwnerChatId ? "Пусто — ваш Chat ID из «Безопасности»" : "Например 123456789 или -100…"} inputMode="text" />
          <span className="muted mt-1 block text-xs">Личный ID, группа или канал (бот должен быть добавлен туда). Если оставить пустым — возьмётся Chat ID владельца, если он настроен.</span>
        </Field>
        <Field label="Токен бота (необязательно)">
          <input className="input" type="password" autoComplete="off" value={botToken} onChange={(e) => setBotToken(e.target.value)} placeholder={hasToken ? "Сохранён — введите новый, чтобы заменить" : props.hasOrgBotToken ? "Пусто — бот компании для напоминаний" : "123456:ABC…"} />
          <span className="muted mt-1 block text-xs">
            {hasToken ? "Отдельный бот для бэкапов: сохранён." : props.hasOrgBotToken ? "Если пусто, используется основной Telegram-бот компании." : "Основной бот компании не подключён — укажите токен бота из @BotFather."}
          </span>
          {hasToken && (
            <label className="mt-1 flex items-center gap-2 text-xs">
              <input type="checkbox" checked={clearToken} onChange={(e) => setClearToken(e.target.checked)} /> Удалить сохранённый токен
            </label>
          )}
        </Field>
        <Field label="Расписание">
          <select className="input" value={schedule} onChange={(e) => setSchedule(e.target.value)}>
            <option value="EVERY_6H">Каждые 6 часов</option>
            <option value="EVERY_12H">Каждые 12 часов</option>
            <option value="DAILY">Каждый день</option>
            <option value="WEEKLY">Каждую неделю (пн)</option>
            <option value="MANUAL">Только вручную</option>
          </select>
        </Field>
        <Field label="Время отправки (МСК)">
          <select className="input" value={hour} onChange={(e) => setHour(Number(e.target.value))} disabled={schedule !== "DAILY" && schedule !== "WEEKLY"}>
            {Array.from({ length: 24 }, (_, h) => (
              <option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>
            ))}
          </select>
          {(schedule === "EVERY_6H" || schedule === "EVERY_12H") && (
            <span className="muted mt-1 block text-xs">Отправка идёт автоматически каждые {schedule === "EVERY_6H" ? "6" : "12"} ч с момента последнего бэкапа.</span>
          )}
        </Field>
        <Field label="Форматы файлов">
          <div className="flex flex-col gap-1">
            {FORMAT_OPTIONS.map((o) => (
              <label key={o.code} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={formats.includes(o.code)} onChange={(e) => toggleFormat(o.code, e.target.checked)} /> {o.label}
              </label>
            ))}
          </div>
          <span className="muted mt-1 block text-xs">Каждый выбранный формат приходит отдельным файлом. «Отправить сейчас» использует отмеченные галочки.</span>
        </Field>
      </div>
      <p className="muted mt-3 text-sm">
        Последняя отправка: {props.lastSentLabel ? props.lastSentLabel + " МСК" : "Ещё не отправлялся"}
      </p>
      {props.lastError && <p className="mt-1 text-sm text-red-600">Последняя ошибка: {props.lastError}</p>}
      {msg && !(!msg.ok && props.lastError && msg.text === props.lastError) && <p className={"mt-2 text-sm " + (msg.ok ? "text-emerald-700" : "text-red-600")}>{msg.text}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="btn btn-sm" onClick={save} disabled={busy !== null}>{busy === "save" ? "Сохраняю…" : "Сохранить настройки"}</button>
        <button type="button" className="btn-sec btn-sm" onClick={sendNow} disabled={busy !== null}>{busy === "send" ? "Отправляю…" : "Отправить в Telegram сейчас"}</button>
      </div>
    </Card>
  );
}
