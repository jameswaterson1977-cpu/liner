/**
 * Exporting an archive to a .json file and importing one back.
 *
 * File layout:
 *   { "format": "liner-archive", "version": 1, "exportedAt": …, "meta": {…}, "scrobbles": [ row, row, … ] }
 * where each row is a compact array:
 *   [ts, track, artist, album|null, art|null, trackMbid|null, artistMbid|null, albumMbid|null]
 */
import { AppError } from "../errors";
import { ARCHIVE_SCHEMA_VERSION, type ArchiveMeta, type Completeness, type Scrobble } from "../types";
import { isValidUsername } from "../format";
import { buildMeta } from "./archives";

export const EXPORT_FORMAT = "liner-archive";

type Row = [number, string, string, string | null, string | null, string | null, string | null, string | null];

function toRow(s: Scrobble): Row {
  return [s.ts, s.track, s.artist, s.album, s.art, s.trackMbid ?? null, s.artistMbid ?? null, s.albumMbid ?? null];
}

export function buildExportBlob(meta: ArchiveMeta, scrobbles: Scrobble[]): Blob {
  const header = JSON.stringify({ format: EXPORT_FORMAT, version: ARCHIVE_SCHEMA_VERSION, exportedAt: new Date().toISOString(), meta });
  // Build the file in pieces so we never create one gigantic string.
  const parts: string[] = [header.slice(0, -1) + ',"scrobbles":['];
  const BATCH = 5000;
  for (let i = 0; i < scrobbles.length; i += BATCH) {
    const rows = scrobbles.slice(i, i + BATCH).map((s) => JSON.stringify(toRow(s)));
    parts.push((i > 0 ? "," : "") + rows.join(","));
  }
  parts.push("]}");
  return new Blob(parts, { type: "application/json" });
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const isString = (v: unknown): v is string => typeof v === "string";
const optionalString = (v: unknown): v is string | null | undefined => v === null || v === undefined || typeof v === "string";

export interface ParsedArchiveFile {
  meta: ArchiveMeta;
  scrobbles: Scrobble[];
}

/** Reads and strictly validates an exported archive. Throws AppError("invalid_archive") with a clear reason. */
export async function parseArchiveFile(file: File): Promise<ParsedArchiveFile> {
  let data: unknown;
  try {
    data = JSON.parse(await file.text());
  } catch {
    throw new AppError("invalid_archive", "The file isn't valid JSON.");
  }
  if (typeof data !== "object" || data === null) throw new AppError("invalid_archive", "The file has no archive inside it.");
  const record = data as Record<string, unknown>;

  if (record.format !== EXPORT_FORMAT) throw new AppError("invalid_archive", "This file wasn't exported by Liner.");
  if (typeof record.version !== "number" || record.version > ARCHIVE_SCHEMA_VERSION) {
    throw new AppError("invalid_archive", "This archive was made by a newer version of Liner and can't be read yet.");
  }
  const rawMeta = record.meta as Partial<ArchiveMeta> | undefined;
  const username = rawMeta?.username;
  if (!isString(username) || !isValidUsername(username)) throw new AppError("invalid_archive", "The archive doesn't name a valid Last.fm user.");
  if (!Array.isArray(record.scrobbles)) throw new AppError("invalid_archive", "The archive has no scrobbles list.");

  const scrobbles: Scrobble[] = [];
  for (let i = 0; i < record.scrobbles.length; i++) {
    const row: unknown = record.scrobbles[i];
    if (
      !Array.isArray(row) ||
      typeof row[0] !== "number" ||
      !Number.isFinite(row[0]) ||
      row[0] <= 0 ||
      !isString(row[1]) ||
      !isString(row[2]) ||
      !row[1] ||
      !row[2] ||
      !optionalString(row[3]) ||
      !optionalString(row[4]) ||
      !optionalString(row[5]) ||
      !optionalString(row[6]) ||
      !optionalString(row[7])
    ) {
      throw new AppError("invalid_archive", `Scrobble number ${i + 1} is malformed, so the file may be damaged.`);
    }
    const scrobble: Scrobble = { username, ts: Math.floor(row[0]), track: row[1], artist: row[2], album: row[3] || null, art: row[4] || null };
    if (row[5]) scrobble.trackMbid = row[5];
    if (row[6]) scrobble.artistMbid = row[6];
    if (row[7]) scrobble.albumMbid = row[7];
    scrobbles.push(scrobble);
  }
  if (scrobbles.length === 0) throw new AppError("invalid_archive", "The archive contains no scrobbles.");
  for (let i = 1; i < scrobbles.length; i++) {
    if (scrobbles[i].ts < scrobbles[i - 1].ts) {
      scrobbles.sort((a, b) => a.ts - b.ts); // stable sort keeps same-second order
      break;
    }
  }

  const completeness: Completeness =
    rawMeta?.completeness === "complete" || rawMeta?.completeness === "discrepancy" || rawMeta?.completeness === "partial" ? rawMeta.completeness : "partial";
  const meta = buildMeta(username, scrobbles, {
    completeness,
    reportedTotal: typeof rawMeta?.reportedTotal === "number" ? rawMeta.reportedTotal : null,
    skippedEntries: typeof rawMeta?.skippedEntries === "number" ? rawMeta.skippedEntries : 0,
    profile: rawMeta?.profile ?? null,
    createdAt: typeof rawMeta?.createdAt === "number" ? rawMeta.createdAt : undefined,
  });
  return { meta, scrobbles };
}
