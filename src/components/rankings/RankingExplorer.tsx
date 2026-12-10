"use client";

import Link from "next/link";
import { useDeferredValue, useMemo, useState } from "react";
import { useReadyArchive } from "@/context/ArchiveContext";
import { PERIOD_OPTIONS, rangeForPeriod, type Period } from "@/lib/calc/periods";
import { getOverallRanking, rankEntity, type EntityKind } from "@/lib/calc/rankings";
import { formatDate, formatNumber, formatPercent } from "@/lib/format";
import { getPageSizePreference, setPageSizePreference } from "@/lib/storage/preferences";
import { Artwork } from "@/components/ui/Artwork";
import { EmptyState, PageHeader, PageSizeSelect, Pagination, PeriodSelector, Segmented } from "@/components/ui/Controls";
import { useNowSec } from "@/components/ui/useDerived";

type SortMode = "plays-desc" | "plays-asc" | "alpha";

interface Row {
  id: number;
  rank: number;
  count: number;
  title: string;
  subtitle: string | null;
  art: string | null;
  historyHref: string;
  subtitleHref: string | null;
}

const collator = new Intl.Collator("en", { sensitivity: "base" });

const COPY: Record<EntityKind, { title: string; description: string; noun: string; searchLabel: string }> = {
  tracks: { title: "Top tracks", description: "Every track ranked by how many individual scrobbles it has.", noun: "tracks", searchLabel: "Search tracks or artists" },
  artists: { title: "Top artists", description: "Artists ranked by scrobbles across all of their tracks.", noun: "artists", searchLabel: "Search artists" },
  albums: { title: "Top albums", description: "Albums ranked by scrobbles. Scrobbles without album information are not included.", noun: "albums", searchLabel: "Search albums or artists" },
};

export function RankingExplorer({ kind }: { kind: EntityKind }) {
  const { index, meta } = useReadyArchive();
  const now = useNowSec();
  const base = `/u/${encodeURIComponent(meta.username)}`;
  const copy = COPY[kind];

  const [period, setPeriod] = useState<Period>("overall");
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [sort, setSort] = useState<SortMode>("plays-desc");
  const [pageSize, setPageSize] = useState(() => getPageSizePreference(50));
  const [page, setPage] = useState(1);

  // The ranking itself: count scrobbles inside the chosen time window.
  const ranking = useMemo(
    () => (period === "overall" ? getOverallRanking(index, kind) : rankEntity(index, kind, rangeForPeriod(index, period, now))),
    [index, kind, period, now],
  );

  const toRow = useMemo(() => {
    const history = (params: Record<string, string>) => `${base}/history?${new URLSearchParams(params).toString()}`;
    return (id: number, rank: number, count: number): Row => {
      if (kind === "tracks") {
        const track = index.tracks[id];
        const artist = index.artists[track.artistId];
        return { id, rank, count, title: track.name, subtitle: artist.name, art: track.art ?? (track.albumId >= 0 ? index.albums[track.albumId].art : null), historyHref: history({ artist: artist.name, track: track.name }), subtitleHref: history({ artist: artist.name }) };
      }
      if (kind === "artists") {
        const artist = index.artists[id];
        return { id, rank, count, title: artist.name, subtitle: null, art: artist.art, historyHref: history({ artist: artist.name }), subtitleHref: null };
      }
      const album = index.albums[id];
      const artist = index.artists[album.artistId];
      return { id, rank, count, title: album.title, subtitle: artist.name, art: album.art, historyHref: history({ artist: artist.name, album: album.title }), subtitleHref: history({ artist: artist.name }) };
    };
  }, [base, index, kind]);

  const visible = useMemo(() => {
    const needle = deferredQuery.trim().toLowerCase();
    let entries = ranking.entries;
    if (needle) {
      entries = entries.filter((entry) => {
        if (kind === "artists") return index.artists[entry.id].lower.includes(needle);
        const owner = kind === "tracks" ? index.tracks[entry.id] : index.albums[entry.id];
        return owner.lower.includes(needle) || index.artists[owner.artistId].lower.includes(needle);
      });
    }
    if (sort === "plays-asc") entries = [...entries].reverse();
    else if (sort === "alpha") {
      const label = (id: number) => (kind === "tracks" ? index.tracks[id].name : kind === "artists" ? index.artists[id].name : index.albums[id].title);
      entries = [...entries].sort((a, b) => collator.compare(label(a.id), label(b.id)));
    }
    return entries;
  }, [ranking, deferredQuery, sort, kind, index]);

  const pageCount = Math.max(1, Math.ceil(visible.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const rows = useMemo(
    () => visible.slice((currentPage - 1) * pageSize, currentPage * pageSize).map((entry) => toRow(entry.id, entry.rank, entry.count)),
    [visible, currentPage, pageSize, toRow],
  );
  const maxCount = ranking.entries[0]?.count ?? 1;
  const periodInfo = PERIOD_OPTIONS.find((p) => p.id === period)!;
  const lastTs = meta.lastScrobbleTs;

  return (
    <>
      <PageHeader title={copy.title} description={copy.description} />

      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <PeriodSelector
          value={period}
          onChange={(next) => {
            setPeriod(next);
            setPage(1);
          }}
        />
        <div className="flex flex-wrap items-center gap-3">
          <Segmented
            label="Sort order"
            value={sort}
            onChange={(next) => {
              setSort(next);
              setPage(1);
            }}
            options={[
              { id: "plays-desc", label: "Most played" },
              { id: "plays-asc", label: "Least played" },
              { id: "alpha", label: "A to Z" },
            ]}
          />
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="w-full sm:max-w-sm">
          <label htmlFor="rank-search" className="sr-only">
            {copy.searchLabel}
          </label>
          <input
            id="rank-search"
            type="search"
            className="input"
            placeholder={copy.searchLabel}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <PageSizeSelect
          value={pageSize}
          onChange={(n) => {
            setPageSize(n);
            setPageSizePreference(n);
            setPage(1);
          }}
        />
      </div>

      <p className="mb-3 text-sm text-muted" aria-live="polite">
        {formatNumber(ranking.totalScrobbles)} scrobbles in {periodInfo.long}
        {ranking.entries.length > 0 ? `, across ${formatNumber(ranking.entries.length)} ${copy.noun}` : ""}.
        {kind === "albums" && ranking.coveredScrobbles < ranking.totalScrobbles && ` ${formatNumber(ranking.totalScrobbles - ranking.coveredScrobbles)} had no album information.`}
        {deferredQuery.trim() && ` ${formatNumber(visible.length)} match your search.`}
      </p>

      {ranking.entries.length === 0 ? (
        <EmptyState title={`No scrobbles in ${periodInfo.long}`}>
          {lastTs ? `Your newest archived scrobble is from ${formatDate(lastTs)}. Windows end today, so try a longer period or check for new scrobbles.` : "This archive has no scrobbles."}
        </EmptyState>
      ) : rows.length === 0 ? (
        <EmptyState title="Nothing matches that search">Try a shorter search, or switch the time period.</EmptyState>
      ) : (
        <ol className="panel divide-y divide-line">
          {rows.map((row) => (
            <li key={row.id} className="grid grid-cols-[2.25rem_2.75rem_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2.5 sm:grid-cols-[3rem_3rem_minmax(0,1fr)_minmax(8rem,14rem)_4rem] sm:gap-4 sm:px-4">
              <span className={`text-right font-display text-lg font-bold ${row.rank <= 3 ? "text-cobalt" : "text-muted"}`}>{row.rank}</span>
              <Artwork art={row.art} name={row.title} size={44} />
              <div className="min-w-0">
                <Link href={row.historyHref} className="block truncate font-medium hover:underline" title={`See every scrobble of ${row.title}`}>
                  {row.title}
                </Link>
                {row.subtitle && row.subtitleHref && (
                  <Link href={row.subtitleHref} className="block truncate text-sm text-muted hover:underline">
                    {row.subtitle}
                  </Link>
                )}
              </div>
              <div className="hidden sm:block" aria-hidden="true">
                <div className="h-2 rounded-[2px] bg-wash">
                  <div className="h-full rounded-[2px] bg-cobalt" style={{ width: `${Math.max(2, (row.count / maxCount) * 100)}%` }} />
                </div>
              </div>
              <div className="text-right">
                <p className="font-semibold">{formatNumber(row.count)}</p>
                <p className="hidden text-xs text-muted sm:block">{formatPercent(row.count / (kind === "albums" ? ranking.coveredScrobbles : ranking.totalScrobbles), 1)}</p>
                <p className="text-xs text-muted sm:hidden">plays</p>
              </div>
            </li>
          ))}
        </ol>
      )}
      <Pagination page={currentPage} pageCount={pageCount} onChange={setPage} />
    </>
  );
}
