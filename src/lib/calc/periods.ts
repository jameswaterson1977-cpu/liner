/**
 * Time-period filtering.
 *
 * HOW PERIODS ARE CALCULATED (documented, as the brief asks):
 *  - Every period is a ROLLING window that ends "now" and starts N days / N calendar months earlier.
 *      7 days    = now minus 7 × 24 hours
 *      1 month   = the same clock time one calendar month ago (local time; 31 Mar → 28/29 Feb)
 *      3, 6, 12  = likewise, 3, 6 and 12 calendar months ago
 *  - "Overall" is every scrobble in the archive.
 *  - These are NOT Last.fm's own chart periods, so numbers can legitimately differ from last.fm.
 *  - Weekly charts are separate: they use fixed calendar weeks (Monday 00:00 local time), see weekly.ts.
 *
 * The archive is sorted by timestamp, so a period is just a slice [lo, hi) of the index.
 * We find the slice edges with binary search.
 */
import type { ArchiveIndex } from "./archiveIndex";

export type Period = "overall" | "7d" | "1m" | "3m" | "6m" | "12m";

export const PERIOD_OPTIONS: { id: Period; label: string; long: string }[] = [
  { id: "overall", label: "Overall", long: "all time" },
  { id: "7d", label: "7 days", long: "the last 7 days" },
  { id: "1m", label: "1 month", long: "the last month" },
  { id: "3m", label: "3 months", long: "the last 3 months" },
  { id: "6m", label: "6 months", long: "the last 6 months" },
  { id: "12m", label: "12 months", long: "the last 12 months" },
];

/** A slice of the archive: scrobbles with index lo <= i < hi. */
export interface IndexRange {
  lo: number;
  hi: number;
}

/** Index of the first element with ts >= value (ts is sorted ascending). */
export function lowerBound(ts: Uint32Array, value: number): number {
  let lo = 0;
  let hi = ts.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (ts[mid] < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function subtractCalendarMonths(nowSec: number, months: number): number {
  const date = new Date(nowSec * 1000);
  const day = date.getDate();
  date.setDate(1); // avoid overflow, e.g. 31 Mar minus one month
  date.setMonth(date.getMonth() - months);
  const daysInTargetMonth = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  date.setDate(Math.min(day, daysInTargetMonth));
  return Math.floor(date.getTime() / 1000);
}

/** The unix timestamp at which the period begins (0 for overall). */
export function periodStartTs(period: Period, nowSec: number): number {
  switch (period) {
    case "overall":
      return 0;
    case "7d":
      return nowSec - 7 * 86400;
    case "1m":
      return subtractCalendarMonths(nowSec, 1);
    case "3m":
      return subtractCalendarMonths(nowSec, 3);
    case "6m":
      return subtractCalendarMonths(nowSec, 6);
    case "12m":
      return subtractCalendarMonths(nowSec, 12);
  }
}

export function rangeForPeriod(index: ArchiveIndex, period: Period, nowSec: number): IndexRange {
  return { lo: lowerBound(index.ts, periodStartTs(period, nowSec)), hi: index.size };
}

/** Scrobbles with startTs <= ts < endTs. */
export function rangeBetween(index: ArchiveIndex, startTs: number, endTs: number): IndexRange {
  return { lo: lowerBound(index.ts, startTs), hi: lowerBound(index.ts, endTs) };
}
