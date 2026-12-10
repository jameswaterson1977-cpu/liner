/** The statistics games ask about. One catalogue shared by Higher or Lower, Rank Them, Match the Numbers and Odd One Out. */
import { formatDecimal, formatNumber } from "../format";
import { career, fmtDate, type GameData, type Kind } from "./data";

export interface StatDef {
  id: string;
  /** Completes "…by <label>" in prompts, e.g. "all-time scrobbles". */
  label: string;
  kinds: Kind[];
  /** Which end of the scale is "first" when ranking. */
  bestFirst: "desc" | "asc";
  value: (d: GameData, kind: Kind, id: number) => number | null;
  fmt: (n: number) => string;
  /** How far apart two values must be to be a fair question: ratio (counts) or absolute (ranks, days). */
  gap: "ratio" | "abs";
  /** Higher/lower questions only make sense for counts. */
  countLike: boolean;
}

const ALL: Kind[] = ["tracks", "artists", "albums"];
const careerValue = (f: (c: NonNullable<ReturnType<typeof career>>) => number) => (d: GameData, kind: Kind, id: number) => {
  const c = career(d, kind, id);
  return c ? f(c) : null;
};

export const STATS: StatDef[] = [
  { id: "total", label: "all-time scrobbles", kinds: ALL, bestFirst: "desc", value: (d, k, id) => d.total[k][id], fmt: formatNumber, gap: "ratio", countLike: true },
  { id: "last30", label: "scrobbles in the 30 days up to your latest scrobble", kinds: ALL, bestFirst: "desc", value: (d, k, id) => d.d30[k][id], fmt: formatNumber, gap: "ratio", countLike: true },
  { id: "last7", label: "scrobbles in the 7 days up to your latest scrobble", kinds: ALL, bestFirst: "desc", value: (d, k, id) => d.d7[k][id], fmt: formatNumber, gap: "ratio", countLike: true },
  {
    id: "avgDaily",
    label: "average scrobbles per day, from first to last play",
    kinds: ALL,
    bestFirst: "desc",
    value: (d, k, id) => (d.total[k][id] >= 5 ? d.total[k][id] / Math.max(7, Math.round((d.last[k][id] - d.first[k][id]) / 86400) + 1) : null),
    fmt: (n) => formatDecimal(n, 2),
    gap: "ratio",
    countLike: true,
  },
  { id: "peak", label: "highest weekly chart position", kinds: ALL, bestFirst: "asc", value: careerValue((c) => c.peak), fmt: (n) => `#${n}`, gap: "abs", countLike: false },
  { id: "weeksAt1", label: "weeks at #1 in the weekly chart", kinds: ALL, bestFirst: "desc", value: careerValue((c) => c.at1), fmt: formatNumber, gap: "abs", countLike: true },
  { id: "top10Run", label: "longest run of consecutive weeks in the top 10", kinds: ALL, bestFirst: "desc", value: careerValue((c) => c.longestTop10Run.length), fmt: formatNumber, gap: "abs", countLike: true },
  { id: "weeksCharted", label: "weeks with at least one scrobble", kinds: ALL, bestFirst: "desc", value: careerValue((c) => c.weeks), fmt: formatNumber, gap: "abs", countLike: true },
  { id: "longestRun", label: "longest run of consecutive weeks played", kinds: ALL, bestFirst: "desc", value: careerValue((c) => c.longestRun.length), fmt: formatNumber, gap: "abs", countLike: true },
  { id: "first", label: "first scrobble date", kinds: ALL, bestFirst: "asc", value: (d, k, id) => d.first[k][id] || null, fmt: (n) => fmtDate(n), gap: "abs", countLike: false },
];

export const statById = (id: string): StatDef => STATS.find((s) => s.id === id)!;

/** Minimum separation between two values for a given difficulty, so a question has one clear answer. */
export function minGap(stat: StatDef, difficulty: "easy" | "medium" | "hard"): number {
  const i = { easy: 0, medium: 1, hard: 2 }[difficulty];
  if (stat.id === "first") return [180 * 86400, 30 * 86400, 2 * 86400][i];
  if (stat.gap === "ratio") return [1.8, 1.25, 1.04][i];
  return [6, 2, 1][i];
}

/** True when two values are far enough apart (ratio or absolute, depending on the statistic). */
export function farEnough(stat: StatDef, a: number, b: number, gap: number): boolean {
  if (a === b) return false;
  if (stat.gap === "ratio") return Math.max(a, b) / Math.max(1e-9, Math.min(a, b)) >= gap;
  return Math.abs(a - b) >= gap;
}
