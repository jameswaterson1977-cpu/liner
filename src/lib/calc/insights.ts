/**
 * Extra features beyond the six required ones. Every function here reads only the ArchiveIndex
 * (i.e. the individual scrobbles). Where Last.fm data would be needed that we do not have
 * (for example how popular an artist is globally), we do not pretend: see the README's
 * "Ideas not implemented" section.
 */
import type { ArchiveIndex } from "./archiveIndex";
import { memo } from "./cache";
import { getOverallRanking } from "./rankings";
import { getActivity } from "./stats";

/* ---------------------------------------------------------------- diversity */

export interface Diversity {
  totalArtists: number;
  top1Share: number;
  top10Share: number;
  /** exp(Shannon entropy): "as if you listened to this many artists equally". */
  effectiveArtists: number;
  /** 0 = everything is one artist, 1 = perfectly even across all artists. */
  evenness: number;
  singlePlayArtists: number;
  /** Artists with fewer than 5 scrobbles. */
  longTailArtists: number;
}

export function getDiversity(index: ArchiveIndex): Diversity {
  return memo(index, "diversity", () => {
    const { entries, totalScrobbles } = getOverallRanking(index, "artists");
    let entropy = 0;
    let top10 = 0;
    let singles = 0;
    let longTail = 0;
    entries.forEach((entry, position) => {
      const p = entry.count / totalScrobbles;
      entropy -= p * Math.log(p);
      if (position < 10) top10 += entry.count;
      if (entry.count === 1) singles++;
      if (entry.count < 5) longTail++;
    });
    return {
      totalArtists: entries.length,
      top1Share: entries.length ? entries[0].count / totalScrobbles : 0,
      top10Share: totalScrobbles ? top10 / totalScrobbles : 0,
      effectiveArtists: Math.exp(entropy),
      evenness: entries.length > 1 ? entropy / Math.log(entries.length) : 0,
      singlePlayArtists: singles,
      longTailArtists: longTail,
    };
  });
}

/* ------------------------------------------------- first/last per item */

interface FirstLast {
  trackFirst: Uint32Array;
  trackLast: Uint32Array;
  artistFirst: Uint32Array;
  artistLast: Uint32Array;
}

/** First and last scrobble time of every track and artist. 0 means "never" (timestamps are always > 0). */
export function getFirstLast(index: ArchiveIndex): FirstLast {
  return memo(index, "firstLast", () => {
    const trackFirst = new Uint32Array(index.tracks.length);
    const trackLast = new Uint32Array(index.tracks.length);
    const artistFirst = new Uint32Array(index.artists.length);
    const artistLast = new Uint32Array(index.artists.length);
    for (let i = 0; i < index.size; i++) {
      const t = index.trackIds[i];
      const a = index.artistIds[i];
      if (trackFirst[t] === 0) trackFirst[t] = index.ts[i];
      trackLast[t] = index.ts[i];
      if (artistFirst[a] === 0) artistFirst[a] = index.ts[i];
      artistLast[a] = index.ts[i];
    }
    return { trackFirst, trackLast, artistFirst, artistLast };
  });
}

/* ---------------------------------------------- fallen out of favour */

export interface FadedTrack {
  trackId: number;
  count: number;
  firstTs: number;
  lastTs: number;
  silentDays: number;
}

/**
 * Most-played tracks that you have not played for at least `silentDays` days,
 * measured against your latest scrobble (not today's date, so a long break doesn't flag everything).
 */
export function getFadedTracks(index: ArchiveIndex, silentDays = 365, limit = 15): FadedTrack[] {
  return memo(index, `faded:${silentDays}:${limit}`, () => {
    if (index.size === 0) return [];
    const { trackFirst, trackLast } = getFirstLast(index);
    const reference = index.ts[index.size - 1];
    const result: FadedTrack[] = [];
    for (const entry of getOverallRanking(index, "tracks").entries) {
      const silent = (reference - trackLast[entry.id]) / 86400;
      if (silent >= silentDays && entry.count >= 3) {
        result.push({ trackId: entry.id, count: entry.count, firstTs: trackFirst[entry.id], lastTs: trackLast[entry.id], silentDays: Math.floor(silent) });
        if (result.length >= limit) break;
      }
    }
    return result;
  });
}

/* ----------------------------------------------------- replay binges */

export interface Binge {
  trackId: number;
  day: number;
  count: number;
}

/** The most times a single track was played on a single day. */
export function getBinges(index: ArchiveIndex, limit = 10): Binge[] {
  return memo(index, `binges:${limit}`, () => {
    const { dayOf } = getActivity(index);
    const counts = new Map<number, number>();
    for (let i = 0; i < index.size; i++) {
      const key = dayOf[i] * 4_000_000 + index.trackIds[i];
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const all: Binge[] = [];
    counts.forEach((count, key) => {
      if (count >= 3) all.push({ trackId: key % 4_000_000, day: Math.floor(key / 4_000_000), count });
    });
    all.sort((a, b) => b.count - a.count || a.day - b.day);
    // Keep only each track's best day so one obsession doesn't fill the whole list.
    const seen = new Set<number>();
    return all.filter((b) => (seen.has(b.trackId) ? false : (seen.add(b.trackId), true))).slice(0, limit);
  });
}

/* --------------------------------------------------------- milestones */

export interface Milestone {
  n: number;
  index: number;
}

export function getMilestones(index: ArchiveIndex): Milestone[] {
  return memo(index, "milestones", () => {
    const targets = [1, 100, 500, 1000, 2500, 5000, 10_000, 25_000, 50_000, 75_000];
    for (let n = 100_000; n <= index.size; n += 50_000) targets.push(n);
    return targets.filter((n) => n <= index.size).map((n) => ({ n, index: n - 1 }));
  });
}

/* ------------------------------------------------------ artist timeline */

export interface ArtistTimeline {
  artistId: number;
  total: number;
  firstTs: number;
  lastTs: number;
  /** Longest stretch between two scrobbles of this artist. */
  longestGap: { days: number; fromTs: number; toTs: number } | null;
  activeMonths: number;
  peakMonth: { monthNumber: number; count: number } | null;
  months: { monthNumber: number; count: number }[];
  topTracks: { trackId: number; count: number }[];
}

export function getArtistTimeline(index: ArchiveIndex, artistId: number): ArtistTimeline | null {
  const { monthOf } = getActivity(index);
  const perMonth = new Map<number, number>();
  const perTrack = new Map<number, number>();
  let total = 0;
  let firstTs = 0;
  let lastTs = 0;
  let longestGap: ArtistTimeline["longestGap"] = null;

  for (let i = 0; i < index.size; i++) {
    if (index.artistIds[i] !== artistId) continue;
    const ts = index.ts[i];
    if (total === 0) firstTs = ts;
    else {
      const days = (ts - lastTs) / 86400;
      if (!longestGap || days > longestGap.days) longestGap = { days, fromTs: lastTs, toTs: ts };
    }
    lastTs = ts;
    total++;
    perMonth.set(monthOf[i], (perMonth.get(monthOf[i]) ?? 0) + 1);
    perTrack.set(index.trackIds[i], (perTrack.get(index.trackIds[i]) ?? 0) + 1);
  }
  if (total === 0) return null;

  const months: { monthNumber: number; count: number }[] = [];
  const firstMonth = monthOf[0];
  const lastMonth = monthOf[index.size - 1];
  let peakMonth: ArtistTimeline["peakMonth"] = null;
  for (let m = firstMonth; m <= lastMonth; m++) {
    const count = perMonth.get(m) ?? 0;
    months.push({ monthNumber: m, count });
    if (count > (peakMonth?.count ?? 0)) peakMonth = { monthNumber: m, count };
  }
  const topTracks = [...perTrack.entries()]
    .map(([trackId, count]) => ({ trackId, count }))
    .sort((a, b) => b.count - a.count || a.trackId - b.trackId)
    .slice(0, 8);

  return { artistId, total, firstTs, lastTs, longestGap, activeMonths: perMonth.size, peakMonth, months, topTracks };
}

/* ----------------------------------------------- artists over time */

export interface ArtistsOverTime {
  artistIds: number[];
  /** One row per month; counts[k] belongs to artistIds[k]; "other" is everything else. */
  rows: { monthNumber: number; counts: number[]; other: number }[];
}

export function getArtistsOverTime(index: ArchiveIndex, topK = 8): ArtistsOverTime {
  return memo(index, `artistsOverTime:${topK}`, () => {
    const { monthOf } = getActivity(index);
    const artistIds = getOverallRanking(index, "artists").entries.slice(0, topK).map((e) => e.id);
    const slot = new Map(artistIds.map((id, k) => [id, k]));
    if (index.size === 0) return { artistIds, rows: [] };

    const first = monthOf[0];
    const rows = Array.from({ length: monthOf[index.size - 1] - first + 1 }, (_, k) => ({
      monthNumber: first + k,
      counts: new Array<number>(artistIds.length).fill(0),
      other: 0,
    }));
    for (let i = 0; i < index.size; i++) {
      const row = rows[monthOf[i] - first];
      const k = slot.get(index.artistIds[i]);
      if (k === undefined) row.other++;
      else row.counts[k]++;
    }
    return { artistIds, rows };
  });
}

/* ------------------------------------------------------- monthly recap */

export interface MonthRecap {
  monthNumber: number;
  total: number;
  topArtist: { id: number; count: number };
  topTrack: { id: number; count: number };
}

/** For each month with listening: scrobble total, top artist and top track. Newest first. */
export function getMonthlyRecap(index: ArchiveIndex): MonthRecap[] {
  return memo(index, "monthlyRecap", () => {
    const { monthOf } = getActivity(index);
    const recaps: MonthRecap[] = [];
    let start = 0;
    while (start < index.size) {
      let end = start;
      while (end < index.size && monthOf[end] === monthOf[start]) end++;
      const artists = new Map<number, number>();
      const tracks = new Map<number, number>();
      for (let i = start; i < end; i++) {
        artists.set(index.artistIds[i], (artists.get(index.artistIds[i]) ?? 0) + 1);
        tracks.set(index.trackIds[i], (tracks.get(index.trackIds[i]) ?? 0) + 1);
      }
      const best = (m: Map<number, number>) => [...m.entries()].reduce((a, b) => (b[1] > a[1] || (b[1] === a[1] && b[0] < a[0]) ? b : a));
      const [artistId, artistCount] = best(artists);
      const [trackId, trackCount] = best(tracks);
      recaps.push({ monthNumber: monthOf[start], total: end - start, topArtist: { id: artistId, count: artistCount }, topTrack: { id: trackId, count: trackCount } });
      start = end;
    }
    return recaps.reverse();
  });
}

/* ------------------------------------------------ consistent artists */

export interface ConsistentArtist {
  artistId: number;
  years: number[];
  total: number;
}

/** Artists that made a calendar year's top 10 in the most different years. */
export function getConsistentArtists(index: ArchiveIndex, limit = 10): ConsistentArtist[] {
  return memo(index, `consistent:${limit}`, () => {
    const { monthOf } = getActivity(index);
    const yearsByArtist = new Map<number, number[]>();
    let start = 0;
    while (start < index.size) {
      const year = 1970 + Math.floor(monthOf[start] / 12);
      let end = start;
      while (end < index.size && 1970 + Math.floor(monthOf[end] / 12) === year) end++;
      const counts = new Map<number, number>();
      for (let i = start; i < end; i++) counts.set(index.artistIds[i], (counts.get(index.artistIds[i]) ?? 0) + 1);
      [...counts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0] - b[0])
        .slice(0, 10)
        .forEach(([artistId]) => {
          const list = yearsByArtist.get(artistId) ?? [];
          list.push(year);
          yearsByArtist.set(artistId, list);
        });
      start = end;
    }
    const totals = new Map(getOverallRanking(index, "artists").entries.map((e) => [e.id, e.count]));
    return [...yearsByArtist.entries()]
      .filter(([, years]) => years.length >= 2)
      .map(([artistId, years]) => ({ artistId, years, total: totals.get(artistId) ?? 0 }))
      .sort((a, b) => b.years.length - a.years.length || b.total - a.total)
      .slice(0, limit);
  });
}

/* ------------------------------------------------ artist search helper */

/** Finds artists whose name contains the text, most-played first. */
export function searchArtists(index: ArchiveIndex, text: string, limit = 8): { id: number; count: number }[] {
  const needle = text.trim().toLowerCase();
  if (!needle) return [];
  return getOverallRanking(index, "artists")
    .entries.filter((entry) => index.artists[entry.id].lower.includes(needle))
    .slice(0, limit)
    .map((entry) => ({ id: entry.id, count: entry.count }));
}
