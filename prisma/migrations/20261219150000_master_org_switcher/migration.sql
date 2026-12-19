-- Add master organization flag and session actingOrgId for 1-click company switcher
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "isMasterOrg" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Session" ADD COLUMN IF NOT EXISTS "actingOrgId" TEXT;

-- Mark the earliest existing organization as master if none is marked yet
UPDATE "Organization"
SET "isMasterOrg" = true
WHERE id = (
  SELECT id FROM "Organization" ORDER BY "createdAt" ASC LIMIT 1
)
AND NOT EXISTS (SELECT 1 FROM "Organization" WHERE "isMasterOrg" = true);
