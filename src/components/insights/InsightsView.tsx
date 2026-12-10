"use client";

import { useMemo, useState } from "react";
import { useReadyArchive } from "@/context/ArchiveContext";
import {
  getArtistsOverTime,
  getArtistTimeline,
  getBinges,
  getConsistentArtists,
  getDiversity,
  getFadedTracks,
  getMilestones,
  getMonthlyRecap,
  searchArtists,
} from "@/lib/calc/insights";
import { formatDayNumber, formatMonthNumber, getStreaks } from "@/lib/calc/stats";
import { formatDate, formatDecimal, formatNumber, formatPercent } from "@/lib/format";
import { SimpleAreaChart, StackedAreaChart } from "@/components/charts/Charts";
import { EmptyState, PageHeader, Pagination, Skeleton, StatBlock } from "@/components/ui/Controls";
import { Card, EntityLine } from "@/components/ui/EntityLine";
import { useDerived } from "@/components/ui/useDerived";

export function InsightsView() {
  const { index } = useReadyArchive();
  const data = useDerived(
    () => ({
      diversity: getDiversity(index),
      streaks: getStreaks(index),
      faded: getFadedTracks(index),
      binges: getBinges(index),
      milestones: getMilestones(index),
      consistent: getConsistentArtists(index),
      overTime: getArtistsOverTime(index, 8),
      recap: getMonthlyRecap(index),
    }),
    [index],
  );

  if (index.size === 0) return <EmptyState title="No scrobbles yet" />;
  if (!data) {
    return (
      <>
        <PageHeader title="Insights" />
        <div className="grid gap-4 sm:grid-cols-2">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-40" />
          ))}
        </div>
      </>
    );
  }
  const { diversity, streaks, faded, binges, milestones, consistent, overTime, recap } = data;

  return (
    <>
      <PageHeader title="Insights" description="Patterns found by looking across your whole archive. Each one is derived from your individual scrobbles." />

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatBlock label="Top 10 artists" value={formatPercent(diversity.top10Share, 0)} detail="of all scrobbles" />
        <StatBlock label="Listening variety" value={`${formatNumber(diversity.effectiveArtists)} artists`} detail="You listen as if you had this many equally loved artists" />
        <StatBlock label="Current streak" value={`${formatNumber(streaks.current)} days`} detail={streaks.longest ? `Longest: ${formatNumber(streaks.longest.length)} days` : undefined} />
        <StatBlock
          label="Longest break"
          value={streaks.longestGap ? `${formatNumber(streaks.longestGap.days)} days` : "None"}
          detail={streaks.longestGap ? `${formatDayNumber(streaks.longestGap.startDay, { year: "2-digit" })} to ${formatDayNumber(streaks.longestGap.endDay, { year: "2-digit" })}` : "No gaps between listening days"}
        />
      </div>

      <div className="mb-6 grid gap-4 lg:grid-cols-2">
        <Card title="How concentrated is your listening?">
          <dl className="space-y-3 text-sm">
            <Row label="Your #1 artist's share" value={formatPercent(diversity.top1Share)} />
            <Row label="Evenness across artists (0 to 100)" value={formatDecimal(diversity.evenness * 100, 0)} />
            <Row label="Artists you played only once" value={`${formatNumber(diversity.singlePlayArtists)} of ${formatNumber(diversity.totalArtists)}`} />
            <Row label="Artists with fewer than 5 scrobbles" value={formatPercent(diversity.totalArtists ? diversity.longTailArtists / diversity.totalArtists : 0, 0)} />
          </dl>
          <p className="mt-4 text-xs text-muted">
            Evenness is how close your artist counts are to being identical: 100 means every artist is played equally, near 0 means one artist dominates. We can&apos;t say how obscure an artist is globally because scrobbles don&apos;t include Last.fm-wide listener numbers.
          </p>
        </Card>

        <Card title="Most consistent artists" description="Artists that made a calendar year's top 10 in the most different years.">
          {consistent.length === 0 ? (
            <p className="text-sm text-muted">No artist has made the top 10 in more than one year yet.</p>
          ) : (
            <ol className="space-y-3">
              {consistent.map((c) => (
                <li key={c.artistId}>
                  <EntityLine
                    art={index.artists[c.artistId].art}
                    title={index.artists[c.artistId].name}
                    subtitle={c.years.join(", ")}
                    right={<strong>{c.years.length} years</strong>}
                  />
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>

      <Card title="Your top artists over time" description="Monthly scrobbles for your eight most-played artists. Everything else is grouped as “Everyone else”." className="mb-6">
        <StackedAreaChart
          data={overTime.rows.map((row) => {
            const entry: Record<string, number | string> = { label: formatMonthNumber(row.monthNumber), other: row.other };
            overTime.artistIds.forEach((id, k) => (entry[`a${k}`] = row.counts[k]));
            return entry;
          })}
          series={[...overTime.artistIds.map((id, k) => ({ key: `a${k}`, name: index.artists[id].name })), { key: "other", name: "Everyone else" }]}
        />
      </Card>

      <ArtistExplorer />

      <div className="my-6 grid gap-4 lg:grid-cols-2">
        <Card title="Fallen out of favour" description="Tracks you played at least 3 times but haven't played for a year or more before your latest scrobble.">
          {faded.length === 0 ? (
            <p className="text-sm text-muted">Nothing qualifies. You keep returning to your favourites.</p>
          ) : (
            <ol className="space-y-3">
              {faded.map((f) => {
                const track = index.tracks[f.trackId];
                return (
                  <li key={f.trackId}>
                    <EntityLine
                      art={track.art}
                      title={track.name}
                      subtitle={`${index.artists[track.artistId].name}. Last played ${formatDate(f.lastTs)}`}
                      right={<strong>{formatNumber(f.count)} plays</strong>}
                    />
                  </li>
                );
              })}
            </ol>
          )}
        </Card>

        <Card title="Biggest single-day replays" description="The most times one track was played in a single day (best day per track).">
          {binges.length === 0 ? (
            <p className="text-sm text-muted">No track has been played 3 or more times in one day.</p>
          ) : (
            <ol className="space-y-3">
              {binges.map((b) => {
                const track = index.tracks[b.trackId];
                return (
                  <li key={b.trackId}>
                    <EntityLine art={track.art} title={track.name} subtitle={`${index.artists[track.artistId].name}. ${formatDayNumber(b.day)}`} right={<strong>{formatNumber(b.count)} plays</strong>} />
                  </li>
                );
              })}
            </ol>
          )}
        </Card>
      </div>

      <Card title="Milestones" description="The scrobbles that took you past each round number." className="mb-6">
        <ol className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
          {milestones.map((m) => {
            const s = index.scrobbles[m.index];
            return (
              <li key={m.n}>
                <EntityLine
                  art={s.art}
                  title={`#${formatNumber(m.n)}: ${s.track}`}
                  subtitle={`${s.artist}. ${formatDate(s.ts)}`}
                />
              </li>
            );
          })}
        </ol>
      </Card>

      <MonthlyRecap recap={recap} />
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-line pb-2 last:border-0">
      <dt className="text-muted">{label}</dt>
      <dd className="font-semibold">{value}</dd>
    </div>
  );
}

function ArtistExplorer() {
  const { index } = useReadyArchive();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<number | null>(null);
  const suggestions = useMemo(() => searchArtists(index, query), [index, query]);
  const timeline = useMemo(() => (selected === null ? null : getArtistTimeline(index, selected)), [index, selected]);

  return (
    <Card title="Artist explorer" description="Look up any artist in your archive: when you started listening, your most active month, and your longest break.">
      <label htmlFor="artist-lookup" className="sr-only">
        Search for an artist
      </label>
      <input id="artist-lookup" type="search" className="input max-w-sm" placeholder="Type an artist name" value={query} onChange={(e) => setQuery(e.target.value)} />
      {query.trim() && suggestions.length > 0 && selected === null && (
        <ul className="mt-2 max-w-sm divide-y divide-line rounded border border-line">
          {suggestions.map((s) => (
            <li key={s.id}>
              <button type="button" className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-wash" onClick={() => { setSelected(s.id); setQuery(index.artists[s.id].name); }}>
                <span className="truncate">{index.artists[s.id].name}</span>
                <span className="text-muted">{formatNumber(s.count)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {query.trim() && suggestions.length === 0 && selected === null && <p className="mt-2 text-sm text-muted">No artist in this archive matches that.</p>}

      {timeline && selected !== null && (
        <div className="mt-6">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h3 className="font-display text-2xl font-bold">{index.artists[selected].name}</h3>
            <button type="button" className="btn btn-quiet" onClick={() => { setSelected(null); setQuery(""); }}>
              Clear
            </button>
          </div>
          <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatBlock label="Scrobbles" value={formatNumber(timeline.total)} />
            <StatBlock label="First scrobble" value={formatDate(timeline.firstTs)} />
            <StatBlock label="Latest scrobble" value={formatDate(timeline.lastTs)} />
            <StatBlock label="Longest break" value={timeline.longestGap ? `${formatNumber(Math.floor(timeline.longestGap.days))} days` : "None"} detail={timeline.longestGap ? `${formatDate(timeline.longestGap.fromTs)} to ${formatDate(timeline.longestGap.toTs)}` : undefined} />
          </div>
          <SimpleAreaChart data={timeline.months.map((m) => ({ label: formatMonthNumber(m.monthNumber), value: m.count }))} height={200} />
          <p className="mt-2 text-sm text-muted">
            Played in {formatNumber(timeline.activeMonths)} different months{timeline.peakMonth ? `, most in ${formatMonthNumber(timeline.peakMonth.monthNumber, true)} (${formatNumber(timeline.peakMonth.count)})` : ""}.
          </p>
          <h4 className="mt-5 font-semibold">Their most-played tracks for you</h4>
          <ol className="mt-3 grid gap-3 sm:grid-cols-2">
            {timeline.topTracks.map((t) => (
              <li key={t.trackId}>
                <EntityLine art={index.tracks[t.trackId].art} title={index.tracks[t.trackId].name} right={<strong>{formatNumber(t.count)}</strong>} />
              </li>
            ))}
          </ol>
        </div>
      )}
    </Card>
  );
}

function MonthlyRecap({ recap }: { recap: ReturnType<typeof getMonthlyRecap> }) {
  const { index } = useReadyArchive();
  const [page, setPage] = useState(1);
  const size = 12;
  const pageCount = Math.max(1, Math.ceil(recap.length / size));
  return (
    <Card title="Month by month" description="Your top artist and top track for every month, newest first.">
      <ol className="divide-y divide-line">
        {recap.slice((page - 1) * size, page * size).map((m) => (
          <li key={m.monthNumber} className="grid gap-1 py-3 sm:grid-cols-[10rem_minmax(0,1fr)_minmax(0,1fr)_6rem] sm:items-center sm:gap-4">
            <p className="font-display font-bold">{formatMonthNumber(m.monthNumber, true)}</p>
            <p className="truncate text-sm">
              <span className="text-muted">Artist: </span>
              {index.artists[m.topArtist.id].name} ({formatNumber(m.topArtist.count)})
            </p>
            <p className="truncate text-sm">
              <span className="text-muted">Track: </span>
              {index.tracks[m.topTrack.id].name} ({formatNumber(m.topTrack.count)})
            </p>
            <p className="text-sm text-muted sm:text-right">{formatNumber(m.total)} scrobbles</p>
          </li>
        ))}
      </ol>
      <Pagination page={page} pageCount={pageCount} onChange={setPage} />
    </Card>
  );
}
