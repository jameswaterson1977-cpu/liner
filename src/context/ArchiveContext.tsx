"use client";

/**
 * ArchiveProvider: the one place that knows which Last.fm user is open and what state their
 * archive is in. It is the bridge between the plain-TypeScript layers (importer, storage, calculations)
 * and the React pages, which only read the values this context exposes.
 *
 * STATES ("phase")
 *   idle         nothing opened yet
 *   loading      looking for a saved archive / validating the username / reading from IndexedDB
 *   importing    downloading the full history (cancellable)
 *   interrupted  an import stopped early (cancelled, connection lost…) or an unfinished one was found
 *   ready        an archive is available; every page can now calculate from `data.index`
 *   error        something fatal (unknown user, private history…)
 *
 * While `ready`, an archive can also be updated in the background (`task === "update"`).
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { buildArchiveIndex, type ArchiveIndex } from "@/lib/calc/archiveIndex";
import { AppError, describeError } from "@/lib/errors";
import { formatNumber, isValidUsername } from "@/lib/format";
import { contiguousPrefix, fetchWindowTotal, importScrobbles, ImportInterrupted } from "@/lib/import/importer";
import { fetchProfile } from "@/lib/import/lastfmClient";
import { scrobblesAtBoundary, selectNewScrobbles } from "@/lib/import/merge";
import { appendToArchive, buildMeta, deleteArchive, getArchiveMeta, loadArchiveScrobbles, saveArchive } from "@/lib/storage/archives";
import { clearImportCheckpoint, countImportPages, getImportJob, loadImportPages } from "@/lib/storage/checkpoint";
import { isStorageAvailable, keyForUsername, type ImportJob } from "@/lib/storage/db";
import { rememberUsername } from "@/lib/storage/preferences";
import type { ArchiveMeta, ImportProgress, ProfileSummary, Scrobble } from "@/lib/types";

export type Phase = "idle" | "loading" | "importing" | "interrupted" | "ready" | "error";

export interface LoadedArchive {
  index: ArchiveIndex;
  meta: ArchiveMeta;
  /** True when this exact archive is stored in this browser's IndexedDB. */
  saved: boolean;
}

export interface Interruption {
  /** Why it stopped. Null when an unfinished import from an earlier visit was found. */
  reason: AppError | null;
  pagesDone: number;
  totalPages: number;
  total: number;
  job: ImportJob;
}

export type Freshness =
  | { state: "checking" }
  | { state: "current" }
  | { state: "outdated"; newScrobbles: number }
  | { state: "unknown" };

export interface Notice {
  id: number;
  tone: "success" | "error" | "info";
  text: string;
}

export interface SavingProgress {
  saved: number;
  total: number;
}

interface ArchiveContextValue {
  phase: Phase;
  username: string | null;
  data: LoadedArchive | null;
  freshness: Freshness;
  task: "import" | "update" | null;
  progress: ImportProgress | null;
  loadingText: string;
  interruption: Interruption | null;
  error: AppError | null;
  notice: Notice | null;
  saving: SavingProgress | null;
  storageAvailable: boolean | null;
  open: (username: string, options?: { thenUpdate?: boolean }) => void;
  retry: () => void;
  cancel: () => void;
  resume: () => void;
  startOver: () => void;
  usePartial: () => void;
  update: () => void;
  save: () => void;
  deleteSaved: () => void;
  dismissNotice: () => void;
  /** Called by the archives page after it changes storage directly (delete, import file). */
  forget: (username?: string) => void;
}

const ArchiveContext = createContext<ArchiveContextValue | null>(null);

const nowSec = () => Math.floor(Date.now() / 1000);
const nextFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 20));

const emptyProgress = (): ImportProgress => ({
  stage: "starting",
  scrobblesRetrieved: 0,
  totalScrobbles: null,
  pagesDone: 0,
  totalPages: null,
  currentPage: 0,
  statusText: "Contacting Last.fm…",
  startedAt: Date.now(),
  resumedPages: 0,
  retryInSec: null,
});

export function ArchiveProvider({ children }: { children: ReactNode }) {
  const [phase, setPhaseState] = useState<Phase>("idle");
  const [username, setUsername] = useState<string | null>(null);
  const [data, setDataState] = useState<LoadedArchive | null>(null);
  const [freshness, setFreshness] = useState<Freshness>({ state: "unknown" });
  const [task, setTask] = useState<"import" | "update" | null>(null);
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [loadingText, setLoadingText] = useState("");
  const [interruption, setInterruption] = useState<Interruption | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [saving, setSaving] = useState<SavingProgress | null>(null);
  const [storageAvailable, setStorageAvailable] = useState<boolean | null>(null);

  // Refs hold the "current truth" for async code, which would otherwise see stale state.
  const phaseRef = useRef<Phase>("idle");
  const dataRef = useRef<LoadedArchive | null>(null);
  const keyRef = useRef<string | null>(null);
  const runRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const storageOkRef = useRef(false);
  const interruptedPagesRef = useRef<Map<number, Scrobble[]> | null>(null);
  const noticeId = useRef(0);
  const autoUpdateKeyRef = useRef<string | null>(null);
  const updateRef = useRef<() => void>(() => undefined);

  const setPhase = useCallback((next: Phase) => {
    phaseRef.current = next;
    setPhaseState(next);
  }, []);
  const setData = useCallback((next: LoadedArchive | null) => {
    dataRef.current = next;
    setDataState(next);
  }, []);
  const pushNotice = useCallback((tone: Notice["tone"], text: string) => {
    setNotice({ id: ++noticeId.current, tone, text });
  }, []);

  /* ------------------------------------------------------------------ freshness */

  const checkFreshness = useCallback(async (loaded: LoadedArchive, run: number) => {
    setFreshness({ state: "checking" });
    const lastTs = loaded.meta.lastScrobbleTs;
    if (lastTs === null) return setFreshness({ state: "unknown" });
    // Ask Last.fm how many scrobbles exist from the last archived second onwards, minus the ones we already hold at that second.
    const total = await fetchWindowTotal(loaded.meta.username, { from: Math.max(0, lastTs - 1) });
    if (runRef.current !== run) return;
    if (total === null) return setFreshness({ state: "unknown" });
    const held = scrobblesAtBoundary(loaded.index.scrobbles, lastTs).length;
    const fresh = Math.max(0, total - held);
    setFreshness(fresh === 0 ? { state: "current" } : { state: "outdated", newScrobbles: fresh });
  }, []);

  /* --------------------------------------------------------------- full import */

  const runFullImport = useCallback(
    async (profile: ProfileSummary, resumeJob: ImportJob | null, run: number) => {
      const controller = new AbortController();
      abortRef.current = controller;
      const alive = () => runRef.current === run;
      setError(null);
      setInterruption(null);
      setTask("import");
      setProgress(emptyProgress());
      setPhase("importing");

      const initialPages = interruptedPagesRef.current ?? undefined;
      interruptedPagesRef.current = null;
      const to = resumeJob?.to ?? nowSec();

      try {
        const outcome = await importScrobbles({
          username: profile.name,
          to,
          signal: controller.signal,
          onProgress: (p) => alive() && setProgress(p),
          checkpoint: storageOkRef.current,
          resumeJob,
          initialPages,
          profile,
        });
        if (!alive()) return;
        if (outcome.scrobbles.length === 0) throw new AppError("no_scrobbles");

        const meta = buildMeta(profile.name, outcome.scrobbles, {
          completeness: outcome.completeness,
          reportedTotal: outcome.reportedTotal,
          skippedEntries: outcome.skippedEntries,
          profile,
        });
        const index = buildArchiveIndex(profile.name, outcome.scrobbles);
        setData({ index, meta, saved: false });
        setFreshness({ state: "current" });
        rememberUsername(profile.name);
        setTask(null);
        setProgress(null);
        setPhase("ready");
      } catch (e) {
        if (!alive()) return;
        setTask(null);
        setProgress(null);
        if (e instanceof ImportInterrupted) {
          interruptedPagesRef.current = e.snapshot.pages;
          setInterruption({
            reason: e.reason,
            pagesDone: e.snapshot.pages.size,
            totalPages: e.snapshot.totalPages,
            total: e.snapshot.total,
            job: {
              key: keyForUsername(profile.name),
              username: profile.name,
              to: e.snapshot.to,
              total: e.snapshot.total,
              totalPages: e.snapshot.totalPages,
              skippedEntries: e.snapshot.skippedEntries,
              startedAt: Date.now(),
              profile,
            },
          });
          setPhase("interrupted");
        } else {
          setError(e instanceof AppError ? e : new AppError("unavailable"));
          setPhase("error");
        }
      }
    },
    [setData, setPhase],
  );

  /* ------------------------------------------------------------------- opening */

  const loadSaved = useCallback(
    async (meta: ArchiveMeta, run: number) => {
      const alive = () => runRef.current === run;
      const scrobbles = await loadArchiveScrobbles(meta, (n) => {
        if (alive()) setLoadingText(`Loading ${formatNumber(n)} of ${formatNumber(meta.scrobbleCount)} scrobbles from this device…`);
      });
      if (!alive()) return;
      setLoadingText("Preparing your statistics…");
      await nextFrame();
      const index = buildArchiveIndex(meta.username, scrobbles);
      const loaded: LoadedArchive = { index, meta, saved: true };
      setData(loaded);
      rememberUsername(meta.username);
      setPhase("ready");
      if (autoUpdateKeyRef.current === meta.key) {
        // The Archives page asked to open this archive and update it straight away.
        autoUpdateKeyRef.current = null;
        setTimeout(() => updateRef.current(), 0);
      } else {
        void checkFreshness(loaded, run);
      }
    },
    [checkFreshness, setData, setPhase],
  );

  const begin = useCallback(
    async (rawName: string) => {
      const name = rawName.trim();
      abortRef.current?.abort();
      const run = ++runRef.current;
      const alive = () => runRef.current === run;
      keyRef.current = keyForUsername(name);
      interruptedPagesRef.current = null;
      setUsername(name);
      setData(null);
      setError(null);
      setInterruption(null);
      setProgress(null);
      setTask(null);
      setNotice(null);
      setFreshness({ state: "unknown" });
      setLoadingText("Checking this browser for a saved archive…");
      setPhase("loading");

      try {
        if (!isValidUsername(name)) throw new AppError("invalid_username");
        const storageOk = await isStorageAvailable();
        if (!alive()) return;
        storageOkRef.current = storageOk;
        setStorageAvailable(storageOk);

        if (storageOk) {
          const meta = await getArchiveMeta(name);
          if (!alive()) return;
          if (meta) return await loadSaved(meta, run);

          const job = await getImportJob(name);
          if (!alive()) return;
          if (job) {
            const pagesDone = await countImportPages(name);
            if (!alive()) return;
            setInterruption({ reason: null, pagesDone, totalPages: job.totalPages, total: job.total, job });
            setPhase("interrupted");
            return;
          }
        }

        setLoadingText("Looking up the Last.fm account…");
        const controller = new AbortController();
        abortRef.current = controller;
        const profile = await fetchProfile(name, controller.signal);
        if (!alive()) return;
        await runFullImport(profile, null, run);
      } catch (e) {
        if (!alive()) return;
        setError(e instanceof AppError ? e : new AppError("unavailable"));
        setPhase("error");
      }
    },
    [loadSaved, runFullImport, setData, setPhase],
  );

  const open = useCallback(
    (name: string, options?: { thenUpdate?: boolean }) => {
      const key = keyForUsername(name);
      if (options?.thenUpdate) {
        if (keyRef.current === key && phaseRef.current === "ready") return updateRef.current();
        autoUpdateKeyRef.current = key;
      }
      // Already opened (or opening) this user: do nothing. This also absorbs React StrictMode's double effect.
      if (keyRef.current === key && phaseRef.current !== "error" && phaseRef.current !== "idle") return;
      void begin(name);
    },
    [begin],
  );

  const retry = useCallback(() => {
    if (username) void begin(username);
  }, [begin, username]);

  /* ------------------------------------------------------ interruption actions */

  const resume = useCallback(() => {
    const current = interruption;
    if (!current) return;
    const run = ++runRef.current;
    void (async () => {
      try {
        // Re-check the account: it validates the name again and refreshes profile details.
        const profile = current.job.profile ?? (await fetchProfile(current.job.username));
        if (runRef.current !== run) return;
        await runFullImport(profile, current.job, run);
      } catch (e) {
        if (runRef.current !== run) return;
        setError(e instanceof AppError ? e : new AppError("unavailable"));
        setPhase("error");
      }
    })();
  }, [interruption, runFullImport, setPhase]);

  const startOver = useCallback(() => {
    const name = username;
    if (!name) return;
    void (async () => {
      interruptedPagesRef.current = null;
      if (storageOkRef.current) await clearImportCheckpoint(name).catch(() => undefined);
      keyRef.current = null; // allow begin() to proceed even though the same user is open
      void begin(name);
    })();
  }, [begin, username]);

  const usePartial = useCallback(() => {
    const current = interruption;
    if (!current) return;
    void (async () => {
      try {
        const pages = interruptedPagesRef.current ?? (await loadImportPages(current.job.username));
        const { scrobbles, pageCount } = contiguousPrefix(pages);
        if (pageCount === 0) {
          pushNotice("error", "No complete pages were retrieved yet, so there's nothing to use.");
          return;
        }
        const meta = buildMeta(current.job.username, scrobbles, {
          completeness: "partial",
          reportedTotal: current.total,
          skippedEntries: current.job.skippedEntries,
          profile: current.job.profile,
        });
        const index = buildArchiveIndex(meta.username, scrobbles);
        interruptedPagesRef.current = null;
        if (storageOkRef.current) await clearImportCheckpoint(meta.username).catch(() => undefined);
        setData({ index, meta, saved: false });
        setInterruption(null);
        setFreshness({ state: "unknown" });
        setPhase("ready");
      } catch (e) {
        pushNotice("error", describeError(e).message);
      }
    })();
  }, [interruption, pushNotice, setData, setPhase]);

  const cancel = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  /* -------------------------------------------------------------------- update */

  const update = useCallback(() => {
    const current = dataRef.current;
    if (!current || phaseRef.current !== "ready") return;
    const run = runRef.current;
    const controller = new AbortController();
    abortRef.current = controller;
    setTask("update");
    setProgress(emptyProgress());
    setNotice(null);

    void (async () => {
      const { meta, index } = current;
      const lastTs = meta.lastScrobbleTs ?? 0;
      const to = nowSec();
      try {
        // Ask for everything from one second before our newest scrobble, so no boundary scrobble can slip through.
        const outcome = await importScrobbles({
          username: meta.username,
          from: Math.max(0, lastTs - 1),
          to,
          signal: controller.signal,
          onProgress: (p) => runRef.current === run && setProgress(p),
          checkpoint: false,
          profile: meta.profile,
        });
        const fresh = selectNewScrobbles(lastTs, scrobblesAtBoundary(index.scrobbles, lastTs), outcome.scrobbles);
        if (runRef.current !== run) return;

        if (fresh.length === 0) {
          setFreshness({ state: "current" });
          pushNotice("info", "Already up to date. Last.fm has no newer scrobbles.");
        } else {
          const merged = index.scrobbles.concat(fresh);
          // Re-verify against Last.fm's own total, unless this archive is already known to be partial.
          let completeness = meta.completeness;
          let reportedTotal = meta.reportedTotal;
          if (completeness !== "partial") {
            const total = await fetchWindowTotal(meta.username, { to }, controller.signal);
            if (total !== null) {
              reportedTotal = total;
              completeness = merged.length === total ? "complete" : "discrepancy";
            }
          }
          const updates: Partial<ArchiveMeta> = { completeness, reportedTotal, skippedEntries: meta.skippedEntries + outcome.skippedEntries };
          const nextMeta: ArchiveMeta = current.saved
            ? await appendToArchive(meta, fresh, updates)
            : {
                ...meta,
                ...updates,
                updatedAt: Date.now(),
                scrobbleCount: merged.length,
                lastScrobbleTs: fresh[fresh.length - 1].ts,
              };
          if (runRef.current !== run) return;
          setData({ index: buildArchiveIndex(meta.username, merged), meta: nextMeta, saved: current.saved });
          setFreshness({ state: "current" });
          pushNotice("success", `Added ${formatNumber(fresh.length)} new scrobble${fresh.length === 1 ? "" : "s"}.`);
        }
      } catch (e) {
        if (runRef.current !== run) return;
        const reason = e instanceof ImportInterrupted ? e.reason : e;
        if (reason instanceof AppError && reason.kind === "cancelled") pushNotice("info", "Update cancelled. Your archive is unchanged.");
        else pushNotice("error", `Update failed: ${describeError(reason).message} Your archive is unchanged.`);
      } finally {
        if (runRef.current === run) {
          setTask(null);
          setProgress(null);
        }
      }
    })();
  }, [pushNotice, setData]);

  updateRef.current = update;

  /* ------------------------------------------------------------- save / delete */

  const save = useCallback(() => {
    const current = dataRef.current;
    if (!current || current.saved) return;
    setSaving({ saved: 0, total: current.meta.scrobbleCount });
    void (async () => {
      try {
        await saveArchive(current.meta, current.index.scrobbles, (saved) => setSaving({ saved, total: current.meta.scrobbleCount }));
        storageOkRef.current = true;
        setStorageAvailable(true);
        if (dataRef.current?.index === current.index) setData({ ...current, saved: true });
        pushNotice("success", "Archive saved to this device. It will load instantly next time.");
      } catch (e) {
        pushNotice("error", `${describeError(e).title}. ${describeError(e).hint ?? ""}`.trim());
      } finally {
        setSaving(null);
      }
    })();
  }, [pushNotice, setData]);

  const deleteSaved = useCallback(() => {
    const current = dataRef.current;
    if (!current) return;
    void (async () => {
      try {
        await deleteArchive(current.meta.username);
        if (dataRef.current?.index === current.index) setData({ ...current, saved: false });
        pushNotice("info", "Deleted from this device. You can still explore it until you leave, and save it again.");
      } catch (e) {
        pushNotice("error", describeError(e).message);
      }
    })();
  }, [pushNotice, setData]);

  const forget = useCallback(
    (name?: string) => {
      // Storage was changed from the Archives page. If it affects the open user, drop the in-memory copy.
      if (!name || keyRef.current === keyForUsername(name)) {
        abortRef.current?.abort();
        runRef.current++;
        keyRef.current = null;
        setData(null);
        setPhase("idle");
      }
    },
    [setData, setPhase],
  );

  const dismissNotice = useCallback(() => setNotice(null), []);

  // Keep the update/import abort controller from outliving the provider.
  useEffect(() => () => abortRef.current?.abort(), []);

  const value = useMemo<ArchiveContextValue>(
    () => ({
      phase, username, data, freshness, task, progress, loadingText, interruption, error, notice, saving, storageAvailable,
      open, retry, cancel, resume, startOver, usePartial, update, save, deleteSaved, dismissNotice, forget,
    }),
    [phase, username, data, freshness, task, progress, loadingText, interruption, error, notice, saving, storageAvailable,
      open, retry, cancel, resume, startOver, usePartial, update, save, deleteSaved, dismissNotice, forget],
  );

  return <ArchiveContext.Provider value={value}>{children}</ArchiveContext.Provider>;
}

export function useArchive(): ArchiveContextValue {
  const context = useContext(ArchiveContext);
  if (!context) throw new Error("useArchive must be used inside <ArchiveProvider>");
  return context;
}

/** For pages rendered only when an archive is ready. */
export function useReadyArchive(): LoadedArchive {
  const { data } = useArchive();
  if (!data) throw new Error("useReadyArchive was used before an archive was ready");
  return data;
}
