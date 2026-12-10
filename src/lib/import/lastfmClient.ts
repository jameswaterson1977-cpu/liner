/**
 * Browser-side client for OUR API routes (/api/lastfm/*).
 *
 * The browser never talks to Last.fm directly and never sees the API key.
 * This module adds the things the browser is good at: cancelling, retrying with backoff,
 * and turning failures into AppError values.
 */
import { AppError, fromErrorPayload, type ErrorPayload } from "../errors";
import type { ProfileSummary } from "../types";
import type { RecentTracksPage } from "../lastfm/normalize";

const MAX_ATTEMPTS = 5;

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new AppError("cancelled"));
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new AppError("cancelled"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

type Envelope<T> = { ok: true; data: T } | { ok: false; error: ErrorPayload };

/** One request, no retries. Throws AppError. */
async function requestOnce<T>(path: string, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, { signal, cache: "no-store" });
  } catch (error) {
    if (signal?.aborted) throw new AppError("cancelled");
    void error;
    throw new AppError("network");
  }
  let body: Envelope<T>;
  try {
    body = (await response.json()) as Envelope<T>;
  } catch {
    throw new AppError("unavailable", `HTTP ${response.status}`);
  }
  if (!body || typeof body !== "object" || !("ok" in body)) throw new AppError("invalid_response");
  if (!body.ok) throw fromErrorPayload(body.error);
  return body.data;
}

export interface RetryInfo {
  attempt: number;
  waitSec: number;
  error: AppError;
}

/** Retries temporary failures (network, rate limit, Last.fm hiccups) with exponential backoff. */
async function requestWithRetry<T>(path: string, signal: AbortSignal | undefined, onRetry?: (info: RetryInfo) => void): Promise<T> {
  let lastError: AppError = new AppError("unavailable");
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      return await requestOnce<T>(path, signal);
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      if (error.kind === "cancelled" || !error.retryable) throw error;
      lastError = error;
      if (attempt === MAX_ATTEMPTS) break;
      const waitSec = Math.max(error.retryAfterSec ?? 0, 2 ** (attempt - 1)) + Math.random();
      onRetry?.({ attempt, waitSec, error });
      await sleep(waitSec * 1000, signal);
    }
  }
  throw lastError;
}

export function fetchProfile(username: string, signal?: AbortSignal): Promise<ProfileSummary> {
  return requestWithRetry<ProfileSummary>(`/api/lastfm/profile?username=${encodeURIComponent(username)}`, signal);
}

export interface RecentPageRequest {
  username: string;
  page: number;
  limit?: number;
  from?: number;
  to?: number;
}

export function fetchRecentPage(request: RecentPageRequest, signal?: AbortSignal, onRetry?: (info: RetryInfo) => void): Promise<RecentTracksPage> {
  const params = new URLSearchParams({ username: request.username, page: String(request.page), limit: String(request.limit ?? 200) });
  if (request.from !== undefined) params.set("from", String(request.from));
  if (request.to !== undefined) params.set("to", String(request.to));
  return requestWithRetry<RecentTracksPage>(`/api/lastfm/recent?${params.toString()}`, signal, onRetry);
}
