/** Saving, loading, updating and deleting scrobble archives in IndexedDB. */
import { AppError } from "../errors";
import { ARCHIVE_SCHEMA_VERSION, type ArchiveMeta, type Scrobble } from "../types";
import { CHUNK_SIZE, getDb, keyForUsername, toStorageError, type ChunkRecord } from "./db";

export async function listArchives(): Promise<ArchiveMeta[]> {
  try {
    const db = await getDb();
    const all = await db.getAll("archives");
    return all.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch (error) {
    throw toStorageError(error);
  }
}

export async function getArchiveMeta(username: string): Promise<ArchiveMeta | null> {
  try {
    const db = await getDb();
    return (await db.get("archives", keyForUsername(username))) ?? null;
  } catch (error) {
    throw toStorageError(error);
  }
}

/** Reads every chunk back into one ascending array. Reports progress as scrobbles loaded. */
export async function loadArchiveScrobbles(meta: ArchiveMeta, onProgress?: (loaded: number) => void): Promise<Scrobble[]> {
  try {
    const db = await getDb();
    const scrobbles: Scrobble[] = [];
    for (let index = 0; index < meta.chunkCount; index++) {
      const chunk = await db.get("chunks", [meta.key, index]);
      if (!chunk) throw new AppError("corrupted_archive", `Chunk ${index} is missing`);
      for (const scrobble of chunk.scrobbles) scrobbles.push(scrobble);
      onProgress?.(scrobbles.length);
    }
    if (scrobbles.length !== meta.scrobbleCount) {
      throw new AppError("corrupted_archive", `Expected ${meta.scrobbleCount} scrobbles, found ${scrobbles.length}`);
    }
    return scrobbles;
  } catch (error) {
    throw error instanceof AppError ? error : toStorageError(error);
  }
}

async function deleteChunks(key: string): Promise<void> {
  const db = await getDb();
  await db.delete("chunks", IDBKeyRange.bound([key, 0], [key, Number.MAX_SAFE_INTEGER]));
}

/** Builds the metadata record for a set of ascending scrobbles. */
export function buildMeta(
  username: string,
  scrobbles: Scrobble[],
  extras: Pick<ArchiveMeta, "completeness" | "reportedTotal" | "skippedEntries" | "profile"> & { createdAt?: number },
): ArchiveMeta {
  const now = Date.now();
  return {
    key: keyForUsername(username),
    username,
    schemaVersion: ARCHIVE_SCHEMA_VERSION,
    createdAt: extras.createdAt ?? now,
    updatedAt: now,
    scrobbleCount: scrobbles.length,
    firstScrobbleTs: scrobbles.length ? scrobbles[0].ts : null,
    lastScrobbleTs: scrobbles.length ? scrobbles[scrobbles.length - 1].ts : null,
    chunkCount: Math.ceil(scrobbles.length / CHUNK_SIZE),
    completeness: extras.completeness,
    reportedTotal: extras.reportedTotal,
    skippedEntries: extras.skippedEntries,
    profile: extras.profile,
  };
}

/**
 * Writes a whole archive. The metadata record is written LAST, so if something fails halfway
 * (for example the disk fills up) no half-written archive ever shows up in the archive list.
 */
export async function saveArchive(meta: ArchiveMeta, scrobbles: Scrobble[], onProgress?: (saved: number) => void): Promise<void> {
  try {
    const db = await getDb();
    await db.delete("archives", meta.key);
    await deleteChunks(meta.key);
    for (let index = 0; index * CHUNK_SIZE < scrobbles.length; index++) {
      const record: ChunkRecord = { key: meta.key, index, scrobbles: scrobbles.slice(index * CHUNK_SIZE, (index + 1) * CHUNK_SIZE) };
      await db.put("chunks", record);
      onProgress?.(Math.min(scrobbles.length, (index + 1) * CHUNK_SIZE));
    }
    await db.put("archives", meta);
  } catch (error) {
    // Don't leave orphaned chunks behind after a failed save.
    try {
      await deleteChunks(meta.key);
    } catch {
      /* ignore cleanup failure */
    }
    throw toStorageError(error);
  }
}

/** Appends newer scrobbles (already ascending, already de-duplicated) to a saved archive. */
export async function appendToArchive(meta: ArchiveMeta, newScrobbles: Scrobble[], updates: Partial<ArchiveMeta>): Promise<ArchiveMeta> {
  try {
    const db = await getDb();
    const tx = db.transaction(["chunks", "archives"], "readwrite");
    const chunks = tx.objectStore("chunks");

    // Continue filling the last chunk if it has room; otherwise start a fresh one.
    let chunkIndex = Math.max(0, meta.chunkCount - 1);
    const lastChunk = meta.chunkCount > 0 ? await chunks.get([meta.key, chunkIndex]) : undefined;
    let buffer: Scrobble[] = [];
    if (lastChunk && lastChunk.scrobbles.length < CHUNK_SIZE) buffer = [...lastChunk.scrobbles];
    else if (lastChunk) chunkIndex = meta.chunkCount;
    for (const scrobble of newScrobbles) {
      buffer.push(scrobble);
      if (buffer.length === CHUNK_SIZE) {
        await chunks.put({ key: meta.key, index: chunkIndex, scrobbles: buffer });
        buffer = [];
        chunkIndex++;
      }
    }
    if (buffer.length > 0) await chunks.put({ key: meta.key, index: chunkIndex, scrobbles: buffer });

    const total = meta.scrobbleCount + newScrobbles.length;
    const next: ArchiveMeta = {
      ...meta,
      ...updates,
      updatedAt: Date.now(),
      scrobbleCount: total,
      firstScrobbleTs: meta.firstScrobbleTs ?? (newScrobbles[0]?.ts ?? null),
      lastScrobbleTs: newScrobbles.length ? newScrobbles[newScrobbles.length - 1].ts : meta.lastScrobbleTs,
      chunkCount: Math.ceil(total / CHUNK_SIZE),
    };
    await tx.objectStore("archives").put(next);
    await tx.done;
    return next;
  } catch (error) {
    throw toStorageError(error);
  }
}

export async function updateArchiveMeta(meta: ArchiveMeta): Promise<void> {
  try {
    const db = await getDb();
    await db.put("archives", meta);
  } catch (error) {
    throw toStorageError(error);
  }
}

export async function deleteArchive(username: string): Promise<void> {
  try {
    const key = keyForUsername(username);
    const db = await getDb();
    await db.delete("archives", key);
    await deleteChunks(key);
  } catch (error) {
    throw toStorageError(error);
  }
}

/** Removes everything Liner stored in IndexedDB: all archives and unfinished imports. */
export async function deleteAllData(): Promise<void> {
  try {
    const db = await getDb();
    const tx = db.transaction(["archives", "chunks", "importJobs", "importPages"], "readwrite");
    await Promise.all([
      tx.objectStore("archives").clear(),
      tx.objectStore("chunks").clear(),
      tx.objectStore("importJobs").clear(),
      tx.objectStore("importPages").clear(),
    ]);
    await tx.done;
  } catch (error) {
    throw toStorageError(error);
  }
}

/** Browser's own estimate of how much storage Liner uses (not available everywhere). */
export async function estimateStorage(): Promise<{ usage: number; quota: number } | null> {
  try {
    if (typeof navigator === "undefined" || !navigator.storage?.estimate) return null;
    const { usage, quota } = await navigator.storage.estimate();
    return usage !== undefined && quota !== undefined ? { usage, quota } : null;
  } catch {
    return null;
  }
}
