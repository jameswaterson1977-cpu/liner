"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useReadyArchive } from "@/context/ArchiveContext";
import { getAllCareers, getNumberOnes } from "@/lib/calc/chartDatabase";
import { formatWeekRange } from "@/lib/calc/weekLabels";
import { formatNumber } from "@/lib/format";
import { Artwork } from "@/components/ui/Artwork";
import { EmptyState, PageHeader, Pagination } from "@/components/ui/Controls";
import { Card } from "@/components/ui/EntityLine";
import { ChartLoading, describeEntity, EntityLink, StatusChip, useBase, useChartDb, weekHref } from "./shared";

const PAGE_SIZE = 40;
const KIND_LABEL = { new: "New #1", returning: "Returning #1", continuing: "Continuing" } as const;

/** The #1 song of every week, newest first, plus the all-time ranking of #1 weeks. */
export function NumberOnes() {
  const { index } = useReadyArchive();
  const base = useBase();
  const db = useChartDb("tracks");
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");

  const ones = useMemo(() => (db ? getNumberOnes(index, db).slice().reverse() : []), [db, index]);
  const ranking = useMemo(() => (db ? getAllCareers(index, db).filter((c) => c.at1 > 0).sort((a, b) => b.at1 - a.at1 || b.longestNo1Run.length - a.longestNo1Run.length || a.id - b.id) : []), [db, index]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle || !db) return ones;
    return ones.filter((n) => n.ids.some((id) => `${describeEntity(index, "tracks", id).title} ${describeEntity(index, "tracks", id).artist}`.toLowerCase().includes(needle)));
  }, [ones, query, db, index]);

  if (!db) return <><PageHeader title="Number ones" /><ChartLoading /></>;
  if (ones.length === 0) return <EmptyState title="No number ones yet" />;
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, pageCount);

  return (
    <>
      <PageHeader title="Number ones" description="The #1 song of every week. If several songs tie for the most scrobbles, they all share #1 and all count." />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div>
          <input type="search" className="input mb-4 max-w-sm" placeholder="Filter by song or artist" aria-label="Filter number ones" value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} />
          <ol className="panel divide-y divide-line">
            {filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE).map((n) => {
              const slot = db.slots[n.week];
              const replaced = n.replaced.filter((id) => !n.ids.includes(id));
              return (
                <li key={n.week} className="px-4 py-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <Link href={weekHref(base, slot.start)} className="text-sm font-medium hover:underline">{formatWeekRange(slot.start, slot.end)}</Link>
                    <span className="text-xs text-muted"><StatusChip db={db} week={n.week} /> {n.count} {n.count === 1 ? "play" : "plays"}{n.tied ? ", tied" : ""}</span>
                  </div>
                  {n.ids.map((id, i) => {
                    const d = describeEntity(index, "tracks", id);
                    return (
                      <div key={id} className="mt-2 flex items-center gap-3">
                        <Artwork art={d.art} name={d.title} size={40} />
                        <div className="min-w-0 flex-1">
                          <EntityLink base={base} index={index} kind="tracks" id={id} className="block truncate font-medium" />
                          <p className="truncate text-sm text-muted">{d.artist}</p>
                        </div>
                        <div className="text-right text-xs text-muted">
                          <p className="font-semibold text-ink">{KIND_LABEL[n.kinds[i]]}</p>
                          <p>{n.streaks[i]} {n.streaks[i] === 1 ? "week" : "weeks"} in a row</p>
                          <p>Last week: {n.prevRanks[i] === null ? "not charted" : `#${n.prevRanks[i]}`}</p>
                        </div>
                      </div>
                    );
                  })}
                  {replaced.length > 0 && (
                    <p className="mt-2 text-xs text-muted">Replaced {replaced.map((id, i) => (<span key={id}>{i > 0 && ", "}<EntityLink base={base} index={index} kind="tracks" id={id} /></span>))}</p>
                  )}
                </li>
              );
            })}
          </ol>
          <Pagination page={current} pageCount={pageCount} onChange={setPage} />
        </div>

        <Card title="Most weeks at #1" description={`${formatNumber(ranking.length)} different songs have reached #1.`} className="h-fit">
          <ol className="space-y-2">
            {ranking.slice(0, 40).map((c, i) => (
              <li key={c.id} className="flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 truncate"><span className="mr-2 text-muted">{i + 1}</span><EntityLink base={base} index={index} kind="tracks" id={c.id} className="font-medium" /> <span className="text-muted">{describeEntity(index, "tracks", c.id).artist}</span></span>
                <span className="shrink-0 font-semibold">{c.at1}</span>
              </li>
            ))}
          </ol>
        </Card>
      </div>
    </>
  );
}
