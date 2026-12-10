/** Definitions of every all-time chart record and longevity ranking. One list drives both pages. */
import type { Career } from "./chartDatabase";

export interface RecordDef {
  id: string;
  title: string;
  description: string;
  unit: string;
  group: "record" | "longevity" | "both";
  value: (career: Career) => number;
  /** Extra text for a row, e.g. which week a record was set. Receives a function that labels a week index. */
  detail?: (career: Career, weekLabel: (week: number) => string) => string | null;
}

const run = (get: (c: Career) => Career["longestRun"]) => (c: Career) => get(c).length;
const runDetail = (get: (c: Career) => Career["longestRun"]) => (c: Career, label: (w: number) => string) => {
  const r = get(c);
  return r.length ? `${label(r.startWeek)} to ${label(r.endWeek)}` : null;
};

export const RECORD_DEFS: RecordDef[] = [
  { id: "at1", title: "Most weeks at #1", description: "Weeks ranked first (ties for first count).", unit: "weeks", group: "record", value: (c) => c.at1 },
  { id: "top3", title: "Most weeks in the top 3", description: "Weeks ranked 3rd or higher.", unit: "weeks", group: "record", value: (c) => c.top3 },
  { id: "top10", title: "Most weeks in the top 10", description: "Weeks ranked 10th or higher.", unit: "weeks", group: "record", value: (c) => c.top10 },
  { id: "top25", title: "Most weeks in the top 25", description: "Weeks ranked 25th or higher.", unit: "weeks", group: "record", value: (c) => c.top25 },
  { id: "top50", title: "Most weeks in the top 50", description: "Weeks ranked 50th or higher.", unit: "weeks", group: "record", value: (c) => c.top50 },
  { id: "weeks", title: "Most total weeks charting", description: "Weeks with at least one scrobble, whether or not consecutive.", unit: "weeks", group: "both", value: (c) => c.weeks },
  { id: "run", title: "Longest uninterrupted chart run", description: "Most consecutive weeks charting.", unit: "weeks", group: "both", value: run((c) => c.longestRun), detail: runDetail((c) => c.longestRun) },
  { id: "weekCount", title: "Highest weekly scrobble count", description: "Most scrobbles in a single week.", unit: "scrobbles", group: "record", value: (c) => c.bestCount.count, detail: (c, l) => l(c.bestCount.week) },
  { id: "rise", title: "Biggest single-week rise", description: "Positions gained versus the previous week, for songs that were already on the chart. Counts only moves that end inside the selected cap.", unit: "places", group: "record", value: (c) => c.bestRise?.delta ?? 0, detail: (c, l) => (c.bestRise ? `#${c.bestRise.from} to #${c.bestRise.to}, ${l(c.bestRise.week)}` : null) },
  { id: "fall", title: "Biggest single-week fall", description: "Positions lost versus the previous week. Counts only moves that start inside the selected cap.", unit: "places", group: "record", value: (c) => c.bestFall?.delta ?? 0, detail: (c, l) => (c.bestFall ? `#${c.bestFall.from} to #${c.bestFall.to}, ${l(c.bestFall.week)}` : null) },
  { id: "no1run", title: "Most consecutive weeks at #1", description: "Longest unbroken stretch at number one.", unit: "weeks", group: "record", value: run((c) => c.longestNo1Run), detail: runDetail((c) => c.longestNo1Run) },
  { id: "years", title: "Most chart appearances across different years", description: "Number of different calendar years in which it charted.", unit: "years", group: "both", value: (c) => c.yearsCharted },
  { id: "top10run", title: "Longest consecutive top-10 run", description: "Most consecutive weeks inside the top 10.", unit: "weeks", group: "longevity", value: run((c) => c.longestTop10Run), detail: runDetail((c) => c.longestTop10Run) },
  { id: "top25run", title: "Longest consecutive top-25 run", description: "Most consecutive weeks inside the top 25.", unit: "weeks", group: "longevity", value: run((c) => c.longestTop25Run), detail: runDetail((c) => c.longestTop25Run) },
  { id: "top50run", title: "Longest consecutive top-50 run", description: "Most consecutive weeks inside the top 50.", unit: "weeks", group: "longevity", value: run((c) => c.longestTop50Run), detail: runDetail((c) => c.longestTop50Run) },
  { id: "reentry", title: "Most successful re-entries", description: "Times it came back after missing at least one week and returned inside the top 25.", unit: "re-entries", group: "longevity", value: (c) => c.strongReEntries, detail: (c) => `${c.reEntries} re-entries in total` },
];

export interface RecordRow {
  career: Career;
  value: number;
}

/** Full ranked list for one record. Ties are broken by peak position, then total scrobbles, then first heard. */
export function buildRecordList(careers: Career[], def: RecordDef): RecordRow[] {
  return careers
    .map((career) => ({ career, value: def.value(career) }))
    .filter((row) => row.value > 0)
    .sort((a, b) => b.value - a.value || a.career.peak - b.career.peak || b.career.totalCount - a.career.totalCount || a.career.id - b.career.id);
}
