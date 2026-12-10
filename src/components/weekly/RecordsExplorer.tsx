"use client";

import { useMemo, useState } from "react";
import { useReadyArchive } from "@/context/ArchiveContext";
import { getAllCareers } from "@/lib/calc/chartDatabase";
import { buildRecordList, RECORD_DEFS } from "@/lib/calc/chartRecords";
import { formatWeekCompact } from "@/lib/calc/weekLabels";
import { formatNumber } from "@/lib/format";
import { Artwork } from "@/components/ui/Artwork";
import { EmptyState, PageHeader, Pagination } from "@/components/ui/Controls";
import { ChartLoading, describeEntity, EntityLink, useBase, useChartDb } from "./shared";

const PAGE_SIZE = 25;

/** Full ranked lists for chart records. `mode` picks which set of rankings to offer. */
export function RecordsExplorer({ mode }: { mode: "record" | "longevity" }) {
  const { index } = useReadyArchive();
  const base = useBase();
  const db = useChartDb("tracks");
  const defs = RECORD_DEFS.filter((d) => d.group === mode || d.group === "both");
  const [selected, setSelected] = useState(defs[0].id);
  const [moveCap, setMoveCap] = useState(100);
  const [page, setPage] = useState(1);
  const def = defs.find((d) => d.id === selected) ?? defs[0];

  const careers = useMemo(() => (db ? getAllCareers(index, db, moveCap) : []), [db, index, moveCap]);
  const list = useMemo(() => buildRecordList(careers, def), [careers, def]);

  const title = mode === "record" ? "Chart records" : "Chart longevity";
  if (!db) return <><PageHeader title={title} /><ChartLoading /></>;
  const pageCount = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  const current = Math.min(page, pageCount);
  const label = (week: number) => formatWeekCompact(db.slots[week].start);
  const usesCap = def.id === "rise" || def.id === "fall";

  return (
    <>
      <PageHeader
        title={title}
        description={mode === "record" ? "All-time records from your weekly charts. Every category is a complete ranking, not just a winner." : "Which songs lasted: total weeks, unbroken runs and comebacks."}
      />
      <div className="grid gap-6 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <nav aria-label="Ranking categories" className="panel h-fit divide-y divide-line">
          {defs.map((d) => (
            <button key={d.id} type="button" aria-current={d.id === selected ? "true" : undefined} onClick={() => { setSelected(d.id); setPage(1); }} className={`block w-full px-4 py-2.5 text-left text-sm ${d.id === selected ? "bg-ink font-medium text-white" : "hover:bg-wash"}`}>
              {d.title}
            </button>
          ))}
        </nav>
        <section>
          <h2 className="section-title">{def.title}</h2>
          <p className="mb-3 mt-1 text-sm text-muted">{def.description} Ties are ordered by peak position, then total scrobbles.</p>
          {usesCap && (
            <label className="mb-3 flex items-center gap-2 text-sm text-muted">
              Count moves {def.id === "rise" ? "ending" : "starting"} in
              <select className="input !w-auto !py-1" value={moveCap} onChange={(e) => { setMoveCap(Number(e.target.value)); setPage(1); }}>
                {[10, 25, 50, 100, 1_000_000].map((n) => <option key={n} value={n}>{n === 1_000_000 ? "any position" : `the top ${n}`}</option>)}
              </select>
            </label>
          )}
          {list.length === 0 ? (
            <EmptyState title="Nothing to rank yet">No song has qualified for this category in your archive.</EmptyState>
          ) : (
            <ol className="panel divide-y divide-line">
              {list.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE).map((row, i) => {
                const d = describeEntity(index, "tracks", row.career.id);
                const detail = def.detail?.(row.career, label);
                return (
                  <li key={row.career.id} className="grid grid-cols-[2.5rem_2.75rem_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2.5 sm:px-4">
                    <span className="text-right font-display text-lg font-bold text-muted">{(current - 1) * PAGE_SIZE + i + 1}</span>
                    <Artwork art={d.art} name={d.title} size={44} />
                    <div className="min-w-0">
                      <EntityLink base={base} index={index} kind="tracks" id={row.career.id} className="block truncate font-medium" />
                      <p className="truncate text-sm text-muted">{d.artist}{detail ? `. ${detail}` : ""}</p>
                    </div>
                    <p className="text-right"><span className="font-semibold">{formatNumber(row.value)}</span> <span className="text-xs text-muted">{def.unit}</span></p>
                  </li>
                );
              })}
            </ol>
          )}
          <Pagination page={current} pageCount={pageCount} onChange={setPage} />
        </section>
      </div>
    </>
  );
}
