/**
 * Core data types shared by every layer (API, storage, calculations, UI).
 *
 * THE central rule of this project: the only thing we ever import is
 * individual scrobbles. Every ranking, chart and statistic is calculated from them.
 */

/** One listening event. A track played 500 times is 500 of these. */
export interface Scrobble {
  /** Last.fm username (canonical casing) this scrobble belongs to. */
  username: string;
  /** Unix timestamp in seconds (UTC) of when the track was played. */
  ts: number;
  track: string;
  artist: string;
  /** Album title, or null when Last.fm has none for this scrobble. */
  album: string | null;
  /**
   * Artwork reference: a 32-character Last.fm image hash (preferred, keeps archives small)
   * or a full URL when the hash could not be extracted. Null when there is no artwork.
   */
  art: string | null;
  trackMbid?: string;
  artistMbid?: string;
  albumMbid?: string;
}

/**
 * Limitations of user.getRecentTracks worth knowing:
 *  - it does not return the album artist, so albums are identified by (artist, title);
 *  - it does not return track duration;
 *  - it does not say which player produced the scrobble.
 * We therefore do not store or display those things.
 */

export type Completeness =
  /** Every page was fetched and the count matches what Last.fm reported. */
  | "complete"
  /** Every page was fetched, but the count differs from what Last.fm reported. */
  | "discrepancy"
  /** Only part of the history was retrieved. */
  | "partial";

/** Small public profile information from user.getInfo. */
export interface ProfileSummary {
  name: string;
  realname: string | null;
  url: string;
  avatar: string | null;
  /** Total playcount shown on the Last.fm profile (informational; may differ from the scrobble count). */
  playcount: number | null;
  /** Unix seconds when the account was created. */
  registered: number | null;
}

/** Everything we remember about a saved (or in-memory) archive, apart from the scrobbles themselves. */
export interface ArchiveMeta {
  /** Lower-case username; the storage key. */
  key: string;
  /** Username with Last.fm's canonical casing. */
  username: string;
  schemaVersion: number;
  /** Milliseconds since epoch. */
  createdAt: number;
  updatedAt: number;
  scrobbleCount: number;
  /** Timestamps (unix seconds) of the oldest and newest archived scrobbles. */
  firstScrobbleTs: number | null;
  lastScrobbleTs: number | null;
  chunkCount: number;
  completeness: Completeness;
  /** The total Last.fm reported when the archive was last verified. */
  reportedTotal: number | null;
  /** Entries Last.fm returned that we could not use (no timestamp or no name). */
  skippedEntries: number;
  profile: ProfileSummary | null;
}

export const ARCHIVE_SCHEMA_VERSION = 1;

export type ImportStage = "starting" | "fetching" | "waiting" | "finalizing";

/** Live progress of an import or update, shown on the import screen. */
export interface ImportProgress {
  stage: ImportStage;
  scrobblesRetrieved: number;
  /** Last.fm's reported total for this import window; null until the first page arrives. */
  totalScrobbles: number | null;
  pagesDone: number;
  totalPages: number | null;
  /** Highest page number requested so far. */
  currentPage: number;
  statusText: string;
  startedAt: number;
  /** Pages restored from an earlier, interrupted attempt. */
  resumedPages: number;
  /** Seconds until the next retry when stage is "waiting". */
  retryInSec: number | null;
}
