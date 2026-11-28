import { describe, expect, it } from "vitest";
import { comparePartialDates, earliestDate, parsePartialDate, parseYear } from "@/lib/dates";

describe("parsePartialDate", () => {
  it.each([
    ["1975", { year: 1975, month: null, day: null }],
    ["1975-10", { year: 1975, month: 10, day: null }],
    ["1975-10-31", { year: 1975, month: 10, day: 31 }],
    ["  2001-03-07 ", { year: 2001, month: 3, day: 7 }],
  ])("parses %j", (input, expected) => {
    expect(parsePartialDate(input)).toMatchObject(expected);
  });

  it.each([undefined, null, "", "   ", "????", "75", "19755", "1975/10/31", "abcd", "0000", 1975, {}])(
    "returns null for %j without throwing",
    (input) => {
      expect(() => parsePartialDate(input)).not.toThrow();
      expect(parsePartialDate(input)).toBeNull();
    },
  );

  it("keeps the year when month or day are impossible", () => {
    expect(parsePartialDate("1999-13-01")).toMatchObject({ year: 1999, month: null, day: null });
    expect(parsePartialDate("1999-02-40")).toMatchObject({ year: 1999, month: 2, day: null });
  });
});

describe("parseYear / earliestDate", () => {
  it("extracts 4-digit years from every precision", () => {
    expect(parseYear("1984")).toBe(1984);
    expect(parseYear("1984-06")).toBe(1984);
    expect(parseYear("1984-06-04")).toBe(1984);
    expect(parseYear(undefined)).toBeNull();
  });

  it("finds the earliest across mixed precision and skips missing dates", () => {
    const d = earliestDate(["2011-05-02", undefined, "", "1991", "1991-09-24", "1993-02"]);
    expect(d?.year).toBe(1991);
    // a fully known date wins over a year-only date in the same year
    expect(d?.raw).toBe("1991-09-24");
  });

  it("returns null when nothing is valid", () => {
    expect(earliestDate([undefined, "", "????"])).toBeNull();
    expect(earliestDate([])).toBeNull();
  });

  it("orders by year, then month, then day", () => {
    const a = parsePartialDate("1991-09")!;
    const b = parsePartialDate("1991-09-24")!;
    const c = parsePartialDate("1990")!;
    expect(comparePartialDates(c, a)).toBeLessThan(0);
    expect(comparePartialDates(b, a)).toBeLessThan(0);
  });
});
