import { describe, expect, it } from "vitest";
import { toLocalDateWib } from "../src/dates.js";
import {
  computeRecapMetrics,
  formatWeekdayShortDateId,
  getPeriodRange,
  listMonthsCoveringRange,
  shiftPeriodAnchor,
  type RecapTxInput,
} from "../src/periods.js";

describe("WIB period & recap calculations (PRD F5)", () => {
  it("places 23:30 WIB on Dec 31 into Dec 31 across all granularities", () => {
    const ts = new Date("2026-12-31T23:30:00+07:00").getTime();
    const localDate = toLocalDateWib(ts);
    expect(localDate).toBe("2026-12-31");

    const daily = getPeriodRange(localDate, "daily", "calendar", null);
    expect(daily.startDate).toBe("2026-12-31");
    expect(daily.endDate).toBe("2026-12-31");

    // 2026-12-31 is Thursday -> week is Monday 2026-12-28 .. Sunday 2027-01-03
    const weekly = getPeriodRange(localDate, "weekly", "calendar", null);
    expect(weekly.startDate).toBe("2026-12-28");
    expect(weekly.endDate).toBe("2027-01-03");

    const monthlyCal = getPeriodRange(localDate, "monthly", "calendar", null);
    expect(monthlyCal.startDate).toBe("2026-12-01");
    expect(monthlyCal.endDate).toBe("2026-12-31");

    const monthlyPayday25 = getPeriodRange(localDate, "monthly", "payday", 25);
    expect(monthlyPayday25.startDate).toBe("2026-12-25");
    expect(monthlyPayday25.endDate).toBe("2027-01-24");
  });

  it("starts weeks on Monday (Senin) and ends on Sunday (Minggu)", () => {
    // 2026-12-06 is Sunday -> still belongs to week 2026-11-30 (Mon) .. 2026-12-06 (Sun)
    expect(formatWeekdayShortDateId("2026-12-06")).toBe("Minggu, 6 Des");
    const week = getPeriodRange("2026-12-06", "weekly", "calendar", null);
    expect(week.startDate).toBe("2026-11-30");
    expect(week.endDate).toBe("2026-12-06");

    const nextAnchor = shiftPeriodAnchor(week, "weekly", "calendar", null, 1);
    const nextWeek = getPeriodRange(nextAnchor, "weekly", "calendar", null);
    expect(nextWeek.startDate).toBe("2026-12-07");
    expect(nextWeek.endDate).toBe("2026-12-13");
  });

  it("clamps payday 31 on 30-day months and February cleanly without gaps", () => {
    // Payday 31 in April (30 days): Apr 30 starts the cycle until May 30
    const aprLast = getPeriodRange("2026-04-30", "monthly", "payday", 31);
    expect(aprLast.startDate).toBe("2026-04-30");
    expect(aprLast.endDate).toBe("2026-05-30");

    // Previous cycle before Apr 30 is Mar 31 .. Apr 29
    const prevAnchor = shiftPeriodAnchor(aprLast, "monthly", "payday", 31, -1);
    const marCycle = getPeriodRange(prevAnchor, "monthly", "payday", 31);
    expect(marCycle.startDate).toBe("2026-03-31");
    expect(marCycle.endDate).toBe("2026-04-29");

    // February 2026 has 28 days: Feb cycle starts Feb 28 .. Mar 30
    const febAnchor = shiftPeriodAnchor(marCycle, "monthly", "payday", 31, -1);
    const febCycle = getPeriodRange(febAnchor, "monthly", "payday", 31);
    expect(febCycle.startDate).toBe("2026-02-28");
    expect(febCycle.endDate).toBe("2026-03-30");

    expect(listMonthsCoveringRange(febCycle.startDate, febCycle.endDate)).toEqual([
      "2026-02",
      "2026-03",
    ]);
  });

  it("computes sorted horizontal category bars, previous period delta %, weekly 7-day bars, and excludes transfers", () => {
    const range = getPeriodRange("2026-12-02", "weekly", "calendar", null);
    const txs: RecapTxInput[] = [
      {
        id: "t1",
        type: "expense",
        amount: 60_000,
        walletId: "w1",
        toWalletId: null,
        categoryId: "c-makan",
        note: "Makan",
        merchant: null,
        occurredAt: 200,
        localDate: "2026-12-01",
        receiptIds: [],
        deleted: 0,
      },
      {
        id: "t2",
        type: "expense",
        amount: 20_000,
        walletId: "w1",
        toWalletId: null,
        categoryId: "c-trans",
        note: "Ojek",
        merchant: null,
        occurredAt: 100,
        localDate: "2026-12-01",
        receiptIds: [],
        deleted: 0,
      },
      {
        id: "t3",
        type: "transfer",
        amount: 500_000,
        walletId: "w1",
        toWalletId: "w2",
        categoryId: null,
        note: "Transfer",
        merchant: null,
        occurredAt: 300,
        localDate: "2026-12-02",
        receiptIds: [],
        deleted: 0,
      },
      {
        id: "t4",
        type: "income",
        amount: 100_000,
        walletId: "w1",
        toWalletId: null,
        categoryId: "c-gaji",
        note: "Bonus",
        merchant: null,
        occurredAt: 400,
        localDate: "2026-12-03",
        receiptIds: [],
        deleted: 0,
      },
    ];

    const prevTxs: RecapTxInput[] = [
      {
        id: "p1",
        type: "expense",
        amount: 100_000,
        walletId: "w1",
        toWalletId: null,
        categoryId: "c-makan",
        note: "Minggu lalu",
        merchant: null,
        occurredAt: 50,
        localDate: "2026-11-25",
        receiptIds: [],
        deleted: 0,
      },
    ];

    const metrics = computeRecapMetrics(txs, prevTxs, range);
    expect(metrics.income).toBe(100_000);
    expect(metrics.expense).toBe(80_000);
    expect(metrics.net).toBe(20_000);
    expect(metrics.expenseChangePct).toBe(-20);
    expect(metrics.categoryBreakdown).toEqual([
      { categoryId: "c-makan", amount: 60_000, sharePct: 75 },
      { categoryId: "c-trans", amount: 20_000, sharePct: 25 },
    ]);
    expect(metrics.dayBuckets.map((d) => d.shortLabel)).toEqual([
      "Sen",
      "Sel",
      "Rab",
      "Kam",
      "Jum",
      "Sab",
      "Min",
    ]);
    expect(metrics.dayGroups[0]?.localDate).toBe("2026-12-03");
    expect(metrics.dayGroups[2]?.expense).toBe(80_000);
  });
});
