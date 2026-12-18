export function appUrl(path = "") {
  return (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "") + path;
}

function isInternalBindHost(host: string): boolean {
  const bare = host.toLowerCase().replace(/^\[/, "").replace(/\](?::\d+)?$/, "").replace(/:\d+$/, "");
  return bare === "0.0.0.0" || bare === "::";
}

/**
 * Безопасный внешний origin для редиректов из Route Handler'ов.
 * Внутри Docker (HOSTNAME=0.0.0.0) req.url равен http://0.0.0.0:3000/...,
 * поэтому сначала читаем заголовки прокси, затем APP_URL, и только потом Host/req.url.
 */
export function publicOrigin(req: Request): string {
  const fwdHost = (req.headers.get("x-forwarded-host") || "").split(",")[0].trim();
  const fwdProto = (req.headers.get("x-forwarded-proto") || "").split(",")[0].trim();
  if (fwdHost && !isInternalBindHost(fwdHost)) {
    const proto = fwdProto || (fwdHost.startsWith("localhost") || fwdHost.startsWith("127.0.0.1") ? "http" : "https");
    return proto + "://" + fwdHost;
  }

  const envApp = (process.env.APP_URL || "").trim().replace(/\/+$/, "");
  if (envApp) return envApp;

  const host = (req.headers.get("host") || "").split(",")[0].trim();
  if (host && !isInternalBindHost(host)) {
    const proto = fwdProto || (host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https");
    return proto + "://" + host;
  }

  return new URL(req.url).origin;
}
