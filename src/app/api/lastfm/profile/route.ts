import type { NextRequest } from "next/server";
import { lastfmRequest } from "@/lib/lastfm/server";
import { normalizeProfile } from "@/lib/lastfm/normalize";
import { errorResponse, okResponse, readUsername } from "@/lib/lastfm/routeHelpers";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** GET /api/lastfm/profile?username=… → validates the user exists and returns basic profile info. */
export async function GET(request: NextRequest) {
  try {
    const username = readUsername(request.nextUrl.searchParams);
    const raw = await lastfmRequest("user.getInfo", { user: username });
    return okResponse(normalizeProfile(raw));
  } catch (error) {
    return errorResponse(error);
  }
}
