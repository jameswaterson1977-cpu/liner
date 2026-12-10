/**
 * GameData: everything the games need to know about an archive, derived from the raw scrobbles.
 * Built once per archive and cached. Games never read Last.fm or any other source.
 */
import type { ArchiveIndex } from "../calc/archiveIndex";
import { memo } from "../calc/cache";
import { getChartDatabase, scanCareer, type ChartDatabase, type Career } from "../calc/chartDatabase";
import type { EntityKind } from "../calc/rankings";

export type Kind = EntityKind;
export const KINDS: Kind[] = ["tracks", "artists", "albums"];
export const NOUN: Record<Kind, { one: string; many: string }> = {
  tracks: { one: "track", many: "tracks" },
  artists: { one: "artist", many: "artists" },
  albums: { one: "album", many: "albums" },
};

const DAY = 86400;

export interface GameData {
  index: ArchiveIndex;
  /** Newest scrobble. "Recent" windows end here, so games work even if you stopped scrobbling a while ago. */
  refTs: number;
  spanDays: number;
  count: Record<Kind, number>;
  total: Record<Kind, Uint32Array>;
  first: Record<Kind, Uint32Array>;
  last: Record<Kind, Uint32Array>;
  d7: Record<Kind, Uint32Array>;
  d30: Record<Kind, Uint32Array>;
}

export function idsOf(index: ArchiveIndex, kind: Kind): ArrayLike<number> {
  return kind === "tracks" ? index.trackIds : kind === "artists" ? index.artistIds : index.albumIds;
}

export function getGameData(index: ArchiveIndex): GameData {
  return memo(index, "gameData", () => {
    const count = { tracks: index.tracks.length, artists: index.artists.length, albums: index.albums.length };
    const mk = () => ({ tracks: new Uint32Array(count.tracks), artists: new Uint32Array(count.artists), albums: new Uint32Array(count.albums) });
    const total = mk(), first = mk(), last = mk(), d7 = mk(), d30 = mk();
    const refTs = index.size ? index.ts[index.size - 1] : 0;
    for (const kind of KINDS) {
      const ids = idsOf(index, kind);
      for (let i = 0; i < index.size; i++) {
        const id = ids[i];
        if (id < 0) continue;
        const ts = index.ts[i];
        total[kind][id]++;
        if (first[kind][id] === 0) first[kind][id] = ts;
        last[kind][id] = ts;
        if (ts >= refTs - 30 * DAY) d30[kind][id]++;
        if (ts >= refTs - 7 * DAY) d7[kind][id]++;
      }
    }
    return { index, refTs, spanDays: index.size ? Math.max(1, Math.round((refTs - index.ts[0]) / DAY) + 1) : 0, count, total, first, last, d7, d30 };
  });
}

export interface View {
  kind: Kind;
  id: number;
  title: string;
  subtitle: string | null;
  art: string | null;
}

export function view(data: GameData, kind: Kind, id: number): View {
  const { index } = data;
  if (kind === "tracks") {
    const t = index.tracks[id];
    return { kind, id, title: t.name, subtitle: index.artists[t.artistId].name, art: t.art ?? (t.albumId >= 0 ? index.albums[t.albumId].art : null) };
  }
  if (kind === "artists") {
    const a = index.artists[id];
    return { kind, id, title: a.name, subtitle: null, art: a.art };
  }
  const al = index.albums[id];
  return { kind, id, title: al.title, subtitle: index.artists[al.artistId].name, art: al.art };
}

export const label = (data: GameData, kind: Kind, id: number): string => {
  const v = view(data, kind, id);
  return v.subtitle ? `${v.title} by ${v.subtitle}` : v.title;
};

export function db(data: GameData, kind: Kind): ChartDatabase {
  return getChartDatabase(data.index, kind);
}
export function career(data: GameData, kind: Kind, id: number): Career | null {
  return scanCareer(db(data, kind), id, 100);
}

/** Ids with at least `minTotal` scrobbles, most played first. Cached. */
export function poolOf(data: GameData, kind: Kind, minTotal = 1): number[] {
  return memo(data.index, `pool:${kind}:${minTotal}`, () => {
    const t = data.total[kind];
    const ids: number[] = [];
    for (let id = 0; id < data.count[kind]; id++) if (t[id] >= minTotal) ids.push(id);
    return ids.sort((a, b) => t[b] - t[a] || a - b);
  });
}

export function dayStart(ts: number): number {
  const d = new Date(ts * 1000);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 1000;
}

/** Timestamp of the n-th scrobble (1-based) of an item, or null if it has fewer. */
export function nthScrobbleTs(data: GameData, kind: Kind, id: number, n: number): number | null {
  const ids = idsOf(data.index, kind);
  let seen = 0;
  for (let i = 0; i < data.index.size; i++) if (ids[i] === id && ++seen === n) return data.index.ts[i];
  return null;
}

/** First/last chart week in which an item ranked at or above `maxRank`. -1 if never. */
export function chartWeek(data: GameData, kind: Kind, id: number, maxRank: number, which: "first" | "last"): number {
  const d = db(data, kind);
  let found = -1;
  for (let k = d.entityOffsets[id]; k < d.entityOffsets[id + 1]; k++) {
    if (d.ranks[d.appPos[k]] <= maxRank) {
      if (which === "first") return d.appWeek[k];
      found = d.appWeek[k];
    }
  }
  return found;
}

export const fmtDate = (ts: number): string => new Date(ts * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
export const fmtMonth = (ts: number): string => new Date(ts * 1000).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
export const monthKey = (ts: number): string => {
  const d = new Date(ts * 1000);
  return `${d.getFullYear()}-${d.getMonth()}`;
};
