/**
 * The ArchiveIndex is how every calculation reads the scrobble archive.
 *
 * It is built ONCE per archive from the raw scrobbles (the single source of truth).
 * It gives each distinct artist/track/album a small integer id and stores parallel typed arrays
 * (one entry per scrobble, in time order). Counting "plays per artist between time A and B"
 * then becomes a very fast loop over a slice of an integer array, so rankings stay instant
 * even with several hundred thousand scrobbles.
 *
 * Nothing here is imported from Last.fm as a ranking. It is all derived from scrobbles.
 */
import type { Scrobble } from "../types";

export const NO_ALBUM = -1;

export interface ArtistEntity {
  name: string;
  /** Lower-cased, trimmed name used for matching and searching. */
  lower: string;
  mbid?: string;
  /** Best artwork we can derive: the art of the artist's most-scrobbled release. */
  art: string | null;
}

export interface AlbumEntity {
  title: string;
  lower: string;
  artistId: number;
  art: string | null;
  mbid?: string;
}

export interface TrackEntity {
  name: string;
  lower: string;
  artistId: number;
  /** Album of the first scrobble that had one, or NO_ALBUM. */
  albumId: number;
  art: string | null;
  mbid?: string;
}

export interface ArchiveIndex {
  username: string;
  size: number;
  /** The original scrobbles, ascending by timestamp. Row i matches element i of every typed array. */
  scrobbles: Scrobble[];
  ts: Uint32Array;
  trackIds: Uint32Array;
  artistIds: Uint32Array;
  /** NO_ALBUM (-1) when the scrobble has no album. */
  albumIds: Int32Array;
  tracks: TrackEntity[];
  artists: ArtistEntity[];
  albums: AlbumEntity[];
}

const SEP = "\u0001";

function isSortedAscending(scrobbles: Scrobble[]): boolean {
  for (let i = 1; i < scrobbles.length; i++) {
    if (scrobbles[i].ts < scrobbles[i - 1].ts) return false;
  }
  return true;
}

/**
 * Identity rules (the same ones Last.fm itself uses, case-insensitively):
 *  - artist  = artist name
 *  - track   = MusicBrainz track id when present, otherwise artist name + track name
 *              (a track on a single and an album counts as one track)
 *  - album   = artist name + album title (getRecentTracks gives no album artist,
 *              so compilation albums are split per track artist)
 */
export function buildArchiveIndex(username: string, input: Scrobble[]): ArchiveIndex {
  const scrobbles = isSortedAscending(input) ? input : [...input].sort((a, b) => a.ts - b.ts);
  const n = scrobbles.length;

  const ts = new Uint32Array(n);
  const trackIds = new Uint32Array(n);
  const artistIds = new Uint32Array(n);
  const albumIds = new Int32Array(n);

  const artists: ArtistEntity[] = [];
  const albums: AlbumEntity[] = [];
  const tracks: TrackEntity[] = [];
  const artistMap = new Map<string, number>();
  const albumMap = new Map<string, number>();
  const trackMap = new Map<string, number>();
  const trackMbidMap = new Map<string, number>();
  const albumCounts: number[] = [];

  for (let i = 0; i < n; i++) {
    const s = scrobbles[i];
    ts[i] = s.ts;

    const artistLower = s.artist.trim().toLowerCase();
    let artistId = artistMap.get(artistLower);
    if (artistId === undefined) {
      artistId = artists.length;
      artistMap.set(artistLower, artistId);
      artists.push({ name: s.artist, lower: artistLower, mbid: s.artistMbid, art: null });
    } else if (s.artistMbid && !artists[artistId].mbid) {
      artists[artistId].mbid = s.artistMbid;
    }

    let albumId = NO_ALBUM;
    if (s.album) {
      const albumLower = s.album.trim().toLowerCase();
      const albumKey = artistLower + SEP + albumLower;
      const existing = albumMap.get(albumKey);
      if (existing === undefined) {
        albumId = albums.length;
        albumMap.set(albumKey, albumId);
        albums.push({ title: s.album, lower: albumLower, artistId, art: s.art, mbid: s.albumMbid });
        albumCounts.push(0);
      } else {
        albumId = existing;
        const album = albums[albumId];
        if (!album.art && s.art) album.art = s.art;
        if (!album.mbid && s.albumMbid) album.mbid = s.albumMbid;
      }
      albumCounts[albumId]++;
    }

    const trackLower = s.track.trim().toLowerCase();
    const trackKey = artistLower + SEP + trackLower;
    // Identity: a MusicBrainz id wins when present; otherwise artist + title (case-insensitive).
    // A scrobble with an id that also matches an existing name joins that track, so ids and names never split one track in two.
    let trackId = s.trackMbid ? trackMbidMap.get(s.trackMbid) : undefined;
    if (trackId === undefined) trackId = trackMap.get(trackKey);
    if (trackId === undefined) {
      trackId = tracks.length;
      tracks.push({ name: s.track, lower: trackLower, artistId, albumId, art: s.art, mbid: s.trackMbid });
    } else {
      const track = tracks[trackId];
      if (!track.art && s.art) track.art = s.art;
      if (track.albumId === NO_ALBUM && albumId !== NO_ALBUM) track.albumId = albumId;
      if (!track.mbid && s.trackMbid) track.mbid = s.trackMbid;
    }
    if (!trackMap.has(trackKey)) trackMap.set(trackKey, trackId);
    if (s.trackMbid && !trackMbidMap.has(s.trackMbid)) trackMbidMap.set(s.trackMbid, trackId);

    trackIds[i] = trackId;
    artistIds[i] = artistId;
    albumIds[i] = albumId;
  }

  // Last.fm no longer provides artist photos, so we borrow the artwork of each
  // artist's most-scrobbled release. (Shown as a visual cue; documented in the README.)
  const bestCount = new Uint32Array(artists.length);
  for (let a = 0; a < albums.length; a++) {
    const album = albums[a];
    if (!album.art) continue;
    if (albumCounts[a] > bestCount[album.artistId]) {
      bestCount[album.artistId] = albumCounts[a];
      artists[album.artistId].art = album.art;
    }
  }

  return { username, size: n, scrobbles, ts, trackIds, artistIds, albumIds, tracks, artists, albums };
}
