"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Badge, Card, Field } from "@/components/ui";

export function TelegramBackupCard(props: {
  enabled: boolean;
  chatId: string;
  schedule: string;
  hour: number;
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
  const [botToken, setBotToken] = useState("");
  const [clearToken, setClearToken] = useState(false);
  const [hasToken, setHasToken] = useState(props.hasBackupBotToken);
  const [busy, setBusy] = useState<"save" | "send" | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const save = async () => {
    setBusy("save");
    setMsg(null);
    try {
      const res = await fetch("/api/settings/telegram-backup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled, chatId, schedule, hour, botToken, clearBotToken: clearToken }),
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
    setBusy("send");
    setMsg(null);
    try {
      const res = await fetch("/api/export/backup/telegram", { method: "POST" });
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
        Полный снимок данных вашей компании (JSON, без паролей и токенов) может автоматически приходить в ваш Telegram по расписанию или по кнопке.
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
            <option value="DAILY">Каждый день</option>
            <option value="WEEKLY">Раз в неделю (пн)</option>
            <option value="MANUAL">Только вручную</option>
          </select>
        </Field>
        <Field label="Время отправки (МСК)">
          <select className="input" value={hour} onChange={(e) => setHour(Number(e.target.value))} disabled={schedule === "MANUAL"}>
            {Array.from({ length: 24 }, (_, h) => (
              <option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>
            ))}
          </select>
        </Field>
      </div>
      <p className="muted mt-3 text-sm">
        Последняя отправка: {props.lastSentLabel ? props.lastSentLabel + " МСК" : "Ещё не отправлялся"}
      </p>
      {props.lastError && <p className="mt-1 text-sm text-red-600">Последняя ошибка: {props.lastError}</p>}
      {msg && <p className={"mt-2 text-sm " + (msg.ok ? "text-emerald-700" : "text-red-600")}>{msg.text}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="btn btn-sm" onClick={save} disabled={busy !== null}>{busy === "save" ? "Сохраняю…" : "Сохранить настройки"}</button>
        <button type="button" className="btn-sec btn-sm" onClick={sendNow} disabled={busy !== null}>{busy === "send" ? "Отправляю…" : "Отправить в Telegram сейчас"}</button>
      </div>
    </Card>
  );
}
