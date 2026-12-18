import { describe, expect, it } from "vitest";
import {
  announcementStatus,
  dismissalKey,
  isAnnouncementVisibleNow,
  matchesAudience,
  parseMoscowDateTimeLocal,
  sanitizeAnnouncementLink,
  toMoscowDateTimeLocal,
} from "../src/lib/announcementsPure";

const now = new Date("2026-12-18T09:00:00Z");
const hour = 3600_000;

describe("isAnnouncementVisibleNow — окно показа", () => {
  it("активно без расписания", () => {
    expect(isAnnouncementVisibleNow({ active: true }, now)).toBe(true);
  });
  it("выключенное не показывается", () => {
    expect(isAnnouncementVisibleNow({ active: false }, now)).toBe(false);
  });
  it("startsAt в будущем — скрыто", () => {
    expect(isAnnouncementVisibleNow({ active: true, startsAt: new Date(now.getTime() + hour) }, now)).toBe(false);
  });
  it("startsAt в прошлом или ровно сейчас — показано", () => {
    expect(isAnnouncementVisibleNow({ active: true, startsAt: new Date(now.getTime() - hour) }, now)).toBe(true);
    expect(isAnnouncementVisibleNow({ active: true, startsAt: now }, now)).toBe(true);
  });
  it("endsAt в прошлом — скрыто, в будущем или ровно сейчас — показано", () => {
    expect(isAnnouncementVisibleNow({ active: true, endsAt: new Date(now.getTime() - hour) }, now)).toBe(false);
    expect(isAnnouncementVisibleNow({ active: true, endsAt: new Date(now.getTime() + hour) }, now)).toBe(true);
    expect(isAnnouncementVisibleNow({ active: true, endsAt: now }, now)).toBe(true);
  });
  it("внутри окна показа", () => {
    expect(
      isAnnouncementVisibleNow(
        { active: true, startsAt: new Date(now.getTime() - hour), endsAt: new Date(now.getTime() + hour) },
        now,
      ),
    ).toBe(true);
  });
  it("принимает строковые даты", () => {
    expect(isAnnouncementVisibleNow({ active: true, startsAt: "2026-12-19T00:00:00Z" }, now)).toBe(false);
  });
});

describe("announcementStatus", () => {
  it("определяет статусы", () => {
    expect(announcementStatus({ active: false }, now)).toBe("disabled");
    expect(announcementStatus({ active: true }, now)).toBe("active");
    expect(announcementStatus({ active: true, startsAt: new Date(now.getTime() + hour) }, now)).toBe("scheduled");
    expect(announcementStatus({ active: true, endsAt: new Date(now.getTime() - hour) }, now)).toBe("finished");
    expect(
      announcementStatus({ active: false, endsAt: new Date(now.getTime() - hour) }, now),
    ).toBe("disabled");
  });
});

describe("matchesAudience", () => {
  it("ALL видно везде", () => {
    expect(matchesAudience("ALL", "COMPANIES")).toBe(true);
    expect(matchesAudience("ALL", "ME")).toBe(true);
  });
  it("COMPANIES только в кабинете компаний", () => {
    expect(matchesAudience("COMPANIES", "COMPANIES")).toBe(true);
    expect(matchesAudience("COMPANIES", "ME")).toBe(false);
  });
  it("ME только в кабинете /me", () => {
    expect(matchesAudience("ME", "ME")).toBe(true);
    expect(matchesAudience("ME", "COMPANIES")).toBe(false);
  });
});

describe("sanitizeAnnouncementLink", () => {
  it("разрешает относительные пути", () => {
    expect(sanitizeAnnouncementLink("/settings#subscription")).toBe("/settings#subscription");
    expect(sanitizeAnnouncementLink("  /me  ")).toBe("/me");
  });
  it("разрешает http и https", () => {
    expect(sanitizeAnnouncementLink("https://gorecvpn.ru/help")).toBe("https://gorecvpn.ru/help");
    expect(sanitizeAnnouncementLink("http://example.com")).toBe("http://example.com");
    expect(sanitizeAnnouncementLink("HTTPS://example.com")).toBe("HTTPS://example.com");
  });
  it("отклоняет javascript: и другие протоколы", () => {
    expect(sanitizeAnnouncementLink("javascript:alert(1)")).toBeNull();
    expect(sanitizeAnnouncementLink("JavaScript:alert(1)")).toBeNull();
    expect(sanitizeAnnouncementLink("java\nscript:alert(1)")).toBeNull();
    expect(sanitizeAnnouncementLink("data:text/html,<script>")).toBeNull();
    expect(sanitizeAnnouncementLink("mailto:a@b.c")).toBeNull();
    expect(sanitizeAnnouncementLink("ftp://example.com")).toBeNull();
  });
  it("отклоняет протокол-относительные ссылки и мусор", () => {
    expect(sanitizeAnnouncementLink("//evil.com")).toBeNull();
    expect(sanitizeAnnouncementLink("/\\evil.com")).toBeNull();
    expect(sanitizeAnnouncementLink("example.com")).toBeNull();
    expect(sanitizeAnnouncementLink("https://")).toBeNull();
  });
  it("пустые значения дают null", () => {
    expect(sanitizeAnnouncementLink("")).toBeNull();
    expect(sanitizeAnnouncementLink(null)).toBeNull();
    expect(sanitizeAnnouncementLink(undefined)).toBeNull();
  });
});

describe("московское время в расписании", () => {
  it("datetime-local трактуется как MSK (UTC+3)", () => {
    expect(parseMoscowDateTimeLocal("2026-12-18T12:00")?.toISOString()).toBe("2026-12-18T09:00:00.000Z");
  });
  it("обратное преобразование", () => {
    expect(toMoscowDateTimeLocal(new Date("2026-12-18T09:00:00Z"))).toBe("2026-12-18T12:00");
    expect(toMoscowDateTimeLocal(null)).toBe("");
  });
  it("пусто — null, мусор — ошибка", () => {
    expect(parseMoscowDateTimeLocal("")).toBeNull();
    expect(() => parseMoscowDateTimeLocal("abc")).toThrow();
    expect(() => parseMoscowDateTimeLocal("2026-02-31T10:00")).toThrow();
  });
});

describe("dismissalKey", () => {
  it("меняется при редактировании объявления", () => {
    const a = dismissalKey("x", new Date("2026-12-18T09:00:00Z"));
    const b = dismissalKey("x", new Date("2026-12-18T10:00:00Z"));
    expect(a).toBe("x:2026-12-18T09:00:00.000Z");
    expect(a).not.toBe(b);
  });
});
