/**
 * General listening statistics, all derived from the scrobble archive.
 *
 * Time-of-day and calendar calculations use the browser's local time zone, because
 * "most active hour" only makes sense in the listener's own day. If you listen from another
 * time zone than your computer's, hourly numbers will be shifted accordingly.
 */
import type { ArchiveIndex } from "./archiveIndex";
import { memo } from "./cache";
import { getOverallRanking, type RankedEntry } from "./rankings";

const DAY_MS = 86_400_000;

export interface MonthCount {
  /** Months since January 1970, in local time. */
  monthNumber: number;
  year: number;
  /** 0 = January. */
  month: number;
  count: number;
}

export interface Activity {
  /** Monday first. */
  byWeekday: number[];
  byHour: number[];
  /** Weekday × hour grid, index = weekday * 24 + hour (weekday 0 = Monday). */
  byWeekdayHour: number[];
  /** Local calendar day of each scrobble, as days since 1970-01-01. Parallel to index.ts. */
  dayOf: Uint16Array;
  /** Local calendar month of each scrobble, as months since January 1970. Parallel to index.ts. */
  monthOf: Uint16Array;
  dailyCounts: Map<number, number>;
  /** Every month between the first and last scrobble (empty months included). */
  monthly: MonthCount[];
  yearly: { year: number; count: number }[];
  mostActiveDay: { day: number; count: number } | null;
  activeDays: number;
  /** Calendar days from the first to the last scrobble, inclusive. */
  spanDays: number;
}

export function formatDayNumber(day: number, options?: Intl.DateTimeFormatOptions): string {
  return new Date(day * DAY_MS).toLocaleDateString("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
    ...options,
  });
}

export function todayDayNumber(): number {
  const now = new Date();
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / DAY_MS;
}

/** One pass over the archive that produces every time-based aggregate. Cached. */
export function getActivity(index: ArchiveIndex): Activity {
  return memo(index, "activity", () => {
    const n = index.size;
    const byWeekday = new Array<number>(7).fill(0);
    const byHour = new Array<number>(24).fill(0);
    const byWeekdayHour = new Array<number>(168).fill(0);
    const dayOf = new Uint16Array(n);
    const monthOf = new Uint16Array(n);
    const dailyCounts = new Map<number, number>();
    const date = new Date(0);

    for (let i = 0; i < n; i++) {
      date.setTime(index.ts[i] * 1000);
      const year = date.getFullYear();
      const month = date.getMonth();
      const day = Date.UTC(year, month, date.getDate()) / DAY_MS;
      const weekday = (date.getDay() + 6) % 7;
      const hour = date.getHours();
      dayOf[i] = day;
      monthOf[i] = (year - 1970) * 12 + month;
      byWeekday[weekday]++;
      byHour[hour]++;
      byWeekdayHour[weekday * 24 + hour]++;
      dailyCounts.set(day, (dailyCounts.get(day) ?? 0) + 1);
    }

    let mostActiveDay: Activity["mostActiveDay"] = null;
    dailyCounts.forEach((count, day) => {
      if (!mostActiveDay || count > mostActiveDay.count || (count === mostActiveDay.count && day < mostActiveDay.day)) {
        mostActiveDay = { day, count };
      }
    });

    const monthly: MonthCount[] = [];
    const yearlyMap = new Map<number, number>();
    if (n > 0) {
      const counts = new Map<number, number>();
      for (let i = 0; i < n; i++) counts.set(monthOf[i], (counts.get(monthOf[i]) ?? 0) + 1);
      for (let m = monthOf[0]; m <= monthOf[n - 1]; m++) {
        const year = 1970 + Math.floor(m / 12);
        const count = counts.get(m) ?? 0;
        monthly.push({ monthNumber: m, year, month: m % 12, count });
        yearlyMap.set(year, (yearlyMap.get(year) ?? 0) + count);
      }
    }

    return {
      byWeekday,
      byHour,
      byWeekdayHour,
      dayOf,
      monthOf,
      dailyCounts,
      monthly,
      yearly: [...yearlyMap.entries()].map(([year, count]) => ({ year, count })),
      mostActiveDay,
      activeDays: dailyCounts.size,
      spanDays: n > 0 ? dayOf[n - 1] - dayOf[0] + 1 : 0,
    };
  });
}

export interface OverviewStats {
  total: number;
  uniqueTracks: number;
  uniqueArtists: number;
  uniqueAlbums: number;
  topTrack: RankedEntry | null;
  topArtist: RankedEntry | null;
  topAlbum: RankedEntry | null;
  firstTs: number | null;
  lastTs: number | null;
  avgPerDay: number | null;
  avgPerActiveDay: number | null;
  mostActiveDay: Activity["mostActiveDay"];
  activeDays: number;
  spanDays: number;
  scrobblesWithoutAlbum: number;
}

export function getOverviewStats(index: ArchiveIndex): OverviewStats {
  return memo(index, "overview", () => {
    const activity = getActivity(index);
    const albumRanking = getOverallRanking(index, "albums");
    return {
      total: index.size,
      uniqueTracks: index.tracks.length,
      uniqueArtists: index.artists.length,
      uniqueAlbums: index.albums.length,
      topTrack: getOverallRanking(index, "tracks").entries[0] ?? null,
      topArtist: getOverallRanking(index, "artists").entries[0] ?? null,
      topAlbum: albumRanking.entries[0] ?? null,
      firstTs: index.size ? index.ts[0] : null,
      lastTs: index.size ? index.ts[index.size - 1] : null,
      avgPerDay: activity.spanDays ? index.size / activity.spanDays : null,
      avgPerActiveDay: activity.activeDays ? index.size / activity.activeDays : null,
      mostActiveDay: activity.mostActiveDay,
      activeDays: activity.activeDays,
      spanDays: activity.spanDays,
      scrobblesWithoutAlbum: index.size - albumRanking.coveredScrobbles,
    };
  });
}

export interface Streaks {
  longest: { length: number; startDay: number; endDay: number } | null;
  /** Consecutive days with at least one scrobble, ending today or yesterday (otherwise 0). */
  current: number;
  longestGap: { days: number; startDay: number; endDay: number } | null;
}

/** Streaks of consecutive listening days, and the longest silence between two listening days. */
export function getStreaks(index: ArchiveIndex): Streaks {
  return memo(index, "streaks", () => {
    const days = [...getActivity(index).dailyCounts.keys()].sort((a, b) => a - b);
    if (days.length === 0) return { longest: null, current: 0, longestGap: null };

    let longest = { length: 1, startDay: days[0], endDay: days[0] };
    let longestGap: Streaks["longestGap"] = null;
    let runStart = days[0];
    for (let i = 1; i < days.length; i++) {
      if (days[i] === days[i - 1] + 1) {
        const length = days[i] - runStart + 1;
        if (length > longest.length) longest = { length, startDay: runStart, endDay: days[i] };
      } else {
        runStart = days[i];
        const gap = days[i] - days[i - 1] - 1;
        if (!longestGap || gap > longestGap.days) longestGap = { days: gap, startDay: days[i - 1] + 1, endDay: days[i] - 1 };
      }
    }

    const today = todayDayNumber();
    const set = new Set(days);
    let cursor = set.has(today) ? today : set.has(today - 1) ? today - 1 : null;
    let current = 0;
    while (cursor !== null && set.has(cursor)) {
      current++;
      cursor--;
    }
    return { longest, current, longestGap };
  });
}

/** "Mar 24" (or "March 2024" when long) for a month number from Activity.monthOf. */
export function formatMonthNumber(monthNumber: number, long = false): string {
  return new Date(Date.UTC(1970 + Math.floor(monthNumber / 12), monthNumber % 12, 1)).toLocaleDateString("en-GB", {
    timeZone: "UTC",
    month: long ? "long" : "short",
    year: long ? "numeric" : "2-digit",
  });
}
