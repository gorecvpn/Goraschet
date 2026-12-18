import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentPerson } from "@/lib/personAuth";
import { getCurrentUser } from "@/lib/auth";
import { getCurrentPlatformAdmin } from "@/lib/adminAuth";
import { parsePassportSide } from "@/lib/passport";

export const dynamic = "force-dynamic";

const PRIVATE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
  "Content-Disposition": "inline",
  "Referrer-Policy": "no-referrer",
};

function deny(status: number, msg: string) {
  return NextResponse.json({ error: msg }, { status, headers: PRIVATE_HEADERS });
}

/**
 * Кто может смотреть фото паспорта:
 * 1) само физлицо;
 * 2) администратор платформы;
 * 3) сотрудник компании (владелец/менеджер), чья организация допущена к бирже Мурабаха
 *    или участвует в сделке с этим физлицом (как выбранная компания или через своё предложение).
 */
async function canView(personId: string): Promise<"ok" | "unauth" | "forbidden"> {
  const admin = await getCurrentPlatformAdmin();
  if (admin) return "ok";

  const person = await getCurrentPerson();
  if (person && person.id === personId) return "ok";

  const u = await getCurrentUser();
  if (u) {
    if (u.role === "OWNER" || u.role === "MANAGER") {
      if (u.org.exchangeEnabled !== false) return "ok";
      const related = await prisma.p2pDeal.count({
        where: {
          OR: [{ buyerId: personId }, { sellerId: personId }],
          AND: [{ OR: [{ selectedOrgId: u.orgId }, { offers: { some: { orgId: u.orgId } } }] }],
        },
      });
      if (related > 0) return "ok";
    }
    return "forbidden";
  }
  return person ? "forbidden" : "unauth";
}

export async function GET(_req: Request, { params }: { params: Promise<{ personId: string; side: string }> }) {
  const { personId, side: sideRaw } = await params;
  const side = parsePassportSide(sideRaw);
  if (!side || !personId || personId.length > 64) return deny(404, "Не найдено");

  const access = await canView(personId);
  if (access === "unauth") return deny(401, "Требуется вход");
  if (access === "forbidden") return deny(403, "Нет доступа");

  const photo = await prisma.personPassportPhoto.findUnique({
    where: { personId_side: { personId, side } },
    select: { data: true, mimeType: true },
  });
  if (!photo) return deny(404, "Фото не загружено");

  return new NextResponse(new Uint8Array(photo.data), {
    status: 200,
    headers: {
      ...PRIVATE_HEADERS,
      "Content-Type": photo.mimeType,
      "Content-Length": String(photo.data.length),
    },
  });
}
