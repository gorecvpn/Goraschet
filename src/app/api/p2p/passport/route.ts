import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentPerson } from "@/lib/personAuth";
import { sendAdminTelegramAlert } from "@/lib/telegramAlerts";
import {
  PASSPORT_ALLOWED_MIME,
  PASSPORT_MAX_BYTES,
  parsePassportSide,
  passportSideSlug,
  sniffImageMime,
} from "@/lib/passport";

export const dynamic = "force-dynamic";

/** После загрузки/удаления фото пересчитываем статус верификации. */
async function recomputeStatus(personId: string, statusBefore: string) {
  const sides = await prisma.personPassportPhoto.findMany({ where: { personId }, select: { side: true } });
  const has = new Set(sides.map((s) => s.side));
  const both = has.has("MAIN") && has.has("REGISTRATION");
  let status = statusBefore;
  if (both) status = "PENDING";
  else if (statusBefore !== "REJECTED") status = "NONE";
  const data: { verificationStatus: string; verificationNote?: null; verifiedAt?: null } = { verificationStatus: status };
  if (status === "PENDING") {
    data.verificationNote = null;
    data.verifiedAt = null;
  }
  if (status === "NONE") data.verifiedAt = null;
  await prisma.personAccount.update({ where: { id: personId }, data });
  return {
    verificationStatus: status,
    uploaded: { main: has.has("MAIN"), registration: has.has("REGISTRATION") },
  };
}

/** Загрузка фото паспорта: multipart/form-data { side: main|registration, file }. */
export async function POST(req: Request) {
  const me = await getCurrentPerson();
  if (!me) return NextResponse.json({ error: "Требуется вход в кабинет" }, { status: 401 });

  let fd: FormData;
  try {
    fd = await req.formData();
  } catch {
    return NextResponse.json({ error: "Не удалось прочитать файл" }, { status: 400 });
  }
  const side = parsePassportSide(typeof fd.get("side") === "string" ? String(fd.get("side")) : null);
  if (!side) return NextResponse.json({ error: "Не указана сторона паспорта" }, { status: 400 });
  const file = fd.get("file");
  if (!(file instanceof Blob) || file.size === 0) {
    return NextResponse.json({ error: "Выберите фото паспорта" }, { status: 400 });
  }
  if (file.size > PASSPORT_MAX_BYTES) {
    return NextResponse.json({ error: "Фото больше 5 МБ — выберите файл поменьше" }, { status: 413 });
  }
  const declared = (file.type || "").toLowerCase();
  if (declared && !(PASSPORT_ALLOWED_MIME as readonly string[]).includes(declared)) {
    return NextResponse.json({ error: "Поддерживаются только фото JPEG, PNG или WebP" }, { status: 415 });
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = sniffImageMime(bytes);
  if (!mime) {
    return NextResponse.json({ error: "Файл не является изображением JPEG, PNG или WebP" }, { status: 415 });
  }

  const buf = Buffer.from(bytes);
  await prisma.personPassportPhoto.upsert({
    where: { personId_side: { personId: me.id, side } },
    create: { personId: me.id, side, mimeType: mime, data: buf },
    update: { mimeType: mime, data: buf },
  });
  const res = await recomputeStatus(me.id, me.verificationStatus);
  void sendAdminTelegramAlert("passportUploaded", {
    fullName: me.fullName,
    phone: me.phone,
    side: passportSideSlug(side),
    verificationStatus: res.verificationStatus,
    bothUploaded: res.uploaded.main && res.uploaded.registration,
  }).catch(() => {});
  return NextResponse.json({ ok: true, side: passportSideSlug(side), ...res });
}

/** Удаление фото паспорта: DELETE /api/p2p/passport?side=main|registration */
export async function DELETE(req: Request) {
  const me = await getCurrentPerson();
  if (!me) return NextResponse.json({ error: "Требуется вход в кабинет" }, { status: 401 });
  const side = parsePassportSide(new URL(req.url).searchParams.get("side"));
  if (!side) return NextResponse.json({ error: "Не указана сторона паспорта" }, { status: 400 });

  await prisma.personPassportPhoto.deleteMany({ where: { personId: me.id, side } });
  const res = await recomputeStatus(me.id, me.verificationStatus);
  return NextResponse.json({ ok: true, side: passportSideSlug(side), ...res });
}
