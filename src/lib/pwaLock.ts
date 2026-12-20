export const PWA_LOCK_STORAGE_KEY = "goraschet_pwa_lock_v1";
export const PWA_LOCK_UNLOCKED_KEY = "goraschet_pwa_unlocked_v1";
export const PWA_LOCK_HIDDEN_AT_KEY = "goraschet_pwa_hidden_at_v1";
export const PWA_LOCK_NOW_EVENT = "goraschet:pwa-lock-now";
export const PWA_LOCK_CHANGED_EVENT = "goraschet:pwa-lock-changed";
export const PWA_LOCK_MAX_ATTEMPTS = 5;
export const PWA_LOCK_DEFAULT_TIMEOUT_MS = 0;
export const PWA_LOCK_TIMEOUT_5M_MS = 5 * 60 * 1000;

export interface PwaLockConfig {
  enabled: boolean;
  pinSalt: string;
  pinHash: string;
  biometricEnabled: boolean;
  credentialId: string | null;
  timeoutMs: number;
  failedAttempts: number;
}

export function isValidPin(pin: string): boolean {
  return /^\d{4}$/.test(pin);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlToBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const padded = b64url.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (b64url.length % 4)) % 4);
  return base64ToBytes(padded);
}

export function generateSalt(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return bytesToBase64(bytes);
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function hashPin(pin: string, saltBase64: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  const enc = new TextEncoder();
  const pinBytes = enc.encode(pin);
  const saltBytes = base64ToBytes(saltBase64);

  if (subtle) {
    try {
      const keyMaterial = await subtle.importKey("raw", pinBytes, { name: "PBKDF2" }, false, ["deriveBits"]);
      const derived = await subtle.deriveBits(
        { name: "PBKDF2", salt: saltBytes, iterations: 100000, hash: "SHA-256" },
        keyMaterial,
        256,
      );
      return "pbkdf2$" + bytesToBase64(new Uint8Array(derived));
    } catch {
      const combined = new Uint8Array(saltBytes.length + pinBytes.length);
      combined.set(saltBytes, 0);
      combined.set(pinBytes, saltBytes.length);
      const digest = await subtle.digest("SHA-256", combined);
      return "sha256$" + bytesToBase64(new Uint8Array(digest));
    }
  }
  throw new Error("Web Crypto API недоступен");
}

export async function createPinConfig(
  pin: string,
  existing?: Partial<PwaLockConfig>,
): Promise<PwaLockConfig> {
  if (!isValidPin(pin)) {
    throw new Error("ПИН-код должен состоять из 4 цифр");
  }
  const pinSalt = generateSalt();
  const pinHash = await hashPin(pin, pinSalt);
  return {
    enabled: true,
    pinSalt,
    pinHash,
    biometricEnabled: existing?.biometricEnabled ?? false,
    credentialId: existing?.credentialId ?? null,
    timeoutMs: existing?.timeoutMs ?? PWA_LOCK_DEFAULT_TIMEOUT_MS,
    failedAttempts: 0,
  };
}

export async function verifyPinAgainstConfig(pin: string, config: PwaLockConfig): Promise<boolean> {
  if (!isValidPin(pin) || !config.pinSalt || !config.pinHash) return false;
  const candidate = await hashPin(pin, config.pinSalt);
  return constantTimeEqual(candidate, config.pinHash);
}

export function loadPwaLockConfig(): PwaLockConfig | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(PWA_LOCK_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PwaLockConfig>;
    if (
      typeof parsed.enabled !== "boolean" ||
      typeof parsed.pinSalt !== "string" ||
      typeof parsed.pinHash !== "string"
    ) {
      return null;
    }
    return {
      enabled: parsed.enabled,
      pinSalt: parsed.pinSalt,
      pinHash: parsed.pinHash,
      biometricEnabled: Boolean(parsed.biometricEnabled),
      credentialId: typeof parsed.credentialId === "string" ? parsed.credentialId : null,
      timeoutMs:
        typeof parsed.timeoutMs === "number" && (parsed.timeoutMs === 0 || parsed.timeoutMs >= 30_000)
          ? parsed.timeoutMs
          : PWA_LOCK_DEFAULT_TIMEOUT_MS,
      failedAttempts: typeof parsed.failedAttempts === "number" ? Math.max(0, parsed.failedAttempts) : 0,
    };
  } catch {
    return null;
  }
}

export function savePwaLockConfig(config: PwaLockConfig): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(PWA_LOCK_STORAGE_KEY, JSON.stringify(config));
    window.dispatchEvent(new CustomEvent(PWA_LOCK_CHANGED_EVENT));
  } catch {
    // ignore storage errors
  }
}

export function clearPwaLockConfig(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(PWA_LOCK_STORAGE_KEY);
    localStorage.removeItem(PWA_LOCK_HIDDEN_AT_KEY);
    sessionStorage.removeItem(PWA_LOCK_UNLOCKED_KEY);
    window.dispatchEvent(new CustomEvent(PWA_LOCK_CHANGED_EVENT));
  } catch {
    // ignore
  }
}

export function isSessionUnlocked(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return sessionStorage.getItem(PWA_LOCK_UNLOCKED_KEY) === "1";
  } catch {
    return false;
  }
}

export function markSessionUnlocked(): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(PWA_LOCK_UNLOCKED_KEY, "1");
    localStorage.removeItem(PWA_LOCK_HIDDEN_AT_KEY);
  } catch {
    // ignore
  }
}

export function markSessionLocked(): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.removeItem(PWA_LOCK_UNLOCKED_KEY);
  } catch {
    // ignore
  }
}

export function shouldAutoLockAfterBackground(
  hiddenAtMs: number | null,
  nowMs: number,
  timeoutMs = PWA_LOCK_DEFAULT_TIMEOUT_MS,
): boolean {
  if (!hiddenAtMs || !Number.isFinite(hiddenAtMs)) return false;
  if (timeoutMs <= 0) return true;
  return nowMs - hiddenAtMs >= timeoutMs;
}

export function shouldLockoutOnFailedAttempt(nextFailedAttempts: number): boolean {
  return nextFailedAttempts >= PWA_LOCK_MAX_ATTEMPTS;
}

export async function isBiometricAvailable(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  if (typeof PublicKeyCredential === "undefined") return false;
  if (typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== "function") {
    return false;
  }
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export async function enrollBiometric(userLabel: string): Promise<string> {
  if (typeof window === "undefined" || !navigator.credentials?.create) {
    throw new Error("Биометрия не поддерживается на этом устройстве");
  }
  const available = await isBiometricAvailable();
  if (!available) {
    throw new Error("Face ID или сканер отпечатка не настроен на устройстве");
  }

  const challenge = new Uint8Array(32);
  globalThis.crypto.getRandomValues(challenge);
  const userId = new Uint8Array(16);
  globalThis.crypto.getRandomValues(userId);

  const label = userLabel.trim() || "user@goraschet.ru";
  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: { name: "ГораСчёт", id: window.location.hostname },
      user: { id: userId, name: label, displayName: label },
      pubKeyCredParams: [
        { type: "public-key", alg: -7 },
        { type: "public-key", alg: -257 },
      ],
      authenticatorSelection: {
        authenticatorAttachment: "platform",
        userVerification: "required",
        residentKey: "preferred",
      },
      timeout: 60000,
      attestation: "none",
    },
  })) as PublicKeyCredential | null;

  if (!cred || !cred.rawId) {
    throw new Error("Не удалось зарегистрировать биометрию");
  }
  return bytesToBase64Url(new Uint8Array(cred.rawId));
}

export async function verifyBiometric(credentialId: string): Promise<boolean> {
  if (typeof window === "undefined" || !navigator.credentials?.get) {
    return false;
  }
  const challenge = new Uint8Array(32);
  globalThis.crypto.getRandomValues(challenge);
  try {
    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge,
        rpId: window.location.hostname,
        allowCredentials: [
          {
            id: base64UrlToBytes(credentialId),
            type: "public-key",
            transports: ["internal"],
          },
        ],
        userVerification: "required",
        timeout: 60000,
      },
    });
    return Boolean(assertion);
  } catch {
    return false;
  }
}

export function triggerLockNow(): void {
  if (typeof window === "undefined") return;
  markSessionLocked();
  window.dispatchEvent(new CustomEvent(PWA_LOCK_NOW_EVENT));
}
