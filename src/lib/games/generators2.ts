/** Generators for Chart Predictor and my two original games (Artist Bridge and Name That Curve). */
import { memo } from "../calc/cache";
import { positionInWeek, weekEntries, type ChartDatabase } from "../calc/chartDatabase";
import { getActivity } from "../calc/stats";
import { formatWeekRange } from "../calc/weekLabels";
import { db, poolOf, view, type GameData, type Kind } from "./data";
import { makeRng, pick, sample, shuffle, type Rng } from "./rng";
import { popularPool, type Difficulty } from "./generators";
import { scoreOrder } from "./scoring";

/* ------------------------------------------------------------- 10. chart predictor */

export interface ChartLine {
  id: number;
  rank: number;
  count: number;
}

export type PredType = "no1" | "riser" | "faller" | "enter" | "leave" | "order5" | "position" | "reentry";

export interface PredQ {
  sig: string;
  type: PredType;
  /** Week the player is shown. The answer comes from week + 1, which must already exist in the archive. */
  week: number;
  weekLabel: string;
  nextLabel: string;
  prompt: string;
  chart: ChartLine[];
  options: number[];
  answerId: number | null;
  /** order5: the items in the order shown, and the correct order as indices into them. */
  correct: number[];
  answerRank: number | null;
  maxRank: number;
  willReenter: boolean | null;
  /** Revealed afterwards. Never used to build the displayed material beyond choosing the answer. */
  next: ChartLine[];
  nextRanks: Record<number, number | null>;
}

/**
 * Weeks that can host a challenge: the week and the FOLLOWING week are both complete (not partial, not in progress,
 * not empty) and exist in the archive. A challenge is never generated from the newest week.
 */
export function predictableWeeks(data: GameData): number[] {
  return memo(data.index, "predictableWeeks", () => {
    const d = db(data, "tracks");
    const weeks: number[] = [];
    for (let w = 0; w + 1 < d.weekCount; w++) {
      const size = (x: number) => d.weekOffsets[x + 1] - d.weekOffsets[x];
      if (d.status[w] === "ok" && d.status[w + 1] === "ok" && size(w) >= 15 && size(w + 1) >= 15) weeks.push(w);
    }
    return weeks;
  });
}

const rankMap = (d: ChartDatabase, w: number) => new Map(weekEntries(d, w).map((e) => [e.id, e]));

export function makePrediction(data: GameData, rng: Rng, diff: Difficulty): PredQ | null {
  const weeks = predictableWeeks(data);
  if (!weeks.length) return null;
  const d = db(data, "tracks");
  for (let attempt = 0; attempt < 40; attempt++) {
    const w = pick(rng, weeks);
    const cur = rankMap(d, w);
    const nxt = rankMap(d, w + 1);
    const curTop = [...cur.values()].filter((e) => e.rank <= 10);
    const base = {
      week: w,
      weekLabel: formatWeekRange(d.slots[w].start, d.slots[w].end),
      nextLabel: formatWeekRange(d.slots[w + 1].start, d.slots[w + 1].end),
      chart: curTop,
      next: [...nxt.values()].filter((e) => e.rank <= 10),
      options: [] as number[],
      answerId: null as number | null,
      correct: [] as number[],
      answerRank: null as number | null,
      maxRank: 30,
      willReenter: null as boolean | null,
    };
    const finish = (type: PredType, prompt: string, ids: number[], extra: Partial<PredQ> = {}): PredQ => ({
      sig: `pred:${type}:${w}:${ids.join(",")}`,
      type,
      prompt,
      ...base,
      nextRanks: Object.fromEntries(ids.map((id) => [id, nxt.get(id)?.rank ?? null])),
      ...extra,
    });
    const types: PredType[] = shuffle(rng, ["no1", "riser", "faller", "enter", "leave", "order5", "position", "reentry"]);
    for (const type of types) {
      if (type === "no1") {
        const ones = [...nxt.values()].filter((e) => e.rank === 1);
        if (ones.length !== 1) continue;
        const ans = ones[0].id;
        const span = diff === "hard" ? 15 : 10;
        if (!cur.has(ans) || cur.get(ans)!.rank > span) continue;
        const others = [...cur.values()].filter((e) => e.rank <= span && e.id !== ans).map((e) => e.id);
        if (others.length < 4) continue;
        const options = shuffle(rng, [ans, ...sample(rng, others, 4)]);
        return finish(type, "Which song will be #1 in the following week?", options, { options, answerId: ans });
      }
      if (type === "riser" || type === "faller") {
        const cands = [...cur.values()].filter((e) => e.rank <= 20 && nxt.has(e.id)).map((e) => ({ id: e.id, delta: e.rank - nxt.get(e.id)!.rank }));
        const sorted = [...cands].sort((a, b) => (type === "riser" ? b.delta - a.delta : a.delta - b.delta));
        if (cands.length < 5 || sorted[0].delta === sorted[1].delta || (type === "riser" ? sorted[0].delta <= 0 : sorted[0].delta >= 0)) continue;
        const ans = sorted[0].id;
        const options = shuffle(rng, [ans, ...sample(rng, cands.filter((c) => c.id !== ans).map((c) => c.id), 4)]);
        return finish(type, `Among these songs, which will ${type === "riser" ? "rise" : "fall"} the most in the following week?`, options, { options, answerId: ans });
      }
      if (type === "enter") {
        const entrants = [...cur.values()].filter((e) => e.rank >= 11 && e.rank <= 40 && (nxt.get(e.id)?.rank ?? 999) <= 10);
        const stayers = [...cur.values()].filter((e) => e.rank >= 11 && e.rank <= 40 && (nxt.get(e.id)?.rank ?? 999) > 10);
        if (!entrants.length || stayers.length < 3) continue;
        const ans = pick(rng, entrants).id;
        const options = shuffle(rng, [ans, ...sample(rng, stayers, 3).map((e) => e.id)]);
        return finish(type, "One of these songs (currently ranked 11 to 40) will break into the top 10 next week. Which?", options, { options, answerId: ans });
      }
      if (type === "leave") {
        const leavers = curTop.filter((e) => (nxt.get(e.id)?.rank ?? 999) > 10);
        const stayers = curTop.filter((e) => (nxt.get(e.id)?.rank ?? 999) <= 10);
        if (!leavers.length || stayers.length < 3) continue;
        const ans = pick(rng, leavers).id;
        const options = shuffle(rng, [ans, ...sample(rng, stayers, 3).map((e) => e.id)]);
        return finish(type, "One of these top-10 songs will drop out of the top 10 next week. Which?", options, { options, answerId: ans });
      }
      if (type === "order5") {
        const five = weekEntries(d, w).slice(0, 5);
        const ranks = five.map((e) => nxt.get(e.id)?.rank);
        if (five.length < 5 || ranks.some((r) => r === undefined) || new Set(ranks).size !== 5) continue;
        const ids = shuffle(rng, five.map((e) => e.id));
        const correct = ids.map((_, i) => i).sort((a, b) => nxt.get(ids[a])!.rank - nxt.get(ids[b])!.rank);
        return finish(type, "These are this week's top 5. Put them in the order they will rank next week, highest first.", ids, { options: ids, correct });
      }
      if (type === "position") {
        const cands = [...cur.values()].filter((e) => e.rank <= 15 && nxt.has(e.id) && nxt.get(e.id)!.rank <= 30);
        if (!cands.length) continue;
        const e = pick(rng, cands);
        return finish(type, `This week "${view(data, "tracks", e.id).title}" is at #${e.rank}. Where will it be next week?`, [e.id], { options: [e.id], answerId: e.id, answerRank: nxt.get(e.id)!.rank });
      }
      if (type === "reentry") {
        const lo = Math.max(0, w - 26);
        const cands = new Set<number>();
        for (let x = lo; x < w; x++) for (const e of weekEntries(d, x)) if (!cur.has(e.id)) cands.add(e.id);
        const eligible = [...cands].filter((id) => {
          let before = 0;
          for (let k = d.entityOffsets[id]; k < d.entityOffsets[id + 1] && d.appWeek[k] < w; k++) before++;
          return before >= 3;
        });
        const want = rng() < 0.5;
        const matching = eligible.filter((id) => nxt.has(id) === want);
        if (!matching.length) continue;
        const id = pick(rng, matching);
        return finish(type, `"${view(data, "tracks", id).title}" has charted before but isn't on this week's chart. Will it re-enter the chart next week?`, [id], { options: [id], answerId: id, willReenter: nxt.has(id) });
      }
    }
  }
  return null;
}

/** Points for a prediction answer. */
export function scorePrediction(q: PredQ, answer: { choice?: number; order?: number[]; rank?: number; reenter?: boolean }): { points: number; correct: boolean } {
  if (q.type === "order5") {
    const order = answer.order ?? [];
    const exact = order.filter((v, i) => v === q.correct[i]).length;
    const points = scoreOrder(order.map(String), q.correct.map(String)).points;
    return { points, correct: exact >= 3 };
  }
  if (q.type === "position") {
    const diff = Math.abs((answer.rank ?? 0) - (q.answerRank ?? 0));
    const points = Math.max(0, 100 - 15 * diff);
    return { points, correct: diff <= 1 };
  }
  if (q.type === "reentry") {
    const ok = answer.reenter === q.willReenter;
    return { points: ok ? 100 : 0, correct: ok };
  }
  const ok = answer.choice !== undefined && q.options[answer.choice] === q.answerId;
  return { points: ok ? 100 : 0, correct: ok };
}

/* ---------------------------------------------------------- 14. artist bridge */

export interface BridgeGraph {
  nodes: number[];
  adj: Map<number, { to: number; w: number }[]>;
}

const SESSION_GAP = 30 * 60;

/**
 * Artists you play close together. Nodes are your most-played artists; two artists are linked when you played
 * one straight after the other, within a single listening session (no gap over 30 minutes), at least 3 times.
 */
export function getBridgeGraph(data: GameData): BridgeGraph {
  return memo(data.index, "bridgeGraph", () => {
    const { index } = data;
    const nodes = poolOf(data, "artists", 15).slice(0, 400);
    const inSet = new Set(nodes);
    const edges = new Map<number, number>();
    for (let i = 1; i < index.size; i++) {
      const a = index.artistIds[i - 1];
      const b = index.artistIds[i];
      if (a === b || !inSet.has(a) || !inSet.has(b) || index.ts[i] - index.ts[i - 1] > SESSION_GAP) continue;
      const key = a < b ? a * 1_000_000 + b : b * 1_000_000 + a;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
    const adj = new Map<number, { to: number; w: number }[]>(nodes.map((n) => [n, []]));
    edges.forEach((w, key) => {
      if (w < 3) return;
      const a = Math.floor(key / 1_000_000);
      const b = key % 1_000_000;
      adj.get(a)!.push({ to: b, w });
      adj.get(b)!.push({ to: a, w });
    });
    adj.forEach((list) => list.sort((x, y) => y.w - x.w || x.to - y.to));
    return { nodes: nodes.filter((n) => adj.get(n)!.length > 0), adj };
  });
}

export function bfs(graph: BridgeGraph, from: number): Map<number, number> {
  const dist = new Map<number, number>([[from, 0]]);
  const queue = [from];
  for (let h = 0; h < queue.length; h++) {
    for (const e of graph.adj.get(queue[h]) ?? []) {
      if (!dist.has(e.to)) {
        dist.set(e.to, dist.get(queue[h])! + 1);
        queue.push(e.to);
      }
    }
  }
  return dist;
}

export interface BridgeQ {
  sig: string;
  start: number;
  target: number;
  shortest: number;
  maxSteps: number;
}

export function makeBridge(data: GameData, rng: Rng, diff: Difficulty): BridgeQ | null {
  const g = getBridgeGraph(data);
  if (g.nodes.length < 12) return null;
  const [lo, hi] = { easy: [2, 3], medium: [3, 4], hard: [4, 7] }[diff];
  for (const [a, b] of [[lo, hi], [2, 99]]) {
    for (let attempt = 0; attempt < 250; attempt++) {
      const start = pick(rng, g.nodes);
      const dist = bfs(g, start);
      const targets = [...dist.entries()].filter(([, dd]) => dd >= a && dd <= b).map(([id]) => id);
      if (!targets.length) continue;
      const target = pick(rng, targets);
      const shortest = dist.get(target)!;
      return { sig: `bridge:${start}:${target}`, start, target, shortest, maxSteps: shortest * 2 + 2 };
    }
  }
  return null;
}

/** The choices at a node: up to 2 that bring you closer to the target, padded with other real neighbours. */
export function bridgeOptions(data: GameData, q: BridgeQ, current: number, seed: string): { id: number; w: number }[] {
  const g = getBridgeGraph(data);
  const rng = makeRng(`${q.sig}:${current}:${seed}`);
  const distToTarget = bfs(g, q.target);
  const neighbours = g.adj.get(current) ?? [];
  const asOption = (n: { to: number; w: number }) => ({ id: n.to, w: n.w });
  if (neighbours.length <= 6) return shuffle(rng, neighbours).map(asOption);
  const here = distToTarget.get(current) ?? Infinity;
  const closer = neighbours.filter((n) => (distToTarget.get(n.to) ?? Infinity) < here);
  const rest = neighbours.filter((n) => !closer.includes(n));
  return shuffle(rng, [...sample(rng, closer, 2), ...sample(rng, rest, 6 - Math.min(2, closer.length))]).map(asOption);
}

/** 100 for a shortest path; fewer points for detours; 0 if the step limit is exceeded. */
export function scoreBridge(q: BridgeQ, steps: number, reached: boolean): number {
  if (!reached || steps > q.maxSteps) return 0;
  return Math.max(10, Math.round((100 * q.shortest) / steps));
}

/* ------------------------------------------------------- 15. name that curve */

export interface CurveQ {
  sig: string;
  kind: Kind;
  granularity: "month" | "week";
  startLabel: string;
  endLabel: string;
  options: number[];
  answer: number;
  /** Raw scrobble counts per period for each option, in option order. */
  series: number[][];
}

function seriesFor(data: GameData, kind: Kind, ids: number[], granularity: "month" | "week"): Map<number, number[]> {
  const { index } = data;
  const act = getActivity(index);
  const slots = db(data, kind).slots;
  const first = act.monthOf[0];
  const length = granularity === "month" ? act.monthOf[index.size - 1] - first + 1 : slots.length;
  const out = new Map(ids.map((id) => [id, new Array<number>(length).fill(0)]));
  const idsArr = kind === "tracks" ? index.trackIds : kind === "artists" ? index.artistIds : index.albumIds;
  let w = 0;
  for (let i = 0; i < index.size; i++) {
    const s = out.get(idsArr[i]);
    if (!s) continue;
    if (granularity === "month") s[act.monthOf[i] - first]++;
    else {
      while (w + 1 < slots.length && i >= slots[w].hi) w++;
      while (w > 0 && i < slots[w].lo) w--;
      s[w]++;
    }
  }
  return out;
}

const cosine = (a: number[], b: number[]): number => {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
};

export function makeCurve(data: GameData, rng: Rng, diff: Difficulty, kindWanted: "artists" | "tracks"): CurveQ | null {
  const { index } = data;
  const months = getActivity(index).monthly.length;
  const granularity = months >= 18 ? "month" : "week";
  const pool = popularPool(data, kindWanted, diff, 12).filter((id) => data.total[kindWanted][id] >= 25).slice(0, 80);
  if (pool.length < 8) return null;
  const sampleIds = pool.length > 60 ? sample(rng, pool, 60) : pool;
  const series = seriesFor(data, kindWanted, sampleIds, granularity);
  const band = { easy: [0, 0.55], medium: [0.45, 0.85], hard: [0.8, 0.985] }[diff];
  for (let attempt = 0; attempt < 30; attempt++) {
    const target = pick(rng, sampleIds);
    const ts = series.get(target)!;
    const withSim = sampleIds.filter((id) => id !== target).map((id) => ({ id, sim: cosine(ts, series.get(id)!) }));
    let decoys = withSim.filter((x) => x.sim >= band[0] && x.sim <= band[1] && x.sim < 0.995);
    if (decoys.length < 3) decoys = withSim.filter((x) => x.sim < 0.995).sort((a, b) => (diff === "hard" ? b.sim - a.sim : a.sim - b.sim));
    if (decoys.length < 3) continue;
    const options = shuffle(rng, [target, ...sample(rng, decoys, 3).map((x) => x.id)]);
    const startTs = index.ts[0];
    const fmt = (t: number) => new Date(t * 1000).toLocaleDateString("en-GB", { month: "short", year: "numeric" });
    return { sig: `curve:${kindWanted}:${target}`, kind: kindWanted, granularity, startLabel: fmt(startTs), endLabel: fmt(data.refTs), options, answer: options.indexOf(target), series: options.map((id) => series.get(id)!) };
  }
  return null;
}

export { positionInWeek };
