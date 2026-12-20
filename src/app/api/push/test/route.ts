import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { isWebPushConfigured, sendPushToUser } from "@/lib/webPush";

export const dynamic = "force-dynamic";

export async function POST() {
  const u = await getCurrentUser();
  if (!u) {
    return NextResponse.json({ error: "Необходима авторизация" }, { status: 401 });
  }

  if (!isWebPushConfigured()) {
    return NextResponse.json(
      { error: "Push-уведомления не настроены на сервере (отсутствуют VAPID-ключи)" },
      { status: 503 },
    );
  }

  const res = await sendPushToUser(u.id, {
    title: "ГораСчёт",
    body: "Push-уведомления работают! Напоминания об оплатах будут приходить даже при закрытом приложении.",
    url: "/dashboard",
    tag: "goraschet-test",
  });

  return NextResponse.json(
    { ok: true, sent: res.sent, failed: res.failed, expired: res.expired },
    { headers: { "Cache-Control": "no-store" } },
  );
}
