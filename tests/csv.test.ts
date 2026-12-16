import { describe, it, expect } from "vitest";
import { parseCsv, toCsv, normDate } from "../src/lib/csv";

describe("csv", () => {
  it("parses semicolon csv with quotes", () => {
    const rows = parseCsv('ФИО;Товар\n"Иванов; Иван";"Телефон ""X"""\n\n');
    expect(rows).toEqual([["ФИО", "Товар"], ["Иванов; Иван", 'Телефон "X"']]);
  });
  it("detects comma separator", () => {
    expect(parseCsv("a,b\n1,2")).toEqual([["a", "b"], ["1", "2"]]);
  });
  it("round trips", () => {
    const csv = toCsv([["a;b", 1], ['q"', null]]);
    expect(parseCsv(csv)).toEqual([["a;b", "1"], ['q"', ""]]);
  });
  it("dates", () => {
    expect(normDate("5.03.2026")).toBe("2026-03-05");
    expect(normDate("2026-03-05")).toBe("2026-03-05");
  });
});
