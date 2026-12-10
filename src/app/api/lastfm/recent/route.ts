import type { NextRequest } from "next/server";
import { lastfmRequest } from "@/lib/lastfm/server";
import { normalizeRecentTracks } from "@/lib/lastfm/normalize";
import { errorResponse, okResponse, readInteger, readUsername } from "@/lib/lastfm/routeHelpers";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * GET /api/lastfm/recent?username=…&page=1&limit=200&from=…&to=…
 *
 * One page of individual scrobbles from user.getRecentTracks, normalised.
 * `from` and `to` (unix seconds) let the browser pin an import to a fixed time window so
 * pagination stays stable even if the user scrobbles new tracks mid-import.
 */
export async function GET(request: NextRequest) {
  try {
    const params = request.nextUrl.searchParams;
    const username = readUsername(params);
    const page = readInteger(params, "page", { min: 1, max: 1_000_000 }) ?? 1;
    const limit = readInteger(params, "limit", { min: 1, max: 200 }) ?? 200;
    const from = readInteger(params, "from", { min: 0, max: 4_102_444_800 });
    const to = readInteger(params, "to", { min: 0, max: 4_102_444_800 });

    const raw = await lastfmRequest("user.getRecentTracks", { user: username, page, limit, from, to, extended: 0 });
    return okResponse(normalizeRecentTracks(raw, username));
  } catch (error) {
    return errorResponse(error);
  }
}
