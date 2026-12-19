import { headers } from "next/headers";

/** IP клиента за доверенным прокси (Caddy): x-real-ip, иначе последний адрес из x-forwarded-for. */
export function ipFromHeaders(h: { get(name: string): string | null }): string {
  const real = h.get("x-real-ip")?.trim();
  if (real) return real;
  const parts = (h.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return parts[parts.length - 1] ?? "local";
}

export async function clientIp(): Promise<string> {
  return ipFromHeaders(await headers());
}
