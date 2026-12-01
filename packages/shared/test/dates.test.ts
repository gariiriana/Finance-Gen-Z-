import { describe, expect, it } from "vitest";
import {
  parseDateTimeLocalWib,
  toDateTimeLocalWib,
  toDayKey,
  toLocalDateWib,
  toMonthKey,
} from "../src/index.js";

describe("Asia/Jakarta (WIB) date helpers (PRD §5.2 & F5)", () => {
  it("keeps 23:30 WIB on the 31st on the 31st (not UTC next day)", () => {
    // 2026-12-31T23:30:00+07:00 == 2026-12-31T16:30:00Z (and 00:30 UTC is 17:30 UTC previous day; wait: 23:30 WIB = 16:30Z, while 01:30 WIB = 18:30Z prev day!)
    const ts = Date.parse("2026-12-31T23:30:00+07:00");
    const local = toLocalDateWib(ts);
    expect(local).toBe("2026-12-31");
    expect(toMonthKey(local)).toBe("2026-12");
    expect(toDayKey(local)).toBe("31");

    // 2027-01-01T01:30:00+07:00 == 2026-12-31T18:30:00Z -> must be 2027-01-01 in WIB!
    const tsEarlyJan = Date.parse("2027-01-01T01:30:00+07:00");
    expect(toLocalDateWib(tsEarlyJan)).toBe("2027-01-01");
  });

  it("round-trips datetime-local strings in WIB", () => {
    const str = "2026-12-31T23:30";
    const ms = parseDateTimeLocalWib(str);
    expect(toDateTimeLocalWib(ms)).toBe(str);
  });
});
