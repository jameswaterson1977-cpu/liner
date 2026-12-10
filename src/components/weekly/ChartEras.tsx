"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Area, AreaChart, CartesianGrid, Line, LineChart, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useReadyArchive } from "@/context/ArchiveContext";
import { getAllCareers, type ChartDatabase } from "@/lib/calc/chartDatabase";
import { analyseActivity, findDominancePeriods, getArtistSlots, getWeekMetrics, summarizeRange, type RangeSummary } from "@/lib/calc/chartEras";
import { formatWeekCompact, formatWeekRange } from "@/lib/calc/weekLabels";
import { formatDecimal, formatNumber, formatPercent } from "@/lib/format";
import { EmptyState, PageHeader, Segmented } from "@/components/ui/Controls";
import { Card } from "@/components/ui/EntityLine";
import { ChartLoading, describeEntity, EntityLink, useBase, useChartDb, weekHref } from "./shared";

interface Range { from: number; to: number }

export function ChartEras() {
  const { index } = useReadyArchive();
  const base = useBase();
  const db = useChartDb("tracks");
  const [a, setA] = useState<Range | null>(null);
  const [b, setB] = useState<Range | null>(null);
  const [depth, setDepth] = useState(10);
  const [minSlots, setMinSlots] = useState(3);
  const [open, setOpen] = useState<string | null>(null);

  const metrics = useMemo(() => (db ? getWeekMetrics(index) : []), [db, index]);
  const activity = useMemo(() => (db ? analyseActivity(index) : null), [db, index]);
  const dominance = useMemo(() => (db ? findDominancePeriods(index, depth, Math.min(minSlots, depth)) : []), [db, index, depth, minSlots]);
  const streaks = useMemo(() => (db ? getAllCareers(index, db).filter((c) => c.longestNo1Run.length >= 2).sort((x, y) => y.longestNo1Run.length - x.longestNo1Run.length).slice(0, 10) : []), [db, index]);

  if (!db || !activity) return <><PageHeader title="Eras and dominance" /><ChartLoading /></>;
  if (db.weekCount < 4) return <EmptyState title="Not enough weeks yet">Eras need at least a month of history.</EmptyState>;

  const half = Math.floor(db.weekCount / 2);
  const rangeA = a ?? { from: 0, to: half - 1 };
  const rangeB = b ?? { from: half, to: db.weekCount - 1 };
  const summaryA = summarizeRange(index, rangeA.from, rangeA.to);
  const summaryB = summarizeRange(index, rangeB.from, rangeB.to);
  const data = metrics.map((m) => ({
    label: formatWeekCompact(db.slots[m.week].start),
    scrobbles: m.scrobbles,
    turnover: m.turnover10 === null ? null : Math.round(m.turnover10 * 100),
    evenness: m.evenness === null ? null : Math.round(m.evenness * 100),
  }));
  const areas = (
    <>
      <ReferenceArea x1={data[rangeA.from].label} x2={data[rangeA.to].label} fill="#3342F0" fillOpacity={0.12} />
      <ReferenceArea x1={data[rangeB.from].label} x2={data[rangeB.to].label} fill="#F3EC5A" fillOpacity={0.35} />
    </>
  );
  const axes = (
    <>
      <CartesianGrid vertical={false} stroke="#E2E4E9" />
      <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#62656E" }} tickLine={false} minTickGap={60} />
      <YAxis tick={{ fontSize: 11, fill: "#62656E" }} tickLine={false} axisLine={false} width={40} />
      <Tooltip contentStyle={{ border: "1px solid #E2E4E9", borderRadius: 6, boxShadow: "none", fontSize: 12 }} />
    </>
  );
  const dateToWeek = (value: string, fallback: number) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!m) return fallback;
    const ts = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() / 1000;
    return Math.max(0, db.slots.findIndex((s) => ts < s.end) === -1 ? db.weekCount - 1 : db.slots.findIndex((s) => ts < s.end));
  };
  const toInput = (w: number) => {
    const d = new Date(db.slots[w].start * 1000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const rangeLabel = (r: Range) => `${formatWeekRange(db.slots[r.from].start, db.slots[r.from].end).split(" to ")[0]} to ${formatWeekRange(db.slots[r.to].start, db.slots[r.to].end).split(" to ")[1]}`;

  return (
    <>
      <PageHeader title="Eras and dominance" description="Measurable patterns in your chart history. Every period below comes from a stated rule, and you can open the weeks that prove it." />

      <Card title="Chart activity over time" description="Blue shading is period A and yellow is period B in the comparison below. Turnover is the share of a week's top 10 that wasn't in last week's top 10. Evenness is how evenly the week's scrobbles are spread across artists (100 is perfectly even)." className="mb-6">
        <div className="grid gap-4 lg:grid-cols-3">
          <MiniChart title="Scrobbles per week"><AreaChart data={data} margin={{ left: -10, right: 4, top: 4 }}>{axes}{areas}<Area dataKey="scrobbles" stroke="#3342F0" fill="#E8EAFE" isAnimationActive={false} /></AreaChart></MiniChart>
          <MiniChart title="Top-10 turnover (%)"><LineChart data={data} margin={{ left: -10, right: 4, top: 4 }}>{axes}{areas}<Line dataKey="turnover" stroke="#1B1C20" dot={false} strokeWidth={1.5} connectNulls={false} isAnimationActive={false} /></LineChart></MiniChart>
          <MiniChart title="Artist evenness (0 to 100)"><LineChart data={data} margin={{ left: -10, right: 4, top: 4 }}>{axes}{areas}<Line dataKey="evenness" stroke="#3342F0" dot={false} strokeWidth={1.5} connectNulls={false} isAnimationActive={false} /></LineChart></MiniChart>
        </div>
      </Card>

      <Card title="Compare two periods" description="Pick any two date ranges. Weeks are whole Monday to Sunday weeks." className="mb-6">
        <div className="mb-4 grid gap-3 sm:grid-cols-2">
          {[{ name: "A", range: rangeA, set: setA, tone: "bg-cobalt-soft" }, { name: "B", range: rangeB, set: setB, tone: "bg-lemon-soft" }].map((p) => (
            <fieldset key={p.name} className={`rounded p-3 ${p.tone}`}>
              <legend className="px-1 text-sm font-semibold">Period {p.name}</legend>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <input type="date" aria-label={`Period ${p.name} start`} className="input !w-auto !py-1" value={toInput(p.range.from)} onChange={(e) => p.set({ from: Math.min(dateToWeek(e.target.value, p.range.from), p.range.to), to: p.range.to })} />
                to
                <input type="date" aria-label={`Period ${p.name} end`} className="input !w-auto !py-1" value={toInput(p.range.to)} onChange={(e) => p.set({ from: p.range.from, to: Math.max(dateToWeek(e.target.value, p.range.to), p.range.from) })} />
              </div>
            </fieldset>
          ))}
        </div>
        <CompareTable a={summaryA} b={summaryB} labelA={rangeLabel(rangeA)} labelB={rangeLabel(rangeB)} />
      </Card>

      <Card title="Dominance periods" description="Runs of consecutive weeks in which one artist held several of the top positions. Change the rule to see how the picture changes." className="mb-6">
        <div className="mb-4 flex flex-wrap items-center gap-4 text-sm">
          <label className="flex items-center gap-2 text-muted">Artist holds at least
            <select className="input !w-auto !py-1" value={minSlots} onChange={(e) => setMinSlots(Number(e.target.value))}>{[2, 3, 4, 5, 6, 8].map((n) => <option key={n} value={n}>{n}</option>)}</select>
            of the top
            <select className="input !w-auto !py-1" value={depth} onChange={(e) => setDepth(Number(e.target.value))}>{[10, 25, 50].map((n) => <option key={n} value={n}>{n}</option>)}</select>
            songs, for 3 or more weeks in a row
          </label>
        </div>
        {dominance.length === 0 ? <p className="text-sm text-muted">No artist meets this rule. Try a lower number or a deeper chart.</p> : (
          <ol className="divide-y divide-line">
            {dominance.slice(0, 15).map((p) => {
              const key = `${p.artistId}-${p.startWeek}`;
              return (
                <li key={key} className="py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <Link className="font-medium hover:underline" href={`${base}/history?${new URLSearchParams({ artist: index.artists[p.artistId].name })}`}>{index.artists[p.artistId].name}</Link>
                      <p className="text-sm text-muted">{p.weeks} weeks, {formatWeekRange(db.slots[p.startWeek].start, db.slots[p.startWeek].end).split(" to ")[0]} to {formatWeekRange(db.slots[p.endWeek].start, db.slots[p.endWeek].end).split(" to ")[1]}. Average {formatDecimal(p.avgSlots)} songs in the top {depth}, peak {p.peakSlots}.</p>
                    </div>
                    <div className="flex gap-2">
                      <button type="button" className="btn !py-1" onClick={() => setA({ from: p.startWeek, to: p.endWeek })}>Use as A</button>
                      <button type="button" className="btn !py-1" onClick={() => setB({ from: p.startWeek, to: p.endWeek })}>Use as B</button>
                      <button type="button" className="btn btn-quiet !py-1" aria-expanded={open === key} onClick={() => setOpen(open === key ? null : key)}>{open === key ? "Hide weeks" : "Show weeks"}</button>
                    </div>
                  </div>
                  {open === key && <Evidence db={db} artistId={p.artistId} depth={depth} start={p.startWeek} end={p.endWeek} />}
                </li>
              );
            })}
          </ol>
        )}
      </Card>

      <div className="mb-6 grid gap-4 lg:grid-cols-2">
        <Card title="Unusually busy or quiet weeks" description={`Weeks whose scrobble total is a statistical outlier (modified z-score beyond 3.5; typical week: ${formatNumber(activity.median)} scrobbles). Partial and in-progress weeks are ignored.`}>
          {activity.periods.length === 0 ? <p className="text-sm text-muted">No weeks stand out. Your weekly activity is steady.</p> : (
            <ol className="divide-y divide-line text-sm">
              {activity.periods.slice().sort((x, y) => Math.abs(y.strongestZ) - Math.abs(x.strongestZ)).slice(0, 12).map((p) => (
                <li key={`${p.startWeek}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span><strong>{p.direction === "high" ? "Busy" : "Quiet"}</strong>: <Link className="hover:underline" href={weekHref(base, db.slots[p.startWeek].start)}>{formatWeekRange(db.slots[p.startWeek].start, db.slots[p.endWeek].end - 0)}</Link></span>
                  <span className="text-muted">avg {formatNumber(p.avgScrobbles)} (z {formatDecimal(p.strongestZ)})</span>
                  <button type="button" className="btn !py-0.5" onClick={() => setA({ from: p.startWeek, to: p.endWeek })}>Use as A</button>
                </li>
              ))}
            </ol>
          )}
          {activity.silences.length > 0 && (
            <>
              <h3 className="mb-2 mt-5 font-semibold">Gaps with no scrobbles at all</h3>
              <ol className="divide-y divide-line text-sm">
                {activity.silences.slice().sort((x, y) => y.weeks - x.weeks).slice(0, 8).map((s) => (
                  <li key={s.startWeek} className="flex justify-between py-2"><span>{formatWeekCompact(db.slots[s.startWeek].start)} to {formatWeekCompact(db.slots[s.endWeek].end - 86400)}</span><span className="text-muted">{s.weeks} weeks</span></li>
                ))}
              </ol>
              <p className="mt-2 text-xs text-muted">Gaps may be real breaks or scrobbles missing from the archive; the data can&apos;t tell which.</p>
            </>
          )}
        </Card>
        <Card title="Longest number-one streaks" description="Most consecutive weeks at #1.">
          {streaks.length === 0 ? <p className="text-sm text-muted">No song has held #1 for two weeks in a row.</p> : (
            <ol className="space-y-2 text-sm">
              {streaks.map((c) => (
                <li key={c.id} className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate"><EntityLink base={base} index={index} kind="tracks" id={c.id} className="font-medium" /> <span className="text-muted">{describeEntity(index, "tracks", c.id).artist}</span></span>
                  <span className="shrink-0 text-right"><strong>{c.longestNo1Run.length} weeks</strong><span className="block text-xs text-muted">from {formatWeekCompact(db.slots[c.longestNo1Run.startWeek].start)}</span></span>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>
    </>
  );
}

function MiniChart({ title, children }: { title: string; children: React.ReactElement }) {
  return (
    <div>
      <p className="mb-1 text-sm font-medium">{title}</p>
      <div className="h-40"><ResponsiveContainer width="100%" height="100%">{children}</ResponsiveContainer></div>
    </div>
  );
}

function Evidence({ db, artistId, depth, start, end }: { db: ChartDatabase; artistId: number; depth: number; start: number; end: number }) {
  const { index } = useReadyArchive();
  const base = useBase();
  const slots = getArtistSlots(index, depth);
  const weeks = Array.from({ length: end - start + 1 }, (_, i) => start + i).slice(0, 80);
  return (
    <ol className="mt-3 max-h-72 divide-y divide-line overflow-y-auto rounded border border-line text-sm">
      {weeks.map((w) => {
        const songs: { id: number; rank: number }[] = [];
        for (let p = db.weekOffsets[w]; p < db.weekOffsets[w + 1] && db.ranks[p] <= depth; p++) if (index.tracks[db.ids[p]].artistId === artistId) songs.push({ id: db.ids[p], rank: db.ranks[p] });
        return (
          <li key={w} className="px-3 py-2">
            <Link className="font-medium hover:underline" href={weekHref(base, db.slots[w].start)}>{formatWeekRange(db.slots[w].start, db.slots[w].end)}</Link>
            <span className="text-muted"> ({slots[w].get(artistId) ?? 0} songs)</span>: {songs.map((s, i) => <span key={s.id}>{i > 0 && ", "}#{s.rank} <EntityLink base={base} index={index} kind="tracks" id={s.id} /></span>)}
          </li>
        );
      })}
    </ol>
  );
}

function CompareTable({ a, b, labelA, labelB }: { a: RangeSummary; b: RangeSummary; labelA: string; labelB: string }) {
  const { index } = useReadyArchive();
  const base = useBase();
  const pct = (v: number | null) => (v === null ? "n/a" : formatPercent(v, 0));
  const rows: [string, string, string][] = [
    ["Weeks in range", `${a.calendarWeeks} (${a.listeningWeeks} with scrobbles)`, `${b.calendarWeeks} (${b.listeningWeeks} with scrobbles)`],
    ["Scrobbles", formatNumber(a.scrobbles), formatNumber(b.scrobbles)],
    ["Average per listening week", a.avgPerListeningWeek === null ? "n/a" : formatNumber(a.avgPerListeningWeek), b.avgPerListeningWeek === null ? "n/a" : formatNumber(b.avgPerListeningWeek)],
    ["Average top-10 turnover", pct(a.avgTurnover), pct(b.avgTurnover)],
    ["Average artist evenness", pct(a.avgEvenness), pct(b.avgEvenness)],
  ];
  const list = (s: RangeSummary, kind: "artists" | "songs" | "ones") => (
    <ol className="space-y-1 text-sm">
      {(kind === "artists" ? s.topArtists.slice(0, 6).map((x) => ({ key: x.artistId, node: <Link className="hover:underline" href={`${base}/history?${new URLSearchParams({ artist: index.artists[x.artistId].name })}`}>{index.artists[x.artistId].name}</Link>, n: `${x.slots} slot-weeks` }))
        : kind === "songs" ? s.topSongs.slice(0, 6).map((x) => ({ key: x.trackId, node: <EntityLink base={base} index={index} kind="tracks" id={x.trackId} />, n: `${x.weeksInTop10} wks` }))
        : s.numberOnes.map((x) => ({ key: x.trackId, node: <EntityLink base={base} index={index} kind="tracks" id={x.trackId} />, n: `${x.weeks} wks` }))
      ).map((x) => <li key={x.key} className="flex justify-between gap-3"><span className="truncate">{x.node}</span><span className="shrink-0 text-muted">{x.n}</span></li>)}
    </ol>
  );
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[34rem] text-sm">
        <thead><tr className="border-b border-line text-left"><th className="py-2 pr-4 font-medium text-muted"> </th><th className="py-2 pr-4 font-medium">A: {labelA}</th><th className="py-2 font-medium">B: {labelB}</th></tr></thead>
        <tbody>
          {rows.map(([label, x, y]) => <tr key={label} className="border-b border-line"><th scope="row" className="py-2 pr-4 text-left font-normal text-muted">{label}</th><td className="py-2 pr-4">{x}</td><td className="py-2">{y}</td></tr>)}
          {([["Artists with the most top-10 slots", "artists"], ["Songs with the most weeks in the top 10", "songs"], ["Songs with the most weeks at #1", "ones"]] as const).map(([label, kind]) => (
            <tr key={label} className="align-top"><th scope="row" className="py-3 pr-4 text-left font-normal text-muted">{label}</th><td className="py-3 pr-4">{list(a, kind)}</td><td className="py-3">{list(b, kind)}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
