"use client";

import { useArchive } from "@/context/ArchiveContext";
import { formatDuration, formatNumber } from "@/lib/format";
import type { ImportProgress } from "@/lib/types";

/** Rough time remaining, from the speed measured so far. Only shown once there is enough data. */
export function estimateRemainingSeconds(progress: ImportProgress): number | null {
  const fetchedThisSession = progress.pagesDone - progress.resumedPages;
  const elapsed = (Date.now() - progress.startedAt) / 1000;
  if (!progress.totalPages || fetchedThisSession < 6 || elapsed < 4) return null;
  const rate = fetchedThisSession / elapsed;
  return (progress.totalPages - progress.pagesDone) / rate;
}

export function percentOf(progress: ImportProgress): number | null {
  if (!progress.totalScrobbles) return null;
  return Math.min(100, Math.floor((progress.scrobblesRetrieved / progress.totalScrobbles) * 100));
}

export function ProgressBar({ percent, label }: { percent: number | null; label: string }) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent ?? undefined}
      className="h-3 w-full overflow-hidden rounded-[3px] bg-wash"
    >
      {percent === null ? (
        <div className="h-full w-1/3 animate-pulse bg-cobalt/60" />
      ) : (
        <div className="h-full bg-cobalt transition-[width] duration-300" style={{ width: `${percent}%` }} />
      )}
    </div>
  );
}

export function ImportScreen() {
  const { progress, username, cancel, storageAvailable } = useArchive();
  if (!progress || !username) return null;

  const percent = percentOf(progress);
  const remaining = estimateRemainingSeconds(progress);

  return (
    <section className="mx-auto max-w-2xl py-10" aria-live="polite">
      <h1 className="text-3xl font-bold sm:text-4xl">Importing listening history for {username}</h1>

      <div className="mt-8">
        {progress.totalScrobbles !== null ? (
          <p className="font-display text-3xl font-bold">
            {formatNumber(progress.scrobblesRetrieved)}
            <span className="text-muted"> / {formatNumber(progress.totalScrobbles)}</span>
            <span className="ml-2 text-base font-medium text-muted">scrobbles retrieved</span>
          </p>
        ) : (
          <p className="font-display text-3xl font-bold text-muted">Counting scrobbles…</p>
        )}
        <div className="mt-4">
          <ProgressBar percent={percent} label="Import progress" />
        </div>
        <div className="mt-3 flex flex-wrap justify-between gap-2 text-sm text-muted">
          <span>{percent !== null ? `${percent}% complete` : "Working out the size of this history…"}</span>
          <span>{progress.totalPages ? `Page ${formatNumber(Math.min(progress.currentPage, progress.totalPages))} of ${formatNumber(progress.totalPages)}` : "Page 1"}</span>
        </div>
      </div>

      <p className={`mt-6 rounded border px-4 py-3 text-sm ${progress.stage === "waiting" ? "border-lemon bg-lemon-soft" : "border-line bg-surface"}`}>
        {progress.statusText}
      </p>
      {remaining !== null && progress.stage === "fetching" && (
        <p className="mt-2 text-sm text-muted">About {formatDuration(remaining)} left (an estimate based on the speed so far).</p>
      )}
      {progress.resumedPages > 0 && (
        <p className="mt-2 text-sm text-muted">{formatNumber(progress.resumedPages)} pages came from your earlier attempt and weren&apos;t downloaded again.</p>
      )}

      <div className="mt-8 flex flex-wrap items-center gap-4">
        <button type="button" className="btn" onClick={cancel}>
          Cancel import
        </button>
        <p className="text-sm text-muted">
          {storageAvailable === false
            ? "Your browser isn't allowing storage, so an interrupted import can't be resumed. Keep this tab open."
            : "Progress is checkpointed in your browser, so an interrupted import can be resumed."}
        </p>
      </div>
    </section>
  );
}
