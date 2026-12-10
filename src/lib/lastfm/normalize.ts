/**
 * Turns raw Last.fm JSON into our own consistent shapes.
 *
 * Pure functions with no network access, so they are easy to test.
 * Last.fm's JSON has many quirks (numbers as strings, "#text" keys, a lone track
 * returned as an object instead of an array…), which are all handled here and nowhere else.
 */
import { AppError } from "../errors";
import type { ProfileSummary, Scrobble } from "../types";

type Json = Record<string, unknown>;

const isRecord = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);

const asString = (value: unknown): string => (typeof value === "string" ? value : typeof value === "number" ? String(value) : "");

const asNumber = (value: unknown): number | null => {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  return Number.isFinite(n) ? n : null;
};

/** Last.fm sends objects like {"#text": "Name", "mbid": "…"}; with extended=1 it uses {"name": "Name"}. */
function textOf(value: unknown): string {
  if (isRecord(value)) return asString(value["#text"] ?? value.name).trim();
  return asString(value).trim();
}

function mbidOf(value: unknown): string | undefined {
  if (!isRecord(value)) return undefined;
  const mbid = asString(value.mbid).trim();
  return mbid || undefined;
}

/** Last.fm's grey "no artwork" star image. */
const PLACEHOLDER_ART = "2a96cbd8b46e442fc41c2b86b821562f";

/**
 * Picks the largest available image and reduces it to its 32-character hash.
 * Storing the hash instead of the full URL makes a 300,000-scrobble archive much smaller.
 */
export function extractArtHash(images: unknown): string | null {
  if (!Array.isArray(images)) return null;
  for (let i = images.length - 1; i >= 0; i--) {
    const entry = images[i];
    const url = isRecord(entry) ? asString(entry["#text"]) : "";
    if (!url) continue;
    if (url.includes(PLACEHOLDER_ART)) return null;
    const match = /\/([0-9a-f]{32})(?:\.\w+)?$/.exec(url);
    return match ? match[1] : url;
  }
  return null;
}

export interface RecentTracksPage {
  page: number;
  totalPages: number;
  /** Total scrobbles Last.fm reports for this query (the from/to window). */
  total: number;
  scrobbles: Scrobble[];
  /** Entries without a usable timestamp or name. These are NOT counted as scrobbles. */
  skippedEntries: number;
  nowPlayingSkipped: number;
}

export function normalizeRecentTracks(raw: unknown, username: string): RecentTracksPage {
  if (!isRecord(raw) || !isRecord(raw.recenttracks)) {
    throw new AppError("invalid_response", "Missing recenttracks in response");
  }
  const container = raw.recenttracks;
  const attr = isRecord(container["@attr"]) ? container["@attr"] : {};
  const listRaw = container.track;
  const list: unknown[] = Array.isArray(listRaw) ? listRaw : isRecord(listRaw) ? [listRaw] : [];

  const scrobbles: Scrobble[] = [];
  let skippedEntries = 0;
  let nowPlayingSkipped = 0;

  for (const item of list) {
    if (!isRecord(item)) {
      skippedEntries++;
      continue;
    }
    // The currently playing track is not a historical scrobble. Never count it.
    const itemAttr = isRecord(item["@attr"]) ? item["@attr"] : null;
    if (itemAttr && asString(itemAttr.nowplaying) === "true") {
      nowPlayingSkipped++;
      continue;
    }
    const ts = isRecord(item.date) ? asNumber(item.date.uts) : null;
    const track = asString(item.name).trim();
    const artist = textOf(item.artist);
    if (ts === null || ts <= 0 || !track || !artist) {
      skippedEntries++;
      continue;
    }
    const album = textOf(item.album);
    const scrobble: Scrobble = {
      username,
      ts: Math.floor(ts),
      track,
      artist,
      album: album || null,
      art: extractArtHash(item.image),
    };
    const trackMbid = asString(item.mbid).trim();
    if (trackMbid) scrobble.trackMbid = trackMbid;
    const artistMbid = mbidOf(item.artist);
    if (artistMbid) scrobble.artistMbid = artistMbid;
    const albumMbid = mbidOf(item.album);
    if (albumMbid) scrobble.albumMbid = albumMbid;
    scrobbles.push(scrobble);
  }

  return {
    page: asNumber(attr.page) ?? 1,
    totalPages: asNumber(attr.totalPages) ?? 0,
    total: asNumber(attr.total) ?? 0,
    scrobbles,
    skippedEntries,
    nowPlayingSkipped,
  };
}

export function normalizeProfile(raw: unknown): ProfileSummary {
  if (!isRecord(raw) || !isRecord(raw.user)) throw new AppError("invalid_response", "Missing user in response");
  const user = raw.user;
  const name = asString(user.name).trim();
  if (!name) throw new AppError("invalid_response", "User has no name");

  let avatar: string | null = null;
  if (Array.isArray(user.image)) {
    for (let i = user.image.length - 1; i >= 0; i--) {
      const entry = user.image[i];
      const url = isRecord(entry) ? asString(entry["#text"]) : "";
      if (url) {
        avatar = url;
        break;
      }
    }
  }
  const registered = isRecord(user.registered) ? asNumber(user.registered.unixtime) : null;
  return {
    name,
    realname: asString(user.realname).trim() || null,
    url: asString(user.url) || `https://www.last.fm/user/${encodeURIComponent(name)}`,
    avatar,
    playcount: asNumber(user.playcount),
    registered,
  };
}
