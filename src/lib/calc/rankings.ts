/**
 * Track, artist and album rankings, all calculated by counting individual scrobbles.
 *
 * Ranks use "competition ranking": tied items share a rank and the next rank is skipped (1, 2, 2, 4).
 * Ties are ordered by first appearance in the archive, which keeps results stable between renders.
 */
import type { ArchiveIndex } from "./archiveIndex";
import { memo } from "./cache";
import type { IndexRange } from "./periods";

export type EntityKind = "tracks" | "artists" | "albums";

export interface RankedEntry {
  /** Index into index.tracks / index.artists / index.albums. */
  id: number;
  count: number;
  rank: number;
}

export interface Ranking {
  entries: RankedEntry[];
  /** Scrobbles in the range (every scrobble counts toward tracks and artists). */
  totalScrobbles: number;
  /** Scrobbles that contribute to this ranking (for albums: only those with an album). */
  coveredScrobbles: number;
}

/** Counts how often each id occurs in ids[lo..hi). Negative ids (no album) are skipped. */
function countIds(ids: ArrayLike<number>, range: IndexRange, size: number): Uint32Array {
  const counts = new Uint32Array(size);
  for (let i = range.lo; i < range.hi; i++) {
    const id = ids[i];
    if (id >= 0) counts[id]++;
  }
  return counts;
}

export function rankCounts(counts: Uint32Array, totalScrobbles: number): Ranking {
  const ids: number[] = [];
  let covered = 0;
  for (let id = 0; id < counts.length; id++) {
    if (counts[id] > 0) {
      ids.push(id);
      covered += counts[id];
    }
  }
  ids.sort((a, b) => counts[b] - counts[a] || a - b);

  const entries: RankedEntry[] = new Array(ids.length);
  let rank = 1;
  for (let position = 0; position < ids.length; position++) {
    if (position > 0 && counts[ids[position]] < counts[ids[position - 1]]) rank = position + 1;
    entries[position] = { id: ids[position], count: counts[ids[position]], rank };
  }
  return { entries, totalScrobbles, coveredScrobbles: covered };
}

export function rankTracks(index: ArchiveIndex, range: IndexRange): Ranking {
  return rankCounts(countIds(index.trackIds, range, index.tracks.length), range.hi - range.lo);
}

export function rankArtists(index: ArchiveIndex, range: IndexRange): Ranking {
  return rankCounts(countIds(index.artistIds, range, index.artists.length), range.hi - range.lo);
}

export function rankAlbums(index: ArchiveIndex, range: IndexRange): Ranking {
  return rankCounts(countIds(index.albumIds, range, index.albums.length), range.hi - range.lo);
}

export function rankEntity(index: ArchiveIndex, kind: EntityKind, range: IndexRange): Ranking {
  if (kind === "tracks") return rankTracks(index, range);
  if (kind === "artists") return rankArtists(index, range);
  return rankAlbums(index, range);
}

/** The all-time ranking, cached per archive. Used by statistics and insights. */
export function getOverallRanking(index: ArchiveIndex, kind: EntityKind): Ranking {
  return memo(index, `overall:${kind}`, () => rankEntity(index, kind, { lo: 0, hi: index.size }));
}
