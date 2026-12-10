"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useReadyArchive } from "@/context/ArchiveContext";
import type { ArchiveIndex } from "@/lib/calc/archiveIndex";
import { getChartDatabase, STATUS_LABEL, type ChartDatabase } from "@/lib/calc/chartDatabase";
import { trackQuery } from "@/lib/calc/lookup";
import type { EntityKind } from "@/lib/calc/rankings";
import { formatWeekRange } from "@/lib/calc/weekLabels";
import { useDerived } from "@/components/ui/useDerived";
import { Skeleton } from "@/components/ui/Controls";

export function useBase(): string {
  return `/u/${encodeURIComponent(useReadyArchive().meta.username)}`;
}

/** The chart database for a kind, built after first paint and cached. Null while it builds. */
export function useChartDb(kind: EntityKind = "tracks"): ChartDatabase | null {
  const { index } = useReadyArchive();
  return useDerived(() => getChartDatabase(index, kind), [index, kind]);
}

export function ChartLoading() {
  return (
    <div className="panel space-y-3 p-4" role="status" aria-label="Building weekly charts">
      {Array.from({ length: 8 }, (_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

export interface EntityInfo {
  title: string;
  subtitle: string | null;
  art: string | null;
  artist: string;
}

export function describeEntity(index: ArchiveIndex, kind: EntityKind, id: number): EntityInfo {
  if (kind === "tracks") {
    const t = index.tracks[id];
    const artist = index.artists[t.artistId].name;
    return { title: t.name, subtitle: artist, art: t.art ?? (t.albumId >= 0 ? index.albums[t.albumId].art : null), artist };
  }
  if (kind === "artists") {
    const a = index.artists[id];
    return { title: a.name, subtitle: null, art: a.art, artist: a.name };
  }
  const al = index.albums[id];
  const artist = index.artists[al.artistId].name;
  return { title: al.title, subtitle: artist, art: al.art, artist };
}

export function songHref(base: string, index: ArchiveIndex, id: number): string {
  return `${base}/weekly/song?${trackQuery(index, id)}`;
}

export function weekHref(base: string, startTs: number, kind?: EntityKind): string {
  return `${base}/weekly?week=${startTs}${kind && kind !== "tracks" ? `&kind=${kind}` : ""}`;
}

/** A link to wherever an item's detail lives: song history for tracks, filtered history for artists and albums. */
export function EntityLink({ base, index, kind, id, className = "", children }: { base: string; index: ArchiveIndex; kind: EntityKind; id: number; className?: string; children?: ReactNode }) {
  const info = describeEntity(index, kind, id);
  const href =
    kind === "tracks"
      ? songHref(base, index, id)
      : `${base}/history?${new URLSearchParams(kind === "artists" ? { artist: info.title } : { artist: info.artist, album: info.title })}`;
  return (
    <Link href={href} className={`hover:underline ${className}`}>
      {children ?? info.title}
    </Link>
  );
}

export function WeekLink({ base, db, week, children }: { base: string; db: ChartDatabase; week: number; children?: ReactNode }) {
  const slot = db.slots[week];
  return (
    <Link href={weekHref(base, slot.start)} className="hover:underline">
      {children ?? formatWeekRange(slot.start, slot.end)}
    </Link>
  );
}

const STATUS_STYLE = { ok: "", "partial-start": "bg-lemon", "in-progress": "bg-lemon", empty: "bg-wash text-muted" } as const;

export function StatusChip({ db, week }: { db: ChartDatabase; week: number }) {
  const status = db.status[week];
  if (status === "ok") return null;
  const label = { "partial-start": "Partial week", "in-progress": "In progress", empty: "No data" }[status];
  return (
    <span title={STATUS_LABEL[status]} className={`inline-block rounded-[3px] px-1.5 py-0.5 text-xs font-medium ${STATUS_STYLE[status]}`}>
      {label}
    </span>
  );
}

export function MovementBadge({ movement, delta }: { movement: "new" | "re" | "up" | "down" | "same"; delta: number }) {
  if (movement === "new") return <span className="rounded-[3px] bg-lemon px-1.5 py-0.5 text-xs font-bold">NEW</span>;
  if (movement === "re") return <span className="rounded-[3px] bg-wash px-1.5 py-0.5 text-xs font-bold text-muted">RE</span>;
  if (movement === "up") return <span className="text-sm font-bold text-cobalt" aria-label={`Up ${delta}`}>▲{delta}</span>;
  if (movement === "down") return <span className="text-sm font-bold text-rose" aria-label={`Down ${-delta}`}>▼{-delta}</span>;
  return <span className="text-sm text-faint" aria-label="No change">=</span>;
}

export const TIMEZONE = typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "local time";
