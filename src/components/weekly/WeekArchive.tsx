"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useReadyArchive } from "@/context/ArchiveContext";
import { getNumberOnes } from "@/lib/calc/chartDatabase";
import { formatWeekRange } from "@/lib/calc/weekLabels";
import { formatNumber } from "@/lib/format";
import { EmptyState, PageHeader, Pagination, Segmented } from "@/components/ui/Controls";
import { ChartLoading, describeEntity, EntityLink, StatusChip, useBase, useChartDb, weekHref } from "./shared";

const PAGE_SIZE = 50;

/** Every week that exists in the archive, newest first, with its #1 and totals. Click a week to open its complete chart. */
export function WeekArchive() {
  const { index } = useReadyArchive();
  const base = useBase();
  const db = useChartDb("tracks");
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState<"newest" | "oldest" | "busiest">("newest");
  const [hideEmpty, setHideEmpty] = useState(false);
  const [page, setPage] = useState(1);

  const numberOnes = useMemo(() => (db ? new Map(getNumberOnes(index, db).map((n) => [n.week, n])) : new Map()), [db, index]);
  const weeks = useMemo(() => {
    if (!db) return [];
    const needle = query.trim().toLowerCase();
    let list = db.slots.filter((s) => {
      if (hideEmpty && db.status[s.week] === "empty") return false;
      if (!needle) return true;
      const one = numberOnes.get(s.week);
      const text = `${formatWeekRange(s.start, s.end)} ${one ? one.ids.map((id: number) => `${describeEntity(index, "tracks", id).title} ${describeEntity(index, "tracks", id).artist}`).join(" ") : ""}`;
      return text.toLowerCase().includes(needle);
    });
    if (order === "busiest") list = [...list].sort((a, b) => b.hi - b.lo - (a.hi - a.lo) || b.week - a.week);
    else if (order === "newest") list = [...list].reverse();
    return list;
  }, [db, query, order, hideEmpty, numberOnes, index]);

  if (!db) return <><PageHeader title="Chart archive" /><ChartLoading /></>;
  if (db.weekCount === 0) return <EmptyState title="No weeks yet" />;
  const pageCount = Math.max(1, Math.ceil(weeks.length / PAGE_SIZE));
  const current = Math.min(page, pageCount);
  const visible = weeks.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const emptyCount = db.status.filter((s) => s === "empty").length;

  return (
    <>
      <PageHeader title="Chart archive" description={`Every week from ${formatWeekRange(db.slots[0].start, db.slots[0].end)} to ${formatWeekRange(db.slots[db.weekCount - 1].start, db.slots[db.weekCount - 1].end)}. Open a week to see its complete chart.`} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <input type="search" className="input !w-72" placeholder="Search by date or #1 song" aria-label="Search weeks" value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} />
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm text-muted">
            <input type="checkbox" checked={hideEmpty} onChange={(e) => { setHideEmpty(e.target.checked); setPage(1); }} /> Hide weeks without scrobbles ({formatNumber(emptyCount)})
          </label>
          <Segmented label="Order" value={order} onChange={(v) => { setOrder(v); setPage(1); }} options={[{ id: "newest", label: "Newest first" }, { id: "oldest", label: "Oldest first" }, { id: "busiest", label: "Busiest" }]} />
        </div>
      </div>
      <p className="mb-3 text-sm text-muted" aria-live="polite">{formatNumber(weeks.length)} weeks. Weeks flagged &ldquo;Partial week&rdquo;, &ldquo;In progress&rdquo; or &ldquo;No data&rdquo; may be missing scrobbles; hover a flag for details.</p>
      {visible.length === 0 ? (
        <EmptyState title="No weeks match" />
      ) : (
        <ol className="panel divide-y divide-line">
          {visible.map((s) => {
            const one = numberOnes.get(s.week);
            return (
              <li key={s.week} className="grid gap-1 px-4 py-3 sm:grid-cols-[13rem_minmax(0,1fr)_7rem_7rem] sm:items-center sm:gap-4">
                <div>
                  <Link href={weekHref(base, s.start)} className="font-medium hover:underline">{formatWeekRange(s.start, s.end)}</Link>
                  <div className="text-xs text-muted">Week {s.week + 1} <StatusChip db={db} week={s.week} /></div>
                </div>
                <div className="min-w-0 text-sm">
                  {one ? (
                    <>
                      <span className="mr-2 rounded-[3px] bg-lemon px-1.5 py-0.5 text-xs font-bold">#1</span>
                      {one.ids.map((id: number, i: number) => (
                        <span key={id}>{i > 0 && <span className="text-muted"> and </span>}<EntityLink base={base} index={index} kind="tracks" id={id} className="font-medium" /> <span className="text-muted">{describeEntity(index, "tracks", id).artist}</span></span>
                      ))}
                      <span className="text-muted"> ({one.count} plays)</span>
                    </>
                  ) : (
                    <span className="text-muted">No chart</span>
                  )}
                </div>
                <p className="text-sm sm:text-right"><strong>{formatNumber(s.hi - s.lo)}</strong> <span className="text-muted">scrobbles</span></p>
                <p className="text-sm sm:text-right"><strong>{formatNumber(db.weekOffsets[s.week + 1] - db.weekOffsets[s.week])}</strong> <span className="text-muted">songs</span></p>
              </li>
            );
          })}
        </ol>
      )}
      <Pagination page={current} pageCount={pageCount} onChange={setPage} />
    </>
  );
}
