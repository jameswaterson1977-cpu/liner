/**
 * Chart eras and dominance.
 *
 * Nothing here is invented: every "period" is found by a stated, measurable rule, and each result keeps
 * the weeks that prove it so the interface can show the evidence.
 *
 *  - Turnover:   the share of this week's top-10 songs that were NOT in last week's top 10.
 *  - Evenness:   how evenly the week's scrobbles are spread across artists (Shannon entropy divided by
 *                its maximum): 1 = perfectly even, near 0 = one artist dominates the week.
 *  - Dominance:  an artist "dominates" a week when at least K of the top-N songs are theirs; a dominance
 *                period is a run of consecutive weeks in which that holds for the same artist.
 *  - Unusual activity: a week whose scrobble total is an outlier by the modified z-score (|z| > 3.5,
 *                median and MAD based, so a few huge weeks cannot distort the baseline).
 */
import type { ArchiveIndex } from "./archiveIndex";
import { memo } from "./cache";
import { getChartDatabase, positionInWeek, type ChartDatabase, type WeekStatus } from "./chartDatabase";

export interface WeekMetrics {
  week: number;
  scrobbles: number;
  uniqueTracks: number;
  uniqueArtists: number;
  evenness: number | null;
  turnover10: number | null;
  distinctArtistsInTop10: number;
  status: WeekStatus;
}

export function getWeekMetrics(index: ArchiveIndex): WeekMetrics[] {
  return memo(index, "weekMetrics", () => {
    const tracks = getChartDatabase(index, "tracks");
    const artists = getChartDatabase(index, "artists");
    const out: WeekMetrics[] = [];
    let prevTop: Set<number> | null = null;
    for (let w = 0; w < tracks.weekCount; w++) {
      const total = tracks.slots[w].hi - tracks.slots[w].lo;
      const top = new Set<number>();
      const top10Artists = new Set<number>();
      for (let p = tracks.weekOffsets[w]; p < tracks.weekOffsets[w + 1] && tracks.ranks[p] <= 10; p++) {
        top.add(tracks.ids[p]);
        top10Artists.add(index.tracks[tracks.ids[p]].artistId);
      }
      let entropy = 0;
      for (let p = artists.weekOffsets[w]; p < artists.weekOffsets[w + 1]; p++) {
        const share = artists.counts[p] / total;
        entropy -= share * Math.log(share);
      }
      const uniqueArtists = artists.weekOffsets[w + 1] - artists.weekOffsets[w];
      let turnover: number | null = null;
      if (prevTop && prevTop.size > 0 && top.size > 0) {
        let fresh = 0;
        top.forEach((id) => {
          if (!prevTop!.has(id)) fresh++;
        });
        turnover = fresh / top.size;
      }
      out.push({
        week: w,
        scrobbles: total,
        uniqueTracks: tracks.weekOffsets[w + 1] - tracks.weekOffsets[w],
        uniqueArtists,
        evenness: uniqueArtists > 1 ? entropy / Math.log(uniqueArtists) : null,
        turnover10: turnover,
        distinctArtistsInTop10: top10Artists.size,
        status: tracks.status[w],
      });
      prevTop = top;
    }
    return out;
  });
}

/** For each week: how many of the top `depth` songs belong to each artist. */
export function getArtistSlots(index: ArchiveIndex, depth: number): Map<number, number>[] {
  return memo(index, `artistSlots:${depth}`, () => {
    const db = getChartDatabase(index, "tracks");
    const result: Map<number, number>[] = [];
    for (let w = 0; w < db.weekCount; w++) {
      const slots = new Map<number, number>();
      for (let p = db.weekOffsets[w]; p < db.weekOffsets[w + 1] && db.ranks[p] <= depth; p++) {
        const artistId = index.tracks[db.ids[p]].artistId;
        slots.set(artistId, (slots.get(artistId) ?? 0) + 1);
      }
      result.push(slots);
    }
    return result;
  });
}

export interface DominancePeriod {
  artistId: number;
  startWeek: number;
  endWeek: number;
  weeks: number;
  avgSlots: number;
  peakSlots: number;
}

/** Runs of consecutive weeks in which one artist held at least `minSlots` of the top `depth` songs. */
export function findDominancePeriods(index: ArchiveIndex, depth: number, minSlots: number, minWeeks = 3): DominancePeriod[] {
  return memo(index, `dominance:${depth}:${minSlots}:${minWeeks}`, () => {
    const perWeek = getArtistSlots(index, depth);
    const open = new Map<number, { start: number; last: number; sum: number; peak: number }>();
    const done: DominancePeriod[] = [];
    const close = (artistId: number, run: { start: number; last: number; sum: number; peak: number }) => {
      const weeks = run.last - run.start + 1;
      if (weeks >= minWeeks) done.push({ artistId, startWeek: run.start, endWeek: run.last, weeks, avgSlots: run.sum / weeks, peakSlots: run.peak });
    };
    perWeek.forEach((slots, w) => {
      open.forEach((run, artistId) => {
        if ((slots.get(artistId) ?? 0) < minSlots) {
          close(artistId, run);
          open.delete(artistId);
        }
      });
      slots.forEach((n, artistId) => {
        if (n < minSlots) return;
        const run = open.get(artistId);
        if (run) {
          run.last = w;
          run.sum += n;
          run.peak = Math.max(run.peak, n);
        } else open.set(artistId, { start: w, last: w, sum: n, peak: n });
      });
    });
    open.forEach((run, artistId) => close(artistId, run));
    return done.sort((a, b) => b.weeks - a.weeks || b.avgSlots - a.avgSlots);
  });
}

export interface ActivityPeriod {
  startWeek: number;
  endWeek: number;
  direction: "high" | "low";
  avgScrobbles: number;
  strongestZ: number;
}

export interface ActivityAnalysis {
  median: number;
  mad: number;
  periods: ActivityPeriod[];
  /** Runs of 2 or more consecutive weeks with no scrobbles at all. */
  silences: { startWeek: number; endWeek: number; weeks: number }[];
}

export function analyseActivity(index: ArchiveIndex): ActivityAnalysis {
  return memo(index, "activityAnalysis", () => {
    const metrics = getWeekMetrics(index);
    const usable = metrics.filter((m) => m.status === "ok");
    const sorted = usable.map((m) => m.scrobbles).sort((a, b) => a - b);
    const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
    const deviations = usable.map((m) => Math.abs(m.scrobbles - median)).sort((a, b) => a - b);
    const mad = deviations.length ? deviations[Math.floor(deviations.length / 2)] : 0;

    const periods: ActivityPeriod[] = [];
    if (mad > 0) {
      let current: { start: number; last: number; dir: "high" | "low"; sum: number; n: number; z: number } | null = null;
      const flush = () => {
        if (current) periods.push({ startWeek: current.start, endWeek: current.last, direction: current.dir, avgScrobbles: current.sum / current.n, strongestZ: current.z });
        current = null;
      };
      for (const m of metrics) {
        const z = m.status === "ok" ? (0.6745 * (m.scrobbles - median)) / mad : 0;
        if (Math.abs(z) <= 3.5) {
          flush();
          continue;
        }
        const dir = z > 0 ? "high" : "low";
        if (current && current.last === m.week - 1 && current.dir === dir) {
          current.last = m.week;
          current.sum += m.scrobbles;
          current.n++;
          if (Math.abs(z) > Math.abs(current.z)) current.z = z;
        } else {
          flush();
          current = { start: m.week, last: m.week, dir, sum: m.scrobbles, n: 1, z };
        }
      }
      flush();
    }

    const silences: ActivityAnalysis["silences"] = [];
    let runStart = -1;
    metrics.forEach((m, i) => {
      if (m.status === "empty" && runStart < 0) runStart = i;
      if ((m.status !== "empty" || i === metrics.length - 1) && runStart >= 0) {
        const end = m.status === "empty" ? i : i - 1;
        if (end - runStart + 1 >= 2) silences.push({ startWeek: runStart, endWeek: end, weeks: end - runStart + 1 });
        runStart = -1;
      }
    });
    return { median, mad, periods, silences };
  });
}

export interface RangeSummary {
  fromWeek: number;
  toWeek: number;
  calendarWeeks: number;
  listeningWeeks: number;
  scrobbles: number;
  avgPerListeningWeek: number | null;
  avgTurnover: number | null;
  avgEvenness: number | null;
  topArtists: { artistId: number; slots: number }[];
  topSongs: { trackId: number; weeksInTop10: number }[];
  numberOnes: { trackId: number; weeks: number }[];
}

/** Summary of an inclusive range of weeks, used to compare two periods side by side. */
export function summarizeRange(index: ArchiveIndex, fromWeek: number, toWeek: number): RangeSummary {
  const db = getChartDatabase(index, "tracks");
  const metrics = getWeekMetrics(index);
  const artistSlots = getArtistSlots(index, 10);
  const lo = Math.max(0, Math.min(fromWeek, toWeek));
  const hi = Math.min(db.weekCount - 1, Math.max(fromWeek, toWeek));
  const slots = new Map<number, number>();
  const songs = new Map<number, number>();
  const ones = new Map<number, number>();
  let scrobbles = 0;
  let listening = 0;
  const turnover: number[] = [];
  const evenness: number[] = [];
  for (let w = lo; w <= hi; w++) {
    const m = metrics[w];
    scrobbles += m.scrobbles;
    if (m.scrobbles > 0) listening++;
    if (m.turnover10 !== null) turnover.push(m.turnover10);
    if (m.evenness !== null) evenness.push(m.evenness);
    artistSlots[w].forEach((n, a) => slots.set(a, (slots.get(a) ?? 0) + n));
    for (let p = db.weekOffsets[w]; p < db.weekOffsets[w + 1] && db.ranks[p] <= 10; p++) {
      songs.set(db.ids[p], (songs.get(db.ids[p]) ?? 0) + 1);
      if (db.ranks[p] === 1) ones.set(db.ids[p], (ones.get(db.ids[p]) ?? 0) + 1);
    }
  }
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const top = <K,>(map: Map<K, number>, n = 8) => [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
  return {
    fromWeek: lo,
    toWeek: hi,
    calendarWeeks: hi - lo + 1,
    listeningWeeks: listening,
    scrobbles,
    avgPerListeningWeek: listening ? scrobbles / listening : null,
    avgTurnover: avg(turnover),
    avgEvenness: avg(evenness),
    topArtists: top(slots).map(([artistId, n]) => ({ artistId, slots: n })),
    topSongs: top(songs).map(([trackId, n]) => ({ trackId, weeksInTop10: n })),
    numberOnes: top(ones, 5).map(([trackId, n]) => ({ trackId, weeks: n })),
  };
}

export { positionInWeek };
