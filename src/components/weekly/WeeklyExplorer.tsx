"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import { useReadyArchive } from "@/context/ArchiveContext";
import { positionInWeek, getWeekMovement, STATUS_LABEL, weekEntries, type ChartLine } from "@/lib/calc/chartDatabase";
import { searchTracks } from "@/lib/calc/lookup";
import type { EntityKind } from "@/lib/calc/rankings";
import { weekIndexForTs } from "@/lib/calc/weekly";
import { formatWeekRange, formatWeekdayDate } from "@/lib/calc/weekLabels";
import { formatNumber } from "@/lib/format";
import { Artwork } from "@/components/ui/Artwork";
import { EmptyState, PageHeader, Pagination, Segmented, StatBlock } from "@/components/ui/Controls";
import { ChartLoading, describeEntity, EntityLink, MovementBadge, StatusChip, TIMEZONE, useBase, useChartDb } from "./shared";

const KIND_OPTIONS: { id: EntityKind; label: string }[] = [
  { id: "tracks", label: "Tracks" },
  { id: "artists", label: "Artists" },
  { id: "albums", label: "Albums" },
];
const PAGE_SIZE = 50;
const collator = new Intl.Collator("en", { sensitivity: "base" });

export function WeeklyExplorer() {
  const { index, meta } = useReadyArchive();
  const base = useBase();
  const params = useSearchParams();
  const initialKind = (["tracks", "artists", "albums"] as const).find((k) => k === params.get("kind")) ?? "tracks";
  const [kind, setKind] = useState<EntityKind>(initialKind);
  const db = useChartDb(kind);
  const [weekOverride, setWeekOverride] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"chart" | "reverse" | "alpha">("chart");
  const [page, setPage] = useState(1);
  const [weekSearch, setWeekSearch] = useState("");
  const [songSearch, setSongSearch] = useState("");

  const startParam = Number(params.get("week"));
  const week = useMemo(() => {
    if (!db) return 0;
    if (weekOverride !== null) return Math.min(weekOverride, db.weekCount - 1);
    return startParam > 0 ? weekIndexForTs(db.slots, startParam) : db.weekCount - 1;
  }, [db, weekOverride, startParam]);

  const entries = useMemo(() => (db ? weekEntries(db, week) : []), [db, week]);
  const previous = useMemo(() => new Map((db && week > 0 ? weekEntries(db, week - 1) : []).map((e) => [e.id, e])), [db, week]);
  const movement = useMemo(() => (db ? getWeekMovement(db, week) : null), [db, week]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    let list = entries;
    if (needle) {
      list = list.filter((e) => {
        const d = describeEntity(index, kind, e.id);
        return d.title.toLowerCase().includes(needle) || d.artist.toLowerCase().includes(needle);
      });
    }
    if (sort === "reverse") list = [...list].reverse();
    if (sort === "alpha") list = [...list].sort((a, b) => collator.compare(describeEntity(index, kind, a.id).title, describeEntity(index, kind, b.id).title));
    return list;
  }, [entries, query, sort, index, kind]);

  if (!db) return <><PageHeader title="Weekly charts" /><ChartLoading /></>;
  if (db.weekCount === 0) return <EmptyState title="No weeks to show">This archive has no scrobbles.</EmptyState>;

  const slot = db.slots[week];
  const prevSlot = week > 0 ? db.slots[week - 1] : null;
  const total = slot.hi - slot.lo;
  const prevTotal = prevSlot ? prevSlot.hi - prevSlot.lo : null;
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const rows = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  // Timeline strip: two years around the selected week.
  const windowStart = Math.max(0, Math.min(week - 52, db.weekCount - 104));
  const windowSlots = db.slots.slice(windowStart, windowStart + 104);
  const windowMax = Math.max(1, ...windowSlots.map((s) => s.hi - s.lo));
  const go = (w: number) => {
    setWeekOverride(Math.max(0, Math.min(db.weekCount - 1, w)));
    setPage(1);
  };
  const jumpDate = (value: string) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (m) go(weekIndexForTs(db.slots, new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() / 1000));
  };
  const weekMatches = weekSearch.trim() ? db.slots.filter((s) => `${formatWeekRange(s.start, s.end)} ${s.week + 1}`.toLowerCase().includes(weekSearch.trim().toLowerCase())).slice(0, 8) : [];
  const songMatches = kind === "tracks" ? searchTracks(index, songSearch, 6) : [];

  const rowMeta = (e: ChartLine) => {
    const prev = previous.get(e.id);
    let weeksOnChart = 0;
    let peak = e.rank;
    for (let k = db.entityOffsets[e.id]; k < db.entityOffsets[e.id + 1] && db.appWeek[k] <= week; k++) {
      weeksOnChart++;
      peak = Math.min(peak, db.ranks[db.appPos[k]]);
    }
    const first = db.appWeek[db.entityOffsets[e.id]];
    const move = !prev ? (first < week ? "re" : "new") : e.rank < prev.rank ? "up" : e.rank > prev.rank ? "down" : "same";
    return { prev, weeksOnChart, peak, move: move as "new" | "re" | "up" | "down" | "same", delta: prev ? prev.rank - e.rank : 0 };
  };

  return (
    <>
      <PageHeader
        title="Weekly charts"
        description="A complete chart for every week of your history, ranked by scrobbles. Ties share a rank. Every chart includes every item played that week, not only the top few."
      />

      <div className="panel mb-6 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button type="button" className="btn" disabled={week <= 0} onClick={() => go(week - 1)} aria-label="Previous week">←</button>
            <div className="min-w-[13rem] text-center">
              <p className="font-display text-lg font-bold">{formatWeekRange(slot.start, slot.end)}</p>
              <p className="text-xs text-muted">Week {formatNumber(week + 1)} of {formatNumber(db.weekCount)} <StatusChip db={db} week={week} /></p>
            </div>
            <button type="button" className="btn" disabled={week >= db.weekCount - 1} onClick={() => go(week + 1)} aria-label="Next week">→</button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-sm text-muted">Jump to date
              <input type="date" className="input !w-auto !py-1.5" onChange={(e) => jumpDate(e.target.value)} />
            </label>
            <button type="button" className="btn" disabled={week === 0} onClick={() => go(0)}>First week</button>
            <button type="button" className="btn" disabled={week === db.weekCount - 1} onClick={() => go(db.weekCount - 1)}>Latest week</button>
          </div>
        </div>
        <p className="mt-2 text-xs text-muted">
          Boundaries: {formatWeekdayDate(slot.start)} 00:00 until {formatWeekdayDate(slot.end - 1)} 23:59, {TIMEZONE}. Each scrobble belongs to exactly one week.
        </p>

        <div className="mt-4 flex h-16 items-end gap-[2px]" role="group" aria-label="Scrobbles per week, click a bar to open that week">
          {windowSlots.map((s) => {
            const count = s.hi - s.lo;
            const selected = s.week === week;
            return (
              <button key={s.week} type="button" onClick={() => go(s.week)} title={`${formatWeekRange(s.start, s.end)}: ${formatNumber(count)} scrobbles`} aria-label={`${formatWeekRange(s.start, s.end)}, ${count} scrobbles`} aria-current={selected ? "true" : undefined} className="group flex h-full min-w-0 flex-1 items-end">
                <span className={`block w-full rounded-t-[2px] ${selected ? "bg-ink" : db.status[s.week] === "empty" ? "bg-line" : "bg-cobalt/40 group-hover:bg-cobalt"}`} style={{ height: `${Math.max(count === 0 ? 4 : 6, (count / windowMax) * 100)}%` }} />
              </button>
            );
          })}
        </div>

        <div className="mt-4 grid gap-3 border-t border-line pt-4 sm:grid-cols-2">
          <div>
            <label className="label mb-1 block" htmlFor="week-search">Find a week</label>
            <input id="week-search" className="input" placeholder="e.g. “mar 2019” or “12 jan”" value={weekSearch} onChange={(e) => setWeekSearch(e.target.value)} />
            {weekMatches.length > 0 && (
              <ul className="mt-1 divide-y divide-line rounded border border-line bg-surface text-sm">
                {weekMatches.map((s) => (
                  <li key={s.week}><button type="button" className="w-full px-3 py-1.5 text-left hover:bg-wash" onClick={() => { go(s.week); setWeekSearch(""); }}>{formatWeekRange(s.start, s.end)}</button></li>
                ))}
              </ul>
            )}
          </div>
          {kind === "tracks" && (
            <div>
              <label className="label mb-1 block" htmlFor="song-search">Find a song&apos;s position this week</label>
              <input id="song-search" className="input" placeholder="Song or artist" value={songSearch} onChange={(e) => setSongSearch(e.target.value)} />
              {songMatches.length > 0 && (
                <ul className="mt-1 divide-y divide-line rounded border border-line bg-surface text-sm">
                  {songMatches.map((id) => {
                    const pos = positionInWeek(db, id, week);
                    return (
                      <li key={id} className="flex items-center justify-between gap-3 px-3 py-1.5">
                        <EntityLink base={base} index={index} kind="tracks" id={id} className="min-w-0 truncate">{describeEntity(index, "tracks", id).title} <span className="text-muted">{describeEntity(index, "tracks", id).artist}</span></EntityLink>
                        <span className="shrink-0 font-semibold">{pos ? `#${pos.rank} (${pos.count})` : "not played"}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>

      {db.status[week] !== "ok" && (
        <p className="mb-4 rounded border border-lemon bg-lemon-soft px-4 py-3 text-sm" role="note">
          {STATUS_LABEL[db.status[week]]}.{" "}
          {db.status[week] === "partial-start" && meta.firstScrobbleTs ? `Your first archived scrobble is ${formatWeekdayDate(meta.firstScrobbleTs)}.` : ""}
          {meta.completeness === "partial" && week === 0 ? " This archive is incomplete, so older scrobbles may exist on Last.fm." : ""}
        </p>
      )}

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatBlock label="Scrobbles" value={formatNumber(total)} detail={prevTotal === null ? "First week in the archive" : `${total - prevTotal >= 0 ? "+" : "−"}${formatNumber(Math.abs(total - prevTotal))} vs previous week`} />
        <StatBlock label={`Different ${kind}`} value={formatNumber(entries.length)} />
        <StatBlock label="New entries" value={movement ? formatNumber(movement.newEntries.length) : "…"} detail={movement ? `${formatNumber(movement.reEntries.length)} re-entries` : undefined} />
        <StatBlock label="Left the chart" value={movement ? formatNumber(movement.exits.length) : "…"} detail="Charted last week, absent this week" />
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Segmented label="Chart type" value={kind} onChange={(v) => { setKind(v); setPage(1); setQuery(""); }} options={KIND_OPTIONS} />
        <div className="flex flex-wrap items-center gap-3">
          <input type="search" className="input !w-56" placeholder="Search this chart" aria-label="Search this chart" value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} />
          <Segmented label="Order" value={sort} onChange={(v) => { setSort(v); setPage(1); }} options={[{ id: "chart", label: "Chart order" }, { id: "reverse", label: "Bottom first" }, { id: "alpha", label: "A to Z" }]} />
        </div>
      </div>
      <p className="mb-3 text-sm text-muted">NEW: never charted before. RE: charted earlier but not last week. Click any {kind === "tracks" ? "song to open its full chart history" : "item to see its scrobbles"}.</p>

      {entries.length === 0 ? (
        <EmptyState title="No listening this week">Nothing was scrobbled between these dates. Use the arrows or the timeline to pick another week.</EmptyState>
      ) : rows.length === 0 ? (
        <EmptyState title="Nothing matches that search" />
      ) : (
        <ol className="panel divide-y divide-line">
          {rows.map((e) => {
            const d = describeEntity(index, kind, e.id);
            const m = rowMeta(e);
            return (
              <li key={e.id} className="grid grid-cols-[2.25rem_2.75rem_2.75rem_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2.5 sm:grid-cols-[2.5rem_3rem_2.75rem_minmax(0,1fr)_4.5rem_4.5rem_4.5rem_4rem] sm:px-4">
                <span className={`text-right font-display text-lg font-bold ${e.rank === 1 ? "rounded-[3px] bg-lemon px-1 text-center" : ""}`}>{e.rank}</span>
                <span className="text-center"><MovementBadge movement={m.move} delta={m.delta} /></span>
                <Artwork art={d.art} name={d.title} size={44} />
                <div className="min-w-0">
                  <EntityLink base={base} index={index} kind={kind} id={e.id} className="block truncate font-medium" />
                  {d.subtitle && <p className="truncate text-sm text-muted">{d.subtitle}</p>}
                  <p className="text-xs text-muted sm:hidden">Last week {m.prev?.rank ?? "none"}, peak {m.peak}, {m.weeksOnChart} {m.weeksOnChart === 1 ? "week" : "weeks"}</p>
                </div>
                <Cell label="Last week" value={m.prev?.rank ?? "–"} />
                <Cell label="Peak" value={m.peak} />
                <Cell label="Weeks" value={m.weeksOnChart} />
                <div className="text-right"><p className="font-semibold">{formatNumber(e.count)}</p><p className="text-xs text-muted">plays</p></div>
              </li>
            );
          })}
        </ol>
      )}
      <Pagination page={currentPage} pageCount={pageCount} onChange={setPage} />

      {movement && movement.hasPrevious && entries.length > 0 && (
        <section className="mt-10" aria-labelledby="movement-heading">
          <h2 id="movement-heading" className="section-title">Movement this week</h2>
          <p className="mb-4 mt-1 text-sm text-muted">How this chart differs from {prevSlot ? formatWeekRange(prevSlot.start, prevSlot.end) : "last week"}. {formatNumber(movement.unchanged.length)} {movement.unchanged.length === 1 ? "entry holds" : "entries hold"} exactly the same position.</p>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <MoveList title="Biggest risers" total={movement.risers.length} items={movement.risers.slice(0, 8).map((r) => ({ id: r.id, right: `▲${r.delta}`, sub: `#${r.lastRank} to #${r.rank}` }))} kind={kind} />
            <MoveList title="Biggest falls" total={movement.falls.length} items={movement.falls.slice(0, 8).map((r) => ({ id: r.id, right: `▼${-r.delta}`, sub: `#${r.lastRank} to #${r.rank}` }))} kind={kind} />
            <MoveList title="New entries" total={movement.newEntries.length} items={movement.newEntries.slice(0, 8).map((n) => ({ id: n.id, right: `#${n.rank}`, sub: `${n.count} plays` }))} kind={kind} />
            <MoveList title="Re-entries" total={movement.reEntries.length} items={movement.reEntries.slice(0, 8).map((n) => ({ id: n.id, right: `#${n.rank}`, sub: `${n.count} plays` }))} kind={kind} />
            <MoveList title="Left the chart" total={movement.exits.length} items={movement.exits.slice(0, 8).map((x) => ({ id: x.id, right: `was #${x.lastRank}`, sub: `${x.lastCount} plays last week` }))} kind={kind} />
            <MoveList title="Same position" total={movement.unchanged.length} items={movement.unchanged.slice(0, 8).map((u) => ({ id: u.id, right: `#${u.rank}`, sub: "unchanged" }))} kind={kind} />
            <MoveList title="Biggest scrobble increases" total={movement.countGains.length} items={movement.countGains.slice(0, 8).map((c) => ({ id: c.id, right: `+${c.change}`, sub: `${c.prevCount} to ${c.count} plays` }))} kind={kind} />
            <MoveList title="Biggest scrobble decreases" total={movement.countDrops.length} items={movement.countDrops.slice(0, 8).map((c) => ({ id: c.id, right: `${c.change}`, sub: `${c.prevCount} to ${c.count} plays` }))} kind={kind} />
          </div>
        </section>
      )}
    </>
  );
}

function Cell({ label, value }: { label: string; value: string | number }): ReactNode {
  return (
    <div className="hidden text-center sm:block">
      <p className="font-semibold">{value}</p>
      <p className="text-xs text-muted">{label}</p>
    </div>
  );
}

function MoveList({ title, total, items, kind }: { title: string; total: number; items: { id: number; right: string; sub: string }[]; kind: EntityKind }) {
  const { index } = useReadyArchive();
  const base = useBase();
  return (
    <section className="panel p-4">
      <h3 className="font-display text-base font-bold">{title} <span className="font-sans text-sm font-normal text-muted">({formatNumber(total)})</span></h3>
      {items.length === 0 ? (
        <p className="mt-3 text-sm text-muted">None this week.</p>
      ) : (
        <ol className="mt-3 space-y-2">
          {items.map((item) => (
            <li key={item.id} className="flex items-baseline justify-between gap-3 text-sm">
              <div className="min-w-0">
                <EntityLink base={base} index={index} kind={kind} id={item.id} className="block truncate font-medium" />
                <span className="block truncate text-xs text-muted">{describeEntity(index, kind, item.id).subtitle ?? ""} {item.sub}</span>
              </div>
              <span className="shrink-0 font-semibold">{item.right}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export { Link };
