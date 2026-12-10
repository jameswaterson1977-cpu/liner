/**
 * Weekly charts.
 *
 * Weeks are real calendar weeks, Monday 00:00 to the next Monday 00:00 in the browser's local time.
 * (Not rolling windows.) For every week we rank tracks, artists and albums from the scrobbles
 * inside it, then compare with the previous week like a record chart: new entries, re-entries,
 * movement, peak position and weeks on chart.
 *
 * "On the chart" means inside that week's top CHART_SIZE for that kind of item.
 */
import type { ArchiveIndex } from "./archiveIndex";
import { memo } from "./cache";
import type { EntityKind } from "./rankings";

export const CHART_SIZE = 100;

export interface WeekSlot {
  /** 0-based position in the list of weeks. */
  week: number;
  /** Monday 00:00 local, unix seconds. */
  start: number;
  /** Next Monday 00:00 local (exclusive). */
  end: number;
  /** Scrobbles of this week are index.scrobbles[lo..hi). */
  lo: number;
  hi: number;
}

export function startOfWeekLocal(tsSec: number): number {
  const date = new Date(tsSec * 1000);
  const mondayOffset = (date.getDay() + 6) % 7;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - mondayOffset).getTime() / 1000;
}

function addOneWeek(startSec: number): number {
  const date = new Date(startSec * 1000);
  // Using calendar arithmetic (not +604800) keeps weeks aligned across daylight-saving changes.
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 7).getTime() / 1000;
}

/** Every calendar week from the first scrobble's week to the last scrobble's week, including empty weeks. */
export function buildWeekSlots(index: ArchiveIndex): WeekSlot[] {
  return memo(index, "weekSlots", () => {
    if (index.size === 0) return [];
    const slots: WeekSlot[] = [];
    const lastWeekStart = startOfWeekLocal(index.ts[index.size - 1]);
    let start = startOfWeekLocal(index.ts[0]);
    let pointer = 0;
    while (start <= lastWeekStart) {
      const end = addOneWeek(start);
      const lo = pointer;
      while (pointer < index.size && index.ts[pointer] < end) pointer++;
      slots.push({ week: slots.length, start, end, lo, hi: pointer });
      start = end;
    }
    return slots;
  });
}

/** Finds the week that contains a timestamp (clamped to the available weeks). */
export function weekIndexForTs(slots: WeekSlot[], tsSec: number): number {
  if (slots.length === 0) return 0;
  let lo = 0;
  let hi = slots.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >>> 1;
    if (slots[mid].start <= tsSec) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

interface ChartEntry {
  id: number;
  count: number;
  rank: number;
}

export interface WeekChart {
  entries: ChartEntry[];
  /** Distinct items played this week (not limited to the chart size). */
  unique: number;
}

export interface ChartHistory {
  kind: EntityKind;
  weeks: WeekChart[];
  /** For each item, the weeks it charted in and its position each time (ascending by week). */
  appearances: Map<number, { week: number; rank: number }[]>;
}

/** Ranks every week for one kind of item. One pass over the archive; results are cached. */
export function buildChartHistory(index: ArchiveIndex, kind: EntityKind): ChartHistory {
  return memo(index, `chartHistory:${kind}`, () => {
    const slots = buildWeekSlots(index);
    const ids = kind === "tracks" ? index.trackIds : kind === "artists" ? index.artistIds : index.albumIds;
    const weeks: WeekChart[] = [];
    const appearances = new Map<number, { week: number; rank: number }[]>();

    for (const slot of slots) {
      const counts = new Map<number, number>();
      for (let i = slot.lo; i < slot.hi; i++) {
        const id = ids[i];
        if (id < 0) continue; // scrobble has no album
        counts.set(id, (counts.get(id) ?? 0) + 1);
      }
      const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
      const entries: ChartEntry[] = [];
      let rank = 1;
      for (let position = 0; position < sorted.length && position < CHART_SIZE; position++) {
        if (position > 0 && sorted[position][1] < sorted[position - 1][1]) rank = position + 1;
        const [id, count] = sorted[position];
        entries.push({ id, count, rank });
        let list = appearances.get(id);
        if (!list) {
          list = [];
          appearances.set(id, list);
        }
        list.push({ week: slot.week, rank });
      }
      weeks.push({ entries, unique: counts.size });
    }
    return { kind, weeks, appearances };
  });
}

export type Movement = "new" | "re" | "up" | "down" | "same";

export interface ChartRow {
  id: number;
  rank: number;
  count: number;
  lastRank: number | null;
  movement: Movement;
  /** Positions gained (positive) or lost (negative) versus last week. 0 for new/re/same. */
  delta: number;
  peak: number;
  weeksOnChart: number;
}

/** The chart for one week, with movement versus the week before. */
export function buildChartRows(history: ChartHistory, week: number): ChartRow[] {
  const current = history.weeks[week];
  if (!current) return [];
  const previous = week > 0 ? history.weeks[week - 1] : null;
  const lastRanks = new Map<number, number>();
  previous?.entries.forEach((entry) => lastRanks.set(entry.id, entry.rank));

  return current.entries.map((entry) => {
    const list = history.appearances.get(entry.id) ?? [];
    let peak = entry.rank;
    let weeksOnChart = 0;
    for (const appearance of list) {
      if (appearance.week > week) break;
      weeksOnChart++;
      if (appearance.rank < peak) peak = appearance.rank;
    }
    const lastRank = lastRanks.get(entry.id) ?? null;
    let movement: Movement;
    let delta = 0;
    if (lastRank === null) {
      movement = weeksOnChart > 1 ? "re" : "new";
    } else if (entry.rank < lastRank) {
      movement = "up";
      delta = lastRank - entry.rank;
    } else if (entry.rank > lastRank) {
      movement = "down";
      delta = lastRank - entry.rank;
    } else {
      movement = "same";
    }
    return { id: entry.id, rank: entry.rank, count: entry.count, lastRank, movement, delta, peak, weeksOnChart };
  });
}

/** Items with the most weeks at number one (ties count, so a tie at #1 gives both a week). */
export function mostWeeksAtNumberOne(history: ChartHistory, limit = 5): { id: number; weeks: number }[] {
  const result: { id: number; weeks: number }[] = [];
  history.appearances.forEach((list, id) => {
    const weeks = list.reduce((sum, a) => sum + (a.rank === 1 ? 1 : 0), 0);
    if (weeks > 0) result.push({ id, weeks });
  });
  return result.sort((a, b) => b.weeks - a.weeks || a.id - b.id).slice(0, limit);
}
