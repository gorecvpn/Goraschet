import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { buildOrgBackup } from "@/lib/backup";
import { buildOrgBackup1cBuffer, buildOrgBackupExcelBuffer } from "@/lib/backupFormats";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const format = (new URL(req.url).searchParams.get("format") || "json").toLowerCase();
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (u.role !== "OWNER") {
    return NextResponse.json({ error: "Доступно только владельцу компании" }, { status: 403 });
  }
  const { snapshot, counts, orgCode } = await buildOrgBackup(u.orgId, { id: u.id, name: u.name, email: u.email });
  if (format === "xlsx" || format === "1c") {
    const slug = String(orgCode || u.orgId).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40) || "org";
    const day = new Date().toISOString().slice(0, 10);
    const isX = format === "xlsx";
    const buf = isX ? await buildOrgBackupExcelBuffer(snapshot) : buildOrgBackup1cBuffer(snapshot);
    await audit(u, isX ? "backup.xlsx_download" : "backup.1c_download", "organization", u.orgId, { clients: counts.clients, contracts: counts.contracts, payments: counts.payments });
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type": isX ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "application/xml; charset=utf-8",
        "Content-Disposition": 'attachment; filename="goraschet-backup-' + (isX ? "" : "1c-") + slug + "-" + day + (isX ? ".xlsx" : ".xml") + '"',
        "Cache-Control": "no-store",
      },
    });
  }
  await audit(u, "backup.json_download", "organization", u.orgId, {
    clients: counts.clients,
    contracts: counts.contracts,
    payments: counts.payments,
  });
  const dateStamp = new Date().toISOString().slice(0, 10);
  return new NextResponse(JSON.stringify(snapshot, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": 'attachment; filename="goraschet-backup-' + dateStamp + '.json"',
      "Cache-Control": "no-store",
    },
  });
}
