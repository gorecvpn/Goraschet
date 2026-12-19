import { createHash, randomBytes, randomInt } from "crypto";

const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const RESET_CODE_TTL_MS = 15 * 60 * 1000;
export const MAX_RESET_ATTEMPTS = 5;

export function generateRecoveryCodes(count = 6): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const bytes = randomBytes(8);
    let raw = "";
    for (let j = 0; j < 8; j++) {
      raw += ALPHABET[bytes[j] % ALPHABET.length];
    }
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4, 8)}`);
  }
  return codes;
}

export function normalizeRecoveryCode(input: string): string {
  return input.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function hashRecoveryToken(input: string): string {
  return createHash("sha256").update(normalizeRecoveryCode(input)).digest("hex");
}

export function generateSixDigitCode(): string {
  return String(randomInt(100000, 1000000));
}

export function isValidTelegramChatId(raw: string): boolean {
  const trimmed = raw.trim();
  return /^-?\d{5,20}$/.test(trimmed);
}
