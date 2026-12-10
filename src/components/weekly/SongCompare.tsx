"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { useReadyArchive } from "@/context/ArchiveContext";
import { positionInWeek, rankSeries, scanCareer, type Career } from "@/lib/calc/chartDatabase";
import { findTrackId, searchTracks } from "@/lib/calc/lookup";
import { formatWeekCompact } from "@/lib/calc/weekLabels";
import { formatDecimal, formatNumber } from "@/lib/format";
import { EmptyState, PageHeader } from "@/components/ui/Controls";
import { Card } from "@/components/ui/EntityLine";
import { CHART_COLORS } from "@/components/charts/Charts";
import { RankChart } from "./RankChart";
import { ChartLoading, describeEntity, EntityLink, useBase, useChartDb, weekHref } from "./shared";

const MAX_SONGS = 6;

/** Rows of the comparison table. `best` says whether higher or lower wins (for highlighting). */
const METRICS: { label: string; get: (c: Career, wk: (w: number) => string) => string; num?: (c: Career) => number; best?: "high" | "low" }[] = [
  { label: "Total weeks charting", get: (c) => String(c.weeks), num: (c) => c.weeks, best: "high" },
  { label: "Peak position", get: (c) => `#${c.peak}`, num: (c) => c.peak, best: "low" },
  { label: "Weeks at #1", get: (c) => String(c.at1), num: (c) => c.at1, best: "high" },
  { label: "Weeks in the top 3", get: (c) => String(c.top3), num: (c) => c.top3, best: "high" },
  { label: "Weeks in the top 10", get: (c) => String(c.top10), num: (c) => c.top10, best: "high" },
  { label: "Weeks in the top 25", get: (c) => String(c.top25), num: (c) => c.top25, best: "high" },
  { label: "Weeks in the top 50", get: (c) => String(c.top50), num: (c) => c.top50, best: "high" },
  { label: "Average chart position", get: (c) => `#${formatDecimal(c.avgRank)}`, num: (c) => c.avgRank, best: "low" },
  { label: "Total chart scrobbles", get: (c) => formatNumber(c.totalCount), num: (c) => c.totalCount, best: "high" },
  { label: "Longest consecutive run", get: (c) => `${c.longestRun.length} weeks`, num: (c) => c.longestRun.length, best: "high" },
  { label: "First chart appearance", get: (c, wk) => wk(c.firstWeek) },
  { label: "Last chart appearance", get: (c, wk) => wk(c.lastWeek) },
];

export function SongCompare() {
  const { index } = useReadyArchive();
  const base = useBase();
  const router = useRouter();
  const params = useSearchParams();
  const db = useChartDb("tracks");
  const [selected, setSelected] = useState<number[]>(() => {
    const seed = findTrackId(index, { mbid: params.get("mbid"), artist: params.get("artist"), track: params.get("track") });
    return seed === null ? [] : [seed];
  });
  const [query, setQuery] = useState("");
  const [cap, setCap] = useState(50);

  const careers = useMemo(() => (db ? selected.map((id) => scanCareer(db, id)) : []), [db, selected]);
  const series = useMemo(
    () => (db ? selected.map((id) => ({ key: `s${id}`, name: describeEntity(index, "tracks", id).title, ranks: rankSeries(db, id), counts: rankSeries(db, id).map((_, w) => positionInWeek(db, id, w)?.count ?? 0) })) : []),
    [db, selected, index],
  );
  const matches = useMemo(() => searchTracks(index, query, 8).filter((id) => !selected.includes(id)), [index, query, selected]);

  if (!db) return <><PageHeader title="Compare songs" /><ChartLoading /></>;
  const valid = careers.filter((c): c is Career => c !== null);
  const from = valid.length ? Math.max(0, Math.min(...valid.map((c) => c.firstWeek)) - 2) : 0;
  const to = valid.length ? Math.min(db.weekCount - 1, Math.max(...valid.map((c) => c.lastWeek)) + 2) : 0;
  const wk = (w: number) => formatWeekCompact(db.slots[w].start);

  return (
    <>
      <PageHeader title="Compare songs" description={`Put up to ${MAX_SONGS} songs side by side: their chart careers, and their positions on one shared graph.`} />
      <div className="panel mb-6 p-4">
        <label htmlFor="compare-search" className="label mb-1 block">Add a song</label>
        <input id="compare-search" className="input max-w-md" placeholder="Song or artist" value={query} onChange={(e) => setQuery(e.target.value)} disabled={selected.length >= MAX_SONGS} />
        {matches.length > 0 && (
          <ul className="mt-1 max-w-md divide-y divide-line rounded border border-line bg-surface text-sm">
            {matches.map((id) => (
              <li key={id}>
                <button type="button" className="flex w-full justify-between gap-3 px-3 py-2 text-left hover:bg-wash" onClick={() => { setSelected((s) => [...s, id]); setQuery(""); }}>
                  <span className="truncate">{describeEntity(index, "tracks", id).title} <span className="text-muted">{describeEntity(index, "tracks", id).artist}</span></span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {selected.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2">
            {selected.map((id, i) => (
              <li key={id} className="flex items-center gap-2 rounded border border-line px-2 py-1 text-sm" style={{ borderLeft: `4px solid ${i === 0 ? "#3342F0" : CHART_COLORS[(i + 1) % CHART_COLORS.length]}` }}>
                <EntityLink base={base} index={index} kind="tracks" id={id} />
                <button type="button" className="text-muted hover:text-ink" aria-label={`Remove ${describeEntity(index, "tracks", id).title}`} onClick={() => setSelected((s) => s.filter((x) => x !== id))}>✕</button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {valid.length < 2 ? (
        <EmptyState title="Choose at least two songs">Search above and add songs to compare. {valid.length === 1 && "One song is selected."}</EmptyState>
      ) : (
        <>
          <Card title="Positions over time" description="Rank 1 is at the top. Gaps are weeks a song wasn't played. Click a point to open that week." className="mb-6">
            <label className="mb-3 flex items-center gap-2 text-sm text-muted">Show positions up to
              <select className="input !w-auto !py-1" value={cap} onChange={(e) => setCap(Number(e.target.value))}>{[10, 25, 50, 100, 250].map((n) => <option key={n} value={n}>{n}</option>)}</select>
            </label>
            <RankChart db={db} series={series} fromWeek={from} toWeek={to} cap={cap} onWeek={(w) => router.push(weekHref(base, db.slots[w].start))} />
          </Card>
          <div className="panel overflow-x-auto">
            <table className="w-full min-w-[32rem] text-sm">
              <thead>
                <tr className="border-b border-line text-left">
                  <th className="px-4 py-3 font-medium text-muted">Career</th>
                  {selected.map((id, i) => <th key={id} className="px-4 py-3 font-medium" style={{ borderTop: `3px solid ${i === 0 ? "#3342F0" : CHART_COLORS[(i + 1) % CHART_COLORS.length]}` }}>{describeEntity(index, "tracks", id).title}<span className="block text-xs font-normal text-muted">{describeEntity(index, "tracks", id).artist}</span></th>)}
                </tr>
              </thead>
              <tbody>
                {METRICS.map((m) => {
                  const nums = careers.map((c) => (c && m.num ? m.num(c) : null));
                  const defined = nums.filter((n): n is number => n !== null);
                  const best = m.best && defined.length > 1 ? (m.best === "high" ? Math.max(...defined) : Math.min(...defined)) : null;
                  return (
                    <tr key={m.label} className="border-b border-line last:border-0">
                      <th scope="row" className="px-4 py-2.5 text-left font-normal text-muted">{m.label}</th>
                      {careers.map((c, i) => <td key={selected[i]} className={`px-4 py-2.5 ${best !== null && nums[i] === best ? "font-bold" : ""}`}>{c ? m.get(c, wk) : "Never charted"}</td>)}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-muted">Bold marks the best value in each row. Ties for best are all bold.</p>
        </>
      )}
    </>
  );
}
