import { describe, expect, it } from "vitest";
import {
  ADMIN_ROLES,
  ADMIN_ROLE_LABEL,
  assertAdminPermission,
  canAccessAdminPath,
  hasAdminPermission,
  isValidAdminRole,
  normalizeAdminRole,
} from "../src/lib/adminRbac";
import {
  IMPERSONATION_HANDOFF_TTL_MS,
  IMPERSONATION_TTL_MS,
  signImpersonationToken,
  verifyImpersonationToken,
} from "../src/lib/impersonation";
import {
  frozenDealErrorMessage,
  isDisputeActive,
  normalizeDisputeStatus,
} from "../src/lib/disputes";

describe("adminRbac — матрица прав администраторов", () => {
  it("содержит 4 роли с русскими подписями", () => {
    expect(ADMIN_ROLES).toEqual(["SUPERADMIN", "MODERATOR", "FINANCE", "SUPPORT"]);
    expect(ADMIN_ROLE_LABEL.SUPERADMIN).toBe("Супер-админ");
    expect(ADMIN_ROLE_LABEL.MODERATOR).toBe("Модератор");
    expect(ADMIN_ROLE_LABEL.FINANCE).toBe("Финансист");
    expect(ADMIN_ROLE_LABEL.SUPPORT).toBe("Поддержка");
  });

  it("SUPERADMIN имеет полный доступ ко всем разделам и действиям", () => {
    expect(hasAdminPermission("SUPERADMIN", "dashboard")).toBe(true);
    expect(hasAdminPermission("SUPERADMIN", "users.manage")).toBe(true);
    expect(hasAdminPermission("SUPERADMIN", "system.manage")).toBe(true);
    expect(hasAdminPermission("SUPERADMIN", "companies.delete")).toBe(true);
    expect(hasAdminPermission("SUPERADMIN", "impersonate")).toBe(true);
    expect(hasAdminPermission("SUPERADMIN", "disputes.write")).toBe(true);
    expect(hasAdminPermission("SUPERADMIN", "billing.write")).toBe(true);
    expect(hasAdminPermission("SUPERADMIN", "export.all")).toBe(true);
  });

  it("MODERATOR имеет доступ к верификации, спорам, физлицам, сделкам и чтению баннеров, но не к биллингу и админам", () => {
    expect(hasAdminPermission("MODERATOR", "verification")).toBe(true);
    expect(hasAdminPermission("MODERATOR", "disputes.read")).toBe(true);
    expect(hasAdminPermission("MODERATOR", "disputes.write")).toBe(true);
    expect(hasAdminPermission("MODERATOR", "people.write")).toBe(true);
    expect(hasAdminPermission("MODERATOR", "deals.write")).toBe(true);
    expect(hasAdminPermission("MODERATOR", "announcements.read")).toBe(true);

    expect(hasAdminPermission("MODERATOR", "announcements.write")).toBe(false);
    expect(hasAdminPermission("MODERATOR", "billing.read")).toBe(false);
    expect(hasAdminPermission("MODERATOR", "billing.write")).toBe(false);
    expect(hasAdminPermission("MODERATOR", "impersonate")).toBe(false);
    expect(hasAdminPermission("MODERATOR", "users.manage")).toBe(false);
    expect(hasAdminPermission("MODERATOR", "companies.delete")).toBe(false);
  });

  it("FINANCE имеет доступ к биллингу, доходам, подпискам компаний и экспорту биллинга, но не к спорам, паспортам и удалению", () => {
    expect(hasAdminPermission("FINANCE", "billing.read")).toBe(true);
    expect(hasAdminPermission("FINANCE", "billing.write")).toBe(true);
    expect(hasAdminPermission("FINANCE", "revenue.read")).toBe(true);
    expect(hasAdminPermission("FINANCE", "revenue.write")).toBe(true);
    expect(hasAdminPermission("FINANCE", "companies.read")).toBe(true);
    expect(hasAdminPermission("FINANCE", "companies.write")).toBe(true);
    expect(hasAdminPermission("FINANCE", "contracts.read")).toBe(true);
    expect(hasAdminPermission("FINANCE", "export.billing")).toBe(true);

    expect(hasAdminPermission("FINANCE", "companies.delete")).toBe(false);
    expect(hasAdminPermission("FINANCE", "verification")).toBe(false);
    expect(hasAdminPermission("FINANCE", "disputes.write")).toBe(false);
    expect(hasAdminPermission("FINANCE", "impersonate")).toBe(false);
    expect(hasAdminPermission("FINANCE", "users.manage")).toBe(false);
  });

  it("SUPPORT имеет доступ только на чтение + impersonate, без удаления и редактирования биллинга/админов", () => {
    expect(hasAdminPermission("SUPPORT", "dashboard")).toBe(true);
    expect(hasAdminPermission("SUPPORT", "companies.read")).toBe(true);
    expect(hasAdminPermission("SUPPORT", "people.read")).toBe(true);
    expect(hasAdminPermission("SUPPORT", "deals.read")).toBe(true);
    expect(hasAdminPermission("SUPPORT", "contracts.read")).toBe(true);
    expect(hasAdminPermission("SUPPORT", "entities.read")).toBe(true);
    expect(hasAdminPermission("SUPPORT", "disputes.read")).toBe(true);
    expect(hasAdminPermission("SUPPORT", "audit.read")).toBe(true);
    expect(hasAdminPermission("SUPPORT", "impersonate")).toBe(true);

    expect(hasAdminPermission("SUPPORT", "companies.write")).toBe(false);
    expect(hasAdminPermission("SUPPORT", "companies.delete")).toBe(false);
    expect(hasAdminPermission("SUPPORT", "billing.write")).toBe(false);
    expect(hasAdminPermission("SUPPORT", "disputes.write")).toBe(false);
    expect(hasAdminPermission("SUPPORT", "users.manage")).toBe(false);
    expect(hasAdminPermission("SUPPORT", "system.manage")).toBe(false);
  });

  it("неизвестная роль безопасно сводится к SUPPORT (наименьшие привилегии)", () => {
    expect(isValidAdminRole("UNKNOWN")).toBe(false);
    expect(normalizeAdminRole("UNKNOWN")).toBe("SUPPORT");
    expect(normalizeAdminRole(null)).toBe("SUPPORT");
    expect(hasAdminPermission("UNKNOWN", "users.manage")).toBe(false);
  });

  it("assertAdminPermission бросает понятную ошибку на русском", () => {
    expect(() => assertAdminPermission("SUPPORT", "billing.write")).toThrow(/Недостаточно прав.*Поддержка/);
    expect(() => assertAdminPermission("MODERATOR", "users.manage")).toThrow(/Недостаточно прав.*Модератор/);
    expect(() => assertAdminPermission("SUPERADMIN", "users.manage")).not.toThrow();
  });

  it("canAccessAdminPath скрывает недоступные пункты меню", () => {
    expect(canAccessAdminPath("MODERATOR", "/admin/disputes")).toBe(true);
    expect(canAccessAdminPath("MODERATOR", "/admin/billing")).toBe(false);
    expect(canAccessAdminPath("FINANCE", "/admin/billing")).toBe(true);
    expect(canAccessAdminPath("FINANCE", "/admin/promos")).toBe(true);
    expect(canAccessAdminPath("MODERATOR", "/admin/promos")).toBe(false);
    expect(canAccessAdminPath("SUPPORT", "/admin/promos")).toBe(false);
    expect(canAccessAdminPath("SUPERADMIN", "/admin/promos")).toBe(true);
    expect(canAccessAdminPath("FINANCE", "/admin/verification")).toBe(false);
    expect(canAccessAdminPath("SUPPORT", "/admin/audit")).toBe(true);
    expect(canAccessAdminPath("SUPPORT", "/admin/users")).toBe(false);
  });
});

describe("impersonation — подписанные токены режима поддержки", () => {
  const secret = "test-impersonation-secret-123";
  const basePayload = {
    orgId: "org_123",
    orgName: "ООО ГораСчёт Тест",
    adminId: "adm_1",
    adminEmail: "support@goraschet.ru",
  };

  it("подписывает и проверяет handoff-токен в пределах TTL", () => {
    const now = 1_700_000_000_000;
    const token = signImpersonationToken(
      { ...basePayload, kind: "handoff" },
      IMPERSONATION_HANDOFF_TTL_MS,
      now,
      secret,
    );
    const verified = verifyImpersonationToken(token, "handoff", now + 30_000, secret);
    expect(verified).not.toBeNull();
    expect(verified?.orgId).toBe("org_123");
    expect(verified?.adminEmail).toBe("support@goraschet.ru");
    expect(verified?.kind).toBe("handoff");
  });

  it("отклоняет просроченный токен", () => {
    const now = 1_700_000_000_000;
    const token = signImpersonationToken(
      { ...basePayload, kind: "handoff" },
      IMPERSONATION_HANDOFF_TTL_MS,
      now,
      secret,
    );
    expect(verifyImpersonationToken(token, "handoff", now + IMPERSONATION_HANDOFF_TTL_MS + 1, secret)).toBeNull();
  });

  it("отклоняет подмену типа токена (handoff нельзя использовать как session)", () => {
    const now = 1_700_000_000_000;
    const token = signImpersonationToken(
      { ...basePayload, kind: "handoff" },
      IMPERSONATION_TTL_MS,
      now,
      secret,
    );
    expect(verifyImpersonationToken(token, "session", now + 1000, secret)).toBeNull();
  });

  it("отклоняет изменённую подпись или payload", () => {
    const now = 1_700_000_000_000;
    const token = signImpersonationToken(
      { ...basePayload, kind: "session" },
      IMPERSONATION_TTL_MS,
      now,
      secret,
    );
    const [body, sig] = token.split(".");
    const tamperedSig = sig.slice(0, -1) + (sig.endsWith("A") ? "B" : "A");
    expect(verifyImpersonationToken(body + "." + tamperedSig, "session", now + 1000, secret)).toBeNull();
    expect(verifyImpersonationToken(token, "session", now + 1000, "wrong-secret")).toBeNull();
    expect(verifyImpersonationToken("not-a-valid-token", "session", now + 1000, secret)).toBeNull();
  });
});

describe("disputes — вспомогательные функции арбитража", () => {
  it("корректно нормализует статусы и определяет активные споры", () => {
    expect(normalizeDisputeStatus("IN_REVIEW")).toBe("IN_REVIEW");
    expect(normalizeDisputeStatus("UNKNOWN")).toBe("OPEN");
    expect(isDisputeActive("OPEN")).toBe(true);
    expect(isDisputeActive("IN_REVIEW")).toBe(true);
    expect(isDisputeActive("RESOLVED")).toBe(false);
    expect(isDisputeActive("REJECTED")).toBe(false);
  });

  it("формирует понятное сообщение о заморозке сделки Мурабаха", () => {
    expect(frozenDealErrorMessage("Проверка комплектации")).toContain("Сделка Мурабаха заморожена арбитражем");
    expect(frozenDealErrorMessage("Проверка комплектации")).toContain("Проверка комплектации");
    expect(frozenDealErrorMessage(null)).toContain("ГораСчёт");
  });
});
