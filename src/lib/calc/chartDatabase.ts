/**
 * THE CHART DATABASE
 *
 * A complete weekly chart for EVERY week of the archive, calculated only from raw scrobbles
 * (nothing is imported from Last.fm's own charts, and nothing extra is stored: this lives in memory
 * and is rebuilt from the archive whenever it changes).
 *
 * METHODOLOGY
 *  - A week is Monday 00:00 to the next Monday 00:00 in the browser's local time zone (see weekly.ts).
 *    Each scrobble belongs to exactly one week, found with binary search on its timestamp, so none is
 *    ever counted twice or left out.
 *  - A week's chart ranks every item scrobbled that week by its scrobble count. Nothing is cut off:
 *    a track played once is on the chart. "Charting" therefore means "was scrobbled that week".
 *  - Ties share a rank (competition ranking: 1, 2, 2, 4). Inside a tie, items are listed in the order
 *    they first appeared in the whole archive. Every statistic uses the shared rank, never the list position.
 *  - Identity: tracks are matched by MusicBrainz id when present, otherwise by artist + title
 *    (case-insensitive). Albums by artist + title. Artists by name. See archiveIndex.ts.
 *
 * STORAGE (memory-friendly)
 *  The chart is flattened into typed arrays. `ids/counts/ranks` hold each week's entries back to back
 *  (best first). A second view groups the same entries by item (CSR layout), so "every week this song
 *  charted" is a contiguous slice. A 300,000-scrobble archive needs only a few megabytes.
 */
import type { ArchiveIndex } from "./archiveIndex";
import { memo } from "./cache";
import type { EntityKind } from "./rankings";
import { buildWeekSlots, type WeekSlot } from "./weekly";

export type WeekStatus = "ok" | "partial-start" | "in-progress" | "empty";

export interface ChartDatabase {
  kind: EntityKind;
  slots: WeekSlot[];
  weekCount: number;
  entityCount: number;
  /** Entries of week w live at flat positions weekOffsets[w] .. weekOffsets[w + 1] - 1, best rank first. */
  weekOffsets: Uint32Array;
  ids: Uint32Array;
  counts: Uint32Array;
  ranks: Uint32Array;
  /** Appearances of item i: entityOffsets[i] .. entityOffsets[i + 1] - 1, ascending by week. */
  entityOffsets: Uint32Array;
  appWeek: Uint32Array;
  /** Flat position (into ids/counts/ranks) of each appearance. */
  appPos: Uint32Array;
  /** Calendar year (local time) in which each week starts. */
  weekYear: Uint16Array;
  /** Why a week might be unreliable. "ok" means a normal full week. */
  status: WeekStatus[];
}

export function getChartDatabase(index: ArchiveIndex, kind: EntityKind): ChartDatabase {
  return memo(index, `chartDb:${kind}`, () => {
    const slots = buildWeekSlots(index);
    const idsByScrobble = kind === "tracks" ? index.trackIds : kind === "artists" ? index.artistIds : index.albumIds;
    const entityCount = kind === "tracks" ? index.tracks.length : kind === "artists" ? index.artists.length : index.albums.length;
    const weekCount = slots.length;

    // Every chart entry holds at least one scrobble, so the archive size bounds the total.
    const ids = new Uint32Array(index.size);
    const counts = new Uint32Array(index.size);
    const ranks = new Uint32Array(index.size);
    const weekOffsets = new Uint32Array(weekCount + 1);
    const scratch = new Uint32Array(entityCount);
    const perEntity = new Uint32Array(entityCount);

    let cursor = 0;
    for (let w = 0; w < weekCount; w++) {
      weekOffsets[w] = cursor;
      const touched: number[] = [];
      for (let i = slots[w].lo; i < slots[w].hi; i++) {
        const id = idsByScrobble[i];
        if (id < 0 || id > 0xfffffff0) continue; // scrobble has no album (stored as -1)
        if (scratch[id] === 0) touched.push(id);
        scratch[id]++;
      }
      touched.sort((a, b) => scratch[b] - scratch[a] || a - b);
      let rank = 1;
      for (let p = 0; p < touched.length; p++) {
        const id = touched[p];
        if (p > 0 && scratch[id] < scratch[touched[p - 1]]) rank = p + 1;
        ids[cursor] = id;
        counts[cursor] = scratch[id];
        ranks[cursor] = rank;
        perEntity[id]++;
        cursor++;
      }
      for (const id of touched) scratch[id] = 0;
    }
    weekOffsets[weekCount] = cursor;

    // Group the same entries by item.
    const entityOffsets = new Uint32Array(entityCount + 1);
    for (let id = 0; id < entityCount; id++) entityOffsets[id + 1] = entityOffsets[id] + perEntity[id];
    const appWeek = new Uint32Array(cursor);
    const appPos = new Uint32Array(cursor);
    const fill = entityOffsets.slice(0, entityCount);
    for (let w = 0; w < weekCount; w++) {
      for (let pos = weekOffsets[w]; pos < weekOffsets[w + 1]; pos++) {
        const k = fill[ids[pos]]++;
        appWeek[k] = w;
        appPos[k] = pos;
      }
    }

    const nowSec = Date.now() / 1000;
    const status: WeekStatus[] = slots.map((slot, w) => {
      if (slot.hi === slot.lo) return "empty";
      if (slot.end > nowSec) return "in-progress";
      if (w === 0 && index.ts[0] > slot.start) return "partial-start";
      return "ok";
    });

    return {
      kind,
      slots,
      weekCount,
      entityCount,
      weekOffsets,
      ids: ids.slice(0, cursor),
      counts: counts.slice(0, cursor),
      ranks: ranks.slice(0, cursor),
      entityOffsets,
      appWeek,
      appPos,
      weekYear: Uint16Array.from(slots, (s) => new Date(s.start * 1000).getFullYear()),
      status,
    };
  });
}

export const STATUS_LABEL: Record<WeekStatus, string> = {
  ok: "Complete week",
  "partial-start": "Partial week: the archive begins part-way through it",
  "in-progress": "In progress: this week hasn't finished yet",
  empty: "No scrobbles: a listening break, or scrobbles missing from the archive",
};

/* ------------------------------------------------------------------ lookups */

export interface ChartLine {
  id: number;
  rank: number;
  count: number;
}

export function weekEntries(db: ChartDatabase, week: number): ChartLine[] {
  const out: ChartLine[] = [];
  for (let p = db.weekOffsets[week]; p < db.weekOffsets[week + 1]; p++) out.push({ id: db.ids[p], rank: db.ranks[p], count: db.counts[p] });
  return out;
}

/** Rank and count of an item in a week, or null if it wasn't scrobbled that week. */
export function positionInWeek(db: ChartDatabase, id: number, week: number): { rank: number; count: number } | null {
  let lo = db.entityOffsets[id];
  let hi = db.entityOffsets[id + 1] - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const w = db.appWeek[mid];
    if (w === week) return { rank: db.ranks[db.appPos[mid]], count: db.counts[db.appPos[mid]] };
    if (w < week) lo = mid + 1;
    else hi = mid - 1;
  }
  return null;
}

/** One value per week: the item's rank, or null where it did not chart. */
export function rankSeries(db: ChartDatabase, id: number): (number | null)[] {
  const series = new Array<number | null>(db.weekCount).fill(null);
  for (let k = db.entityOffsets[id]; k < db.entityOffsets[id + 1]; k++) series[db.appWeek[k]] = db.ranks[db.appPos[k]];
  return series;
}

/* ------------------------------------------------------------------ careers */

export interface Run {
  length: number;
  startWeek: number;
  endWeek: number;
}

export interface Move {
  /** Positions gained (rise) or lost (fall). Always positive. */
  delta: number;
  week: number;
  from: number;
  to: number;
}

/** Everything about one item's chart life. */
export interface Career {
  id: number;
  weeks: number;
  peak: number;
  weeksAtPeak: number;
  at1: number;
  top3: number;
  top10: number;
  top25: number;
  top50: number;
  firstWeek: number;
  lastWeek: number;
  longestRun: Run;
  /** Consecutive weeks charting up to and including its latest appearance. */
  currentRun: number;
  longestTop10Run: Run;
  longestTop25Run: Run;
  longestTop50Run: Run;
  longestNo1Run: Run;
  totalCount: number;
  avgRank: number;
  yearsCharted: number;
  /** Times it came back after missing at least one week. */
  reEntries: number;
  /** Re-entries that returned inside the top 25. */
  strongReEntries: number;
  bestCount: { count: number; week: number };
  bestRise: Move | null;
  bestFall: Move | null;
}

const NO_RUN: Run = { length: 0, startWeek: 0, endWeek: 0 };
const THRESHOLDS = [Infinity, 10, 25, 50, 1] as const;

/**
 * Walks one item's appearances once and works out its whole career.
 * `moveCap`: rises must END within this rank, falls must START within it (so a jump from 400 to 380
 * in the long tail doesn't count as a "big" move). Pass Infinity to count every move.
 */
export function scanCareer(db: ChartDatabase, id: number, moveCap = 100): Career | null {
  const start = db.entityOffsets[id];
  const end = db.entityOffsets[id + 1];
  if (end === start) return null;

  const runs = THRESHOLDS.map(() => ({ len: 0, start: 0, last: -2, best: NO_RUN }));
  let peak = Infinity;
  let weeksAtPeak = 0;
  const tiers = { at1: 0, top3: 0, top10: 0, top25: 0, top50: 0 };
  let totalCount = 0;
  let rankSum = 0;
  let reEntries = 0;
  let strong = 0;
  let bestCount = { count: 0, week: 0 };
  let bestRise: Move | null = null;
  let bestFall: Move | null = null;
  const years = new Set<number>();
  let prevWeek = -2;
  let prevRank = 0;

  for (let k = start; k < end; k++) {
    const week = db.appWeek[k];
    const rank = db.ranks[db.appPos[k]];
    const count = db.counts[db.appPos[k]];
    totalCount += count;
    rankSum += rank;
    years.add(db.weekYear[week]);
    if (rank < peak) {
      peak = rank;
      weeksAtPeak = 1;
    } else if (rank === peak) weeksAtPeak++;
    if (rank === 1) tiers.at1++;
    if (rank <= 3) tiers.top3++;
    if (rank <= 10) tiers.top10++;
    if (rank <= 25) tiers.top25++;
    if (rank <= 50) tiers.top50++;
    if (count > bestCount.count) bestCount = { count, week };

    for (let t = 0; t < runs.length; t++) {
      if (rank > THRESHOLDS[t]) continue;
      const r = runs[t];
      if (r.len > 0 && r.last === week - 1) r.len++;
      else {
        r.len = 1;
        r.start = week;
      }
      r.last = week;
      if (r.len > r.best.length) r.best = { length: r.len, startWeek: r.start, endWeek: week };
    }

    if (prevWeek >= 0 && week > prevWeek + 1) {
      reEntries++;
      if (rank <= 25) strong++;
    }
    if (prevWeek === week - 1) {
      const delta = prevRank - rank;
      if (delta > 0 && rank <= moveCap && (!bestRise || delta > bestRise.delta)) bestRise = { delta, week, from: prevRank, to: rank };
      if (delta < 0 && prevRank <= moveCap && (!bestFall || -delta > bestFall.delta)) bestFall = { delta: -delta, week, from: prevRank, to: rank };
    }
    prevWeek = week;
    prevRank = rank;
  }

  const weeks = end - start;
  return {
    id,
    weeks,
    peak,
    weeksAtPeak,
    ...tiers,
    firstWeek: db.appWeek[start],
    lastWeek: db.appWeek[end - 1],
    longestRun: runs[0].best,
    currentRun: runs[0].len,
    longestTop10Run: runs[1].best,
    longestTop25Run: runs[2].best,
    longestTop50Run: runs[3].best,
    longestNo1Run: runs[4].best,
    totalCount,
    avgRank: rankSum / weeks,
    yearsCharted: years.size,
    reEntries,
    strongReEntries: strong,
    bestCount,
    bestRise,
    bestFall,
  };
}

/** Careers of every item that ever charted. Cached per archive and move cap. */
export function getAllCareers(index: ArchiveIndex, db: ChartDatabase, moveCap = 100): Career[] {
  return memo(index, `careers:${db.kind}:${moveCap}`, () => {
    const list: Career[] = [];
    for (let id = 0; id < db.entityCount; id++) {
      const career = scanCareer(db, id, moveCap);
      if (career) list.push(career);
    }
    return list;
  });
}

/* --------------------------------------------------------------- number ones */

export interface NumberOneWeek {
  week: number;
  ids: number[];
  count: number;
  /** Rank of each #1 in the previous week (null if absent). */
  prevRanks: (number | null)[];
  /** Consecutive weeks at #1 up to and including this one, per item. */
  streaks: number[];
  /** "new": first time at #1. "returning": was #1 before, not last week. "continuing": also #1 last week. */
  kinds: ("new" | "returning" | "continuing")[];
  /** Items that were #1 the previous week and are not any more. */
  replaced: number[];
  tied: boolean;
}

export function getNumberOnes(index: ArchiveIndex, db: ChartDatabase): NumberOneWeek[] {
  return memo(index, `numberOnes:${db.kind}`, () => {
    const result: NumberOneWeek[] = [];
    const everNo1 = new Set<number>();
    let prevStreaks = new Map<number, number>();
    let prevIds: number[] = [];
    for (let w = 0; w < db.weekCount; w++) {
      const from = db.weekOffsets[w];
      const to = db.weekOffsets[w + 1];
      if (to === from) {
        prevStreaks = new Map();
        prevIds = [];
        continue;
      }
      const ids: number[] = [];
      for (let p = from; p < to && db.ranks[p] === 1; p++) ids.push(db.ids[p]);
      const streaks = ids.map((id) => (prevStreaks.get(id) ?? 0) + 1);
      const kinds = ids.map((id) => (prevStreaks.has(id) ? "continuing" : everNo1.has(id) ? "returning" : "new") as NumberOneWeek["kinds"][number]);
      result.push({
        week: w,
        ids,
        count: db.counts[from],
        prevRanks: ids.map((id) => (w > 0 ? positionInWeek(db, id, w - 1)?.rank ?? null : null)),
        streaks,
        kinds,
        replaced: prevIds.filter((id) => !ids.includes(id)),
        tied: ids.length > 1,
      });
      prevStreaks = new Map(ids.map((id, i) => [id, streaks[i]]));
      prevIds = ids;
      ids.forEach((id) => everNo1.add(id));
    }
    return result;
  });
}

/* ------------------------------------------------------------------ movement */

export interface MoveEntry {
  id: number;
  rank: number;
  lastRank: number;
  delta: number;
}
export interface CountChange {
  id: number;
  count: number;
  prevCount: number;
  change: number;
}

export interface WeekMovement {
  risers: MoveEntry[];
  falls: MoveEntry[];
  newEntries: ChartLine[];
  reEntries: ChartLine[];
  exits: { id: number; lastRank: number; lastCount: number }[];
  unchanged: MoveEntry[];
  countGains: CountChange[];
  countDrops: CountChange[];
  hasPrevious: boolean;
}

/**
 * How one week's chart differs from the week before.
 *  - new entry: never charted in any earlier week.
 *  - re-entry: charted earlier, but NOT in the immediately preceding week.
 *  - exit: charted last week, absent this week.
 */
export function getWeekMovement(db: ChartDatabase, week: number): WeekMovement {
  const empty: WeekMovement = { risers: [], falls: [], newEntries: [], reEntries: [], exits: [], unchanged: [], countGains: [], countDrops: [], hasPrevious: false };
  if (week < 0 || week >= db.weekCount) return empty;
  const current = weekEntries(db, week);
  const previous = week > 0 ? weekEntries(db, week - 1) : [];
  const prevById = new Map(previous.map((e) => [e.id, e]));
  const currentIds = new Set(current.map((e) => e.id));
  const out: WeekMovement = { ...empty, hasPrevious: week > 0 };
  const changes: CountChange[] = [];

  for (const e of current) {
    const prev = prevById.get(e.id);
    if (!prev) {
      const first = db.appWeek[db.entityOffsets[e.id]];
      (first < week ? out.reEntries : out.newEntries).push(e);
      if (week > 0) changes.push({ id: e.id, count: e.count, prevCount: 0, change: e.count });
      continue;
    }
    const delta = prev.rank - e.rank;
    const entry: MoveEntry = { id: e.id, rank: e.rank, lastRank: prev.rank, delta };
    if (delta > 0) out.risers.push(entry);
    else if (delta < 0) out.falls.push(entry);
    else out.unchanged.push(entry);
    changes.push({ id: e.id, count: e.count, prevCount: prev.count, change: e.count - prev.count });
  }
  for (const p of previous) {
    if (currentIds.has(p.id)) continue;
    out.exits.push({ id: p.id, lastRank: p.rank, lastCount: p.count });
    changes.push({ id: p.id, count: 0, prevCount: p.count, change: -p.count });
  }
  out.risers.sort((a, b) => b.delta - a.delta || a.rank - b.rank);
  out.falls.sort((a, b) => a.delta - b.delta || a.rank - b.rank);
  out.exits.sort((a, b) => a.lastRank - b.lastRank);
  out.countGains = changes.filter((c) => c.change > 0).sort((a, b) => b.change - a.change || a.id - b.id);
  out.countDrops = changes.filter((c) => c.change < 0).sort((a, b) => a.change - b.change || a.id - b.id);
  return out;
}
