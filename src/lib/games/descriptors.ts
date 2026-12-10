/**
 * The fact library. A Descriptor is a verifiable statement about a kind of item ("have at least 50 scrobbles",
 * "were first scrobbled in March 2021") together with the exact set of items it is true for. Because the
 * member set is computed from the archive, any question built from it is correct by construction.
 */
import { memo } from "../calc/cache";
import { startOfWeekLocal } from "../calc/weekly";
import { getActivity, formatDayNumber, formatMonthNumber } from "../calc/stats";
import { career, db, fmtDate, fmtMonth, NOUN, type GameData, type Kind } from "./data";

export interface Descriptor {
  id: string;
  family: string;
  kind: Kind;
  /** Completes "All four tracks ___" / "Three of these tracks ___". */
  plural: string;
  /** Completes "This track ___" / "Name a track that ___". */
  singular: string;
  hint: string;
  members: Set<number>;
  /** For threshold families: items qualify when score >= threshold (so near-misses can be found). */
  threshold?: number;
  score?: (id: number) => number;
  evidence: (id: number) => string;
  /** True for families that are a simple "at least N" count (used by the Auction). */
  counting?: boolean;
}

const firstLetter = (s: string): string | null => {
  const m = /[A-Za-z]/.exec(s.trim()[0] ?? "");
  return m ? m[0].toUpperCase() : null;
};

export function getDescriptors(data: GameData, kind: Kind): Descriptor[] {
  return memo(data.index, `descriptors:${kind}`, () => build(data, kind));
}

export function descriptorById(data: GameData, kind: Kind, id: string): Descriptor | undefined {
  return getDescriptors(data, kind).find((d) => d.id === id);
}

function build(data: GameData, kind: Kind): Descriptor[] {
  const { index } = data;
  const n = data.count[kind];
  const noun = NOUN[kind].many;
  const T = data.total[kind];
  const firstTs = data.first[kind];
  const database = db(data, kind);
  const careers = Array.from({ length: n }, (_, id) => career(data, kind, id));
  const out: Descriptor[] = [];
  const activity = getActivity(index);
  const idsArr = kind === "tracks" ? index.trackIds : kind === "artists" ? index.artistIds : index.albumIds;

  const add = (d: Omit<Descriptor, "kind" | "members"> & { members: Iterable<number> }) => {
    const members = new Set(d.members);
    if (members.size >= 1 && members.size < n) out.push({ ...d, kind, members });
  };
  /** A family of "score >= v" statements. */
  const thr = (family: string, values: number[], score: (id: number) => number, text: (v: number) => [string, string], hint: string, evidence: (id: number) => string, counting = false) => {
    const scores = new Float64Array(n);
    for (let id = 0; id < n; id++) scores[id] = score(id);
    for (const v of values) {
      const members: number[] = [];
      for (let id = 0; id < n; id++) if (scores[id] >= v) members.push(id);
      const [plural, singular] = text(v);
      add({ id: `${family}:${v}`, family, plural, singular, hint, members, threshold: v, score: (id) => scores[id], evidence, counting });
    }
  };
  /** A family with one statement per distinct key (letter, month, year, artist…). */
  const group = (family: string, keyOf: (id: number) => string | null, text: (key: string) => [string, string], hint: string, evidence: (id: number) => string) => {
    const groups = new Map<string, number[]>();
    for (let id = 0; id < n; id++) {
      const key = keyOf(id);
      if (key === null) continue;
      const g = groups.get(key);
      if (g) g.push(id);
      else groups.set(key, [id]);
    }
    groups.forEach((members, key) => {
      const [plural, singular] = text(key);
      add({ id: `${family}:${key}`, family, plural, singular, hint, members, evidence });
    });
  };
  const nameOf = (id: number) => (kind === "tracks" ? index.tracks[id].name : kind === "artists" ? index.artists[id].name : index.albums[id].title);
  const artistOf = (id: number) => (kind === "tracks" ? index.tracks[id].artistId : kind === "albums" ? index.albums[id].artistId : id);

  thr("plays", kind === "artists" ? [50, 100, 250, 500, 1000, 2500] : kind === "albums" ? [25, 50, 100, 250, 500] : [10, 25, 50, 100, 250, 500, 1000], (id) => T[id], (v) => [`have at least ${v} scrobbles`, `has at least ${v} scrobbles`], "It is about how much you have played them overall.", (id) => `${T[id]} scrobbles`, true);

  thr("top", [-50, -25, -10, -3, -1], (id) => -(careers[id]?.peak ?? 9e9), (v) => (v === -1 ? ["have reached #1 in a weekly chart", "has reached #1 in a weekly chart"] : [`have reached the top ${-v} of a weekly chart`, `has reached the top ${-v} of a weekly chart`]), "It is about their best-ever week in your weekly charts.", (id) => `best weekly position #${careers[id]?.peak}`);
  thr("wk1", [1, 2, 3, 5, 10], (id) => careers[id]?.at1 ?? 0, (v) => [`have spent at least ${v} ${v === 1 ? "week" : "weeks"} at #1`, `has spent at least ${v} ${v === 1 ? "week" : "weeks"} at #1`], "It is about weeks at the top of your weekly charts.", (id) => `${careers[id]?.at1} weeks at #1`);
  thr("run", [3, 5, 10, 20, 40], (id) => careers[id]?.longestRun.length ?? 0, (v) => [`have been played in at least ${v} weeks in a row`, `has been played in at least ${v} weeks in a row`], "It is about unbroken streaks of weekly listening.", (id) => `${careers[id]?.longestRun.length} weeks in a row`);
  thr("top10run", [2, 4, 8], (id) => careers[id]?.longestTop10Run.length ?? 0, (v) => [`have stayed in the weekly top 10 for ${v} weeks in a row`, `has stayed in the weekly top 10 for ${v} weeks in a row`], "It is about chart longevity near the top.", (id) => `${careers[id]?.longestTop10Run.length} weeks in a row in the top 10`);
  thr("comeback", [1, 3, 6], (id) => careers[id]?.reEntries ?? 0, (v) => [`have returned to your weekly chart after a break at least ${v} ${v === 1 ? "time" : "times"}`, `has returned to your weekly chart after a break at least ${v} ${v === 1 ? "time" : "times"}`], "It is about disappearing from your weekly chart and coming back.", (id) => `${careers[id]?.reEntries} comebacks`);

  group("letter", (id) => firstLetter(nameOf(id)), (k) => [`have names beginning with “${k}”`, `has a name beginning with “${k}”`], "It is about how their names begin.", (id) => nameOf(id));
  group("firstMonth", (id) => (firstTs[id] ? `${new Date(firstTs[id] * 1000).getFullYear()}-${new Date(firstTs[id] * 1000).getMonth()}` : null), (k) => {
    const [y, m] = k.split("-").map(Number);
    const label = fmtMonth(new Date(y, m, 15).getTime() / 1000);
    return [`were first scrobbled in ${label}`, `was first scrobbled in ${label}`];
  }, "It is about when each first entered your listening history.", (id) => `first scrobble ${fmtDate(firstTs[id])}`);
  group("firstYear", (id) => (firstTs[id] ? String(new Date(firstTs[id] * 1000).getFullYear()) : null), (k) => [`were first scrobbled in ${k}`, `was first scrobbled in ${k}`], "It is about the year each first entered your listening history.", (id) => `first scrobble ${fmtDate(firstTs[id])}`);

  // Finer-grained facts. Mostly useful for the Detective, where clues must narrow the library down to one item.
  {
    const bandOf = (t: number) => (t <= 10 ? t : 10 + Math.floor(Math.log(t / 10) / Math.log(1.12)));
    const bands = new Map<number, number[]>();
    for (let id = 0; id < n; id++) (bands.get(bandOf(T[id])) ?? bands.set(bandOf(T[id]), []).get(bandOf(T[id]))!).push(id);
    bands.forEach((members, key) => {
      const lo = Math.min(...members.map((id) => T[id]));
      const hi = Math.max(...members.map((id) => T[id]));
      add({ id: `band:${key}`, family: "band", plural: lo === hi ? `have exactly ${lo} scrobbles` : `have between ${lo} and ${hi} scrobbles`, singular: lo === hi ? `has exactly ${lo} scrobbles` : `has between ${lo} and ${hi} scrobbles`, hint: "It is about how much you have played them overall.", members, evidence: (id) => `${T[id]} scrobbles` });
    });
    const weekStart = (ts: number) => startOfWeekLocal(ts);
    group("firstWeek", (id) => (firstTs[id] ? String(weekStart(firstTs[id])) : null), (k) => [`were first scrobbled in the week of ${fmtDate(Number(k))}`, `was first scrobbled in the week of ${fmtDate(Number(k))}`], "It is about the exact week each first entered your history.", (id) => `first scrobble ${fmtDate(firstTs[id])}`);
    const lastTs = data.last[kind];
    group("lastMonth", (id) => (lastTs[id] ? `${new Date(lastTs[id] * 1000).getFullYear()}-${new Date(lastTs[id] * 1000).getMonth()}` : null), (k) => {
      const [y, m] = k.split("-").map(Number);
      const label = fmtMonth(new Date(y, m, 15).getTime() / 1000);
      return [`were last scrobbled in ${label}`, `was last scrobbled in ${label}`];
    }, "It is about the last time each was played.", (id) => `last scrobble ${fmtDate(lastTs[id])}`);
  }

  if (kind === "tracks") {
    const dayCounts = new Map<number, number>();
    const bestDay = new Map<number, { n: number; day: number }>();
    const byDate = new Map<number, Set<number>>();
    for (let i = 0; i < index.size; i++) {
      const t = index.trackIds[i];
      const day = activity.dayOf[i];
      const key = day * 4_000_000 + t;
      const c = (dayCounts.get(key) ?? 0) + 1;
      dayCounts.set(key, c);
      const b = bestDay.get(t);
      if (!b || c > b.n) bestDay.set(t, { n: c, day });
      let s = byDate.get(day);
      if (!s) byDate.set(day, (s = new Set()));
      s.add(t);
    }
    thr("day", [5, 10, 20, 30, 50], (id) => bestDay.get(id)?.n ?? 0, (v) => [`have been scrobbled at least ${v} times in a single day`, `has been scrobbled at least ${v} times in a single day`], "It is about their busiest single day.", (id) => `${bestDay.get(id)?.n} scrobbles on ${formatDayNumber(bestDay.get(id)!.day)}`);
    byDate.forEach((set, day) => add({ id: `date:${day}`, family: "date", plural: `were all played on ${formatDayNumber(day)}`, singular: `was played on ${formatDayNumber(day)}`, hint: "It is about one particular day.", members: set, evidence: () => `played on ${formatDayNumber(day)}` }));
    const byArtist = new Map<number, number[]>();
    const byAlbum = new Map<number, number[]>();
    index.tracks.forEach((t, id) => {
      (byArtist.get(t.artistId) ?? byArtist.set(t.artistId, []).get(t.artistId)!).push(id);
      if (t.albumId >= 0) (byAlbum.get(t.albumId) ?? byAlbum.set(t.albumId, []).get(t.albumId)!).push(id);
    });
    byArtist.forEach((members, a) => add({ id: `artist:${a}`, family: "artist", plural: `are by ${index.artists[a].name}`, singular: `is by ${index.artists[a].name}`, hint: "It is about who made them.", members, evidence: (id) => `by ${index.artists[index.tracks[id].artistId].name}` }));
    byAlbum.forEach((members, a) => add({ id: `album:${a}`, family: "album", plural: `are from the album “${index.albums[a].title}” by ${index.artists[index.albums[a].artistId].name}`, singular: `is from the album “${index.albums[a].title}” by ${index.artists[index.albums[a].artistId].name}`, hint: "It is about the record they appear on.", members, evidence: () => `on ${index.albums[a].title}` }));
    for (let k = 1; k <= 15; k++) add({ id: `peakIs:${k}`, family: "peakIs", plural: `have a best weekly chart position of exactly #${k}`, singular: `has a best weekly chart position of exactly #${k}`, hint: "It is about their best-ever week in your weekly charts.", members: careers.flatMap((c, id) => (c && c.peak === k ? [id] : [])), evidence: (id) => `best weekly position #${careers[id]?.peak}` });
  }

  if (kind === "artists") {
    const trackCount = new Uint32Array(n);
    index.tracks.forEach((t) => trackCount[t.artistId]++);
    thr("tracks", [5, 10, 25, 50], (id) => trackCount[id], (v) => [`have at least ${v} different songs in your history`, `has at least ${v} different songs in your history`], "It is about how many of their songs you have played.", (id) => `${trackCount[id]} different songs`, true);
    const monthBest = new Map<number, { n: number; month: number }>();
    const mc = new Map<number, number>();
    for (let i = 0; i < index.size; i++) {
      const a = index.artistIds[i];
      const key = activity.monthOf[i] * 4_000_000 + a;
      const c = (mc.get(key) ?? 0) + 1;
      mc.set(key, c);
      const b = monthBest.get(a);
      if (!b || c > b.n) monthBest.set(a, { n: c, month: activity.monthOf[i] });
    }
    thr("month", [25, 50, 100, 200], (id) => monthBest.get(id)?.n ?? 0, (v) => [`have been scrobbled at least ${v} times in a single month`, `has been scrobbled at least ${v} times in a single month`], "It is about their busiest single month.", (id) => `${monthBest.get(id)?.n} scrobbles in ${formatMonthNumber(monthBest.get(id)!.month, true)}`, true);
    const yearly = new Map<number, Map<number, number>>();
    for (let i = 0; i < index.size; i++) {
      const y = 1970 + Math.floor(activity.monthOf[i] / 12);
      const m = yearly.get(y) ?? new Map<number, number>();
      m.set(index.artistIds[i], (m.get(index.artistIds[i]) ?? 0) + 1);
      yearly.set(y, m);
    }
    yearly.forEach((m, y) => {
      const ranked = [...m.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
      const cutoff = ranked[19]?.[1];
      if (cutoff === undefined) return;
      const members = ranked.filter(([, c]) => c > cutoff || (c === cutoff && ranked.findIndex(([, x]) => x === cutoff) + ranked.filter(([, x]) => x === cutoff).length <= 20)).map(([id]) => id);
      add({ id: `top20:${y}`, family: "top20", plural: `were among your 20 most-played artists in ${y}`, singular: `was among your 20 most-played artists in ${y}`, hint: "It is about a particular year of your listening.", members, evidence: (id) => `${m.get(id) ?? 0} scrobbles in ${y}` });
    });
  }

  if (kind === "albums") {
    const heard = new Map<number, Set<number>>();
    for (let i = 0; i < index.size; i++) {
      const al = index.albumIds[i];
      if (al < 0) continue;
      (heard.get(al) ?? heard.set(al, new Set()).get(al)!).add(index.trackIds[i]);
    }
    thr("tracksHeard", [3, 5, 8, 10, 12], (id) => heard.get(id)?.size ?? 0, (v) => [`have at least ${v} different tracks that you have played`, `has at least ${v} different tracks that you have played`], "It is about how much of each record you have explored.", (id) => `${heard.get(id)?.size} different tracks played`, true);
    const byArtist = new Map<number, number[]>();
    index.albums.forEach((al, id) => (byArtist.get(al.artistId) ?? byArtist.set(al.artistId, []).get(al.artistId)!).push(id));
    byArtist.forEach((members, a) => add({ id: `artist:${a}`, family: "artist", plural: `are by ${index.artists[a].name}`, singular: `is by ${index.artists[a].name}`, hint: "It is about who made them.", members, evidence: () => `by ${index.artists[a].name}` }));
  }
  void idsArr;
  void database;
  void artistOf;
  return out;
}

/** Families grouped by how obvious they are, for difficulty. */
export const FAMILY_TIERS: Record<"easy" | "medium" | "hard", Set<string>> = {
  easy: new Set(["plays", "letter", "artist", "album", "firstYear", "tracks", "tracksHeard"]),
  medium: new Set(["plays", "letter", "artist", "album", "firstYear", "firstMonth", "top", "wk1", "day", "month", "tracks", "tracksHeard", "top20"]),
  hard: new Set(["plays", "letter", "artist", "album", "firstYear", "firstMonth", "top", "wk1", "day", "month", "run", "top10run", "comeback", "date", "peakIs", "tracks", "tracksHeard", "top20"]),
};
