import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { createHash, randomBytes } from "crypto";
import bcrypt from "bcryptjs";
import type { PersonAccount } from "@prisma/client";
import { prisma, type Tx } from "./db";
import { generatePublicIdCandidate, isValidPin } from "./p2p";

export const PERSON_SESSION_COOKIE = "goraschet_person_session";
const SESSION_DAYS = 30;
export const MAX_PIN_ATTEMPTS = 5;
export const PIN_LOCK_MINUTES = 10;

function sha(s: string) {
  return createHash("sha256").update(s).digest("hex");
}

export async function hashPin(pin: string): Promise<string> {
  if (!isValidPin(pin)) throw new Error("PIN-код должен состоять ровно из 6 цифр");
  return bcrypt.hash(pin, 10);
}

export async function verifyPinHash(pin: string, hash: string): Promise<boolean> {
  if (!isValidPin(pin)) return false;
  return bcrypt.compare(pin, hash);
}

export async function createPersonSession(personId: string) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400000);
  await prisma.personSession.create({ data: { personId, tokenHash: sha(token), expiresAt } });
  const jar = await cookies();
  jar.set(PERSON_SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.APP_URL?.startsWith("https://") ?? false,
    path: "/",
    expires: expiresAt,
  });
}

export async function destroyPersonSession() {
  const jar = await cookies();
  const token = jar.get(PERSON_SESSION_COOKIE)?.value;
  if (token) {
    await prisma.personSession.deleteMany({ where: { tokenHash: sha(token) } });
  }
  jar.delete(PERSON_SESSION_COOKIE);
}

export const getCurrentPerson = cache(async (): Promise<PersonAccount | null> => {
  const jar = await cookies();
  const token = jar.get(PERSON_SESSION_COOKIE)?.value;
  if (!token) return null;
  const s = await prisma.personSession.findUnique({
    where: { tokenHash: sha(token) },
    include: { person: true },
  });
  if (!s || s.expiresAt < new Date()) return null;
  if (s.person.blockedAt || s.person.mustResetPin) return null;
  return s.person;
});

export async function requirePerson(): Promise<PersonAccount> {
  const p = await getCurrentPerson();
  if (!p) redirect("/me/login");
  return p;
}

/**
 * Проверяет PIN физлица с защитой от перебора (блокировка на 10 мин после 5 неверных попыток).
 */
export async function verifyPersonPinWithLockout(
  person: PersonAccount,
  pin: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (person.blockedAt) {
    return {
      ok: false,
      error: "Аккаунт заблокирован администратором" + (person.blockReason ? ": " + person.blockReason : ""),
    };
  }
  if (person.mustResetPin) {
    return {
      ok: false,
      error: "Требуется сброс PIN-кода — подтвердите номер телефона на странице сброса PIN",
    };
  }
  const now = new Date();
  if (person.pinLockedUntil && person.pinLockedUntil > now) {
    const mins = Math.max(1, Math.ceil((person.pinLockedUntil.getTime() - now.getTime()) / 60000));
    return {
      ok: false,
      error: `Слишком много неверных попыток. Повторите через ${mins} мин. или сбросьте PIN по звонку.`,
    };
  }

  const ok = await verifyPinHash(pin, person.pinHash);
  if (!ok) {
    const nextAttempts = person.pinFailedAttempts + 1;
    const lockedUntil = nextAttempts >= MAX_PIN_ATTEMPTS ? new Date(now.getTime() + PIN_LOCK_MINUTES * 60000) : null;
    await prisma.personAccount.update({
      where: { id: person.id },
      data: {
        pinFailedAttempts: nextAttempts,
        pinLockedUntil: lockedUntil,
      },
    });
    if (lockedUntil) {
      return {
        ok: false,
        error: `Неверный PIN. Доступ временно заблокирован на ${PIN_LOCK_MINUTES} мин.`,
      };
    }
    const left = MAX_PIN_ATTEMPTS - nextAttempts;
    return { ok: false, error: `Неверный PIN-код. Осталось попыток: ${left}` };
  }

  if (person.pinFailedAttempts > 0 || person.pinLockedUntil) {
    await prisma.personAccount.update({
      where: { id: person.id },
      data: { pinFailedAttempts: 0, pinLockedUntil: null },
    });
  }
  return { ok: true };
}

/** Выдаёт уникальный 7-значный ID физлицу. */
export async function allocateUniquePublicId(db: Tx | typeof prisma = prisma): Promise<string> {
  for (let i = 0; i < 30; i++) {
    const candidate = generatePublicIdCandidate();
    const exists = await db.personAccount.findUnique({ where: { publicId: candidate }, select: { id: true } });
    if (!exists) return candidate;
  }
  throw new Error("Не удалось сгенерировать уникальный 7-значный ID, попробуйте ещё раз");
}
