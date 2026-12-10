"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { useReadyArchive } from "@/context/ArchiveContext";
import { positionInWeek, rankSeries, scanCareer } from "@/lib/calc/chartDatabase";
import { findTrackId } from "@/lib/calc/lookup";
import { formatWeekCompact, formatWeekRange } from "@/lib/calc/weekLabels";
import { formatDecimal, formatNumber } from "@/lib/format";
import { Artwork } from "@/components/ui/Artwork";
import { EmptyState, PageHeader, Pagination, Segmented, StatBlock } from "@/components/ui/Controls";
import { Card } from "@/components/ui/EntityLine";
import { RankChart } from "./RankChart";
import { ChartLoading, describeEntity, MovementBadge, StatusChip, useBase, useChartDb, weekHref } from "./shared";

const PAGE_SIZE = 25;

/** The complete chart career of one song. */
export function SongHistory() {
  const { index } = useReadyArchive();
  const base = useBase();
  const router = useRouter();
  const params = useSearchParams();
  const db = useChartDb("tracks");
  const id = useMemo(() => findTrackId(index, { mbid: params.get("mbid"), artist: params.get("artist"), track: params.get("track") }), [index, params]);
  const [capChoice, setCapChoice] = useState<"auto" | "10" | "25" | "50" | "100" | "all">("auto");
  const [fullRange, setFullRange] = useState(false);
  const [page, setPage] = useState(1);

  const career = useMemo(() => (db && id !== null ? scanCareer(db, id) : null), [db, id]);
  const series = useMemo(() => (db && id !== null ? rankSeries(db, id) : []), [db, id]);

  if (id === null) return <EmptyState title="Song not found">This song isn&apos;t in the archive. It may have been renamed, or the link is from a different archive. <Link className="underline" href={`${base}/weekly`}>Back to the weekly chart</Link></EmptyState>;
  if (!db) return <><PageHeader title="Song chart history" /><ChartLoading /></>;
  if (!career) return <EmptyState title="Never charted" />;

  const d = describeEntity(index, "tracks", id);
  const maxRank = Math.max(...series.filter((r): r is number => r !== null));
  const cap = capChoice === "all" ? maxRank : capChoice === "auto" ? (maxRank <= 100 ? maxRank : 100) : Math.min(Number(capChoice), maxRank);
  const hiddenWeeks = series.filter((r) => r !== null && r > cap).length;
  const fromWeek = fullRange ? 0 : Math.max(0, career.firstWeek - 2);
  const toWeek = fullRange ? db.weekCount - 1 : Math.min(db.weekCount - 1, career.lastWeek + 2);
  const counts = series.map((_, w) => positionInWeek(db, id, w)?.count ?? 0);

  const appearances: { week: number; rank: number; count: number; prev: number | null }[] = [];
  for (let k = db.entityOffsets[id]; k < db.entityOffsets[id + 1]; k++) {
    const week = db.appWeek[k];
    appearances.push({ week, rank: db.ranks[db.appPos[k]], count: db.counts[db.appPos[k]], prev: week > 0 ? series[week - 1] : null });
  }
  appearances.reverse();
  const pageCount = Math.max(1, Math.ceil(appearances.length / PAGE_SIZE));
  const current = Math.min(page, pageCount);
  const wk = (w: number) => formatWeekCompact(db.slots[w].start);
  const runText = (r: { length: number; startWeek: number; endWeek: number }) => (r.length ? `${r.length} ${r.length === 1 ? "week" : "weeks"}, ${wk(r.startWeek)} to ${wk(r.endWeek)}` : "None");
  const sameYearsNote = career.yearsCharted === 1 ? "1 calendar year" : `${career.yearsCharted} calendar years`;

  return (
    <>
      <div className="mb-6 flex items-center gap-4">
        <Artwork art={d.art} name={d.title} size={72} imageSize="300x300" />
        <div className="min-w-0">
          <h1 className="text-3xl font-bold sm:text-4xl">{d.title}</h1>
          <p className="text-muted">
            <Link className="hover:underline" href={`${base}/history?${new URLSearchParams({ artist: d.artist })}`}>{d.artist}</Link>
            {" "}
            <Link className="ml-2 text-sm text-cobalt hover:underline" href={`${base}/weekly/compare?${new URLSearchParams({ artist: d.artist, track: d.title, ...(index.tracks[id].mbid ? { mbid: index.tracks[id].mbid! } : {}) })}`}>Compare with other songs</Link>
            {" "}
            <Link className="ml-2 text-sm text-cobalt hover:underline" href={`${base}/history?${new URLSearchParams({ artist: d.artist, track: d.title })}`}>All scrobbles</Link>
          </p>
        </div>
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatBlock label="Peak position" value={`#${career.peak}`} detail={`${career.weeksAtPeak} ${career.weeksAtPeak === 1 ? "week" : "weeks"} at the peak`} />
        <StatBlock label="Weeks charting" value={formatNumber(career.weeks)} detail={sameYearsNote} />
        <StatBlock label="Weeks at #1" value={formatNumber(career.at1)} detail={career.at1 ? `Longest: ${career.longestNo1Run.length} in a row` : undefined} />
        <StatBlock label="Current run" value={`${career.currentRun} ${career.currentRun === 1 ? "week" : "weeks"}`} detail={career.lastWeek === db.weekCount - 1 ? "Still running" : `Ended ${wk(career.lastWeek)}`} />
      </div>

      <Card title="Chart position over time" description={`Each dot is a week the song charted; a break in the line is a week it wasn't played. ${hiddenWeeks > 0 ? `${hiddenWeeks} weeks below position ${cap} are not drawn.` : ""}`} className="mb-6">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <Segmented label="Positions shown" value={capChoice} onChange={setCapChoice} options={[{ id: "auto", label: "Auto" }, { id: "10", label: "Top 10" }, { id: "25", label: "Top 25" }, { id: "50", label: "Top 50" }, { id: "100", label: "Top 100" }, { id: "all", label: "All" }]} />
          <label className="flex items-center gap-2 text-sm text-muted"><input type="checkbox" checked={fullRange} onChange={(e) => setFullRange(e.target.checked)} /> Whole archive</label>
        </div>
        <RankChart db={db} series={[{ key: "song", name: d.title, ranks: series, counts }]} fromWeek={fromWeek} toWeek={toWeek} cap={Math.max(cap, 2)} onWeek={(w) => router.push(weekHref(base, db.slots[w].start))} />
      </Card>

      <div className="mb-6 grid gap-4 lg:grid-cols-2">
        <Card title="Chart tiers">
          <dl className="space-y-2 text-sm">
            {[["Weeks at #1", career.at1], ["Weeks in the top 3", career.top3], ["Weeks in the top 10", career.top10], ["Weeks in the top 25", career.top25], ["Weeks in the top 50", career.top50]].map(([label, value]) => (
              <div key={label as string} className="flex justify-between border-b border-line pb-2 last:border-0"><dt className="text-muted">{label}</dt><dd className="font-semibold">{value}</dd></div>
            ))}
          </dl>
        </Card>
        <Card title="Runs and appearances">
          <dl className="space-y-2 text-sm">
            <Row label="First chart appearance" value={<Link className="hover:underline" href={weekHref(base, db.slots[career.firstWeek].start)}>{formatWeekRange(db.slots[career.firstWeek].start, db.slots[career.firstWeek].end)}</Link>} />
            <Row label="Most recent appearance" value={<Link className="hover:underline" href={weekHref(base, db.slots[career.lastWeek].start)}>{formatWeekRange(db.slots[career.lastWeek].start, db.slots[career.lastWeek].end)}</Link>} />
            <Row label="Longest uninterrupted run" value={runText(career.longestRun)} />
            <Row label="Re-entries after a break" value={`${career.reEntries}${career.reEntries ? ` (${career.strongReEntries} in the top 25)` : ""}`} />
            <Row label="Average position" value={`#${formatDecimal(career.avgRank)}`} />
            <Row label="Scrobbles across all chart weeks" value={formatNumber(career.totalCount)} />
            <Row label="Best single week" value={`${career.bestCount.count} plays, ${wk(career.bestCount.week)}`} />
            {career.bestRise && <Row label="Biggest rise" value={`${career.bestRise.delta} places, #${career.bestRise.from} to #${career.bestRise.to}`} />}
            {career.bestFall && <Row label="Biggest fall" value={`${career.bestFall.delta} places, #${career.bestFall.from} to #${career.bestFall.to}`} />}
          </dl>
        </Card>
      </div>

      <h2 className="section-title mb-3">Every week it charted</h2>
      <ol className="panel divide-y divide-line">
        {appearances.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE).map((a) => (
          <li key={a.week} className="grid grid-cols-[3.5rem_minmax(0,1fr)_auto] items-center gap-3 px-4 py-2 text-sm sm:grid-cols-[3.5rem_4rem_minmax(0,1fr)_6rem_5rem]">
            <span className={`font-display text-lg font-bold ${a.rank === 1 ? "rounded-[3px] bg-lemon px-1 text-center" : ""}`}>#{a.rank}</span>
            <span className="hidden sm:block"><MovementBadge movement={a.prev === null ? (a.week > career.firstWeek ? "re" : "new") : a.rank < a.prev ? "up" : a.rank > a.prev ? "down" : "same"} delta={a.prev === null ? 0 : a.prev - a.rank} /></span>
            <span className="min-w-0"><Link className="hover:underline" href={weekHref(base, db.slots[a.week].start)}>{formatWeekRange(db.slots[a.week].start, db.slots[a.week].end)}</Link> <StatusChip db={db} week={a.week} /></span>
            <span className="hidden text-muted sm:block">{a.prev === null ? "not last week" : `last week #${a.prev}`}</span>
            <span className="text-right"><strong>{a.count}</strong> <span className="text-muted">plays</span></span>
          </li>
        ))}
      </ol>
      <Pagination page={current} pageCount={pageCount} onChange={setPage} />
      <p className="mt-6 text-xs text-muted">Matching: this song is identified by {index.tracks[id].mbid ? "its MusicBrainz id (name variants of the same recording are merged)" : "artist and title, ignoring case"}, so its history continues across breaks and re-entries.</p>
    </>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return <div className="flex justify-between gap-4 border-b border-line pb-2 last:border-0"><dt className="text-muted">{label}</dt><dd className="text-right font-semibold">{value}</dd></div>;
}
