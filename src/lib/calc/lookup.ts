/** Finding tracks again from a URL (so song pages can be bookmarked and shared). */
import type { ArchiveIndex } from "./archiveIndex";
import { memo } from "./cache";

const SEP = "\u0001";

function tables(index: ArchiveIndex) {
  return memo(index, "trackLookup", () => {
    const byMbid = new Map<string, number>();
    const byName = new Map<string, number>();
    index.tracks.forEach((t, id) => {
      if (t.mbid && !byMbid.has(t.mbid)) byMbid.set(t.mbid, id);
      const key = index.artists[t.artistId].lower + SEP + t.lower;
      if (!byName.has(key)) byName.set(key, id);
    });
    return { byMbid, byName };
  });
}

export function findTrackId(index: ArchiveIndex, ref: { mbid?: string | null; artist?: string | null; track?: string | null }): number | null {
  const { byMbid, byName } = tables(index);
  if (ref.mbid && byMbid.has(ref.mbid)) return byMbid.get(ref.mbid)!;
  if (ref.artist && ref.track) return byName.get(ref.artist.trim().toLowerCase() + SEP + ref.track.trim().toLowerCase()) ?? null;
  return null;
}

/** Query string that identifies a track: its MusicBrainz id when known, otherwise artist + title. */
export function trackQuery(index: ArchiveIndex, id: number): string {
  const t = index.tracks[id];
  return t.mbid ? new URLSearchParams({ mbid: t.mbid, artist: index.artists[t.artistId].name, track: t.name }).toString() : new URLSearchParams({ artist: index.artists[t.artistId].name, track: t.name }).toString();
}

export function searchTracks(index: ArchiveIndex, text: string, limit = 8): number[] {
  const needle = text.trim().toLowerCase();
  if (!needle) return [];
  const found: number[] = [];
  for (let id = 0; id < index.tracks.length && found.length < 400; id++) {
    const t = index.tracks[id];
    if (t.lower.includes(needle) || index.artists[t.artistId].lower.includes(needle)) found.push(id);
  }
  return found.slice(0, limit);
}
