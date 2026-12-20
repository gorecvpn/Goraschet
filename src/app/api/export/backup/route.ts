import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { buildOrgBackup } from "@/lib/backup";

export const dynamic = "force-dynamic";

export async function GET() {
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (u.role !== "OWNER") {
    return NextResponse.json({ error: "Доступно только владельцу компании" }, { status: 403 });
  }
  const { snapshot, counts } = await buildOrgBackup(u.orgId, { id: u.id, name: u.name, email: u.email });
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
