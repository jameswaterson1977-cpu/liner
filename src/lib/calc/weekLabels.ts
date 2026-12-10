/** Human-readable week boundaries. Weeks are Monday 00:00 to Sunday 23:59:59 in the browser's local time zone. */
const SHORT: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" };

export function formatWeekRange(start: number, end: number): string {
  const first = new Date(start * 1000);
  const last = new Date(end * 1000 - 86_400_000); // `end` is the next Monday, so the last day is Sunday
  return `${first.toLocaleDateString("en-GB", SHORT)} to ${last.toLocaleDateString("en-GB", { ...SHORT, year: "numeric" })}`;
}

export function formatWeekCompact(start: number): string {
  return new Date(start * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "2-digit" });
}

/** "Mon 3 Mar 2025" */
export function formatWeekdayDate(tsSec: number): string {
  return new Date(tsSec * 1000).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}
