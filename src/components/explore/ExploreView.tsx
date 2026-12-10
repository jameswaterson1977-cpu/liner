"use client";

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useReadyArchive } from "@/context/ArchiveContext";
import * as X from "@/lib/calc/explore";
import { searchArtists } from "@/lib/calc/insights";
import { formatDayNumber, formatMonthNumber } from "@/lib/calc/stats";
import { formatDate, formatDateTime, formatDecimal, formatDuration, formatNumber, formatPercent } from "@/lib/format";
import { SimpleBarChart } from "@/components/charts/Charts";
import { Artwork } from "@/components/ui/Artwork";
import { EmptyState, PageHeader, Pagination, Segmented, Skeleton, StatBlock } from "@/components/ui/Controls";
import { Card } from "@/components/ui/EntityLine";
import { useDerived } from "@/components/ui/useDerived";
import { songHref, useBase } from "@/components/weekly/shared";

type Tab = "loyalty" | "abandoned" | "comebacks" | "discovery" | "today" | "repeats" | "sessions" | "oddDays" | "rivalry" | "taste" | "depth" | "capsule";
const TABS: { id: Tab; label: string; blurb: string }[] = [
  { id: "loyalty", label: "Loyalty index", blurb: "How steadily you have kept returning to each artist since you first heard them." },
  { id: "abandoned", label: "Abandoned artists", blurb: "Artists you once played a lot and then stopped, and the years you stopped." },
  { id: "comebacks", label: "Song comebacks", blurb: "Songs that vanished from your listening for a long time and then returned." },
  { id: "discovery", label: "Discovery timeline", blurb: "When new artists entered your life, and how much of each year was fresh." },
  { id: "today", label: "On this day", blurb: "What you played on any calendar date, year by year." },
  { id: "repeats", label: "Repeat behaviour", blurb: "How often you play the same song back to back, and your longest repeat runs." },
  { id: "sessions", label: "Listening sessions", blurb: "Your listening grouped into sessions by the pauses between scrobbles." },
  { id: "oddDays", label: "Unusual days", blurb: "Days with far more scrobbles than your normal." },
  { id: "rivalry", label: "Artist rivalry", blurb: "Two artists head to head across your whole history." },
  { id: "taste", label: "Taste drift", blurb: "How much your listening changed from one year to the next." },
  { id: "depth", label: "Artist depth", blurb: "Which artists you explore deeply, and which you know by one song." },
  { id: "capsule", label: "Time capsule", blurb: "The first and last scrobble of every year." },
];

export function ExploreView() {
  const { index } = useReadyArchive();
  const [tab, setTab] = useState<Tab>("loyalty");
  if (index.size === 0) return <EmptyState title="No scrobbles yet" />;
  const current = TABS.find((t) => t.id === tab)!;
  return (
    <>
      <PageHeader title="Explore" description="Deeper analyses built only from your individual scrobbles. Where something would need data scrobbles don't contain (track length, listening time, release dates), it isn't shown." />
      <div className="mb-6 flex flex-wrap gap-1" role="tablist" aria-label="Analyses">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={t.id === tab} type="button" onClick={() => setTab(t.id)} className={`rounded px-3 py-1.5 text-sm font-medium ${t.id === tab ? "bg-ink text-white" : "border border-line bg-surface text-muted hover:text-ink"}`}>{t.label}</button>
        ))}
      </div>
      <h2 className="section-title">{current.label}</h2>
      <p className="mb-5 mt-1 text-muted">{current.blurb}</p>
      {tab === "loyalty" && <Loyalty />}
      {tab === "abandoned" && <Abandoned />}
      {tab === "comebacks" && <Comebacks />}
      {tab === "discovery" && <Discovery />}
      {tab === "today" && <Today />}
      {tab === "repeats" && <Repeats />}
      {tab === "sessions" && <Sessions />}
      {tab === "oddDays" && <OddDays />}
      {tab === "rivalry" && <Rivalry />}
      {tab === "taste" && <Taste />}
      {tab === "depth" && <Depth />}
      {tab === "capsule" && <Capsule />}
    </>
  );
}

/* ----------------------------------------------------------------- helpers */

function Select<T extends number>({ label, value, options, onChange, format = (n: T) => String(n) }: { label: string; value: T; options: T[]; onChange: (v: T) => void; format?: (n: T) => string }) {
  return (
    <label className="flex items-center gap-2 text-sm text-muted">{label}
      <select className="input !w-auto !py-1" value={value} onChange={(e) => onChange(Number(e.target.value) as T)}>{options.map((o) => <option key={o} value={o}>{format(o)}</option>)}</select>
    </label>
  );
}

function ArtistLink({ id }: { id: number }) {
  const { index } = useReadyArchive();
  const base = useBase();
  return <Link className="font-medium hover:underline" href={`${base}/history?${new URLSearchParams({ artist: index.artists[id].name })}`}>{index.artists[id].name}</Link>;
}

function TrackLink({ id }: { id: number }) {
  const { index } = useReadyArchive();
  const base = useBase();
  return <Link className="font-medium hover:underline" href={songHref(base, index, id)}>{index.tracks[id].name}</Link>;
}

function Row({ art, name, children, right }: { art: string | null; name: string; children: ReactNode; right: ReactNode }) {
  return (
    <li className="grid grid-cols-[2.75rem_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2.5 sm:px-4">
      <Artwork art={art} name={name} size={40} />
      <div className="min-w-0 text-sm">{children}</div>
      <div className="text-right text-sm">{right}</div>
    </li>
  );
}

function Pager<T>({ items, size = 20, render }: { items: T[]; size?: number; render: (item: T, i: number) => ReactNode }) {
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(items.length / size));
  const p = Math.min(page, pages);
  if (items.length === 0) return <EmptyState title="Nothing found">No results with these settings. Try loosening them.</EmptyState>;
  return (
    <>
      <ol className="panel divide-y divide-line">{items.slice((p - 1) * size, p * size).map((item, i) => render(item, (p - 1) * size + i))}</ol>
      <Pagination page={p} pageCount={pages} onChange={setPage} />
    </>
  );
}

function Busy() {
  return <Skeleton className="h-48 w-full" />;
}

/* ---------------------------------------------------------------- sections */

function Loyalty() {
  const { index } = useReadyArchive();
  const [minPlays, setMinPlays] = useState(20);
  const [minMonths, setMinMonths] = useState(6);
  const [by, setBy] = useState<"loyalty" | "plays">("loyalty");
  const rows = useDerived(() => X.getArtistLoyalty(index, minPlays, minMonths), [index, minPlays, minMonths]);
  const sorted = useMemo(() => (rows ? (by === "loyalty" ? rows : [...rows].sort((a, b) => b.total - a.total)) : []), [rows, by]);
  if (!rows) return <Busy />;
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-4">
        <Select label="At least" value={minPlays} options={[10, 20, 50, 100, 250]} onChange={setMinPlays} format={(n) => `${n} plays`} />
        <Select label="Known for" value={minMonths} options={[3, 6, 12, 24, 36]} onChange={setMinMonths} format={(n) => `${n}+ months`} />
        <Segmented label="Sort" value={by} onChange={setBy} options={[{ id: "loyalty", label: "Most loyal" }, { id: "plays", label: "Most played" }]} />
      </div>
      <p className="mb-3 text-sm text-muted">Loyalty is the share of months, from the month you first heard an artist until your latest scrobble, in which you played them at least once. 100% means every single month. &ldquo;Within active span&rdquo; ignores months after your last play.</p>
      <Pager items={sorted} render={(r, i) => (
        <Row key={r.artistId} art={index.artists[r.artistId].art} name={index.artists[r.artistId].name} right={<><p className="font-semibold">{formatPercent(r.loyalty, 0)}</p><p className="text-xs text-muted">{formatNumber(r.total)} plays</p></>}>
          <p className="truncate"><span className="mr-2 text-muted">{i + 1}</span><ArtistLink id={r.artistId} /></p>
          <p className="text-xs text-muted">Played in {r.activeMonths} of {r.monthsSinceFirst} months since {formatDate(r.firstTs)}. Within active span: {formatPercent(r.continuity, 0)}.</p>
        </Row>
      )} />
    </>
  );
}

function Abandoned() {
  const { index } = useReadyArchive();
  const [minTotal, setMinTotal] = useState(30);
  const [silent, setSilent] = useState(365);
  const result = useDerived(() => X.getAbandonedArtists(index, minTotal, silent), [index, minTotal, silent]);
  if (!result) return <Busy />;
  return (
    <>
      <div className="mb-4 flex flex-wrap gap-4">
        <Select label="Played at least" value={minTotal} options={[10, 30, 100, 300]} onChange={setMinTotal} format={(n) => `${n} times`} />
        <Select label="Silent for" value={silent} options={[180, 365, 730, 1095]} onChange={setSilent} format={(n) => `${n} days`} />
      </div>
      <p className="mb-3 text-sm text-muted">Silence is measured against your newest scrobble, so a long break from scrobbling doesn&apos;t flag everyone.</p>
      {result.byYear.length > 0 && <Card title="Year you stopped" description="Number of these artists whose last play was in each year." className="mb-6"><SimpleBarChart data={result.byYear.map((y) => ({ label: String(y.year), value: y.count }))} unit="artists" height={180} interval={0} /></Card>}
      <Pager items={result.rows} render={(r) => (
        <Row key={r.artistId} art={index.artists[r.artistId].art} name={index.artists[r.artistId].name} right={<><p className="font-semibold">{formatNumber(r.total)}</p><p className="text-xs text-muted">plays</p></>}>
          <p className="truncate"><ArtistLink id={r.artistId} /></p>
          <p className="text-xs text-muted">{formatDate(r.firstTs)} to {formatDate(r.lastTs)}. Silent for {formatNumber(r.silentDays)} days.</p>
        </Row>
      )} />
    </>
  );
}

function Comebacks() {
  const { index } = useReadyArchive();
  const [gap, setGap] = useState(365);
  const rows = useDerived(() => X.getComebacks(index, gap), [index, gap]);
  if (!rows) return <Busy />;
  return (
    <>
      <div className="mb-4"><Select label="Absent for at least" value={gap} options={[90, 180, 365, 730]} onChange={setGap} format={(n) => `${n} days`} /></div>
      <Pager items={rows} render={(c) => (
        <Row key={c.trackId} art={index.tracks[c.trackId].art} name={index.tracks[c.trackId].name} right={<><p className="font-semibold">{formatNumber(c.gapDays)} days</p><p className="text-xs text-muted">away</p></>}>
          <p className="truncate"><TrackLink id={c.trackId} /> <span className="text-muted">{index.artists[index.tracks[c.trackId].artistId].name}</span></p>
          <p className="text-xs text-muted">Last played {formatDate(c.leftTs)}, back on {formatDate(c.returnTs)}. {c.playsBefore} {c.playsBefore === 1 ? "play" : "plays"} before, {c.playsAfter} since.</p>
        </Row>
      )} />
    </>
  );
}

function Discovery() {
  const { index } = useReadyArchive();
  const data = useDerived(() => X.getDiscovery(index), [index]);
  if (!data) return <Busy />;
  return (
    <>
      <Card title="New artists per month" description="Artists whose very first scrobble in the archive happened that month. The first month of an archive naturally holds everything you already knew." className="mb-6">
        <SimpleBarChart data={data.monthly.map((m) => ({ label: formatMonthNumber(m.monthNumber), value: m.count }))} unit="new artists" />
      </Card>
      <div className="panel overflow-x-auto"><table className="w-full min-w-[30rem] text-sm">
        <thead><tr className="border-b border-line text-left text-muted"><th className="px-4 py-3 font-medium">Year</th><th className="px-4 py-3 font-medium">New artists</th><th className="px-4 py-3 font-medium">Fresh listening</th><th className="px-4 py-3 font-medium">Biggest discovery</th></tr></thead>
        <tbody>{data.yearly.map((y) => (
          <tr key={y.year} className="border-b border-line last:border-0"><td className="px-4 py-2.5 font-semibold">{y.year}</td><td className="px-4 py-2.5">{formatNumber(y.newArtists)}</td><td className="px-4 py-2.5">{formatPercent(y.freshShare, 0)}</td><td className="px-4 py-2.5">{y.topDiscoveryId !== null && <ArtistLink id={y.topDiscoveryId} />}</td></tr>
        ))}</tbody></table></div>
      <p className="mt-2 text-xs text-muted">Fresh listening is the share of that year&apos;s scrobbles that came from artists you first heard that same year.</p>
    </>
  );
}

function Today() {
  const { index } = useReadyArchive();
  const base = useBase();
  const now = new Date();
  const [month, setMonth] = useState(now.getMonth());
  const [day, setDay] = useState(now.getDate());
  const rows = useMemo(() => X.getOnThisDay(index, month, day), [index, month, day]);
  const MONTHS = Array.from({ length: 12 }, (_, m) => new Date(2001, m, 1).toLocaleDateString("en-GB", { month: "long" }));
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <select aria-label="Month" className="input !w-auto" value={month} onChange={(e) => setMonth(Number(e.target.value))}>{MONTHS.map((m, i) => <option key={m} value={i}>{m}</option>)}</select>
        <input aria-label="Day" type="number" min={1} max={31} className="input !w-24" value={day} onChange={(e) => setDay(Math.min(31, Math.max(1, Number(e.target.value) || 1)))} />
        <button type="button" className="btn" onClick={() => { setMonth(now.getMonth()); setDay(now.getDate()); }}>Today</button>
      </div>
      <ol className="panel divide-y divide-line">
        {rows.map((r) => (
          <li key={r.year} className="grid grid-cols-[4rem_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 text-sm">
            <span className="font-display text-lg font-bold">{r.year}</span>
            {r.count === 0 ? <span className="text-muted">No scrobbles</span> : (
              <span className="min-w-0 truncate"><TrackLink id={r.topTrackId!} /> <span className="text-muted">{index.artists[index.tracks[r.topTrackId!].artistId].name}. Most played artist: </span><ArtistLink id={r.topArtistId!} /></span>
            )}
            <span className="text-right">{r.count > 0 && <><strong>{r.count}</strong> <span className="text-muted">scrobbles</span></>}</span>
          </li>
        ))}
      </ol>
      <p className="mt-2 text-xs text-muted">Dates use your browser&apos;s time zone. <Link className="underline" href={`${base}/history`}>Browse the full history</Link> to see every scrobble of a day.</p>
    </>
  );
}

function Repeats() {
  const { index } = useReadyArchive();
  const r = useDerived(() => X.getRepeatStats(index), [index]);
  if (!r) return <Busy />;
  return (
    <>
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatBlock label="Back-to-back repeats" value={formatPercent(r.repeatShare)} detail="of scrobbles repeat the song just before" />
        <StatBlock label="Repeat scrobbles" value={formatNumber(r.repeatScrobbles)} />
        <StatBlock label="Longest repeat run" value={r.longest[0] ? `${r.longest[0].length} plays` : "None"} detail={r.longest[0] ? index.tracks[r.longest[0].trackId].name : undefined} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Longest repeat runs" description="Same song played 3 or more times in a row.">
          {r.longest.length === 0 ? <p className="text-sm text-muted">No song has been played 3 times in a row.</p> : <ol className="space-y-2 text-sm">{r.longest.map((s) => <li key={s.startIndex} className="flex justify-between gap-3"><span className="truncate"><TrackLink id={s.trackId} /> <span className="text-muted">{formatDateTime(index.ts[s.startIndex])}</span></span><strong>{s.length}x</strong></li>)}</ol>}
        </Card>
        <Card title="Songs you repeat most" description="Number of times a song was played immediately after itself.">
          {r.mostRepeated.length === 0 ? <p className="text-sm text-muted">No immediate repeats.</p> : <ol className="space-y-2 text-sm">{r.mostRepeated.map((s) => <li key={s.trackId} className="flex justify-between gap-3"><span className="truncate"><TrackLink id={s.trackId} /> <span className="text-muted">{index.artists[index.tracks[s.trackId].artistId].name}</span></span><strong>{formatNumber(s.repeats)}</strong></li>)}</ol>}
        </Card>
      </div>
    </>
  );
}

function Sessions() {
  const { index } = useReadyArchive();
  const [gap, setGap] = useState(30);
  const s = useDerived(() => X.getSessions(index, gap), [index, gap]);
  if (!s) return <Busy />;
  return (
    <>
      <div className="mb-4"><Select label="A new session starts after a pause longer than" value={gap} options={[5, 15, 30, 60, 120]} onChange={setGap} format={(n) => `${n} minutes`} /></div>
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatBlock label="Sessions" value={formatNumber(s.sessions)} />
        <StatBlock label="Average length" value={`${formatDecimal(s.avgScrobbles)} songs`} detail={`Median ${s.medianScrobbles}`} />
        <StatBlock label="Sessions per listening day" value={formatDecimal(s.perActiveDay)} />
        <StatBlock label="Longest session" value={s.longest[0] ? `${formatNumber(s.longest[0].scrobbles)} songs` : "n/a"} detail={s.longest[0] ? formatDateTime(index.ts[s.longest[0].startIndex]) : undefined} />
      </div>
      <div className="mb-6 grid gap-4 lg:grid-cols-2">
        <Card title="Session sizes"><SimpleBarChart data={s.sizeBuckets.map((b) => ({ label: b.label, value: b.count }))} unit="sessions" height={200} interval={0} /></Card>
        <Card title="When sessions start"><SimpleBarChart data={s.startHours.map((v, h) => ({ label: String(h).padStart(2, "0"), value: v }))} unit="sessions" height={200} interval={2} /></Card>
      </div>
      <Card title="Longest sessions" description="Span is the time from a session's first to last scrobble. It is not listening time, because track lengths aren't part of scrobble data.">
        <ol className="space-y-2 text-sm">{s.longest.map((l) => <li key={l.startIndex} className="flex justify-between gap-3"><span>{formatDateTime(index.ts[l.startIndex])}</span><span><strong>{formatNumber(l.scrobbles)}</strong> songs over {formatDuration(l.spanSeconds)}</span></li>)}</ol>
      </Card>
    </>
  );
}

function OddDays() {
  const { index } = useReadyArchive();
  const r = useDerived(() => X.getAnomalousDays(index), [index]);
  if (!r) return <Busy />;
  return (
    <>
      <p className="mb-3 text-sm text-muted">A day is flagged when its scrobble count is a statistical outlier on the high side (modified z-score above 3.5). Your typical listening day has {formatNumber(r.median)} scrobbles.</p>
      <Pager items={r.days} render={(d) => (
        <li key={d.day} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 text-sm">
          <span><strong>{formatDayNumber(d.day)}</strong><span className="block text-xs text-muted">Most played: <ArtistLink id={d.topArtistId} /> ({d.topArtistCount} plays)</span></span>
          <span className="text-right"><strong>{formatNumber(d.count)}</strong> <span className="text-muted">scrobbles</span><span className="block text-xs text-muted">z = {formatDecimal(d.z)}</span></span>
        </li>
      )} />
    </>
  );
}

function ArtistPicker({ label, value, onPick }: { label: string; value: number | null; onPick: (id: number | null) => void }) {
  const { index } = useReadyArchive();
  const [q, setQ] = useState("");
  const suggestions = useMemo(() => searchArtists(index, q, 6), [index, q]);
  return (
    <div>
      <label className="label mb-1 block">{label}</label>
      {value !== null ? (
        <div className="flex items-center gap-2"><span className="font-medium">{index.artists[value].name}</span><button type="button" className="btn btn-quiet !py-0.5" onClick={() => { onPick(null); setQ(""); }}>Change</button></div>
      ) : (
        <>
          <input className="input" placeholder="Type an artist" value={q} onChange={(e) => setQ(e.target.value)} />
          {suggestions.length > 0 && <ul className="mt-1 divide-y divide-line rounded border border-line bg-surface text-sm">{suggestions.map((s) => <li key={s.id}><button type="button" className="flex w-full justify-between px-3 py-1.5 text-left hover:bg-wash" onClick={() => onPick(s.id)}><span className="truncate">{index.artists[s.id].name}</span><span className="text-muted">{formatNumber(s.count)}</span></button></li>)}</ul>}
        </>
      )}
    </div>
  );
}

function Rivalry() {
  const { index } = useReadyArchive();
  const [a, setA] = useState<number | null>(null);
  const [b, setB] = useState<number | null>(null);
  const r = useMemo(() => (a !== null && b !== null && a !== b ? X.getRivalry(index, a, b) : null), [index, a, b]);
  return (
    <>
      <div className="panel mb-6 grid gap-4 p-4 sm:grid-cols-2"><ArtistPicker label="Artist A" value={a} onPick={setA} /><ArtistPicker label="Artist B" value={b} onPick={setB} /></div>
      {!r || a === null || b === null ? <EmptyState title="Pick two artists">Choose two different artists to compare them month by month.</EmptyState> : (
        <>
          <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatBlock label={index.artists[a].name} value={formatNumber(r.totalA)} detail={`Ahead in ${r.monthsLedA} months`} />
            <StatBlock label={index.artists[b].name} value={formatNumber(r.totalB)} detail={`Ahead in ${r.monthsLedB} months`} />
            <StatBlock label="Months tied" value={formatNumber(r.months.length - r.monthsLedA - r.monthsLedB)} detail="Including months neither was played" />
            <StatBlock label="Overall leader" value={r.totalA === r.totalB ? "Tied" : r.totalA > r.totalB ? index.artists[a].name : index.artists[b].name} />
          </div>
          <Card title="Scrobbles per month" className="mb-6">
            <div className="h-72"><ResponsiveContainer width="100%" height="100%"><LineChart data={r.months.map((m) => ({ label: formatMonthNumber(m.monthNumber), a: m.a, b: m.b }))} margin={{ left: -8, right: 8, top: 8 }}>
              <CartesianGrid vertical={false} stroke="#E2E4E9" /><XAxis dataKey="label" tick={{ fontSize: 12, fill: "#62656E" }} tickLine={false} minTickGap={50} /><YAxis tick={{ fontSize: 12, fill: "#62656E" }} tickLine={false} axisLine={false} width={44} />
              <Tooltip contentStyle={{ border: "1px solid #E2E4E9", borderRadius: 6, boxShadow: "none", fontSize: 12 }} />
              <Line dataKey="a" name={index.artists[a].name} stroke="#3342F0" dot={false} strokeWidth={2} isAnimationActive={false} />
              <Line dataKey="b" name={index.artists[b].name} stroke="#1B1C20" dot={false} strokeWidth={2} isAnimationActive={false} />
            </LineChart></ResponsiveContainer></div>
          </Card>
          <div className="panel overflow-x-auto"><table className="w-full min-w-[26rem] text-sm"><thead><tr className="border-b border-line text-left text-muted"><th className="px-4 py-3 font-medium">Year</th><th className="px-4 py-3 font-medium">{index.artists[a].name}</th><th className="px-4 py-3 font-medium">{index.artists[b].name}</th><th className="px-4 py-3 font-medium">Winner</th></tr></thead>
            <tbody>{r.yearly.map((y) => <tr key={y.year} className="border-b border-line last:border-0"><td className="px-4 py-2.5 font-semibold">{y.year}</td><td className={`px-4 py-2.5 ${y.leader === "a" ? "font-bold" : ""}`}>{formatNumber(y.a)}</td><td className={`px-4 py-2.5 ${y.leader === "b" ? "font-bold" : ""}`}>{formatNumber(y.b)}</td><td className="px-4 py-2.5">{y.leader === "tie" ? "Tie" : index.artists[y.leader === "a" ? a : b].name}</td></tr>)}</tbody></table></div>
        </>
      )}
    </>
  );
}

function Taste() {
  const { index } = useReadyArchive();
  const years = useDerived(() => X.getTasteDrift(index), [index]);
  if (!years) return <Busy />;
  return (
    <>
      <Card title="Similarity to the year before" description="1 means you listened to the same artists in the same proportions as the previous year; 0 means no overlap at all (cosine similarity of yearly artist counts)." className="mb-6">
        {years.length < 2 ? <p className="text-sm text-muted">You need at least two calendar years of history.</p> : (
          <div className="h-56"><ResponsiveContainer width="100%" height="100%"><LineChart data={years.filter((y) => y.similarityToPrevious !== null).map((y) => ({ label: String(y.year), similarity: Math.round(y.similarityToPrevious! * 100) }))} margin={{ left: -8, right: 8, top: 8 }}>
            <CartesianGrid vertical={false} stroke="#E2E4E9" /><XAxis dataKey="label" tick={{ fontSize: 12, fill: "#62656E" }} tickLine={false} /><YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: "#62656E" }} tickLine={false} axisLine={false} width={40} />
            <Tooltip contentStyle={{ border: "1px solid #E2E4E9", borderRadius: 6, boxShadow: "none", fontSize: 12 }} formatter={(v: number) => [`${v}%`, "Similarity"]} />
            <Line dataKey="similarity" stroke="#3342F0" strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />
          </LineChart></ResponsiveContainer></div>
        )}
      </Card>
      <div className="panel overflow-x-auto"><table className="w-full min-w-[34rem] text-sm"><thead><tr className="border-b border-line text-left text-muted"><th className="px-4 py-3 font-medium">Year</th><th className="px-4 py-3 font-medium">Scrobbles</th><th className="px-4 py-3 font-medium">Similarity</th><th className="px-4 py-3 font-medium">Top 5 artists</th></tr></thead>
        <tbody>{years.map((y) => <tr key={y.year} className="border-b border-line align-top last:border-0"><td className="px-4 py-2.5 font-semibold">{y.year}</td><td className="px-4 py-2.5">{formatNumber(y.scrobbles)}</td><td className="px-4 py-2.5">{y.similarityToPrevious === null ? "n/a" : formatPercent(y.similarityToPrevious, 0)}</td><td className="px-4 py-2.5">{y.topArtists.map((t, i) => <span key={t.artistId}>{i > 0 && ", "}<ArtistLink id={t.artistId} /> <span className="text-muted">({t.count})</span></span>)}</td></tr>)}</tbody></table></div>
    </>
  );
}

function Depth() {
  const { index } = useReadyArchive();
  const [minPlays, setMinPlays] = useState(20);
  const [mode, setMode] = useState<"deep" | "single">("deep");
  const rows = useDerived(() => X.getArtistDepth(index, minPlays), [index, minPlays]);
  const shown = useMemo(() => (rows ? (mode === "deep" ? rows : rows.filter((r) => r.topTrackShare >= 0.8 && r.distinctTracks >= 1).sort((a, b) => b.total - a.total)) : []), [rows, mode]);
  if (!rows) return <Busy />;
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-4">
        <Select label="At least" value={minPlays} options={[10, 20, 50, 100]} onChange={setMinPlays} format={(n) => `${n} plays`} />
        <Segmented label="View" value={mode} onChange={setMode} options={[{ id: "deep", label: "Most songs explored" }, { id: "single", label: "Known for one song (80%+)" }]} />
      </div>
      <Pager items={shown} render={(r, i) => (
        <Row key={r.artistId} art={index.artists[r.artistId].art} name={index.artists[r.artistId].name} right={<><p className="font-semibold">{r.distinctTracks} {r.distinctTracks === 1 ? "song" : "songs"}</p><p className="text-xs text-muted">{formatNumber(r.total)} plays</p></>}>
          <p className="truncate"><span className="mr-2 text-muted">{i + 1}</span><ArtistLink id={r.artistId} /></p>
          <p className="truncate text-xs text-muted">Top song: {index.tracks[r.topTrackId].name} ({formatPercent(r.topTrackShare, 0)} of plays)</p>
        </Row>
      )} />
    </>
  );
}

function Capsule() {
  const { index } = useReadyArchive();
  const years = useMemo(() => X.getTimeCapsule(index).slice().reverse(), [index]);
  const line = (i: number) => (
    <span><TrackLink id={index.trackIds[i]} /> <span className="text-muted">{index.artists[index.artistIds[i]].name}</span><span className="block text-xs text-muted">{formatDateTime(index.ts[i])}</span></span>
  );
  return (
    <ol className="panel divide-y divide-line">
      {years.map((y) => (
        <li key={y.year} className="grid gap-2 px-4 py-3 text-sm sm:grid-cols-[5rem_minmax(0,1fr)_minmax(0,1fr)] sm:gap-4">
          <span><span className="font-display text-xl font-bold">{y.year}</span><span className="block text-xs text-muted">{formatNumber(y.scrobbles)} scrobbles</span></span>
          <div><p className="mb-0.5 text-xs text-muted">First scrobble</p>{line(y.firstIndex)}</div>
          <div><p className="mb-0.5 text-xs text-muted">Last scrobble</p>{line(y.lastIndex)}</div>
        </li>
      ))}
    </ol>
  );
}
