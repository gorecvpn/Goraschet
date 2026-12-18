import { createHmac, randomBytes, timingSafeEqual } from "crypto";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const TOTP_PERIOD_SECONDS = 30;
const TOTP_DIGITS = 6;

export function encodeBase32(buf: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let output = "";
  for (let i = 0; i < buf.length; i++) {
    value = (value << 8) | buf[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function decodeBase32(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[\s=-]+/g, "");
  if (!clean) throw new Error("Пустой Base32-секрет");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) throw new Error("Некорректный символ в Base32-секрете");
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** 20 случайных байт в Base32 (RFC 4648, без padding). */
export function generateTotpSecret(): string {
  return encodeBase32(randomBytes(20));
}

/** URI для QR-кода Google Authenticator / совместимых TOTP-приложений. */
export function buildOtpAuthUri(secret: string, email: string, issuer = "GoraSchet"): string {
  const cleanSecret = secret.toUpperCase().replace(/[\s=-]+/g, "");
  const label = encodeURIComponent(issuer) + ":" + encodeURIComponent(email);
  return (
    "otpauth://totp/" +
    label +
    "?secret=" +
    cleanSecret +
    "&issuer=" +
    encodeURIComponent(issuer) +
    "&algorithm=SHA1&digits=" +
    TOTP_DIGITS +
    "&period=" +
    TOTP_PERIOD_SECONDS
  );
}

function generateHotp(key: Buffer, counter: bigint): string {
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(counter, 0);
  const hmac = createHmac("sha1", key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binCode =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  const otp = binCode % 10 ** TOTP_DIGITS;
  return String(otp).padStart(TOTP_DIGITS, "0");
}

/** Генерирует 6-значный TOTP-код по RFC 6238 (SHA-1, 30 сек). */
export function generateTotpCode(secret: string, timeMs = Date.now()): string {
  const key = decodeBase32(secret);
  const counter = BigInt(Math.floor(timeMs / 1000 / TOTP_PERIOD_SECONDS));
  return generateHotp(key, counter);
}

/** Проверяет 6-значный TOTP-код с допуском ±window шагов (constant-time сравнение). */
export function verifyTotpCode(secret: string, code: string, window = 1, timeMs = Date.now()): boolean {
  const normalized = code.replace(/[\s-]+/g, "");
  if (!/^\d{6}$/.test(normalized)) return false;
  let key: Buffer;
  try {
    key = decodeBase32(secret);
  } catch {
    return false;
  }
  const baseCounter = BigInt(Math.floor(timeMs / 1000 / TOTP_PERIOD_SECONDS));
  const candidateBuf = Buffer.from(normalized, "utf8");
  let matched = false;
  for (let delta = -window; delta <= window; delta++) {
    const step = baseCounter + BigInt(delta);
    if (step < 0n) continue;
    const expected = generateHotp(key, step);
    const expectedBuf = Buffer.from(expected, "utf8");
    if (expectedBuf.length === candidateBuf.length && timingSafeEqual(expectedBuf, candidateBuf)) {
      matched = true;
    }
  }
  return matched;
}
