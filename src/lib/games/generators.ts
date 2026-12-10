/**
 * Question generators. Every function is pure: (archive data, seeded random stream, difficulty) → a plain,
 * JSON-safe question object, or null when the archive can't support one. Correct answers are computed from the
 * same data (never typed in), and each generator is checked against an independent recomputation in the tests.
 */
import { memo } from "../calc/cache";
import { getActivity, formatMonthNumber } from "../calc/stats";
import { formatNumber } from "../format";
import { career, chartWeek, dayStart, db, fmtDate, nthScrobbleTs, poolOf, view, NOUN, KINDS, label, type GameData, type Kind } from "./data";
import { descriptorById, FAMILY_TIERS, getDescriptors, type Descriptor } from "./descriptors";
import { int, pick, sample, shuffle, type Rng } from "./rng";
import { farEnough, minGap, STATS, statById, type StatDef } from "./stats";

export type Difficulty = "easy" | "medium" | "hard";
const MIN_PLAYS: Record<Difficulty, Record<Kind, number>> = {
  easy: { tracks: 30, artists: 100, albums: 40 },
  medium: { tracks: 10, artists: 40, albums: 15 },
  hard: { tracks: 3, artists: 10, albums: 5 },
};

/** Recognisable items for a difficulty, relaxing the threshold automatically for small archives. */
export function popularPool(data: GameData, kind: Kind, diff: Difficulty, need = 12): number[] {
  const steps = [MIN_PLAYS[diff][kind], Math.ceil(MIN_PLAYS[diff][kind] / 2), 3, 2, 1];
  for (const min of steps) {
    const pool = poolOf(data, kind, min);
    if (pool.length >= need) return pool;
  }
  return poolOf(data, kind, 1);
}

export const kindOr = (r: Rng, data: GameData, kind: Kind | "mixed", need = 12): Kind => {
  if (kind !== "mixed") return kind;
  const ok = KINDS.filter((k) => poolOf(data, k, 2).length >= need);
  return ok.length ? pick(r, ok) : "tracks";
};

/* ------------------------------------------------------------ 1. higher or lower */

export interface HLEntry {
  id: number;
  value: number;
}

function statPool(data: GameData, kind: Kind, stat: StatDef): HLEntry[] {
  return memo(data.index, `statPool:${kind}:${stat.id}`, () => {
    const out: HLEntry[] = [];
    for (let id = 0; id < data.count[kind]; id++) {
      const v = stat.value(data, kind, id);
      if (v !== null && v > 0) out.push({ id, value: v });
    }
    return out;
  });
}

/** Picks the next item to compare against `carried` (or two fresh items when carried is null). */
export function hlNext(data: GameData, rng: Rng, diff: Difficulty, kind: Kind, statId: string, carried: HLEntry | null): { carried: HLEntry; next: HLEntry } | null {
  const stat = statById(statId);
  const pool = statPool(data, kind, stat);
  if (pool.length < 6) return null;
  const start = carried ?? pool[Math.floor(rng() * pool.length)];
  const band = { easy: [2, Infinity], medium: [1.25, 2], hard: [1.0001, 1.25] }[diff];
  const ratio = (a: number, b: number) => Math.max(a, b) / Math.min(a, b);
  for (const [lo, hi] of [band, [1.0001, Infinity]] as [number, number][]) {
    const candidates: HLEntry[] = [];
    for (let tries = 0; tries < 600 && candidates.length < 40; tries++) {
      const e = pool[Math.floor(rng() * pool.length)];
      const r = ratio(e.value, start.value);
      if (e.id !== start.id && e.value !== start.value && r >= lo && r < hi) candidates.push(e);
    }
    if (candidates.length) return { carried: start, next: pick(rng, candidates) };
  }
  return null;
}

/* ----------------------------------------------------- 2. find the connection */

export interface ConnectionQ {
  sig: string;
  kind: Kind;
  items: number[];
  options: string[];
  answer: number;
  family: string;
  hint: string;
  evidence: string[];
  correctText: string;
}

const phraseAll = (d: Descriptor) => `All four ${NOUN[d.kind].many} ${d.plural}`;

/** Chooses four recognisable members of a descriptor. */
function fourMembers(data: GameData, rng: Rng, d: Descriptor, diff: Difficulty): number[] | null {
  const min = MIN_PLAYS[diff][d.kind];
  const all = [...d.members];
  const popular = all.filter((id) => data.total[d.kind][id] >= min);
  const source = popular.length >= 4 ? popular : all;
  return source.length >= 4 ? sample(rng, source, 4) : null;
}

function allowedDescriptors(data: GameData, kind: Kind, diff: Difficulty): Descriptor[] {
  return getDescriptors(data, kind).filter((d) => FAMILY_TIERS[diff].has(d.family) && d.members.size >= 4);
}

export function makeConnection(data: GameData, rng: Rng, diff: Difficulty, kindWanted: Kind | "mixed"): ConnectionQ | null {
  for (let attempt = 0; attempt < 30; attempt++) {
    const kind = kindOr(rng, data, kindWanted, 8);
    const pool = allowedDescriptors(data, kind, diff);
    const families = [...new Set(pool.map((d) => d.family))];
    if (!families.length) continue;
    const family = pick(rng, families);
    const desc = pick(rng, pool.filter((d) => d.family === family));
    const items = fourMembers(data, rng, desc, diff);
    if (!items) continue;
    // Distractors must be FALSE for this quartet, so exactly one option is true.
    const falseOnes = pool.filter((d) => d.id !== desc.id && !items.every((id) => d.members.has(id)));
    const preferred = falseOnes.filter((d) => (diff === "hard" ? d.family === desc.family : d.family !== desc.family));
    const chosen: Descriptor[] = [];
    for (const d of shuffle(rng, [...preferred, ...shuffle(rng, falseOnes)])) {
      if (chosen.length < 3 && !chosen.some((c) => c.plural === d.plural) && d.plural !== desc.plural) chosen.push(d);
    }
    if (chosen.length < 3) continue;
    const options = shuffle(rng, [desc, ...chosen]);
    return {
      sig: `conn:${kind}:${desc.id}:${[...items].sort().join(",")}`,
      kind,
      items,
      options: options.map(phraseAll),
      answer: options.indexOf(desc),
      family: desc.family,
      hint: desc.hint,
      evidence: items.map((id) => `${label(data, kind, id)}: ${desc.evidence(id)}`),
      correctText: phraseAll(desc),
    };
  }
  return null;
}

/** True if every item really satisfies the descriptor with this id (used by tests and by the answer check). */
export function verifyConnection(data: GameData, q: ConnectionQ): boolean {
  const correct = getDescriptors(data, q.kind).find((d) => phraseAll(d) === q.correctText);
  if (!correct || !q.items.every((id) => correct.members.has(id))) return false;
  return q.options.every((text, i) => {
    const d = getDescriptors(data, q.kind).find((x) => phraseAll(x) === text);
    if (!d) return false;
    const all = q.items.every((id) => d.members.has(id));
    return i === q.answer ? all : !all;
  });
}

/* ------------------------------------------------------------ 3. odd one out */

export interface OddQ {
  sig: string;
  kind: Kind;
  items: number[];
  odd: number;
  statement: string;
  explain: string[];
}

export function makeOdd(data: GameData, rng: Rng, diff: Difficulty, kindWanted: Kind | "mixed"): OddQ | null {
  for (let attempt = 0; attempt < 30; attempt++) {
    const kind = kindOr(rng, data, kindWanted, 8);
    const noun = NOUN[kind];
    if (rng() < 0.3) {
      // Superlative form: the odd one is the extreme.
      const stats = STATS.filter((s) => s.countLike && s.kinds.includes(kind) && s.id !== "avgDaily");
      const stat = pick(rng, stats);
      const pool = popularPool(data, kind, diff, 20).slice(0, 400);
      const gap = minGap(stat, diff);
      const chosen: { id: number; v: number }[] = [];
      for (const id of shuffle(rng, pool)) {
        const v = stat.value(data, kind, id);
        if (v === null || v <= 0) continue;
        if (chosen.every((c) => farEnough(stat, c.v, v, gap))) chosen.push({ id, v });
        if (chosen.length === 4) break;
      }
      if (chosen.length < 4) continue;
      const most = rng() < 0.5;
      const sorted = [...chosen].sort((a, b) => (most ? b.v - a.v : a.v - b.v));
      const items = shuffle(rng, chosen.map((c) => c.id));
      return {
        sig: `odd:${kind}:${stat.id}:${[...items].sort().join(",")}`,
        kind,
        items,
        odd: items.indexOf(sorted[0].id),
        statement: `Which ${noun.one} has the ${most ? "most" : "fewest"} ${stat.label}?`,
        explain: items.map((id) => `${label(data, kind, id)}: ${stat.fmt(chosen.find((c) => c.id === id)!.v)}`),
      };
    }
    const pool = allowedDescriptors(data, kind, diff).filter((d) => d.family !== "peakIs");
    const desc = pool.length ? pick(rng, pool) : null;
    if (!desc) continue;
    const min = MIN_PLAYS[diff][kind];
    const members = [...desc.members].filter((id) => data.total[kind][id] >= min);
    const non: number[] = [];
    for (let id = 0; id < data.count[kind]; id++) if (!desc.members.has(id) && data.total[kind][id] >= min) non.push(id);
    if (members.length < 3 || non.length < 1) continue;
    let three: number[];
    let one: number;
    if (diff === "hard" && desc.score && desc.threshold !== undefined) {
      // Near misses: the closest non-members and the closest members to the threshold.
      one = [...sample(rng, non, Math.min(60, non.length))].sort((a, b) => desc.score!(b) - desc.score!(a))[0];
      three = [...sample(rng, members, Math.min(60, members.length))].sort((a, b) => desc.score!(a) - desc.score!(b)).slice(0, 3);
    } else {
      one = pick(rng, non);
      three = sample(rng, members, 3);
    }
    const items = shuffle(rng, [...three, one]);
    return {
      sig: `odd:${kind}:${desc.id}:${[...items].sort().join(",")}`,
      kind,
      items,
      odd: items.indexOf(one),
      statement: `Three of these ${noun.many} ${desc.plural}. Which one does not?`,
      explain: items.map((id) => `${label(data, kind, id)}: ${desc.members.has(id) ? "yes" : "NO"}, ${desc.evidence(id)}`),
    };
  }
  return null;
}

export function verifyOdd(data: GameData, q: OddQ): boolean {
  const stat = STATS.find((s) => q.statement.includes(s.label));
  if (stat) {
    const most = q.statement.includes(" the most ");
    const vals = q.items.map((id) => stat.value(data, q.kind, id)!);
    const best = most ? Math.max(...vals) : Math.min(...vals);
    return vals.filter((v) => v === best).length === 1 && vals[q.odd] === best;
  }
  const desc = getDescriptors(data, q.kind).find((d) => q.statement === `Three of these ${NOUN[q.kind].many} ${d.plural}. Which one does not?`);
  if (!desc) return false;
  const flags = q.items.map((id) => desc.members.has(id));
  return flags.filter((f) => !f).length === 1 && !flags[q.odd];
}

/* ------------------------------------------------- 4 & 6. ordering questions */

export interface OrderQ {
  sig: string;
  kind: Kind;
  mode: string;
  prompt: string;
  /** Items in the (shuffled) order shown to the player. */
  items: { id: number; valueLabel: string }[];
  /** Indices into `items`, in the correct order. */
  correct: number[];
}

/** Greedily picks `count` candidates whose values are all at least `gap` apart. */
function spread(rng: Rng, cands: { id: number; value: number }[], count: number, ok: (a: number, b: number) => boolean): { id: number; value: number }[] | null {
  const chosen: { id: number; value: number }[] = [];
  for (const c of shuffle(rng, cands)) {
    if (chosen.every((x) => ok(x.value, c.value))) chosen.push(c);
    if (chosen.length === count) return chosen;
  }
  return null;
}

function finishOrder(rng: Rng, kind: Kind, mode: string, prompt: string, sorted: { id: number; value: number }[], fmt: (v: number) => string): OrderQ {
  let shown = shuffle(rng, sorted);
  for (let i = 0; i < 5 && shown.every((s, k) => s.id === sorted[k].id); i++) shown = shuffle(rng, sorted);
  return {
    sig: `${mode}:${kind}:${[...sorted.map((s) => s.id)].sort().join(",")}`,
    kind,
    mode,
    prompt,
    items: shown.map((s) => ({ id: s.id, valueLabel: fmt(s.value) })),
    correct: sorted.map((s) => shown.findIndex((x) => x.id === s.id)),
  };
}

const CHRONO_MODES = ["trackFirst", "artistFirst", "albumFirst", "trackTop10", "trackMilestone"] as const;

export function makeChronological(data: GameData, rng: Rng, diff: Difficulty, modeWanted?: string): OrderQ | null {
  // The required spacing scales with how long the archive is, and relaxes step by step rather than giving up.
  const wanted = { easy: 150, medium: 40, hard: 4 }[diff];
  const gaps = [...new Set([Math.max(1, Math.min(wanted, Math.floor(data.spanDays / 8))), Math.max(1, Math.floor(wanted / 4)), 1])];
  for (let attempt = 0; attempt < 20 * gaps.length; attempt++) {
    const gapDays = gaps[Math.min(gaps.length - 1, Math.floor(attempt / 20))];
    const mode = modeWanted && modeWanted !== "any" ? modeWanted : pick(rng, CHRONO_MODES);
    const kind: Kind = mode === "artistFirst" ? "artists" : mode === "albumFirst" ? "albums" : "tracks";
    const pool = popularPool(data, kind, diff, 12).slice(0, 700);
    let milestone = 0;
    let cands: { id: number; value: number }[] = [];
    if (mode === "trackTop10") {
      for (const id of pool) {
        const w = chartWeek(data, kind, id, 10, "first");
        if (w >= 0) cands.push({ id, value: db(data, kind).slots[w].start });
      }
    } else if (mode === "trackMilestone") {
      milestone = pick(rng, [10, 25, 50]);
      for (const id of pool) {
        if (data.total[kind][id] < milestone) continue;
        const ts = nthScrobbleTs(data, kind, id, milestone);
        if (ts) cands.push({ id, value: dayStart(ts) });
      }
    } else {
      cands = pool.map((id) => ({ id, value: dayStart(data.first[kind][id]) }));
    }
    const picked = spread(rng, cands, 4, (a, b) => Math.abs(a - b) >= gapDays * 86400 - 1);
    if (!picked) continue;
    const sorted = picked.sort((a, b) => a.value - b.value);
    const prompt = {
      trackFirst: "Put these tracks in the order you first scrobbled them, earliest first.",
      artistFirst: "Put these artists in the order they first appeared in your listening history, earliest first.",
      albumFirst: "Put these albums in the order you first scrobbled them, earliest first.",
      trackTop10: "Put these tracks in the order they first reached your weekly top 10, earliest first.",
      trackMilestone: `Put these tracks in the order they reached ${milestone} scrobbles, earliest first.`,
    }[mode as (typeof CHRONO_MODES)[number]];
    return finishOrder(rng, kind, mode + milestone, prompt, sorted, (v) => (mode === "trackTop10" ? `week of ${fmtDate(v)}` : fmtDate(v)));
  }
  return null;
}

export function makeRankThem(data: GameData, rng: Rng, diff: Difficulty, kindWanted: Kind | "mixed"): OrderQ | null {
  // If the archive can't offer items far enough apart for this difficulty, fall back to a medium gap rather than fail.
  for (const level of (diff === "medium" ? [diff] : [diff, "medium"]) as Difficulty[]) {
    for (let attempt = 0; attempt < 30; attempt++) {
      const kind = kindOr(rng, data, kindWanted, 10);
      const stat = pick(rng, STATS.filter((s) => s.kinds.includes(kind) && s.id !== "avgDaily"));
      const gap = minGap(stat, level);
      const cands: { id: number; value: number }[] = [];
      for (const id of popularPool(data, kind, level, 12).slice(0, 500)) {
        const v = stat.value(data, kind, id);
        if (v !== null && (v > 0 || stat.id === "peak")) cands.push({ id, value: v });
      }
      const picked = spread(rng, cands, 5, (a, b) => farEnough(stat, a, b, gap));
      if (!picked) continue;
      const sorted = picked.sort((a, b) => (stat.bestFirst === "desc" ? b.value - a.value : a.value - b.value));
      const prompt =
        stat.bestFirst === "desc" ? `Rank these ${NOUN[kind].many} from most to fewest by ${stat.label}.` : stat.id === "first" ? `Rank these ${NOUN[kind].many} from earliest to latest ${stat.label}.` : `Rank these ${NOUN[kind].many} from highest to lowest by ${stat.label}.`;
      return finishOrder(rng, kind, `rank:${stat.id}`, prompt, sorted, stat.fmt);
    }
  }
  return null;
}

/* --------------------------------------------------- 5. blind listening history */

export interface Clue {
  key: string;
  title: string;
  text?: string;
  art?: string;
}
export interface BlindQ {
  sig: string;
  kind: "tracks" | "artists";
  id: number;
  clues: Clue[];
}

export function makeBlind(data: GameData, rng: Rng, diff: Difficulty): BlindQ | null {
  for (let attempt = 0; attempt < 20; attempt++) {
    const kind: "tracks" | "artists" = rng() < 0.7 ? "tracks" : "artists";
    const pool = popularPool(data, kind, diff, 8).slice(0, { easy: 60, medium: 250, hard: 1200 }[diff]);
    if (pool.length < 8) continue;
    const id = pick(rng, pool);
    const v = view(data, kind, id);
    const c = career(data, kind, id);
    if (!c) continue;
    const clues: Record<string, Clue | null> = {
      letter: { key: "letter", title: "Name", text: `Starts with “${v.title[0].toUpperCase()}” and is ${v.title.length} characters long` },
      artist: kind === "tracks" ? { key: "artist", title: "Artist", text: v.subtitle ?? "" } : null,
      art: v.art ? { key: "art", title: "Artwork", art: v.art } : null,
      album: kind === "tracks" && data.index.tracks[id].albumId >= 0 ? { key: "album", title: "Album", text: data.index.albums[data.index.tracks[id].albumId].title } : null,
      first: { key: "first", title: "First scrobble", text: fmtDate(data.first[kind][id]) },
      total: { key: "total", title: "Total scrobbles", text: formatNumber(data.total[kind][id]) },
      peak: { key: "peak", title: "Best weekly chart position", text: `#${c.peak}` },
      weeks: { key: "weeks", title: "Weeks with scrobbles", text: formatNumber(c.weeks) },
    };
    const order = diff === "hard" ? ["total", "peak", "weeks", "first", "album", "letter", "art", "artist"] : diff === "medium" ? ["letter", "first", "total", "peak", "artist", "album", "art", "weeks"] : ["letter", "artist", "art", "album", "first", "total", "peak", "weeks"];
    return { sig: `blind:${kind}:${id}`, kind, id, clues: order.map((k) => clues[k]).filter((x): x is Clue => x !== null) };
  }
  return null;
}

/* ---------------------------------------------------------- 7. when did it happen */

export interface WhenQ {
  sig: string;
  prompt: string;
  kind: Kind;
  id: number;
  resolution: "day" | "week";
  /** Inclusive range in which a guess counts as exactly right. */
  startTs: number;
  endTs: number;
  minTs: number;
  maxTs: number;
  detail: string;
}

export function makeWhen(data: GameData, rng: Rng, diff: Difficulty): WhenQ | null {
  const minTs = dayStart(data.index.ts[0]);
  const maxTs = dayStart(data.refTs);
  for (let attempt = 0; attempt < 40; attempt++) {
    const types = diff === "easy" ? ["nth", "albumFirst", "artistNth"] : diff === "medium" ? ["nth", "albumFirst", "artistNth", "trackNo1", "artistTop10"] : ["trackNo1", "artistTop10", "lastTop50", "nth", "artistNth"];
    const type = pick(rng, types);
    const kind: Kind = type === "albumFirst" ? "albums" : type.startsWith("artist") ? "artists" : "tracks";
    const pool = popularPool(data, kind, diff, 8).slice(0, 500);
    if (!pool.length) continue;
    const id = pick(rng, pool);
    const name = view(data, kind, id);
    const tag = name.subtitle ? `${name.title} by ${name.subtitle}` : name.title;
    const week = (w: number) => db(data, kind).slots[w];
    if (type === "nth" || type === "artistNth") {
      const options = (type === "nth" ? [10, 25, 50, 100, 250, 500] : [100, 250, 500, 1000, 2500, 5000]).filter((n) => n <= data.total[kind][id]);
      if (!options.length) continue;
      const n = diff === "easy" ? options[0] : pick(rng, options);
      const ts = nthScrobbleTs(data, kind, id, n);
      if (!ts) continue;
      const day = dayStart(ts);
      return { sig: `when:${type}:${id}:${n}`, prompt: `When did ${tag} reach its ${formatNumber(n)}${n === 1 ? "st" : "th"} scrobble?`, kind, id, resolution: "day", startTs: day, endTs: day + 86399, minTs, maxTs, detail: `${tag} reached ${formatNumber(n)} scrobbles on ${fmtDate(ts)}.` };
    }
    if (type === "albumFirst") {
      const day = dayStart(data.first[kind][id]);
      return { sig: `when:albumFirst:${id}`, prompt: `When did you first listen to ${tag}?`, kind, id, resolution: "day", startTs: day, endTs: day + 86399, minTs, maxTs, detail: `Your first scrobble of ${tag} was on ${fmtDate(day)}.` };
    }
    if (type === "trackNo1" || type === "artistTop10") {
      const w = type === "trackNo1" ? chartWeek(data, kind, id, 1, "first") : chartWeek(data, kind, id, 10, "first");
      if (w < 0) continue;
      const slot = week(w);
      return { sig: `when:${type}:${id}`, prompt: type === "trackNo1" ? `In which week did ${tag} first reach #1 in your weekly chart?` : `In which week did ${tag} first appear in your weekly top 10?`, kind, id, resolution: "week", startTs: slot.start, endTs: slot.end - 1, minTs, maxTs, detail: `That was the week of ${fmtDate(slot.start)}.` };
    }
    if (type === "lastTop50") {
      const w = chartWeek(data, kind, id, 50, "last");
      const weeks = db(data, kind).weekCount;
      if (w < 0 || w > weeks - 8) continue; // must have left the top 50 a while ago
      const slot = week(w);
      return { sig: `when:lastTop50:${id}`, prompt: `In which week did ${tag} last appear in your weekly top 50?`, kind, id, resolution: "week", startTs: slot.start, endTs: slot.end - 1, minTs, maxTs, detail: `That was the week of ${fmtDate(slot.start)}.` };
    }
  }
  return null;
}

// ------------------------------------------------------------- 8. the statistician

export interface StatementQ {
  sig: string;
  statement: string;
  truth: boolean;
  explanation: string;
}

const ordinal = (n: number) => `${n}${["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : Math.min(n % 10, 4) % 4] ?? "th"}`;

function monthCountsFor(data: GameData, kind: Kind, id: number): Map<number, number> {
  const { monthOf } = getActivity(data.index);
  const ids = kind === "tracks" ? data.index.trackIds : kind === "artists" ? data.index.artistIds : data.index.albumIds;
  const m = new Map<number, number>();
  for (let i = 0; i < data.index.size; i++) if (ids[i] === id) m.set(monthOf[i], (m.get(monthOf[i]) ?? 0) + 1);
  return m;
}

function uniqueArtistsByMonth(data: GameData): Map<number, number> {
  return memo(data.index, "uniqueArtistsByMonth", () => {
    const { monthOf } = getActivity(data.index);
    const sets = new Map<number, Set<number>>();
    for (let i = 0; i < data.index.size; i++) (sets.get(monthOf[i]) ?? sets.set(monthOf[i], new Set()).get(monthOf[i])!).add(data.index.artistIds[i]);
    return new Map([...sets].map(([m, s]) => [m, s.size]));
  });
}

function fullMonths(data: GameData): number[] {
  const months = getActivity(data.index).monthly.map((m) => m.monthNumber);
  return months.slice(1, -1); // the first and last months are usually partial
}

export function makeStatement(data: GameData, rng: Rng, diff: Difficulty): StatementQ | null {
  const wantTrue = rng() < 0.5;
  const near = { easy: 0.5, medium: 0.25, hard: 0.08 }[diff];
  for (let attempt = 0; attempt < 40; attempt++) {
    const t = pick(rng, ["artistMonth", "rankCompare", "topArtistYear", "no1Count", "uniqueMonth", "weekday", "peak"]);
    if (t === "artistMonth") {
      const months = fullMonths(data);
      const artists = popularPool(data, "artists", diff, 5).slice(0, 40);
      if (months.length < 2 || !artists.length) continue;
      const id = pick(rng, artists);
      const counts = monthCountsFor(data, "artists", id);
      const [a, b] = sample(rng, months, 2);
      const ca = counts.get(a) ?? 0;
      const cb = counts.get(b) ?? 0;
      if (ca === cb || Math.max(ca, cb) < 3 || Math.min(ca, cb) / Math.max(ca, cb) < near * 0 + (diff === "hard" ? 0.6 : diff === "medium" ? 0.3 : 0)) continue;
      const [more, less] = ca > cb ? [a, b] : [b, a];
      const name = data.index.artists[id].name;
      const [x, y] = wantTrue ? [more, less] : [less, more];
      return { sig: `st:am:${id}:${a}:${b}`, statement: `You listened to ${name} more in ${formatMonthNumber(x, true)} than in ${formatMonthNumber(y, true)}.`, truth: wantTrue, explanation: `${name} had ${counts.get(a) ?? 0} scrobbles in ${formatMonthNumber(a, true)} and ${counts.get(b) ?? 0} in ${formatMonthNumber(b, true)}.` };
    }
    if (t === "rankCompare") {
      const N = pick(rng, [10, 20, 50]);
      const ranked = poolOf(data, "tracks", 1);
      if (ranked.length < N * 3) continue;
      const ref = ranked[N - 1];
      const refTotal = data.total.tracks[ref];
      const id = ranked[int(rng, 0, Math.min(ranked.length - 1, N * 3))];
      const total = data.total.tracks[id];
      if (total === refTotal || id === ref || ranked[N - 2] === undefined || data.total.tracks[ranked[N]] === refTotal) continue;
      if (Math.abs(total - refTotal) / refTotal < near * 0.3) continue;
      const truth = total > refTotal;
      if (truth !== wantTrue) continue;
      return { sig: `st:rc:${id}:${N}`, statement: `“${data.index.tracks[id].name}” by ${data.index.artists[data.index.tracks[id].artistId].name} has more scrobbles than your ${ordinal(N)} most-listened track.`, truth, explanation: `It has ${formatNumber(total)} scrobbles. Your ${ordinal(N)} most-listened track, “${data.index.tracks[ref].name}”, has ${formatNumber(refTotal)}.` };
    }
    if (t === "topArtistYear") {
      const { monthOf } = getActivity(data.index);
      const years = new Map<number, Map<number, number>>();
      for (let i = 0; i < data.index.size; i++) {
        const y = 1970 + Math.floor(monthOf[i] / 12);
        const m = years.get(y) ?? new Map<number, number>();
        m.set(data.index.artistIds[i], (m.get(data.index.artistIds[i]) ?? 0) + 1);
        years.set(y, m);
      }
      const top = (y: number): number | null => {
        const m = years.get(y);
        if (!m) return null;
        const r = [...m.entries()].sort((a, b) => b[1] - a[1]);
        return r.length > 1 && r[0][1] === r[1][1] ? null : r[0][0];
      };
      const ys = [...years.keys()].sort((a, b) => a - b).slice(1, -1).filter((y) => top(y) !== null && top(y - 1) !== null);
      if (!ys.length) continue;
      const matching = ys.filter((y) => (top(y) === top(y - 1)) === wantTrue);
      if (!matching.length) continue;
      const y = pick(rng, matching);
      const a = data.index.artists[top(y)!].name;
      const b = data.index.artists[top(y - 1)!].name;
      return { sig: `st:ty:${y}`, statement: `Your most-listened artist in ${y} was also your most-listened artist in ${y - 1}.`, truth: wantTrue, explanation: `Your most-played artist was ${a} in ${y} and ${b} in ${y - 1}.` };
    }
    if (t === "no1Count") {
      const cands = poolOf(data, "tracks", 5).slice(0, 300).filter((id) => (career(data, "tracks", id)?.at1 ?? 0) >= 1);
      if (!cands.length) continue;
      const id = pick(rng, cands);
      const at1 = career(data, "tracks", id)!.at1;
      const spread = diff === "easy" ? Math.max(1, Math.round(at1 * 0.6)) : diff === "medium" ? Math.max(1, Math.round(at1 * 0.3)) : 1;
      const N = wantTrue ? at1 - spread : at1 + spread - 1;
      if (N < 0) continue;
      return { sig: `st:n1:${id}:${N}`, statement: `“${data.index.tracks[id].name}” by ${data.index.artists[data.index.tracks[id].artistId].name} has been #1 in your weekly chart more than ${N} ${N === 1 ? "time" : "times"}.`, truth: at1 > N, explanation: `It has spent ${at1} ${at1 === 1 ? "week" : "weeks"} at #1.` };
    }
    if (t === "uniqueMonth") {
      const months = fullMonths(data);
      if (months.length < 2) continue;
      const u = uniqueArtistsByMonth(data);
      const [a, b] = sample(rng, months, 2);
      const ua = u.get(a) ?? 0;
      const ub = u.get(b) ?? 0;
      if (ua === ub || Math.min(ua, ub) / Math.max(ua, ub) < (diff === "hard" ? 0.7 : diff === "medium" ? 0.45 : 0)) continue;
      const [more, less] = ua > ub ? [a, b] : [b, a];
      const [x, y] = wantTrue ? [more, less] : [less, more];
      return { sig: `st:um:${a}:${b}`, statement: `You listened to more unique artists in ${formatMonthNumber(x, true)} than in ${formatMonthNumber(y, true)}.`, truth: wantTrue, explanation: `You played ${ua} different artists in ${formatMonthNumber(a, true)} and ${ub} in ${formatMonthNumber(b, true)}.` };
    }
    if (t === "weekday") {
      const { byWeekday } = getActivity(data.index);
      const names = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
      const max = Math.max(...byWeekday);
      if (byWeekday.filter((v) => v === max).length !== 1) continue;
      const topDay = byWeekday.indexOf(max);
      const others = names.map((_, i) => i).filter((i) => i !== topDay);
      const shown = wantTrue ? topDay : pick(rng, others);
      return { sig: `st:wd:${shown}`, statement: `Your most active day of the week is ${names[shown]}.`, truth: shown === topDay, explanation: `${names[topDay]} has the most scrobbles (${formatNumber(max)}); ${names[shown]} has ${formatNumber(byWeekday[shown])}.` };
    }
    if (t === "peak") {
      const cands = poolOf(data, "tracks", 5).slice(0, 300);
      const id = pick(rng, cands);
      const peak = career(data, "tracks", id)?.peak ?? 0;
      const k = diff === "easy" ? 8 : diff === "medium" ? 3 : 1;
      const N = wantTrue ? peak + k : Math.max(1, peak - k + 1);
      if (N < 2 || (!wantTrue && N > peak)) continue;
      return { sig: `st:pk:${id}:${N}`, statement: `“${data.index.tracks[id].name}” by ${data.index.artists[data.index.tracks[id].artistId].name} has reached a higher weekly chart position than #${N}.`, truth: peak < N, explanation: `Its best weekly position is #${peak}.` };
    }
  }
  return null;
}

/* ------------------------------------------------------------ 9. match the numbers */

export interface MatchQ {
  sig: string;
  kind: Kind;
  statId: string;
  statLabel: string;
  ids: number[];
  /** Correct value text for each id, in the same order as `ids`. */
  values: string[];
  /** The order in which the value chips are shown (indices into `values`). */
  valueOrder: number[];
}

export function makeMatch(data: GameData, rng: Rng, diff: Difficulty, kindWanted: Kind | "mixed"): MatchQ | null {
  const n = { easy: 4, medium: 5, hard: 6 }[diff];
  for (let attempt = 0; attempt < 30; attempt++) {
    const kind = kindOr(rng, data, kindWanted, 10);
    const stat = statById(pick(rng, ["total", "peak", "longestRun", "first", "weeksCharted"]));
    const gap = minGap(stat, diff);
    const cands: { id: number; value: number }[] = [];
    for (const id of popularPool(data, kind, diff, 12).slice(0, 400)) {
      const v = stat.value(data, kind, id);
      if (v !== null && v > 0) cands.push({ id, value: v });
    }
    const picked = spread(rng, cands, n, (a, b) => farEnough(stat, a, b, gap));
    if (!picked) continue;
    const values = picked.map((p) => stat.fmt(p.value));
    if (new Set(values).size !== n) continue;
    return { sig: `match:${kind}:${stat.id}:${picked.map((p) => p.id).sort().join(",")}`, kind, statId: stat.id, statLabel: stat.label, ids: picked.map((p) => p.id), values, valueOrder: shuffle(rng, picked.map((_, i) => i)) };
  }
  return null;
}

/* ------------------------------------------------------------ 11. the detective */

export interface DetectiveQ {
  sig: string;
  kind: Kind;
  id: number;
  /** Broadest clue first. Together they identify exactly one item in the whole library. */
  clues: string[];
  descriptorIds: string[];
}

const clueText = (kind: Kind, d: Descriptor) => `This ${NOUN[kind].one} ${d.singular}.`;

export function makeDetective(data: GameData, rng: Rng, diff: Difficulty, kindWanted: Kind | "mixed"): DetectiveQ | null {
  for (let attempt = 0; attempt < 60; attempt++) {
    const kind = kindOr(rng, data, kindWanted, 10);
    const pool = popularPool(data, kind, diff, 10).slice(0, { easy: 80, medium: 300, hard: 1500 }[diff]);
    const id = pick(rng, pool);
    const mine = getDescriptors(data, kind).filter((d) => d.members.has(id));
    if (mine.length < 3) continue;
    // Pick clues that each cut the field down the most (randomly choosing among the best few), until one item is left.
    let current = null as Set<number> | null;
    const chosen: Descriptor[] = [];
    for (let step = 0; step < 6; step++) {
      const scored: { d: Descriptor; size: number }[] = mine
        .filter((d) => !chosen.includes(d))
        .map((d) => ({ d, size: current ? [...current].filter((x) => d.members.has(x)).length : d.members.size }))
        .filter((x) => !current || x.size < current.size);
      if (!scored.length) break;
      scored.sort((a, b) => a.size - b.size);
      const best = pick(rng, scored.slice(0, 3));
      chosen.push(best.d);
      current = current ? new Set([...current].filter((x) => best.d.members.has(x))) : new Set(best.d.members);
      if (current.size === 1) break;
    }
    if (!current || current.size !== 1) continue;
    // Present broadest first, dropping any clue that no longer narrows anything in that order.
    const ordered = [...chosen].sort((a, b) => b.members.size - a.members.size);
    const used: Descriptor[] = [];
    let running: Set<number> | null = null;
    for (const d of ordered) {
      const next: Set<number> = running ? new Set([...running].filter((x) => d.members.has(x))) : new Set(d.members);
      if (running && next.size === running.size) continue;
      used.push(d);
      running = next;
    }
    if (!running || running.size !== 1 || used.length < 3) continue;
    return { sig: `det:${kind}:${id}`, kind, id, clues: used.map((d) => clueText(kind, d)), descriptorIds: used.map((d) => d.id) };
  }
  return null;
}

export function verifyDetective(data: GameData, q: DetectiveQ): boolean {
  const sets = q.descriptorIds.map((id) => descriptorById(data, q.kind, id)?.members);
  if (sets.some((s) => !s)) return false;
  let hits = 0;
  for (let id = 0; id < data.count[q.kind]; id++) if (sets.every((s) => s!.has(id))) hits++;
  return hits === 1 && sets.every((s) => s!.has(q.id));
}

/* -------------------------------------------------------------- 12. the auction */

export interface AuctionQ {
  sig: string;
  kind: Kind;
  descriptorId: string;
  prompt: string;
  qualifying: number;
  multiplier: number;
}

export function auctionMultiplier(qualifying: number): number {
  return qualifying >= 200 ? 1.2 : qualifying >= 50 ? 1.5 : qualifying >= 20 ? 2 : qualifying >= 10 ? 3 : qualifying >= 5 ? 4 : 5;
}

export function makeAuction(data: GameData, rng: Rng, diff: Difficulty, exclude: Set<string>): AuctionQ | null {
  const range = { easy: [50, 1e9], medium: [15, 60], hard: [4, 16] }[diff];
  const all: Descriptor[] = KINDS.flatMap((k) => getDescriptors(data, k).filter((d) => d.members.size >= 4 && d.family !== "peakIs" && ["plays", "top", "wk1", "run", "day", "month", "tracks", "tracksHeard", "top10run", "comeback"].includes(d.family)));
  const ok = all.filter((d) => d.members.size >= range[0] && d.members.size <= range[1] && !exclude.has(d.id + d.kind));
  const fallback = all.filter((d) => !exclude.has(d.id + d.kind));
  const d = ok.length ? pick(rng, ok) : fallback.length ? pick(rng, fallback) : null;
  if (!d) return null;
  const noun = NOUN[d.kind].one;
  return { sig: `auc:${d.kind}:${d.id}`, kind: d.kind, descriptorId: d.id, prompt: `Name ${/^[aeiou]/.test(noun) ? "an" : "a"} ${noun} that ${d.singular}.`, qualifying: d.members.size, multiplier: auctionMultiplier(d.members.size) };
}

/** Does the guessed item satisfy the challenge? Straight from the fact library. */
export function auctionAnswerOk(data: GameData, q: AuctionQ, guessId: number): boolean {
  return descriptorById(data, q.kind, q.descriptorId)?.members.has(guessId) ?? false;
}

/* ------------------------------------------------------ 13. survivor entrants */

export type SurvivorSource = { type: "random" } | { type: "period"; from: number; to: number } | { type: "week"; week: number };

/** Chooses tournament entrants from real archive data. Returns null when there aren't enough. */
export function survivorEntrants(data: GameData, rng: Rng, kind: Kind, size: number, source: SurvivorSource): number[] | null {
  if (source.type === "random") {
    const pool = poolOf(data, kind, 2);
    return pool.length >= size ? sample(rng, pool, size) : null;
  }
  if (source.type === "week") {
    const d = db(data, kind);
    if (source.week < 0 || source.week >= d.weekCount) return null;
    const ids: number[] = [];
    for (let p = d.weekOffsets[source.week]; p < d.weekOffsets[source.week + 1] && ids.length < size; p++) ids.push(d.ids[p]);
    return ids.length >= size ? shuffle(rng, ids) : null;
  }
  const ids = kind === "tracks" ? data.index.trackIds : kind === "artists" ? data.index.artistIds : data.index.albumIds;
  const counts = new Map<number, number>();
  for (let i = 0; i < data.index.size; i++) {
    if (data.index.ts[i] < source.from || data.index.ts[i] >= source.to || ids[i] < 0) continue;
    counts.set(ids[i], (counts.get(ids[i]) ?? 0) + 1);
  }
  const eligible = [...counts.entries()].filter(([, c]) => c >= 2).map(([id]) => id);
  return eligible.length >= size ? sample(rng, eligible, size) : null;
}
