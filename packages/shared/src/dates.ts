import { TZDate } from "@date-fns/tz";
import { format, subMonths } from "date-fns";

export const APP_TIMEZONE = "Asia/Jakarta";

/**
 * Formats a UTC millisecond timestamp as local YYYY-MM-DD in Asia/Jakarta (WIB).
 */
export function toLocalDateWib(timestampMs: number): string {
  const z = new TZDate(timestampMs, APP_TIMEZONE);
  return format(z, "yyyy-MM-dd");
}

/**
 * Extracts YYYY-MM from a YYYY-MM-DD local date string.
 */
export function toMonthKey(localDate: string): string {
  return localDate.slice(0, 7);
}

/**
 * Extracts DD from a YYYY-MM-DD local date string.
 */
export function toDayKey(localDate: string): string {
  return localDate.slice(8, 10);
}

/**
 * Formats a timestamp as YYYY-MM-DDTHH:mm in Asia/Jakarta for <input type="datetime-local">.
 */
export function toDateTimeLocalWib(timestampMs: number): string {
  const z = new TZDate(timestampMs, APP_TIMEZONE);
  return format(z, "yyyy-MM-dd'T'HH:mm");
}

/**
 * Parses YYYY-MM-DDTHH:mm (interpreted in Asia/Jakarta WIB) back to UTC milliseconds.
 */
export function parseDateTimeLocalWib(value: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value.trim());
  if (!match) {
    throw new Error(`Invalid WIB datetime string: ${value}`);
  }
  const [, y, m, d, hh, mm] = match;
  const z = new TZDate(
    Number(y),
    Number(m) - 1,
    Number(d),
    Number(hh),
    Number(mm),
    0,
    0,
    APP_TIMEZONE,
  );
  return z.getTime();
}

/**
 * Returns the YYYY-MM-01 cutoff date N months prior in WIB (for initial 3-month pull).
 */
export function cutoffLocalDateMonthsAgo(months: number, nowMs: number = Date.now()): string {
  const z = new TZDate(nowMs, APP_TIMEZONE);
  const shifted = subMonths(z, months);
  return `${format(shifted, "yyyy-MM")}-01`;
}
