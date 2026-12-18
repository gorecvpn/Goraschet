import { describe, it, expect, afterEach } from "vitest";
import { publicOrigin } from "../src/lib/url";

const origAppUrl = process.env.APP_URL;

afterEach(() => {
  if (origAppUrl === undefined) delete process.env.APP_URL;
  else process.env.APP_URL = origAppUrl;
});

describe("publicOrigin", () => {
  it("использует x-forwarded-host и x-forwarded-proto вместо 0.0.0.0:3000 в Docker", () => {
    process.env.APP_URL = "https://gorecmaster.top";
    const req = new Request("http://0.0.0.0:3000/api/support/impersonate?token=abc", {
      headers: {
        "x-forwarded-host": "gorecmaster.top",
        "x-forwarded-proto": "https",
      },
    });
    expect(publicOrigin(req)).toBe("https://gorecmaster.top");
  });

  it("падает на APP_URL если прокси-заголовков нет, а req.url равен 0.0.0.0:3000", () => {
    process.env.APP_URL = "https://gorecmaster.top/";
    const req = new Request("http://0.0.0.0:3000/api/support/impersonate?token=abc", {
      headers: { host: "0.0.0.0:3000" },
    });
    expect(publicOrigin(req)).toBe("https://gorecmaster.top");
  });

  it("использует Host если APP_URL не задан и Host не 0.0.0.0", () => {
    delete process.env.APP_URL;
    const req = new Request("http://0.0.0.0:3000/api/support/impersonate", {
      headers: { host: "localhost:3000" },
    });
    expect(publicOrigin(req)).toBe("http://localhost:3000");
  });

  it("игнорирует внутренний bind-адрес 0.0.0.0 даже в x-forwarded-host", () => {
    process.env.APP_URL = "https://gorecmaster.top";
    const req = new Request("http://0.0.0.0:3000/api/support/impersonate", {
      headers: { "x-forwarded-host": "0.0.0.0:3000", "x-forwarded-proto": "https" },
    });
    expect(publicOrigin(req)).toBe("https://gorecmaster.top");
  });
});
