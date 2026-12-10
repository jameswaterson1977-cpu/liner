/** Shared helpers for the /api/lastfm/* route handlers. */
import { NextResponse } from "next/server";
import { AppError, toErrorPayload } from "../errors";
import { isValidUsername } from "../format";

const STATUS_BY_KIND: Partial<Record<AppError["kind"], number>> = {
  invalid_username: 400,
  user_not_found: 404,
  private_history: 403,
  rate_limited: 429,
  unavailable: 502,
  invalid_response: 502,
  config: 500,
};

export function errorResponse(error: unknown): NextResponse {
  const appError = error instanceof AppError ? error : new AppError("unavailable", "Unexpected server error");
  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  if (appError.kind === "rate_limited" && appError.retryAfterSec) headers["Retry-After"] = String(appError.retryAfterSec);
  return NextResponse.json({ ok: false, error: toErrorPayload(appError) }, { status: STATUS_BY_KIND[appError.kind] ?? 500, headers });
}

export function okResponse(data: unknown): NextResponse {
  return NextResponse.json({ ok: true, data }, { headers: { "Cache-Control": "no-store" } });
}

export function readUsername(params: URLSearchParams): string {
  const username = (params.get("username") ?? "").trim();
  if (!isValidUsername(username)) throw new AppError("invalid_username", "Invalid username", { retryable: false });
  return username;
}

/** Reads an optional integer query parameter within [min, max]. */
export function readInteger(params: URLSearchParams, name: string, options: { min: number; max: number }): number | undefined {
  const raw = params.get(name);
  if (raw === null || raw === "") return undefined;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < options.min || value > options.max) {
    throw new AppError("invalid_response", `Invalid ${name}`, { retryable: false });
  }
  return value;
}
