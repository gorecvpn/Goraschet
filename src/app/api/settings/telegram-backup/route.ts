import { NextResponse } from "next/server";
import { validateBackupFormats } from "@/lib/backupFormats";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { audit } from "@/lib/audit";

export const dynamic = "force-dynamic";

const SCHEDULES = ["EVERY_6H", "EVERY_12H", "DAILY", "WEEKLY", "MANUAL"];

export async function POST(req: Request) {
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ ok: false, error: "Требуется вход" }, { status: 401 });
  if (u.role !== "OWNER") return NextResponse.json({ ok: false, error: "Доступно только владельцу компании" }, { status: 403 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ ok: false, error: "Некорректный запрос" }, { status: 400 });
  const enabled = body.enabled === true;
  const schedule = String(body.schedule ?? "DAILY");
  if (!SCHEDULES.includes(schedule)) return NextResponse.json({ ok: false, error: "Неверное расписание" }, { status: 400 });
  const hour = Number(body.hour);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return NextResponse.json({ ok: false, error: "Час должен быть от 0 до 23" }, { status: 400 });
  const chatId = String(body.chatId ?? "").trim();
  if (chatId && !/^(-?\d{1,20}|@[A-Za-z0-9_]{4,64})$/.test(chatId)) {
    return NextResponse.json({ ok: false, error: "Chat ID: число (например 123456789 или -100…) или @имя_канала" }, { status: 400 });
  }
  const formats = validateBackupFormats(body.formats ?? ["JSON"]);
  if (!formats) return NextResponse.json({ ok: false, error: "Выберите хотя бы один формат бэкапа" }, { status: 400 });
  const data: Record<string, unknown> = {
    backupTelegramFormats: formats.join(","),
    backupTelegramEnabled: enabled,
    backupTelegramSchedule: schedule,
    backupTelegramHour: hour,
    backupTelegramChatId: chatId || null,
  };
  const botToken = typeof body.botToken === "string" ? body.botToken.trim() : "";
  if (body.clearBotToken === true) data.backupTelegramBotToken = null;
  else if (botToken) {
    if (!/^\d{5,15}:[A-Za-z0-9_-]{30,60}$/.test(botToken)) {
      return NextResponse.json({ ok: false, error: "Неверный формат токена бота (пример: 123456:ABC…)" }, { status: 400 });
    }
    data.backupTelegramBotToken = botToken;
  }
  const org = await prisma.organization.update({
    where: { id: u.orgId },
    data,
    select: { backupTelegramBotToken: true, reminderTelegramToken: true },
  });
  await audit(u, "backup.telegram_settings", "organization", u.orgId, { enabled, schedule, hour, formats: formats.join(",") });
  return NextResponse.json({ ok: true, hasBackupBotToken: Boolean(org.backupTelegramBotToken), hasOrgBotToken: Boolean(org.reminderTelegramToken) });
}
