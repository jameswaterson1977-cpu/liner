"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { useReadyArchive } from "@/context/ArchiveContext";
import { formatWeekCompact, formatWeekRange } from "@/lib/calc/weekLabels";
import { formatNumber } from "@/lib/format";
import { EmptyState, PageHeader, Segmented } from "@/components/ui/Controls";
import { ChartLoading, describeEntity, songHref, useBase, useChartDb, weekHref } from "./shared";

const MAX_LINES = 400;

/**
 * The whole chart history as one picture: weeks run left to right, rank runs top (#1) to bottom.
 * Each song is a line that appears only in weeks it was inside the chosen position cap.
 * Click a line to select it; click an empty part of a week to open that week's complete chart.
 */
export function ChartTimeline() {
  const { index } = useReadyArchive();
  const base = useBase();
  const router = useRouter();
  const db = useChartDb("tracks");
  const [cap, setCap] = useState(10);
  const [artist, setArtist] = useState("");
  const [range, setRange] = useState<[number, number] | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [hoverLine, setHoverLine] = useState<number | null>(null);
  const [hoverWeek, setHoverWeek] = useState<number | null>(null);

  const [from, to] = db ? (range ?? [0, db.weekCount - 1]) : [0, 0];
  // Columns widen to use the available space for short histories, and stay readable (and scroll) for long ones.
  const weeksVisible = db ? to - from + 1 : 1;
  const colW = Math.max(cap <= 10 ? 12 : cap <= 25 ? 10 : 8, Math.min(40, Math.floor(1000 / weeksVisible)));
  const rowH = cap <= 10 ? 30 : cap <= 25 ? 18 : 12;
  const padL = 36;
  const padT = 16;

  const lines = useMemo(() => {
    if (!db) return { items: [] as { id: number; segments: string[]; dots: [number, number][]; weeks: number }[], total: 0 };
    const needle = artist.trim().toLowerCase();
    const perTrack = new Map<number, Map<number, number>>(); // id -> week -> rank
    for (let w = from; w <= to; w++) {
      for (let p = db.weekOffsets[w]; p < db.weekOffsets[w + 1] && db.ranks[p] <= cap; p++) {
        const id = db.ids[p];
        if (needle && !index.artists[index.tracks[id].artistId].lower.includes(needle)) continue;
        let m = perTrack.get(id);
        if (!m) perTrack.set(id, (m = new Map()));
        m.set(w, db.ranks[p]);
      }
    }
    const ranked = [...perTrack.entries()].sort((a, b) => b[1].size - a[1].size || a[0] - b[0]);
    const items = ranked.slice(0, MAX_LINES).map(([id, weeks]) => {
      const segments: string[] = [];
      const dots: [number, number][] = [];
      let path = "";
      let last = -2;
      [...weeks.entries()].sort((a, b) => a[0] - b[0]).forEach(([w, rank]) => {
        const x = padL + (w - from) * colW + colW / 2;
        const y = padT + (rank - 1) * rowH + rowH / 2;
        if (w === last + 1) path += ` L${x},${y}`;
        else {
          if (path) segments.push(path);
          path = `M${x},${y}`;
        }
        dots.push([x, y]);
        last = w;
      });
      if (path) segments.push(path);
      return { id, segments, dots, weeks: weeks.size };
    });
    return { items, total: ranked.length };
  }, [db, from, to, cap, artist, index, colW, rowH]);

  if (!db) return <><PageHeader title="Chart timeline" /><ChartLoading /></>;
  if (db.weekCount === 0) return <EmptyState title="No weeks yet" />;

  const width = padL + (to - from + 1) * colW + 8;
  const height = padT + cap * rowH + 28;
  const toInput = (w: number) => {
    const d = new Date(db.slots[w].start * 1000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const toWeek = (value: string, fallback: number) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!m) return fallback;
    const ts = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() / 1000;
    const found = db.slots.findIndex((s) => ts < s.end);
    return found === -1 ? db.weekCount - 1 : found;
  };
  const weekAt = (clientX: number, rect: DOMRect) => Math.max(from, Math.min(to, from + Math.floor((clientX - rect.left - padL) / colW)));
  const focus = hoverLine ?? null;
  const yearMarks: { x: number; year: number }[] = [];
  for (let w = from; w <= to; w++) if (w === from || db.weekYear[w] !== db.weekYear[w - 1]) yearMarks.push({ x: padL + (w - from) * colW, year: db.weekYear[w] });

  return (
    <>
      <PageHeader title="Chart timeline" description="Your whole chart history in one view. Each line is a song's position over time; it appears only in weeks it was inside the cap you choose." />
      <div className="panel mb-4 flex flex-wrap items-end gap-4 p-4">
        <div>
          <p className="label mb-1">Show</p>
          <Segmented label="Position cap" value={String(cap)} onChange={(v) => setCap(Number(v))} options={[{ id: "10", label: "Top 10" }, { id: "25", label: "Top 25" }, { id: "50", label: "Top 50" }]} />
        </div>
        <label className="block"><span className="label mb-1 block">Artist</span><input className="input !w-48" placeholder="Filter by artist" value={artist} onChange={(e) => setArtist(e.target.value)} /></label>
        <label className="block"><span className="label mb-1 block">From</span><input type="date" className="input !w-auto" value={toInput(from)} onChange={(e) => setRange([Math.min(toWeek(e.target.value, from), to), to])} /></label>
        <label className="block"><span className="label mb-1 block">To</span><input type="date" className="input !w-auto" value={toInput(to)} onChange={(e) => setRange([from, Math.max(toWeek(e.target.value, to), from)])} /></label>
        <button type="button" className="btn" onClick={() => { setRange(null); setArtist(""); setSelected([]); }}>Reset</button>
      </div>
      <p className="mb-2 text-sm text-muted" aria-live="polite">
        {formatNumber(lines.total)} songs reached the top {cap} in this range{lines.total > MAX_LINES ? `; the ${MAX_LINES} with the most weeks are drawn` : ""}.
        {hoverWeek !== null && <> Hovering: <strong>{formatWeekRange(db.slots[hoverWeek].start, db.slots[hoverWeek].end)}</strong> (click to open).</>}
        {focus !== null && <> Line: <strong>{describeEntity(index, "tracks", focus).title}</strong>, {describeEntity(index, "tracks", focus).artist}.</>}
      </p>

      <div className="panel overflow-x-auto">
        <svg
          width={width}
          height={height}
          role="img"
          aria-label="Rank over time for songs in the chart"
          onMouseMove={(e) => setHoverWeek(weekAt(e.clientX, e.currentTarget.getBoundingClientRect()))}
          onMouseLeave={() => { setHoverWeek(null); setHoverLine(null); }}
          onClick={(e) => router.push(weekHref(base, db.slots[weekAt(e.clientX, e.currentTarget.getBoundingClientRect())].start))}
          style={{ cursor: "pointer" }}
        >
          {Array.from({ length: cap }, (_, r) => (r + 1 === 1 || (r + 1) % (cap <= 10 ? 1 : 5) === 0) && (
            <g key={r}>
              <line x1={padL} x2={width} y1={padT + r * rowH + rowH / 2} y2={padT + r * rowH + rowH / 2} stroke="#EDEEF2" />
              <text x={padL - 6} y={padT + r * rowH + rowH / 2 + 4} textAnchor="end" fontSize="11" fill="#62656E">{r + 1}</text>
            </g>
          ))}
          {yearMarks.map((m) => (
            <g key={m.year}>
              <line x1={m.x} x2={m.x} y1={padT} y2={height - 24} stroke="#E2E4E9" strokeDasharray="2 3" />
              <text x={m.x + 3} y={height - 8} fontSize="11" fill="#62656E">{m.year}</text>
            </g>
          ))}
          {hoverWeek !== null && <rect x={padL + (hoverWeek - from) * colW} y={padT} width={colW} height={cap * rowH} fill="#F3EC5A" opacity={0.35} pointerEvents="none" />}
          {lines.items.map((l) => {
            const isSel = selected.includes(l.id);
            const dim = selected.length > 0 && !isSel;
            const stroke = isSel ? "#3342F0" : l.id === focus ? "#1B1C20" : dim ? "#E2E4E9" : "#9AA3F5";
            return (
              <g key={l.id} onMouseEnter={() => setHoverLine(l.id)} onMouseLeave={() => setHoverLine(null)} onClick={(e) => { e.stopPropagation(); setSelected((s) => (s.includes(l.id) ? s.filter((x) => x !== l.id) : [...s, l.id].slice(-8))); }}>
                {l.segments.map((d, i) => (
                  <g key={i}>
                    <path d={d} fill="none" stroke="transparent" strokeWidth={10} />
                    <path d={d} fill="none" stroke={stroke} strokeWidth={isSel || l.id === focus ? 2.5 : 1.4} strokeLinejoin="round" />
                  </g>
                ))}
                {l.dots.length <= 1 || l.segments.length === 0 ? l.dots.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={3} fill={stroke} />) : null}
                {isSel && <text x={l.dots[0][0]} y={l.dots[0][1] - 7} fontSize="11" fontWeight="600" fill="#3342F0">{describeEntity(index, "tracks", l.id).title}</text>}
              </g>
            );
          })}
        </svg>
      </div>

      <section className="mt-6" aria-labelledby="sel-heading">
        <h2 id="sel-heading" className="section-title">Selected songs</h2>
        {selected.length === 0 ? <p className="mt-2 text-sm text-muted">Click a line to select it. Select up to 8 songs to highlight them and open their histories.</p> : (
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {selected.map((id) => (
              <li key={id} className="panel flex items-center justify-between gap-3 p-3 text-sm">
                <span className="min-w-0 truncate"><strong>{describeEntity(index, "tracks", id).title}</strong> <span className="text-muted">{describeEntity(index, "tracks", id).artist}</span></span>
                <span className="flex shrink-0 gap-2"><Link className="btn !py-1" href={songHref(base, index, id)}>Chart history</Link><button type="button" className="btn btn-quiet !py-1" onClick={() => setSelected((s) => s.filter((x) => x !== id))}>Remove</button></span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs text-muted">Weeks run from {formatWeekCompact(db.slots[from].start)} to {formatWeekCompact(db.slots[to].start)}. A line breaks wherever a song left the cap or wasn&apos;t played.</p>
      </section>
    </>
  );
}
