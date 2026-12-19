import { lookup } from "dns/promises";
import { isIP } from "net";

function ipv4Blocked(ip: string): boolean {
  const p = ip.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = p;
  return (
    a === 0 || a === 10 || a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) ||
    a >= 224
  );
}

/** true, если адрес внутренний/служебный и запрос на него запрещён. */
export function isBlockedIp(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) return ipv4Blocked(ip);
  if (v === 6) {
    const s = ip.toLowerCase();
    if (s === "::" || s === "::1") return true;
    if (s.startsWith("::ffff:")) return true; // IPv4-mapped
    if (/^f[cd]/.test(s)) return true; // fc00::/7
    if (/^fe[89ab]/.test(s)) return true; // fe80::/10
    if (s.startsWith("ff")) return true; // multicast
    return false;
  }
  return true;
}

/** Проверяет URL вебхука: только https и только публичные адреса. Бросает понятную ошибку. */
export async function assertSafeWebhookUrl(raw: string): Promise<URL> {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new Error("Укажите корректный URL (https://...)");
  }
  if (u.protocol !== "https:") throw new Error("Разрешены только адреса https://");
  const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("Внутренние адреса запрещены");
  }
  let addrs: { address: string }[];
  if (isIP(host)) addrs = [{ address: host }];
  else {
    try {
      addrs = await lookup(host, { all: true });
    } catch {
      throw new Error("Не удалось найти адрес сервера вебхука");
    }
  }
  if (!addrs.length || addrs.some((a) => isBlockedIp(a.address))) throw new Error("Внутренние адреса запрещены");
  return u;
}
