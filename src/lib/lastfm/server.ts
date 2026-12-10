/**
 * SERVER-SIDE ONLY. Talks to the official Last.fm API.
 *
 * The API key lives in process.env and is added here, on the server.
 * It is never sent to the browser and never appears in any URL the frontend builds.
 */
import { AppError } from "../errors";

if (typeof window !== "undefined") {
  throw new Error("lib/lastfm/server.ts must never be imported into browser code.");
}

const OFFICIAL_ENDPOINT = "https://ws.audioscrobbler.com/2.0/";
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_ATTEMPTS = 3;

type Params = Record<string, string | number | undefined>;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Maps Last.fm's numeric error codes (https://www.last.fm/api/errorcodes) to our error kinds. */
function errorFromLastfmCode(code: number, message: string): AppError {
  switch (code) {
    case 6: // Invalid parameters; for user.* methods this means the user does not exist
      return new AppError("user_not_found", message);
    case 17: // Login required: the user's recent tracks are private
      return new AppError("private_history", message);
    case 29: // Rate limit exceeded
      return new AppError("rate_limited", message, { retryAfterSec: 5 });
    case 10: // Invalid API key
    case 26: // Suspended API key
    case 9: // Invalid session key
      return new AppError("config", message, { retryable: false });
    case 2: // Invalid service
    case 3: // Invalid method
    case 5: // Invalid format
      return new AppError("invalid_response", message, { retryable: false });
    default: // 8 (operation failed), 11 (offline), 16 (temporary error), anything else
      return new AppError("unavailable", message);
  }
}

/** Calls one Last.fm method and returns the parsed JSON body. Retries temporary failures. */
export async function lastfmRequest(method: string, params: Params): Promise<unknown> {
  const apiKey = process.env.LASTFM_API_KEY;
  if (!apiKey || apiKey.startsWith("your_")) {
    throw new AppError("config", "LASTFM_API_KEY is not set", { retryable: false });
  }
  const endpoint = process.env.LASTFM_API_BASE || OFFICIAL_ENDPOINT;

  const query = new URLSearchParams({ method, api_key: apiKey, format: "json" });
  for (const [name, value] of Object.entries(params)) {
    if (value !== undefined) query.set(name, String(value));
  }
  const url = `${endpoint}?${query.toString()}`;

  let lastError: AppError = new AppError("unavailable");
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const response = await fetch(url, {
        cache: "no-store",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        headers: { "User-Agent": "Liner/1.0 (personal listening statistics)" },
      });

      if (response.status === 429) {
        lastError = new AppError("rate_limited", "HTTP 429", { retryAfterSec: Number(response.headers.get("retry-after")) || 5 });
      } else if (response.status >= 500) {
        lastError = new AppError("unavailable", `HTTP ${response.status}`);
      } else {
        let body: unknown;
        try {
          body = await response.json();
        } catch {
          throw new AppError("invalid_response", "Response was not JSON");
        }
        if (typeof body === "object" && body !== null && "error" in body) {
          const { error, message } = body as { error: unknown; message?: unknown };
          lastError = errorFromLastfmCode(Number(error), typeof message === "string" ? message : "Last.fm error");
        } else if (!response.ok) {
          lastError = new AppError("unavailable", `HTTP ${response.status}`);
        } else {
          return body;
        }
      }
    } catch (error) {
      if (error instanceof AppError) {
        lastError = error;
      } else {
        // Timeout or connection failure between our server and Last.fm
        lastError = new AppError("unavailable", "Could not reach Last.fm");
      }
    }

    if (!lastError.retryable || attempt === MAX_ATTEMPTS) break;
    await sleep(600 * 2 ** (attempt - 1));
  }
  throw lastError;
}
