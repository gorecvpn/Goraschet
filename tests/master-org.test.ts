import { describe, expect, it } from "vitest";
import {
  filterMasterOrgs,
  isMasterOwnerAccount,
  resolveEffectiveOrgContext,
  resolveSwitchTarget,
  sortMasterOrgs,
  type MasterOrgSummary,
} from "../src/lib/masterOrg";

describe("Master organization switcher access & context", () => {
  it("grants isMasterOwner strictly to OWNER of master org", () => {
    expect(isMasterOwnerAccount({ role: "OWNER", org: { isMasterOrg: true } })).toBe(true);
    expect(isMasterOwnerAccount({ role: "MANAGER", org: { isMasterOrg: true } })).toBe(false);
    expect(isMasterOwnerAccount({ role: "CASHIER", org: { isMasterOrg: true } })).toBe(false);
    expect(isMasterOwnerAccount({ role: "COLLECTOR", org: { isMasterOrg: true } })).toBe(false);
    expect(isMasterOwnerAccount({ role: "OWNER", org: { isMasterOrg: false } })).toBe(false);
  });

  it("resolves effective org context safely for master owner and non-master users", () => {
    const home = { id: "org-1", name: "Главная" };
    const other = { id: "org-2", name: "Филиал" };

    expect(
      resolveEffectiveOrgContext({
        isMasterOwner: true,
        homeOrg: home,
        actingOrgId: other.id,
        actingOrg: other,
      }),
    ).toEqual({
      effectiveOrg: other,
      isActingInOtherOrg: true,
      shouldClearActingOrg: false,
    });

    expect(
      resolveEffectiveOrgContext({
        isMasterOwner: true,
        homeOrg: home,
        actingOrgId: "deleted-org",
        actingOrg: null,
      }),
    ).toEqual({
      effectiveOrg: home,
      isActingInOtherOrg: false,
      shouldClearActingOrg: true,
    });

    expect(
      resolveEffectiveOrgContext({
        isMasterOwner: false,
        homeOrg: home,
        actingOrgId: other.id,
        actingOrg: other,
      }),
    ).toEqual({
      effectiveOrg: home,
      isActingInOtherOrg: false,
      shouldClearActingOrg: true,
    });
  });

  it("validates switch target permissions and return-home behavior", () => {
    expect(
      resolveSwitchTarget({
        isMasterOwner: false,
        homeOrgId: "org-1",
        requestedOrgId: "org-2",
        targetExists: true,
      }),
    ).toEqual({ ok: false, status: 403, error: "Forbidden" });

    expect(
      resolveSwitchTarget({
        isMasterOwner: true,
        homeOrgId: "org-1",
        requestedOrgId: null,
        targetExists: false,
      }),
    ).toEqual({ ok: true, nextActingOrgId: null, isActingInOtherOrg: false });

    expect(
      resolveSwitchTarget({
        isMasterOwner: true,
        homeOrgId: "org-1",
        requestedOrgId: "org-1",
        targetExists: true,
      }),
    ).toEqual({ ok: true, nextActingOrgId: null, isActingInOtherOrg: false });

    expect(
      resolveSwitchTarget({
        isMasterOwner: true,
        homeOrgId: "org-1",
        requestedOrgId: "missing",
        targetExists: false,
      }),
    ).toEqual({ ok: false, status: 404, error: "Компания не найдена" });

    expect(
      resolveSwitchTarget({
        isMasterOwner: true,
        homeOrgId: "org-1",
        requestedOrgId: "org-2",
        targetExists: true,
      }),
    ).toEqual({ ok: true, nextActingOrgId: "org-2", isActingInOtherOrg: true });
  });

  it("sorts home org first and remaining orgs by createdAt DESC", () => {
    const sorted = sortMasterOrgs(
      [
        { id: "org-2", createdAt: "2026-12-10T10:00:00.000Z" },
        { id: "org-1", createdAt: "2026-12-01T10:00:00.000Z" },
        { id: "org-3", createdAt: "2026-12-19T10:00:00.000Z" },
      ],
      "org-1",
    );
    expect(sorted.map((o) => o.id)).toEqual(["org-1", "org-3", "org-2"]);
  });

  it("filters organizations by name, city, owner, email, or phone digits", () => {
    const sample: MasterOrgSummary[] = [
      {
        id: "org-1",
        name: "Исмаил Финанс",
        city: "Грозный",
        isMasterOrg: true,
        isHome: true,
        isCurrent: true,
        createdAt: "2026-12-19T00:00:00.000Z",
        ownerName: "Исмаил",
        ownerEmail: "ismail@example.com",
        ownerPhone: "+7 (928) 111-22-33",
        clientsCount: 12,
        activeContractsCount: 8,
        overdueContractsCount: 1,
      },
      {
        id: "org-2",
        name: "Баракат Трейд",
        city: "Махачкала",
        isMasterOrg: false,
        isHome: false,
        isCurrent: false,
        createdAt: "2026-12-19T01:00:00.000Z",
        ownerName: "Ахмед",
        ownerEmail: "ahmed@barakat.ru",
        ownerPhone: "+7 988 555-66-77",
        clientsCount: 5,
        activeContractsCount: 3,
        overdueContractsCount: 0,
      },
    ];

    expect(filterMasterOrgs(sample, "баракат").map((o) => o.id)).toEqual(["org-2"]);
    expect(filterMasterOrgs(sample, "грозный").map((o) => o.id)).toEqual(["org-1"]);
    expect(filterMasterOrgs(sample, "988555").map((o) => o.id)).toEqual(["org-2"]);
    expect(filterMasterOrgs(sample, "ismail@").map((o) => o.id)).toEqual(["org-1"]);
  });
});
