"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useReadyArchive } from "@/context/ArchiveContext";
import { rangeForPeriod } from "@/lib/calc/periods";
import { rankArtists, rankTracks } from "@/lib/calc/rankings";
import { getActivity, getOverviewStats, formatMonthNumber } from "@/lib/calc/stats";
import { formatDate, formatNumber, formatRelative, formatTime } from "@/lib/format";
import { SimpleBarChart } from "@/components/charts/Charts";
import { Artwork } from "@/components/ui/Artwork";
import { PageHeader, StatBlock } from "@/components/ui/Controls";
import { Card, EntityLine } from "@/components/ui/EntityLine";
import { useNowSec } from "@/components/ui/useDerived";

export default function OverviewPage() {
  const { index, meta } = useReadyArchive();
  const now = useNowSec();
  const base = `/u/${encodeURIComponent(meta.username)}`;

  const overview = useMemo(() => getOverviewStats(index), [index]);
  const activity = useMemo(() => getActivity(index), [index]);
  const month = useMemo(() => {
    const range = rangeForPeriod(index, "1m", now);
    return { artists: rankArtists(index, range), tracks: rankTracks(index, range), count: range.hi - range.lo };
  }, [index, now]);
  const recent = useMemo(() => Array.from({ length: Math.min(8, index.size) }, (_, k) => index.size - 1 - k), [index]);

  const topArtists = month.artists.entries.slice(0, 8);
  const monthly = activity.monthly.slice(-24);

  return (
    <>
      <PageHeader title="Overview" description={`${formatNumber(overview.total)} scrobbles${overview.firstTs ? `, starting ${formatDate(overview.firstTs)}` : ""}.`} />

      <div className="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatBlock label="Scrobbles" value={formatNumber(overview.total)} />
        <StatBlock label="Artists" value={formatNumber(overview.uniqueArtists)} />
        <StatBlock label="Tracks" value={formatNumber(overview.uniqueTracks)} />
        <StatBlock label="Albums" value={formatNumber(overview.uniqueAlbums)} />
      </div>

      <section className="mb-8">
        <div className="mb-3 flex items-end justify-between">
          <h2 className="section-title">Your last month in artists</h2>
          <Link href={`${base}/artists`} className="text-sm font-medium text-cobalt hover:underline">
            All artists
          </Link>
        </div>
        {topArtists.length === 0 ? (
          <p className="panel p-5 text-sm text-muted">
            No scrobbles in the last month{overview.lastTs ? `. Your newest archived scrobble is from ${formatDate(overview.lastTs)}.` : "."} Use “Check for new scrobbles” above to bring the archive up to date.
          </p>
        ) : (
          <ol className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {topArtists.map((entry) => {
              const artist = index.artists[entry.id];
              return (
                <li key={entry.id} className="panel overflow-hidden">
                  <div className="aspect-square w-full">
                    <Artwork art={artist.art} name={artist.name} size={400} imageSize="300x300" className="!h-full !w-full !rounded-none" />
                  </div>
                  <div className="p-3">
                    <p className="truncate font-medium">
                      <span className="mr-1 text-cobalt">{entry.rank}</span>
                      {artist.name}
                    </p>
                    <p className="text-sm text-muted">{formatNumber(entry.count)} scrobbles</p>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <div className="mb-8 grid gap-4 lg:grid-cols-2">
        <Card title="Latest listens">
          <ol className="space-y-3">
            {recent.map((i) => {
              const s = index.scrobbles[i];
              return (
                <li key={i}>
                  <EntityLine art={s.art ?? (index.albumIds[i] >= 0 ? index.albums[index.albumIds[i]].art : null)} title={s.track} subtitle={s.artist} right={<span className="text-muted">{formatRelative(s.ts, now)}<br /><span className="text-xs">{formatTime(s.ts)}</span></span>} />
                </li>
              );
            })}
          </ol>
          <Link href={`${base}/history`} className="mt-4 inline-block text-sm font-medium text-cobalt hover:underline">
            Browse your full history
          </Link>
        </Card>

        <Card title="Most-played tracks this month">
          {month.tracks.entries.length === 0 ? (
            <p className="text-sm text-muted">No scrobbles in the last month.</p>
          ) : (
            <ol className="space-y-3">
              {month.tracks.entries.slice(0, 8).map((entry) => {
                const track = index.tracks[entry.id];
                return (
                  <li key={entry.id}>
                    <EntityLine art={track.art} title={track.name} subtitle={index.artists[track.artistId].name} right={<strong>{formatNumber(entry.count)}</strong>} />
                  </li>
                );
              })}
            </ol>
          )}
          <Link href={`${base}/tracks`} className="mt-4 inline-block text-sm font-medium text-cobalt hover:underline">
            All tracks
          </Link>
        </Card>
      </div>

      <Card title="Scrobbles per month" description="The last 24 months of your archive.">
        <SimpleBarChart data={monthly.map((m) => ({ label: formatMonthNumber(m.monthNumber), value: m.count }))} height={200} />
      </Card>
    </>
  );
}
