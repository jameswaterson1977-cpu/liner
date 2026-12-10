"use client";

import { useSearchParams } from "next/navigation";
import { useDeferredValue, useMemo, useState } from "react";
import { useReadyArchive } from "@/context/ArchiveContext";
import { lowerBound } from "@/lib/calc/periods";
import { formatDate, formatNumber, formatTime } from "@/lib/format";
import { getPageSizePreference, setPageSizePreference } from "@/lib/storage/preferences";
import { Artwork } from "@/components/ui/Artwork";
import { EmptyState, PageHeader, PageSizeSelect, Pagination, Segmented } from "@/components/ui/Controls";

/** "2024-03-05" from a date input → local midnight as unix seconds. */
function localDayStart(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).getTime() / 1000;
}

function matcher(names: string[], text: string): Uint8Array | null {
  const needle = text.trim().toLowerCase();
  if (!needle) return null;
  const flags = new Uint8Array(names.length);
  for (let i = 0; i < names.length; i++) if (names[i].includes(needle)) flags[i] = 1;
  return flags;
}

export function HistoryExplorer() {
  const { index } = useReadyArchive();
  const params = useSearchParams();

  const [search, setSearch] = useState("");
  const [artist, setArtist] = useState(params.get("artist") ?? "");
  const [track, setTrack] = useState(params.get("track") ?? "");
  const [album, setAlbum] = useState(params.get("album") ?? "");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [newestFirst, setNewestFirst] = useState<"newest" | "oldest">("newest");
  const [pageSize, setPageSize] = useState(() => getPageSizePreference(50));
  const [page, setPage] = useState(1);

  const dSearch = useDeferredValue(search);
  const dArtist = useDeferredValue(artist);
  const dTrack = useDeferredValue(track);
  const dAlbum = useDeferredValue(album);

  // Indexes of matching scrobbles in ascending time order. Only the visible page is ever rendered.
  const matches = useMemo(() => {
    const from = localDayStart(fromDate);
    const to = localDayStart(toDate);
    const lo = from !== null ? lowerBound(index.ts, from) : 0;
    const hi = to !== null ? lowerBound(index.ts, to + 86400) : index.size;

    const artistFlags = matcher(index.artists.map((a) => a.lower), dArtist);
    const trackFlags = matcher(index.tracks.map((t) => t.lower), dTrack);
    const albumFlags = matcher(index.albums.map((a) => a.lower), dAlbum);
    const searchArtist = matcher(index.artists.map((a) => a.lower), dSearch);
    const searchTrack = matcher(index.tracks.map((t) => t.lower), dSearch);
    const searchAlbum = matcher(index.albums.map((a) => a.lower), dSearch);
    const searching = dSearch.trim() !== "";

    const result: number[] = [];
    for (let i = lo; i < hi; i++) {
      const a = index.artistIds[i];
      const t = index.trackIds[i];
      const al = index.albumIds[i];
      if (artistFlags && !artistFlags[a]) continue;
      if (trackFlags && !trackFlags[t]) continue;
      if (albumFlags && (al < 0 || !albumFlags[al])) continue;
      if (searching && !(searchArtist![a] || searchTrack![t] || (al >= 0 && searchAlbum![al]))) continue;
      result.push(i);
    }
    return result;
  }, [index, dSearch, dArtist, dTrack, dAlbum, fromDate, toDate]);

  const pageCount = Math.max(1, Math.ceil(matches.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const visible = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    const out: number[] = [];
    for (let p = start; p < Math.min(matches.length, start + pageSize); p++) {
      out.push(newestFirst === "newest" ? matches[matches.length - 1 - p] : matches[p]);
    }
    return out;
  }, [matches, currentPage, pageSize, newestFirst]);

  const filtering = Boolean(search.trim() || artist.trim() || track.trim() || album.trim() || fromDate || toDate);
  const reset = (setter: (v: string) => void) => (value: string) => {
    setter(value);
    setPage(1);
  };
  const clearAll = () => {
    setSearch("");
    setArtist("");
    setTrack("");
    setAlbum("");
    setFromDate("");
    setToDate("");
    setPage(1);
  };

  return (
    <>
      <PageHeader title="Listening history" description="Every individual scrobble in your archive. Filter by text, artist, track, album or date." />

      <div className="panel mb-4 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Search everything" value={search} onChange={reset(setSearch)} placeholder="Track, artist or album" type="search" />
        <Field label="Artist" value={artist} onChange={reset(setArtist)} placeholder="Contains…" />
        <Field label="Track" value={track} onChange={reset(setTrack)} placeholder="Contains…" />
        <Field label="Album" value={album} onChange={reset(setAlbum)} placeholder="Contains…" />
        <Field label="From date" value={fromDate} onChange={reset(setFromDate)} type="date" />
        <Field label="To date" value={toDate} onChange={reset(setToDate)} type="date" />
        <div className="flex items-end gap-3 sm:col-span-2">
          <Segmented
            label="Order"
            value={newestFirst}
            onChange={(v) => {
              setNewestFirst(v);
              setPage(1);
            }}
            options={[
              { id: "newest", label: "Newest first" },
              { id: "oldest", label: "Oldest first" },
            ]}
          />
          {filtering && (
            <button type="button" className="btn btn-quiet" onClick={clearAll}>
              Clear filters
            </button>
          )}
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted" aria-live="polite">
          {formatNumber(matches.length)} {matches.length === 1 ? "scrobble" : "scrobbles"}
          {filtering ? ` match, out of ${formatNumber(index.size)}` : ""}.
        </p>
        <PageSizeSelect
          value={pageSize}
          options={[25, 50, 100, 200]}
          onChange={(n) => {
            setPageSize(n);
            setPageSizePreference(n);
            setPage(1);
          }}
        />
      </div>

      {matches.length === 0 ? (
        <EmptyState title="No scrobbles match these filters">
          Loosen a filter or widen the date range.{" "}
          <button type="button" className="underline" onClick={clearAll}>
            Clear all filters
          </button>
        </EmptyState>
      ) : (
        <ol className="panel divide-y divide-line">
          {visible.map((i) => {
            const s = index.scrobbles[i];
            const art = s.art ?? (index.albumIds[i] >= 0 ? index.albums[index.albumIds[i]].art : null);
            return (
              <li key={i} className="grid grid-cols-[2.75rem_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2.5 sm:grid-cols-[2.75rem_minmax(0,1.4fr)_minmax(0,1fr)_9.5rem] sm:gap-4 sm:px-4">
                <Artwork art={art} name={s.track} size={44} />
                <div className="min-w-0">
                  <p className="truncate font-medium">{s.track}</p>
                  <button type="button" className="block max-w-full truncate text-left text-sm text-muted hover:underline" onClick={() => reset(setArtist)(s.artist)}>
                    {s.artist}
                  </button>
                </div>
                <p className="hidden truncate text-sm text-muted sm:block">{s.album ?? "No album"}</p>
                <time className="text-right text-sm text-muted" dateTime={new Date(s.ts * 1000).toISOString()}>
                  <span className="block">{formatDate(s.ts)}</span>
                  <span className="block text-xs">{formatTime(s.ts)}</span>
                </time>
              </li>
            );
          })}
        </ol>
      )}
      <Pagination page={currentPage} pageCount={pageCount} onChange={setPage} />
    </>
  );
}

function Field({ label, value, onChange, placeholder, type = "text" }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; type?: string }) {
  return (
    <label className="block">
      <span className="label mb-1 block">{label}</span>
      <input className="input" type={type} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}
