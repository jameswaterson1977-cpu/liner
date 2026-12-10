/**
 * IndexedDB setup. Four object stores:
 *
 *  archives     one small record per saved username (ArchiveMeta)
 *  chunks       the scrobbles themselves, stored in blocks of CHUNK_SIZE (oldest first)
 *  importJobs   a checkpoint for an import that has not finished yet
 *  importPages  the pages already downloaded for that unfinished import
 *
 * WHY CHUNKS? One database row per scrobble would mean hundreds of thousands of tiny records,
 * which is slow to write and to read back. Blocks of 5,000 scrobbles are a good balance:
 * a big archive is only a few dozen reads, and appending new scrobbles rewrites at most one block.
 */
import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { AppError } from "../errors";
import type { ArchiveMeta, Scrobble } from "../types";

export const DB_NAME = "liner";
export const DB_VERSION = 1;
export const CHUNK_SIZE = 5000;

export interface ChunkRecord {
  key: string;
  index: number;
  scrobbles: Scrobble[];
}

/** Describes an import that is still in progress (or was interrupted). */
export interface ImportJob {
  key: string;
  username: string;
  /** Upper time bound (unix seconds) the whole import is pinned to. */
  to: number;
  total: number;
  totalPages: number;
  skippedEntries: number;
  startedAt: number;
  profile: ArchiveMeta["profile"];
}

export interface ImportPageRecord {
  key: string;
  page: number;
  scrobbles: Scrobble[];
}

interface LinerDB extends DBSchema {
  archives: { key: string; value: ArchiveMeta };
  chunks: { key: [string, number]; value: ChunkRecord };
  importJobs: { key: string; value: ImportJob };
  importPages: { key: [string, number]; value: ImportPageRecord };
}

let dbPromise: Promise<IDBPDatabase<LinerDB>> | null = null;

export function getDb(): Promise<IDBPDatabase<LinerDB>> {
  if (typeof indexedDB === "undefined") return Promise.reject(new AppError("storage_unavailable"));
  if (!dbPromise) {
    dbPromise = openDB<LinerDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        db.createObjectStore("archives", { keyPath: "key" });
        db.createObjectStore("chunks", { keyPath: ["key", "index"] });
        db.createObjectStore("importJobs", { keyPath: "key" });
        db.createObjectStore("importPages", { keyPath: ["key", "page"] });
      },
    }).catch((error) => {
      dbPromise = null; // allow a later retry
      throw toStorageError(error);
    });
  }
  return dbPromise;
}

/** True when this browser lets us use IndexedDB (it can be blocked in some private windows). */
export async function isStorageAvailable(): Promise<boolean> {
  try {
    await getDb();
    return true;
  } catch {
    return false;
  }
}

/** Converts low-level browser errors into our own error kinds. */
export function toStorageError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  const name = error instanceof DOMException || error instanceof Error ? error.name : "";
  if (name === "QuotaExceededError") return new AppError("storage_full");
  return new AppError("storage_unavailable");
}

export const keyForUsername = (username: string) => username.trim().toLowerCase();
