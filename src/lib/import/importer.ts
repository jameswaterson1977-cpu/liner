/**
 * The complete-history importer.
 *
 * HOW IT WORKS
 *  1. The import is PINNED to a time window ending at `to` (the moment the import starts).
 *     Without this, scrobbling a new song mid-import would shift every page by one row and cause
 *     duplicates or gaps. With `to` fixed, page N always means the same 200 scrobbles.
 *  2. Page 1 tells us how many pages exist (totalPages) and how many scrobbles Last.fm reports (total).
 *  3. A small pool of workers downloads the remaining pages in parallel.
 *  4. Each finished page is also written to an IndexedDB checkpoint (if the browser allows it), so an
 *     interrupted import can resume and fetch only the pages it is missing.
 *  5. When all pages are in, they are stitched together oldest-first and the count is compared with
 *     what Last.fm reported. We only say "complete" when every page arrived and the numbers match.
 *
 * This file knows nothing about React. The UI layer calls importScrobbles() and shows the progress it reports.
 */
import { AppError } from "../errors";
import type { RecentTracksPage } from "../lastfm/normalize";
import { clearImportCheckpoint, loadImportPages, saveImportJob, saveImportPage } from "../storage/checkpoint";
import type { ImportJob } from "../storage/db";
import { keyForUsername } from "../storage/db";
import type { Completeness, ImportProgress, ProfileSummary, Scrobble } from "../types";
import { fetchRecentPage, sleep } from "./lastfmClient";

/** Parallel requests. Last.fm tolerates a few per second; 3 is fast without being rude. */
const CONCURRENCY = 3;

export interface ImportOptions {
  /** Canonical username as returned by Last.fm. */
  username: string;
  /** Only import scrobbles at or after this time (used for archive updates). */
  from?: number;
  /** Upper bound of the import window. Pagination is pinned to it. */
  to: number;
  signal: AbortSignal;
  onProgress: (progress: ImportProgress) => void;
  /** Save pages to IndexedDB so the import can resume after an interruption. */
  checkpoint: boolean;
  /** Existing checkpoint to continue from. */
  resumeJob?: ImportJob | null;
  /** Pages already held in memory (used to resume when browser storage is unavailable). */
  initialPages?: Map<number, Scrobble[]>;
  profile: ProfileSummary | null;
}

export interface ImportOutcome {
  /** Ascending by timestamp. */
  scrobbles: Scrobble[];
  /** Scrobble count Last.fm reported for the window. */
  reportedTotal: number;
  totalPages: number;
  pagesFetched: number;
  skippedEntries: number;
  completeness: Completeness;
  to: number;
}

/** Thrown when an import stops before every page arrived. Carries what was retrieved. */
export class ImportInterrupted extends Error {
  constructor(
    readonly reason: AppError,
    readonly snapshot: {
      username: string;
      to: number;
      total: number;
      totalPages: number;
      pages: Map<number, Scrobble[]>;
      skippedEntries: number;
    },
  ) {
    super(reason.message);
    this.name = "ImportInterrupted";
  }
}

/** Shares one copy of each repeated string (artist names, usernames…) to keep memory use low. */
function createInterner() {
  const seen = new Map<string, string>();
  return (value: string): string => {
    const existing = seen.get(value);
    if (existing !== undefined) return existing;
    seen.set(value, value);
    return value;
  };
}

/**
 * Stitches downloaded pages together into one ascending list.
 * Pages are newest-first, so we walk pages from the last to the first and each page backwards.
 */
export function assemblePages(pages: Map<number, Scrobble[]>, pageNumbers: number[]): Scrobble[] {
  const ordered = [...pageNumbers].sort((a, b) => b - a);
  const result: Scrobble[] = [];
  for (const page of ordered) {
    const rows = pages.get(page);
    if (!rows) continue;
    for (let i = rows.length - 1; i >= 0; i--) result.push(rows[i]);
  }
  for (let i = 1; i < result.length; i++) {
    if (result[i].ts < result[i - 1].ts) {
      result.sort((a, b) => a.ts - b.ts); // stable: same-second scrobbles keep their order
      break;
    }
  }
  return result;
}

export async function importScrobbles(options: ImportOptions): Promise<ImportOutcome> {
  const { username, from, to, signal, onProgress, checkpoint, resumeJob, profile } = options;
  const key = keyForUsername(username);
  const intern = createInterner();
  const startedAt = Date.now();

  const pages = new Map<number, Scrobble[]>();
  let total: number | null = null;
  let totalPages: number | null = null;
  let skippedEntries = resumeJob?.skippedEntries ?? 0;
  let currentPage = 0;
  let retryInSec: number | null = null;
  let statusText = "Contacting Last.fm…";
  let checkpointBroken = false;

  const retrieved = () => {
    let count = 0;
    pages.forEach((rows) => (count += rows.length));
    return count;
  };

  const emit = (stage: ImportProgress["stage"], resumedPages: number) =>
    onProgress({
      stage,
      scrobblesRetrieved: retrieved(),
      totalScrobbles: total,
      pagesDone: pages.size,
      totalPages,
      currentPage,
      statusText,
      startedAt,
      resumedPages,
      retryInSec,
    });

  // --- Restore a previous attempt, if there is one. -----------------------------------------
  let resumedPages = 0;
  if (resumeJob) {
    const saved = options.initialPages ?? (checkpoint ? await loadImportPages(username) : new Map<number, Scrobble[]>());
    saved.forEach((rows, page) => pages.set(page, rows));
    total = resumeJob.total;
    totalPages = resumeJob.totalPages;
    resumedPages = pages.size;
    statusText = `Resuming: ${resumedPages} pages were already retrieved`;
  }
  emit("starting", resumedPages);

  const snapshot = () => ({ username, to, total: total ?? 0, totalPages: totalPages ?? 0, pages, skippedEntries });

  // A single page fetch that reports waiting/retrying states to the UI.
  const fetchPage = async (page: number): Promise<RecentTracksPage> => {
    currentPage = Math.max(currentPage, page);
    const result = await fetchRecentPage({ username, page, from, to }, signal, ({ waitSec, error }) => {
      retryInSec = Math.ceil(waitSec);
      statusText =
        error.kind === "rate_limited"
          ? `Last.fm asked us to slow down. Retrying in ${retryInSec}s…`
          : `Temporary problem (${error.kind === "network" ? "connection" : "Last.fm"}). Retrying in ${retryInSec}s…`;
      emit("waiting", resumedPages);
    });
    retryInSec = null;
    return result;
  };

  const storePage = async (page: number, result: RecentTracksPage) => {
    const rows = result.scrobbles.map((s) => ({ ...s, username: intern(username), artist: intern(s.artist), album: s.album ? intern(s.album) : null }));
    pages.set(page, rows);
    skippedEntries += result.skippedEntries;
    if (checkpoint && !checkpointBroken) {
      try {
        await saveImportPage(key, page, rows);
      } catch {
        checkpointBroken = true; // storage full or blocked: keep importing in memory, just not resumable
      }
    }
  };

  try {
    // --- Page 1 reveals how big the history is. ---------------------------------------------
    if (totalPages === null || total === null) {
      statusText = "Reading the first page…";
      emit("starting", resumedPages);
      const first = await fetchPage(1);
      total = first.total;
      totalPages = first.totalPages;
      await storePage(1, first);
      if (checkpoint && total > 0) {
        try {
          const job: ImportJob = { key, username, to, total, totalPages, skippedEntries, startedAt, profile };
          await saveImportJob(job);
        } catch {
          checkpointBroken = true;
        }
      }
    }

    if (total === 0 || totalPages === 0) {
      await clearImportCheckpoint(username).catch(() => undefined);
      return { scrobbles: [], reportedTotal: 0, totalPages: 0, pagesFetched: 0, skippedEntries, completeness: "complete", to };
    }

    // --- Remaining pages, in parallel. -------------------------------------------------------
    const pending: number[] = [];
    for (let page = 1; page <= totalPages; page++) if (!pages.has(page)) pending.push(page);

    statusText = "Retrieving listening history…";
    emit("fetching", resumedPages);

    let cursor = 0;
    let failure: unknown = null;
    const worker = async () => {
      while (failure === null && !signal.aborted) {
        const next = cursor++;
        if (next >= pending.length) return;
        const page = pending[next];
        try {
          const result = await fetchPage(page);
          await storePage(page, result);
          statusText = "Retrieving listening history…";
          emit("fetching", resumedPages);
        } catch (error) {
          failure ??= error;
        }
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    if (signal.aborted && failure === null) failure = new AppError("cancelled");
    if (failure !== null) throw failure;

    // --- Finish. -----------------------------------------------------------------------------
    statusText = "Putting your history in order…";
    emit("finalizing", resumedPages);
    await sleep(0); // let the browser paint before the heavy assembly
    const scrobbles = assemblePages(pages, [...pages.keys()]);
    if (checkpoint) await clearImportCheckpoint(username).catch(() => undefined);

    return {
      scrobbles,
      reportedTotal: total,
      totalPages,
      pagesFetched: pages.size,
      skippedEntries,
      completeness: scrobbles.length === total ? "complete" : "discrepancy",
      to,
    };
  } catch (error) {
    const reason = error instanceof AppError ? error : new AppError("unavailable");
    if (totalPages === null || total === null) throw reason; // nothing useful was retrieved
    throw new ImportInterrupted(reason, snapshot());
  }
}

/**
 * From an interrupted import, keep only the unbroken run of pages starting at page 1.
 * That is the most recent stretch of history with no holes, which is the only kind we can
 * calculate honest statistics from.
 */
export function contiguousPrefix(pages: Map<number, Scrobble[]>): { scrobbles: Scrobble[]; pageCount: number } {
  let count = 0;
  while (pages.has(count + 1)) count++;
  const numbers = Array.from({ length: count }, (_, i) => i + 1);
  return { scrobbles: assemblePages(pages, numbers), pageCount: count };
}

/** Asks Last.fm how many scrobbles it holds in a window (one tiny request). Returns null on failure. */
export async function fetchWindowTotal(username: string, range: { from?: number; to?: number }, signal?: AbortSignal): Promise<number | null> {
  try {
    const page = await fetchRecentPage({ username, page: 1, limit: 1, ...range }, signal);
    return page.total;
  } catch {
    return null;
  }
}
