"use client";

import Link from "next/link";
import { useArchive } from "@/context/ArchiveContext";
import { formatDate, formatNumber, formatRelative } from "@/lib/format";
import { estimateRemainingSeconds, percentOf, ProgressBar } from "@/components/import/ImportScreen";
import { formatDuration } from "@/lib/format";

function Chip({ tone, children }: { tone: "good" | "warn" | "plain"; children: React.ReactNode }) {
  const styles = { good: "bg-cobalt-soft text-cobalt-dark", warn: "bg-lemon text-ink", plain: "bg-wash text-muted" }[tone];
  return <span className={`inline-block rounded-[3px] px-2 py-0.5 text-xs font-medium ${styles}`}>{children}</span>;
}

/** Tells the person exactly what they are looking at: how much was imported, whether it's saved, current and complete. */
export function ArchiveStatusBar() {
  const { data, freshness, task, progress, saving, notice, dismissNotice, save, update, cancel, storageAvailable } = useArchive();
  if (!data) return null;
  const { meta, saved } = data;
  const updating = task === "update" && progress;

  return (
    <div className="mb-8 space-y-3">
      <div className="panel p-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              {saved ? <Chip tone="good">Saved on this device</Chip> : <Chip tone="warn">Not saved yet</Chip>}
              {meta.completeness === "complete" && <Chip tone="good">Complete</Chip>}
              {meta.completeness === "partial" && <Chip tone="warn">Incomplete</Chip>}
              {meta.completeness === "discrepancy" && <Chip tone="warn">Count differs from Last.fm</Chip>}
              {freshness.state === "checking" && <Chip tone="plain">Checking for new scrobbles…</Chip>}
              {freshness.state === "current" && <Chip tone="good">Up to date</Chip>}
              {freshness.state === "outdated" && <Chip tone="warn">{formatNumber(freshness.newScrobbles)} new on Last.fm</Chip>}
              {freshness.state === "unknown" && <Chip tone="plain">Couldn&apos;t check for updates</Chip>}
            </div>
            <p className="mt-2 text-sm">
              <strong>{formatNumber(meta.scrobbleCount)}</strong> scrobbles
              {meta.firstScrobbleTs && meta.lastScrobbleTs && (
                <>
                  {" "}
                  from {formatDate(meta.firstScrobbleTs)} to {formatDate(meta.lastScrobbleTs)}.
                </>
              )}{" "}
              Last updated {formatRelative(Math.floor(meta.updatedAt / 1000))}.
            </p>
            {meta.completeness === "partial" && (
              <p className="mt-1 text-sm text-muted">
                Only part of the history was retrieved{meta.reportedTotal ? ` (Last.fm reported ${formatNumber(meta.reportedTotal)})` : ""}, so everything here covers just that part.
              </p>
            )}
            {meta.completeness === "discrepancy" && meta.reportedTotal !== null && (
              <p className="mt-1 text-sm text-muted">
                Every page was retrieved, but Last.fm reported {formatNumber(meta.reportedTotal)} scrobbles and we hold {formatNumber(meta.scrobbleCount)}. Scrobbles that were
                deleted or hidden on Last.fm during the import can cause this.
              </p>
            )}
            {meta.skippedEntries > 0 && (
              <p className="mt-1 text-sm text-muted">{formatNumber(meta.skippedEntries)} entries from Last.fm had no timestamp or name and were left out.</p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {!saved && (
              <button type="button" className="btn btn-primary" onClick={save} disabled={saving !== null || storageAvailable === false}>
                {saving ? `Saving ${formatNumber(saving.saved)} / ${formatNumber(saving.total)}…` : "Save archive to this device"}
              </button>
            )}
            <button type="button" className="btn" onClick={update} disabled={task !== null}>
              Check for new scrobbles
            </button>
            <Link href="/archives" className="btn btn-quiet">
              Manage archives
            </Link>
          </div>
        </div>
        {!saved && storageAvailable === false && (
          <p className="mt-3 text-sm text-muted">This browser isn&apos;t allowing storage, so the archive can&apos;t be saved. You can still explore it during this visit.</p>
        )}
        {updating && progress && (
          <div className="mt-4 border-t border-line pt-4" aria-live="polite">
            <ProgressBar percent={percentOf(progress)} label="Update progress" />
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm text-muted">
              <span>
                {progress.statusText} {formatNumber(progress.scrobblesRetrieved)} retrieved.
                {(() => {
                  const remaining = estimateRemainingSeconds(progress);
                  return remaining !== null ? ` About ${formatDuration(remaining)} left.` : "";
                })()}
              </span>
              <button type="button" className="btn !py-1" onClick={cancel}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>

      {notice && (
        <div
          role={notice.tone === "error" ? "alert" : "status"}
          className={`flex items-start justify-between gap-4 rounded border px-4 py-3 text-sm ${
            notice.tone === "error" ? "border-rose/40 bg-rose/5" : notice.tone === "success" ? "border-cobalt/30 bg-cobalt-soft" : "border-line bg-surface"
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" className="font-medium underline" onClick={dismissNotice}>
            Dismiss
          </button>
        </div>
      )}
    </div>
  );
}
