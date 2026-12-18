import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentPerson } from "@/lib/personAuth";
import { formatPublicId, parsePublicId } from "@/lib/p2p";

export async function GET(req: Request) {
  const me = await getCurrentPerson();
  if (!me) return NextResponse.json({ error: "Требуется вход в кабинет" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const raw = searchParams.get("id") ?? "";
  const publicId = parsePublicId(raw);
  if (!publicId) {
    return NextResponse.json({ found: false, error: "Введите 7 цифр ID продавца" });
  }

  const seller = await prisma.personAccount.findUnique({
    where: { publicId },
    select: { id: true, publicId: true, fullName: true, city: true, blockedAt: true },
  });
  if (!seller) {
    return NextResponse.json({ found: false, error: "Продавец с таким ID не найден" });
  }
  if (seller.id === me.id) {
    return NextResponse.json({ found: false, isSelf: true, error: "Нельзя оформить покупку у самого себя" });
  }
  if (seller.blockedAt) {
    return NextResponse.json({ found: false, error: "Аккаунт продавца заблокирован" });
  }

  const firstName = seller.fullName?.trim() || "Пользователь " + formatPublicId(seller.publicId);
  return NextResponse.json({
    found: true,
    publicId: seller.publicId,
    formattedId: formatPublicId(seller.publicId),
    name: firstName,
    city: seller.city || null,
  });
}
