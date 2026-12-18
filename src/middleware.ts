import { NextResponse, type NextRequest } from "next/server";

// Node.js runtime: ADMIN_DOMAIN читается из окружения при запуске (а не вшивается при сборке Docker-образа).
export const config = {
  runtime: "nodejs",
};

function requestHost(req: NextRequest): string {
  const raw = req.headers.get("x-forwarded-host") || req.headers.get("host") || "";
  return raw.split(",")[0].trim().toLowerCase().replace(/:\d+$/, "");
}

function isAdminPath(p: string): boolean {
  return p === "/admin" || p.startsWith("/admin/");
}

function allowedOnAdminDomain(p: string): boolean {
  return (
    isAdminPath(p) ||
    p.startsWith("/api/admin/") ||
    p.startsWith("/api/p2p/passport/") ||
    p.startsWith("/_next/") ||
    p === "/favicon.ico" ||
    p === "/icon.svg" ||
    p.startsWith("/icons/") ||
    p === "/manifest.webmanifest" ||
    // служебные файлы PWA (service worker и офлайн-страница)
    p === "/sw.js" ||
    p === "/offline.html"
  );
}

function redirectTo(req: NextRequest, path: string): NextResponse {
  const fwdHost = (req.headers.get("x-forwarded-host") || "").split(",")[0].trim();
  const host = fwdHost || req.headers.get("host") || req.nextUrl.host;
  const proto = (req.headers.get("x-forwarded-proto") || "").split(",")[0].trim() || req.nextUrl.protocol.replace(":", "");
  return NextResponse.redirect(new URL(path, proto + "://" + host));
}

export function middleware(req: NextRequest) {
  const adminDomain = (process.env.ADMIN_DOMAIN || "").trim().toLowerCase();
  if (!adminDomain) return NextResponse.next();

  const host = requestHost(req);
  const path = req.nextUrl.pathname;

  if (host === adminDomain) {
    if (allowedOnAdminDomain(path)) return NextResponse.next();
    if (path === "/login") return redirectTo(req, "/admin/login");
    return redirectTo(req, "/admin");
  }

  // Публичный домен: панель супер-админа полностью скрыта
  if (isAdminPath(path) || path === "/api/admin" || path.startsWith("/api/admin/")) {
    return new NextResponse("Not Found", { status: 404 });
  }
  return NextResponse.next();
}
