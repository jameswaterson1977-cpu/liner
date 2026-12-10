/** Small, dependency-free formatting helpers used across the UI. */

const numberFormat = new Intl.NumberFormat("en-GB");

export function formatNumber(n: number): string {
  return numberFormat.format(Math.round(n));
}

export function formatDecimal(n: number, digits = 1): string {
  return new Intl.NumberFormat("en-GB", { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(n);
}

export function formatPercent(fraction: number, digits = 1): string {
  return `${formatDecimal(fraction * 100, digits)}%`;
}

export function formatDate(tsSec: number): string {
  return new Date(tsSec * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export function formatTime(tsSec: number): string {
  return new Date(tsSec * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

export function formatDateTime(tsSec: number): string {
  return `${formatDate(tsSec)}, ${formatTime(tsSec)}`;
}

export function formatDateMs(ms: number): string {
  return formatDate(Math.floor(ms / 1000));
}

/** "3 minutes ago", "2 days ago", … */
export function formatRelative(tsSec: number, nowSec = Math.floor(Date.now() / 1000)): string {
  const diff = Math.max(0, nowSec - tsSec);
  if (diff < 60) return "just now";
  const units: [number, string][] = [
    [60 * 60 * 24 * 365, "year"],
    [60 * 60 * 24 * 30, "month"],
    [60 * 60 * 24, "day"],
    [60 * 60, "hour"],
    [60, "minute"],
  ];
  for (const [size, name] of units) {
    if (diff >= size) {
      const value = Math.floor(diff / size);
      return `${value} ${name}${value === 1 ? "" : "s"} ago`;
    }
  }
  return "just now";
}

export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)} seconds`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${hours} h${rest ? ` ${rest} min` : ""}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

export type ArtSize = "64s" | "174s" | "300x300";

/** Builds an image URL from the compact art reference stored on a scrobble. */
export function artUrl(art: string | null | undefined, size: ArtSize = "174s"): string | null {
  if (!art) return null;
  if (art.startsWith("http")) return art;
  return `https://lastfm.freetls.fastly.net/i/u/${size}/${art}.jpg`;
}

/** Last.fm usernames: 2–15 chars, letters/digits/underscore/hyphen, starting with a letter. */
export const USERNAME_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{1,14}$/;

export function isValidUsername(name: string): boolean {
  return USERNAME_PATTERN.test(name);
}
