/**
 * Duplicate handling when UPDATING an archive.
 *
 * Problem: several scrobbles can share one timestamp (second precision), and we ask Last.fm for
 * "everything from the last archived timestamp onwards", so the newest scrobbles we already have
 * come back again. We must drop those, but NOT drop a genuine repeat listen.
 *
 * Solution: scrobbles strictly newer than the archive are always new. For scrobbles at exactly the
 * boundary timestamp, we count how many of each (track, artist, album) we already hold, and only
 * skip that many. If the incoming data holds more of them than we do, the extras are real.
 */
import type { Scrobble } from "../types";

const keyOf = (s: Scrobble) => `${s.track}\u0001${s.artist}\u0001${s.album ?? ""}`;

/** The archived scrobbles that share the newest timestamp. `archive` must be ascending. */
export function scrobblesAtBoundary(archive: Scrobble[], lastTs: number): Scrobble[] {
  const result: Scrobble[] = [];
  for (let i = archive.length - 1; i >= 0 && archive[i].ts === lastTs; i--) result.push(archive[i]);
  return result;
}

/**
 * Returns only the incoming scrobbles that are not already in the archive.
 * Anything older than lastTs is ignored (we already have that part of history).
 * Incoming order is preserved.
 */
export function selectNewScrobbles(lastTs: number, boundaryScrobbles: Scrobble[], incoming: Scrobble[]): Scrobble[] {
  const alreadyHeld = new Map<string, number>();
  for (const s of boundaryScrobbles) alreadyHeld.set(keyOf(s), (alreadyHeld.get(keyOf(s)) ?? 0) + 1);

  const fresh: Scrobble[] = [];
  for (const s of incoming) {
    if (s.ts < lastTs) continue;
    if (s.ts === lastTs) {
      const held = alreadyHeld.get(keyOf(s)) ?? 0;
      if (held > 0) {
        alreadyHeld.set(keyOf(s), held - 1);
        continue;
      }
    }
    fresh.push(s);
  }
  return fresh;
}
