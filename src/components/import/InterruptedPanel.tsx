"use client";

import { useArchive } from "@/context/ArchiveContext";
import { describeError } from "@/lib/errors";
import { formatNumber } from "@/lib/format";
import { ProgressBar } from "./ImportScreen";

/** Shown when an import stopped early, or an unfinished import from an earlier visit was found. */
export function InterruptedPanel() {
  const { interruption, username, resume, startOver, usePartial } = useArchive();
  if (!interruption || !username) return null;

  const copy = interruption.reason ? describeError(interruption.reason) : null;
  const percent = interruption.totalPages ? Math.floor((interruption.pagesDone / interruption.totalPages) * 100) : 0;

  return (
    <section className="mx-auto max-w-2xl py-10">
      <h1 className="text-3xl font-bold sm:text-4xl">{copy ? copy.title : `Pick up where you left off for ${username}?`}</h1>
      <p className="mt-3 text-muted">
        {copy
          ? `${copy.message} ${copy.hint ?? ""}`
          : "A previous import for this account never finished. The pages it already downloaded are still in this browser."}
      </p>

      <div className="panel mt-6 p-5">
        <p className="font-display text-xl font-bold">
          {formatNumber(interruption.pagesDone)} of {formatNumber(interruption.totalPages)} pages retrieved
        </p>
        <div className="mt-3">
          <ProgressBar percent={percent} label="Pages retrieved so far" />
        </div>
        <p className="mt-3 text-sm text-muted">
          Last.fm reported {formatNumber(interruption.total)} scrobbles when this import started. Resuming only downloads the missing pages.
        </p>
      </div>

      <div className="mt-6 flex flex-wrap gap-3">
        <button type="button" className="btn btn-primary" onClick={resume}>
          Resume import
        </button>
        {interruption.pagesDone > 0 && (
          <button type="button" className="btn" onClick={usePartial}>
            Use what&apos;s been retrieved so far
          </button>
        )}
        <button type="button" className="btn btn-quiet" onClick={startOver}>
          Start over
        </button>
      </div>
      {interruption.pagesDone > 0 && (
        <p className="mt-4 max-w-xl text-sm text-muted">
          Using a partial import gives you only the unbroken, most recent stretch of history, clearly marked as incomplete. The unfinished download is then discarded.
        </p>
      )}
    </section>
  );
}
