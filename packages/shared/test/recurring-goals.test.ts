import { describe, expect, it } from "vitest";
import { computeGoalProgress } from "../src/goals.js";
import {
  computeNextRecurringRunDate,
  deterministicRecurringTxId,
  recurringRunDateToWibEpochMs,
  resolveInitialRecurringRunDate,
  type RecurringRule,
} from "../src/recurring.js";
import { toLocalDateWib } from "../src/dates.js";

describe("Goals & Recurring schedules (PRD F8 & F9)", () => {
  it("clamps dayOfMonth 29-31 on short months (Feb non-leap & leap) then restores 31 in March", () => {
    const rule31: RecurringRule = { frequency: "monthly", dayOfMonth: 31 };

    // Non-leap year 2026: Jan 31 -> Feb 28 -> Mar 31 -> Apr 30
    const janRun = resolveInitialRecurringRunDate("2026-01-15", rule31);
    expect(janRun).toBe("2026-01-31");

    const febNonLeap = computeNextRecurringRunDate(janRun, rule31);
    expect(febNonLeap).toBe("2026-02-28");

    const mar = computeNextRecurringRunDate(febNonLeap, rule31);
    expect(mar).toBe("2026-03-31");

    const apr = computeNextRecurringRunDate(mar, rule31);
    expect(apr).toBe("2026-04-30");

    // Leap year 2024: Jan 31 -> Feb 29 -> Mar 31
    const febLeap = computeNextRecurringRunDate("2024-01-31", rule31);
    expect(febLeap).toBe("2024-02-29");
    expect(computeNextRecurringRunDate(febLeap, rule31)).toBe("2024-03-31");
  });

  it("advances weekly schedules and formats deterministic rec_ IDs & WIB epoch dates", () => {
    const ruleMon: RecurringRule = { frequency: "weekly", weekday: 1 }; // Monday
    // 2026-12-01 is Tuesday -> first Monday is 2026-12-07
    const first = resolveInitialRecurringRunDate("2026-12-01", ruleMon);
    expect(first).toBe("2026-12-07");
    expect(computeNextRecurringRunDate(first, ruleMon)).toBe("2026-12-14");

    expect(deterministicRecurringTxId("rec-01", "2026-12-07")).toBe("rec_rec-01_2026-12-07");
    expect(toLocalDateWib(recurringRunDateToWibEpochMs("2026-12-07"))).toBe("2026-12-07");
  });

  it("computes goal progress, remaining amount, and monthly needed integer Rupiah", () => {
    const progress = computeGoalProgress({
      targetAmount: 10_000_000,
      savedAmount: 1_500_000,
      deadline: "2027-06-01",
      todayDate: "2026-12-01",
    });

    expect(progress.percent).toBe(15);
    expect(progress.remainingAmount).toBe(8_500_000);
    expect(progress.monthsLeft).toBe(6);
    expect(progress.neededPerMonth).toBe(1_416_667);
    expect(progress.reached).toBe(false);

    const reached = computeGoalProgress({
      targetAmount: 5_000_000,
      savedAmount: 5_200_000,
      deadline: "2027-06-01",
      todayDate: "2026-12-01",
    });
    expect(reached.percent).toBe(100);
    expect(reached.remainingAmount).toBe(0);
    expect(reached.neededPerMonth).toBeNull();
    expect(reached.reached).toBe(true);
  });
});
