/**
 * "Explore" analytics: features beyond the original statistics, all derived from individual scrobbles.
 * Each function documents its rule, and none uses data the archive doesn't hold (no track lengths,
 * no listening time, no release dates).
 */
import type { ArchiveIndex } from "./archiveIndex";
import { memo } from "./cache";
import { getFirstLast } from "./insights";
import { lowerBound } from "./periods";
import { getOverallRanking } from "./rankings";
import { getActivity } from "./stats";

const DAY = 86400;

/* ------------------------------------------------- 1. artist loyalty index */

export interface LoyaltyRow {
  artistId: number;
  total: number;
  activeMonths: number;
  /** Months from the artist's first scrobble to the end of the archive, inclusive. */
  monthsSinceFirst: number;
  /** activeMonths / monthsSinceFirst: how steadily you kept coming back, penalising long absences. */
  loyalty: number;
  /** The same ratio measured only between first and last scrobble (ignores whether they are still played). */
  continuity: number;
  firstTs: number;
  lastTs: number;
}

/** Artists with at least `minScrobbles` plays and at least `minMonths` months since discovery. */
export function getArtistLoyalty(index: ArchiveIndex, minScrobbles = 20, minMonths = 6): LoyaltyRow[] {
  return memo(index, `loyalty:${minScrobbles}:${minMonths}`, () => {
    if (index.size === 0) return [];
    const { monthOf } = getActivity(index);
    const n = index.artists.length;
    const total = new Uint32Array(n);
    const active = new Uint32Array(n);
    const lastSeen = new Int32Array(n).fill(-1);
    const firstMonth = new Int32Array(n).fill(-1);
    const lastMonth = new Int32Array(n);
    for (let i = 0; i < index.size; i++) {
      const a = index.artistIds[i];
      const m = monthOf[i];
      total[a]++;
      if (lastSeen[a] !== m) {
        active[a]++;
        lastSeen[a] = m;
      }
      if (firstMonth[a] < 0) firstMonth[a] = m;
      lastMonth[a] = m;
    }
    const { artistFirst, artistLast } = getFirstLast(index);
    const endMonth = monthOf[index.size - 1];
    const rows: LoyaltyRow[] = [];
    for (let a = 0; a < n; a++) {
      const since = endMonth - firstMonth[a] + 1;
      if (total[a] < minScrobbles || since < minMonths) continue;
      rows.push({
        artistId: a,
        total: total[a],
        activeMonths: active[a],
        monthsSinceFirst: since,
        loyalty: active[a] / since,
        continuity: active[a] / (lastMonth[a] - firstMonth[a] + 1),
        firstTs: artistFirst[a],
        lastTs: artistLast[a],
      });
    }
    return rows.sort((x, y) => y.loyalty - x.loyalty || y.total - x.total);
  });
}

/* ------------------------------------------------ 2. artist abandonment */

export interface AbandonedArtist {
  artistId: number;
  total: number;
  firstTs: number;
  lastTs: number;
  silentDays: number;
}

/** Artists played at least `minTotal` times whose last scrobble is `silentDays`+ before the archive's newest scrobble. */
export function getAbandonedArtists(index: ArchiveIndex, minTotal = 30, silentDays = 365): { rows: AbandonedArtist[]; byYear: { year: number; count: number }[] } {
  return memo(index, `abandoned:${minTotal}:${silentDays}`, () => {
    if (index.size === 0) return { rows: [], byYear: [] };
    const { artistFirst, artistLast } = getFirstLast(index);
    const reference = index.ts[index.size - 1];
    const rows: AbandonedArtist[] = [];
    for (const e of getOverallRanking(index, "artists").entries) {
      if (e.count < minTotal) break;
      const silent = (reference - artistLast[e.id]) / DAY;
      if (silent >= silentDays) rows.push({ artistId: e.id, total: e.count, firstTs: artistFirst[e.id], lastTs: artistLast[e.id], silentDays: Math.floor(silent) });
    }
    const years = new Map<number, number>();
    rows.forEach((r) => years.set(new Date(r.lastTs * 1000).getFullYear(), (years.get(new Date(r.lastTs * 1000).getFullYear()) ?? 0) + 1));
    return { rows, byYear: [...years.entries()].sort((a, b) => a[0] - b[0]).map(([year, count]) => ({ year, count })) };
  });
}

/* ------------------------------------------------ 3. track resurrection */

export interface Comeback {
  trackId: number;
  gapDays: number;
  leftTs: number;
  returnTs: number;
  playsBefore: number;
  playsAfter: number;
}

/** Each track's longest silence of at least `gapDays`, followed by a return. */
export function getComebacks(index: ArchiveIndex, gapDays = 365): Comeback[] {
  return memo(index, `comebacks:${gapDays}`, () => {
    const n = index.tracks.length;
    const last = new Uint32Array(n);
    const seen = new Uint32Array(n);
    const best = new Map<number, Comeback>();
    for (let i = 0; i < index.size; i++) {
      const t = index.trackIds[i];
      const ts = index.ts[i];
      if (last[t] !== 0) {
        const gap = (ts - last[t]) / DAY;
        const current = best.get(t);
        if (gap >= gapDays && (!current || gap > current.gapDays)) best.set(t, { trackId: t, gapDays: Math.floor(gap), leftTs: last[t], returnTs: ts, playsBefore: seen[t], playsAfter: 0 });
      }
      last[t] = ts;
      seen[t]++;
    }
    const total = getOverallRanking(index, "tracks");
    const totals = new Map(total.entries.map((e) => [e.id, e.count]));
    return [...best.values()].map((c) => ({ ...c, playsAfter: (totals.get(c.trackId) ?? 0) - c.playsBefore })).sort((a, b) => b.gapDays - a.gapDays);
  });
}

/* ------------------------------------------------- 4. discovery timeline */

export interface DiscoveryYear {
  year: number;
  newArtists: number;
  /** Share of that year's scrobbles that came from artists first heard that same year. */
  freshShare: number;
  topDiscoveryId: number | null;
}

export function getDiscovery(index: ArchiveIndex): { monthly: { monthNumber: number; count: number }[]; yearly: DiscoveryYear[] } {
  return memo(index, "discovery", () => {
    if (index.size === 0) return { monthly: [], yearly: [] };
    const { monthOf, monthly } = getActivity(index);
    const firstMonth = new Int32Array(index.artists.length).fill(-1);
    for (let i = 0; i < index.size; i++) if (firstMonth[index.artistIds[i]] < 0) firstMonth[index.artistIds[i]] = monthOf[i];
    const counts = new Map<number, number>();
    firstMonth.forEach((m) => counts.set(m, (counts.get(m) ?? 0) + 1));
    const years = new Map<number, { total: number; fresh: number; artists: Map<number, number> }>();
    for (let i = 0; i < index.size; i++) {
      const year = 1970 + Math.floor(monthOf[i] / 12);
      const a = index.artistIds[i];
      const y = years.get(year) ?? { total: 0, fresh: 0, artists: new Map() };
      y.total++;
      if (1970 + Math.floor(firstMonth[a] / 12) === year) {
        y.fresh++;
        y.artists.set(a, (y.artists.get(a) ?? 0) + 1);
      }
      years.set(year, y);
    }
    return {
      monthly: monthly.map((m) => ({ monthNumber: m.monthNumber, count: counts.get(m.monthNumber) ?? 0 })),
      yearly: [...years.entries()].sort((a, b) => a[0] - b[0]).map(([year, y]) => ({
        year,
        newArtists: [...firstMonth].filter((m) => 1970 + Math.floor(m / 12) === year).length,
        freshShare: y.fresh / y.total,
        topDiscoveryId: [...y.artists.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
      })),
    };
  });
}

/* ----------------------------------------------------- 5. on this day */

export interface OnThisDay {
  year: number;
  count: number;
  topTrackId: number | null;
  topArtistId: number | null;
  firstIndex: number;
}

/** What you played on a given calendar date (month 0-11, day 1-31) in every year of the archive. */
export function getOnThisDay(index: ArchiveIndex, month: number, day: number): OnThisDay[] {
  if (index.size === 0) return [];
  const { dayOf } = getActivity(index);
  const bound = (value: number) => {
    let lo = 0;
    let hi = index.size;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (dayOf[mid] < value) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const firstYear = new Date(index.ts[0] * 1000).getFullYear();
  const lastYear = new Date(index.ts[index.size - 1] * 1000).getFullYear();
  const out: OnThisDay[] = [];
  for (let year = firstYear; year <= lastYear; year++) {
    const d = new Date(Date.UTC(year, month, day));
    if (d.getUTCMonth() !== month) continue; // e.g. 29 February in a non-leap year
    const dn = d.getTime() / 86_400_000;
    const lo = bound(dn);
    const hi = bound(dn + 1);
    if (hi === lo) {
      out.push({ year, count: 0, topTrackId: null, topArtistId: null, firstIndex: -1 });
      continue;
    }
    const tracks = new Map<number, number>();
    const artists = new Map<number, number>();
    for (let i = lo; i < hi; i++) {
      tracks.set(index.trackIds[i], (tracks.get(index.trackIds[i]) ?? 0) + 1);
      artists.set(index.artistIds[i], (artists.get(index.artistIds[i]) ?? 0) + 1);
    }
    const top = (m: Map<number, number>) => [...m.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
    out.push({ year, count: hi - lo, topTrackId: top(tracks), topArtistId: top(artists), firstIndex: lo });
  }
  return out;
}

/* ------------------------------------------------- 6. repeat behaviour */

export interface RepeatStats {
  /** Share of scrobbles that are the same track as the scrobble immediately before. */
  repeatShare: number;
  repeatScrobbles: number;
  longest: { trackId: number; length: number; startIndex: number }[];
  mostRepeated: { trackId: number; repeats: number }[];
}

export function getRepeatStats(index: ArchiveIndex): RepeatStats {
  return memo(index, "repeats", () => {
    let repeats = 0;
    const perTrack = new Map<number, number>();
    const streaks: { trackId: number; length: number; startIndex: number }[] = [];
    let start = 0;
    for (let i = 1; i <= index.size; i++) {
      if (i < index.size && index.trackIds[i] === index.trackIds[i - 1]) {
        repeats++;
        perTrack.set(index.trackIds[i], (perTrack.get(index.trackIds[i]) ?? 0) + 1);
        continue;
      }
      if (i - start >= 3) streaks.push({ trackId: index.trackIds[start], length: i - start, startIndex: start });
      start = i;
    }
    return {
      repeatShare: index.size ? repeats / index.size : 0,
      repeatScrobbles: repeats,
      longest: streaks.sort((a, b) => b.length - a.length || a.startIndex - b.startIndex).slice(0, 10),
      mostRepeated: [...perTrack.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([trackId, r]) => ({ trackId, repeats: r })),
    };
  });
}

/* --------------------------------------------------- 7. listening sessions */

export interface SessionStats {
  gapMinutes: number;
  sessions: number;
  avgScrobbles: number;
  medianScrobbles: number;
  perActiveDay: number;
  /** Histogram buckets: 1, 2-5, 6-10, 11-20, 21-50, 51+ scrobbles. */
  sizeBuckets: { label: string; count: number }[];
  startHours: number[];
  longest: { startIndex: number; scrobbles: number; spanSeconds: number }[];
}

/**
 * A session is a run of scrobbles with no gap longer than `gapMinutes` between neighbours.
 * "Span" is first-to-last scrobble time, NOT listening time (track lengths are unknown).
 */
export function getSessions(index: ArchiveIndex, gapMinutes = 30): SessionStats {
  return memo(index, `sessions:${gapMinutes}`, () => {
    const gap = gapMinutes * 60;
    const sizes: number[] = [];
    const starts: number[] = [];
    let start = 0;
    for (let i = 1; i <= index.size; i++) {
      if (i < index.size && index.ts[i] - index.ts[i - 1] <= gap) continue;
      if (i > start) {
        sizes.push(i - start);
        starts.push(start);
      }
      start = i;
    }
    const sorted = [...sizes].sort((a, b) => a - b);
    const buckets = [
      ["1", 1, 1],
      ["2 to 5", 2, 5],
      ["6 to 10", 6, 10],
      ["11 to 20", 11, 20],
      ["21 to 50", 21, 50],
      ["51 or more", 51, Infinity],
    ] as const;
    const startHours = new Array<number>(24).fill(0);
    const d = new Date(0);
    starts.forEach((s) => {
      d.setTime(index.ts[s] * 1000);
      startHours[d.getHours()]++;
    });
    const activeDays = getActivity(index).activeDays;
    return {
      gapMinutes,
      sessions: sizes.length,
      avgScrobbles: sizes.length ? index.size / sizes.length : 0,
      medianScrobbles: sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0,
      perActiveDay: activeDays ? sizes.length / activeDays : 0,
      sizeBuckets: buckets.map(([label, lo, hi]) => ({ label, count: sizes.filter((s) => s >= lo && s <= hi).length })),
      startHours,
      longest: sizes
        .map((scrobbles, k) => ({ startIndex: starts[k], scrobbles, spanSeconds: index.ts[starts[k] + scrobbles - 1] - index.ts[starts[k]] }))
        .sort((a, b) => b.scrobbles - a.scrobbles || a.startIndex - b.startIndex)
        .slice(0, 10),
    };
  });
}

/* ------------------------------------------------------ 8. anomalous days */

export interface AnomalousDay {
  day: number;
  count: number;
  z: number;
  topArtistId: number;
  topArtistCount: number;
}

/** Days with a scrobble total far above your normal (modified z-score above 3.5, using median and MAD of active days). */
export function getAnomalousDays(index: ArchiveIndex, limit = 15): { median: number; days: AnomalousDay[] } {
  return memo(index, `anomalousDays:${limit}`, () => {
    const { dailyCounts, dayOf } = getActivity(index);
    const counts = [...dailyCounts.values()].sort((a, b) => a - b);
    if (counts.length < 10) return { median: 0, days: [] };
    const median = counts[Math.floor(counts.length / 2)];
    const mad = counts.map((c) => Math.abs(c - median)).sort((a, b) => a - b)[Math.floor(counts.length / 2)];
    // Modified z-score = 0.6745 * (x - median) / MAD. If MAD is 0 (most days share one count), the standard
    // fallback is 1.253314 * mean absolute deviation instead, so a single huge day is still detected.
    const meanAd = counts.reduce((sum, c) => sum + Math.abs(c - median), 0) / counts.length;
    const scale = mad > 0 ? mad / 0.6745 : 1.253314 * meanAd;
    if (scale === 0) return { median, days: [] };
    const flagged = [...dailyCounts.entries()].map(([day, count]) => ({ day, count, z: (count - median) / scale })).filter((d) => d.z > 3.5).sort((a, b) => b.z - a.z).slice(0, limit);
    const days = flagged.map((f) => {
      const lo = lowerBound(Uint32Array.from(dayOf.subarray(0, index.size)), f.day);
      const artists = new Map<number, number>();
      for (let i = lo; i < index.size && dayOf[i] === f.day; i++) artists.set(index.artistIds[i], (artists.get(index.artistIds[i]) ?? 0) + 1);
      const [topArtistId, topArtistCount] = [...artists.entries()].sort((a, b) => b[1] - a[1])[0];
      return { ...f, topArtistId, topArtistCount };
    });
    return { median, days };
  });
}

/* --------------------------------------------------------- 9. rivalry */

export interface Rivalry {
  months: { monthNumber: number; a: number; b: number }[];
  yearly: { year: number; a: number; b: number; leader: "a" | "b" | "tie" }[];
  monthsLedA: number;
  monthsLedB: number;
  totalA: number;
  totalB: number;
}

export function getRivalry(index: ArchiveIndex, artistA: number, artistB: number): Rivalry {
  const { monthOf, monthly } = getActivity(index);
  const first = monthly.length ? monthly[0].monthNumber : 0;
  const months = monthly.map((m) => ({ monthNumber: m.monthNumber, a: 0, b: 0 }));
  for (let i = 0; i < index.size; i++) {
    const a = index.artistIds[i];
    if (a === artistA) months[monthOf[i] - first].a++;
    else if (a === artistB) months[monthOf[i] - first].b++;
  }
  const years = new Map<number, { a: number; b: number }>();
  let ledA = 0;
  let ledB = 0;
  let totalA = 0;
  let totalB = 0;
  for (const m of months) {
    const y = years.get(1970 + Math.floor(m.monthNumber / 12)) ?? { a: 0, b: 0 };
    y.a += m.a;
    y.b += m.b;
    years.set(1970 + Math.floor(m.monthNumber / 12), y);
    totalA += m.a;
    totalB += m.b;
    if (m.a > m.b) ledA++;
    else if (m.b > m.a) ledB++;
  }
  return {
    months,
    yearly: [...years.entries()].map(([year, y]) => ({ year, ...y, leader: y.a > y.b ? "a" : y.b > y.a ? "b" : "tie" })),
    monthsLedA: ledA,
    monthsLedB: ledB,
    totalA,
    totalB,
  };
}

/* -------------------------------------------------------- 10. taste drift */

export interface TasteYear {
  year: number;
  scrobbles: number;
  topArtists: { artistId: number; count: number }[];
  /** Cosine similarity of this year's artist counts with the previous year's (1 = identical taste, 0 = nothing in common). */
  similarityToPrevious: number | null;
}

export function getTasteDrift(index: ArchiveIndex): TasteYear[] {
  return memo(index, "tasteDrift", () => {
    const { monthOf } = getActivity(index);
    const years = new Map<number, Map<number, number>>();
    for (let i = 0; i < index.size; i++) {
      const y = 1970 + Math.floor(monthOf[i] / 12);
      const m = years.get(y) ?? new Map();
      m.set(index.artistIds[i], (m.get(index.artistIds[i]) ?? 0) + 1);
      years.set(y, m);
    }
    const ordered = [...years.entries()].sort((a, b) => a[0] - b[0]);
    const norm = (m: Map<number, number>) => Math.sqrt([...m.values()].reduce((s, v) => s + v * v, 0));
    return ordered.map(([year, counts], k) => {
      let similarity: number | null = null;
      if (k > 0) {
        const prev = ordered[k - 1][1];
        let dot = 0;
        counts.forEach((v, a) => (dot += v * (prev.get(a) ?? 0)));
        similarity = dot / (norm(counts) * norm(prev));
      }
      return {
        year,
        scrobbles: [...counts.values()].reduce((a, b) => a + b, 0),
        topArtists: [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 5).map(([artistId, count]) => ({ artistId, count })),
        similarityToPrevious: similarity,
      };
    });
  });
}

/* ------------------------------------------------------ 11. artist depth */

export interface ArtistDepth {
  artistId: number;
  total: number;
  distinctTracks: number;
  topTrackId: number;
  topTrackShare: number;
}

/** How broad your listening is within each artist: distinct songs played, and how much one song dominates. */
export function getArtistDepth(index: ArchiveIndex, minScrobbles = 20): ArtistDepth[] {
  return memo(index, `depth:${minScrobbles}`, () => {
    const per = new Map<number, { total: number; distinct: number; top: number; topCount: number }>();
    for (const e of getOverallRanking(index, "tracks").entries) {
      const artistId = index.tracks[e.id].artistId;
      const d = per.get(artistId) ?? { total: 0, distinct: 0, top: e.id, topCount: 0 };
      d.total += e.count;
      d.distinct++;
      if (e.count > d.topCount) {
        d.topCount = e.count;
        d.top = e.id;
      }
      per.set(artistId, d);
    }
    return [...per.entries()]
      .filter(([, d]) => d.total >= minScrobbles)
      .map(([artistId, d]) => ({ artistId, total: d.total, distinctTracks: d.distinct, topTrackId: d.top, topTrackShare: d.topCount / d.total }))
      .sort((a, b) => b.distinctTracks - a.distinctTracks || b.total - a.total);
  });
}

/* ----------------------------------------------------- 12. time capsule */

export interface YearBookends {
  year: number;
  firstIndex: number;
  lastIndex: number;
  scrobbles: number;
}

/** The first and last scrobble of every calendar year (local time). */
export function getTimeCapsule(index: ArchiveIndex): YearBookends[] {
  return memo(index, "timeCapsule", () => {
    const { monthOf } = getActivity(index);
    const out: YearBookends[] = [];
    let start = 0;
    while (start < index.size) {
      const year = 1970 + Math.floor(monthOf[start] / 12);
      let end = start;
      while (end < index.size && 1970 + Math.floor(monthOf[end] / 12) === year) end++;
      out.push({ year, firstIndex: start, lastIndex: end - 1, scrobbles: end - start });
      start = end;
    }
    return out;
  });
}
