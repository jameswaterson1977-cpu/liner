/** All the ways something can go wrong, in terms a user can act on. */
export type ErrorKind =
  | "invalid_username"
  | "user_not_found"
  | "private_history"
  | "no_scrobbles"
  | "rate_limited"
  | "unavailable"
  | "network"
  | "invalid_response"
  | "config"
  | "cancelled"
  | "storage_unavailable"
  | "storage_full"
  | "invalid_archive"
  | "corrupted_archive";

export class AppError extends Error {
  readonly kind: ErrorKind;
  readonly retryable: boolean;
  readonly retryAfterSec?: number;

  constructor(kind: ErrorKind, message?: string, options?: { retryable?: boolean; retryAfterSec?: number }) {
    super(message ?? kind);
    this.name = "AppError";
    this.kind = kind;
    this.retryable = options?.retryable ?? (kind === "rate_limited" || kind === "unavailable" || kind === "network");
    this.retryAfterSec = options?.retryAfterSec;
  }
}

export interface ErrorCopy {
  title: string;
  message: string;
  /** What the person can do next. */
  hint?: string;
}

/** Turns any thrown value into friendly copy. Raw API responses are never shown as the main message. */
export function describeError(error: unknown): ErrorCopy {
  const kind: ErrorKind | null = error instanceof AppError ? error.kind : null;
  switch (kind) {
    case "invalid_username":
      return {
        title: "That doesn't look like a Last.fm username",
        message: "Usernames are 2 to 15 characters: letters, numbers, hyphens and underscores, starting with a letter.",
        hint: "Check the spelling and try again.",
      };
    case "user_not_found":
      return {
        title: "We couldn't find that Last.fm user",
        message: "Last.fm has no account with that username.",
        hint: "Check the spelling, or copy the name from the end of the profile URL (last.fm/user/…).",
      };
    case "private_history":
      return {
        title: "This listening history is private",
        message: "The account owner has hidden their recent listening, so Last.fm won't share individual scrobbles.",
        hint: "If this is your account, turn off “Hide recent listening information” in your Last.fm privacy settings, then try again.",
      };
    case "no_scrobbles":
      return {
        title: "No scrobbles to import",
        message: "This account exists, but Last.fm returned no listening history for it.",
        hint: "Once the account has scrobbled some music, come back and import again.",
      };
    case "rate_limited":
      return {
        title: "Last.fm asked us to slow down",
        message: "Too many requests were sent in a short time.",
        hint: "Wait a minute, then resume. Nothing you have already retrieved is lost.",
      };
    case "unavailable":
      return {
        title: "Last.fm isn't responding properly",
        message: "The Last.fm API is temporarily unavailable or returned an error.",
        hint: "Try again in a few minutes. Progress made so far is kept if your browser allows storage.",
      };
    case "network":
      return {
        title: "The connection was interrupted",
        message: "We couldn't reach the server. Your internet connection may have dropped.",
        hint: "Reconnect and resume. Pages already retrieved won't be fetched again.",
      };
    case "invalid_response":
      return {
        title: "Last.fm sent something unexpected",
        message: "The response wasn't in the format we expected, so we couldn't read it safely.",
        hint: "Try again. If it keeps happening, Last.fm may be having problems.",
      };
    case "config":
      return {
        title: "The site isn't configured yet",
        message: "The server is missing a valid Last.fm API key.",
        hint: "If you run this site, add LASTFM_API_KEY to .env.local (or your Vercel environment variables) and restart.",
      };
    case "cancelled":
      return { title: "Import cancelled", message: "You stopped the import before it finished." };
    case "storage_unavailable":
      return {
        title: "Your browser won't let us save data",
        message: "Browser storage (IndexedDB) is unavailable. This often happens in private windows or when site data is blocked.",
        hint: "You can still explore your history for this visit, but it won't be saved or resumable.",
      };
    case "storage_full":
      return {
        title: "Not enough storage space",
        message: "Your browser refused to store the archive because the storage quota is full.",
        hint: "Delete an archive you no longer need on the Archives page, or free up disk space, then try again.",
      };
    case "invalid_archive":
      return {
        title: "That isn't a valid Liner archive",
        message: error instanceof AppError ? error.message : "The file couldn't be read as an exported archive.",
        hint: "Choose a .json file exported from Liner's Archives page.",
      };
    case "corrupted_archive":
      return {
        title: "This archive looks corrupted",
        message: "Some of the saved data is missing or incompatible, so it can't be loaded safely.",
        hint: "Delete it on the Archives page and import the history again.",
      };
    default:
      return {
        title: "Something went wrong",
        message: "An unexpected problem stopped this action.",
        hint: "Try again. If it keeps happening, reload the page.",
      };
  }
}

/** The JSON shape our API routes use to report an error to the browser. */
export interface ErrorPayload {
  kind: ErrorKind;
  message: string;
  retryable: boolean;
  retryAfterSec?: number;
}

export function toErrorPayload(error: AppError): ErrorPayload {
  return { kind: error.kind, message: error.message, retryable: error.retryable, retryAfterSec: error.retryAfterSec };
}

export function fromErrorPayload(payload: ErrorPayload): AppError {
  return new AppError(payload.kind, payload.message, { retryable: payload.retryable, retryAfterSec: payload.retryAfterSec });
}
