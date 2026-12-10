"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useArchive } from "@/context/ArchiveContext";
import { AppError, describeError } from "@/lib/errors";
import { formatBytes, formatDate, formatDateMs, formatNumber } from "@/lib/format";
import { deleteAllData, deleteArchive, estimateStorage, listArchives, loadArchiveScrobbles, saveArchive } from "@/lib/storage/archives";
import { isStorageAvailable } from "@/lib/storage/db";
import { buildExportBlob, downloadBlob, parseArchiveFile, type ParsedArchiveFile } from "@/lib/storage/exportImport";
import { clearPreferences } from "@/lib/storage/preferences";
import type { ArchiveMeta } from "@/lib/types";
import { EmptyState, PageHeader, Skeleton } from "@/components/ui/Controls";

type Message = { tone: "success" | "error"; text: string };

export function ArchiveManager() {
  const router = useRouter();
  const archive = useArchive();
  const [archives, setArchives] = useState<ArchiveMeta[] | null>(null);
  const [storageOk, setStorageOk] = useState<boolean | null>(null);
  const [usage, setUsage] = useState<{ usage: number; quota: number } | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const [pendingImport, setPendingImport] = useState<ParsedArchiveFile | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    const ok = await isStorageAvailable();
    setStorageOk(ok);
    if (!ok) return setArchives([]);
    try {
      setArchives(await listArchives());
      setUsage(await estimateStorage());
    } catch (e) {
      setArchives([]);
      setMessage({ tone: "error", text: describeError(e).message });
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const fail = (e: unknown) => setMessage({ tone: "error", text: `${describeError(e).title}. ${describeError(e).hint ?? describeError(e).message}` });

  async function exportArchive(meta: ArchiveMeta) {
    setBusy(`export:${meta.key}`);
    try {
      const scrobbles = await loadArchiveScrobbles(meta);
      downloadBlob(buildExportBlob(meta, scrobbles), `liner-${meta.username}-${new Date().toISOString().slice(0, 10)}.json`);
      setMessage({ tone: "success", text: `Exported ${formatNumber(scrobbles.length)} scrobbles for ${meta.username}.` });
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  }

  async function remove(meta: ArchiveMeta) {
    setBusy(`delete:${meta.key}`);
    try {
      await deleteArchive(meta.username);
      archive.forget(meta.username);
      setConfirmDelete(null);
      setMessage({ tone: "success", text: `Deleted ${meta.username}'s archive from this device.` });
      await refresh();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  }

  async function removeEverything() {
    setBusy("all");
    try {
      await deleteAllData();
      clearPreferences();
      archive.forget();
      setConfirmAll(false);
      setMessage({ tone: "success", text: "Everything Liner stored in this browser has been deleted." });
      await refresh();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  }

  async function chooseFile(file: File | undefined) {
    if (!file) return;
    setBusy("import");
    setMessage(null);
    try {
      const parsed = await parseArchiveFile(file);
      if (archives?.some((a) => a.key === parsed.meta.key)) setPendingImport(parsed); // never overwrite silently
      else await commitImport(parsed);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function commitImport(parsed: ParsedArchiveFile) {
    setBusy("import");
    try {
      await saveArchive(parsed.meta, parsed.scrobbles);
      archive.forget(parsed.meta.username);
      setPendingImport(null);
      setMessage({ tone: "success", text: `Imported ${formatNumber(parsed.scrobbles.length)} scrobbles for ${parsed.meta.username}.` });
      await refresh();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <PageHeader
        title="Archives"
        description="Archives are the complete scrobble histories saved in this browser. They never leave your device, and there is no account."
      />

      {message && (
        <p role={message.tone === "error" ? "alert" : "status"} className={`mb-6 rounded border px-4 py-3 text-sm ${message.tone === "error" ? "border-rose/40 bg-rose/5" : "border-cobalt/30 bg-cobalt-soft"}`}>
          {message.text}
        </p>
      )}

      {storageOk === false && (
        <div className="panel mb-6 p-5">
          <p className="font-display text-lg font-bold">{describeError(new AppError("storage_unavailable")).title}</p>
          <p className="mt-1 text-sm text-muted">{describeError(new AppError("storage_unavailable")).message} {describeError(new AppError("storage_unavailable")).hint}</p>
        </div>
      )}

      {archives === null ? (
        <Skeleton className="h-32" />
      ) : archives.length === 0 ? (
        storageOk !== false && (
          <EmptyState title="No saved archives yet">
            Import a Last.fm account from the <Link href="/" className="underline">homepage</Link>, then choose “Save archive to this device”.
          </EmptyState>
        )
      ) : (
        <ul className="space-y-4">
          {archives.map((meta) => (
            <li key={meta.key} className="panel p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="font-display text-2xl font-bold">{meta.username}</h2>
                  <p className="mt-1 text-sm">
                    <strong>{formatNumber(meta.scrobbleCount)}</strong> scrobbles
                    {meta.firstScrobbleTs && meta.lastScrobbleTs ? `, ${formatDate(meta.firstScrobbleTs)} to ${formatDate(meta.lastScrobbleTs)}` : ""}
                  </p>
                  <p className="mt-1 text-sm text-muted">
                    Created {formatDateMs(meta.createdAt)}. Last updated {formatDateMs(meta.updatedAt)}.{" "}
                    {meta.completeness === "complete" && "Complete: matches the total Last.fm reported."}
                    {meta.completeness === "partial" && "Incomplete: only part of the history was retrieved."}
                    {meta.completeness === "discrepancy" && "Every page was retrieved, but the count differs from Last.fm's total."}
                  </p>
                  <p className="mt-1 text-sm text-muted">Newest saved scrobble: {meta.lastScrobbleTs ? formatDate(meta.lastScrobbleTs) : "none"}. Open it to see whether Last.fm has newer ones.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Link href={`/u/${encodeURIComponent(meta.username)}`} className="btn btn-primary">
                    Load
                  </Link>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      archive.open(meta.username, { thenUpdate: true });
                      router.push(`/u/${encodeURIComponent(meta.username)}`);
                    }}
                  >
                    Update
                  </button>
                  <button type="button" className="btn" disabled={busy !== null} onClick={() => exportArchive(meta)}>
                    {busy === `export:${meta.key}` ? "Preparing…" : "Export"}
                  </button>
                  {confirmDelete === meta.key ? (
                    <>
                      <button type="button" className="btn btn-danger" disabled={busy !== null} onClick={() => remove(meta)}>
                        Confirm delete
                      </button>
                      <button type="button" className="btn btn-quiet" onClick={() => setConfirmDelete(null)}>
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button type="button" className="btn btn-danger" onClick={() => setConfirmDelete(meta.key)}>
                      Delete
                    </button>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {pendingImport && (
        <div className="panel mt-6 border-lemon p-5" role="alertdialog" aria-label="Replace existing archive?">
          <p className="font-display text-lg font-bold">Replace {pendingImport.meta.username}&apos;s saved archive?</p>
          <p className="mt-1 text-sm text-muted">
            The file holds {formatNumber(pendingImport.scrobbles.length)} scrobbles. The archive already saved on this device will be overwritten. Export it first if you want to keep it.
          </p>
          <div className="mt-4 flex gap-3">
            <button type="button" className="btn btn-primary" onClick={() => commitImport(pendingImport)} disabled={busy !== null}>
              Replace saved archive
            </button>
            <button type="button" className="btn" onClick={() => setPendingImport(null)}>
              Keep the saved one
            </button>
          </div>
        </div>
      )}

      <section className="panel mt-8 p-5">
        <h2 className="section-title">Import an exported archive</h2>
        <p className="mt-1 text-sm text-muted">Choose a .json file previously exported from Liner. It is checked carefully before anything is saved.</p>
        <input ref={fileInput} type="file" accept=".json,application/json" className="mt-4 block text-sm" disabled={busy !== null || storageOk === false} onChange={(e) => chooseFile(e.target.files?.[0])} aria-label="Archive file" />
      </section>

      <section className="panel mt-4 p-5">
        <h2 className="section-title">Privacy and storage</h2>
        <p className="mt-1 text-sm text-muted">
          Your listening history is stored only in this browser (IndexedDB). It is never sent to a database. Last.fm is only contacted to download scrobbles. Recently used usernames and small settings are kept in LocalStorage.
        </p>
        {usage && (
          <p className="mt-3 text-sm">
            This site uses about {formatBytes(usage.usage)} of the {formatBytes(usage.quota)} your browser allows.
          </p>
        )}
        <div className="mt-4">
          {confirmAll ? (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm">Delete every archive, unfinished import and setting?</span>
              <button type="button" className="btn btn-danger" disabled={busy !== null} onClick={removeEverything}>
                Yes, delete everything
              </button>
              <button type="button" className="btn btn-quiet" onClick={() => setConfirmAll(false)}>
                Cancel
              </button>
            </div>
          ) : (
            <button type="button" className="btn btn-danger" onClick={() => setConfirmAll(true)}>
              Delete all locally stored information
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
