"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { formatDate, formatNumber } from "@/lib/format";
import { listArchives } from "@/lib/storage/archives";
import type { ArchiveMeta } from "@/lib/types";

/** Homepage shortcut to archives already saved in this browser. Renders nothing if there are none. */
export function SavedArchivesList() {
  const [archives, setArchives] = useState<ArchiveMeta[]>([]);
  useEffect(() => {
    listArchives().then(setArchives).catch(() => setArchives([]));
  }, []);
  if (archives.length === 0) return null;

  return (
    <section className="mx-auto mt-16 max-w-6xl px-4 sm:px-6" aria-labelledby="saved-heading">
      <div className="mb-4 flex items-end justify-between">
        <h2 id="saved-heading" className="section-title">
          Saved on this device
        </h2>
        <Link href="/archives" className="text-sm font-medium text-cobalt hover:underline">
          Manage archives
        </Link>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {archives.slice(0, 6).map((meta) => (
          <li key={meta.key}>
            <Link href={`/u/${encodeURIComponent(meta.username)}`} className="panel block p-4 transition-colors hover:border-ink">
              <p className="font-display text-lg font-bold">{meta.username}</p>
              <p className="text-sm text-muted">
                {formatNumber(meta.scrobbleCount)} scrobbles{meta.lastScrobbleTs ? `, newest ${formatDate(meta.lastScrobbleTs)}` : ""}
              </p>
              {meta.completeness !== "complete" && <p className="mt-1 text-xs font-medium">Incomplete or differs from Last.fm</p>}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
