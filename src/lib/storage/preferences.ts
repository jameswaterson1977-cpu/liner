/**
 * Small settings kept in LocalStorage. (Scrobbles never go here, they are far too large.)
 * Every access is wrapped in try/catch because LocalStorage can be blocked or full.
 */
const RECENT_KEY = "liner:recent-usernames";
const PAGE_SIZE_KEY = "liner:page-size";
const MAX_RECENT = 8;

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* storage blocked or full: preferences are optional */
  }
}

export function getRecentUsernames(): string[] {
  try {
    const parsed: unknown = JSON.parse(read(RECENT_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string").slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

export function rememberUsername(username: string): void {
  const without = getRecentUsernames().filter((name) => name.toLowerCase() !== username.toLowerCase());
  write(RECENT_KEY, JSON.stringify([username, ...without].slice(0, MAX_RECENT)));
}

export function forgetRecentUsernames(): void {
  write(RECENT_KEY, "[]");
}

export function getPageSizePreference(fallback: number): number {
  const value = Number(read(PAGE_SIZE_KEY));
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

export function setPageSizePreference(size: number): void {
  write(PAGE_SIZE_KEY, String(size));
}

export function clearPreferences(): void {
  try {
    window.localStorage.removeItem(RECENT_KEY);
    window.localStorage.removeItem(PAGE_SIZE_KEY);
  } catch {
    /* ignore */
  }
}
