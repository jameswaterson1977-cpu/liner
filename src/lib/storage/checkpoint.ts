/**
 * Checkpoints for unfinished imports.
 *
 * While a full import runs, every downloaded page is also written here. If the connection drops,
 * the tab closes or the user cancels, the next attempt reads these pages and only fetches the missing ones.
 * Everything is deleted once the import finishes or the user discards it.
 */
import { getDb, keyForUsername, toStorageError, type ImportJob } from "./db";
import type { Scrobble } from "../types";

export async function getImportJob(username: string): Promise<ImportJob | null> {
  try {
    const db = await getDb();
    return (await db.get("importJobs", keyForUsername(username))) ?? null;
  } catch (error) {
    throw toStorageError(error);
  }
}

export async function saveImportJob(job: ImportJob): Promise<void> {
  const db = await getDb();
  await db.put("importJobs", job);
}

export async function saveImportPage(key: string, page: number, scrobbles: Scrobble[]): Promise<void> {
  const db = await getDb();
  await db.put("importPages", { key, page, scrobbles });
}

/** All pages saved so far for an unfinished import, keyed by page number. */
export async function loadImportPages(username: string): Promise<Map<number, Scrobble[]>> {
  try {
    const key = keyForUsername(username);
    const db = await getDb();
    const records = await db.getAll("importPages", IDBKeyRange.bound([key, 0], [key, Number.MAX_SAFE_INTEGER]));
    return new Map(records.map((record) => [record.page, record.scrobbles]));
  } catch (error) {
    throw toStorageError(error);
  }
}

export async function countImportPages(username: string): Promise<number> {
  try {
    const key = keyForUsername(username);
    const db = await getDb();
    return await db.count("importPages", IDBKeyRange.bound([key, 0], [key, Number.MAX_SAFE_INTEGER]));
  } catch (error) {
    throw toStorageError(error);
  }
}

export async function clearImportCheckpoint(username: string): Promise<void> {
  try {
    const key = keyForUsername(username);
    const db = await getDb();
    await db.delete("importJobs", key);
    await db.delete("importPages", IDBKeyRange.bound([key, 0], [key, Number.MAX_SAFE_INTEGER]));
  } catch (error) {
    throw toStorageError(error);
  }
}
