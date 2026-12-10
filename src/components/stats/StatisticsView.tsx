"use client";

import { useMemo, useState } from "react";
import { useReadyArchive } from "@/context/ArchiveContext";
import { formatDayNumber, formatMonthNumber, getActivity, getOverviewStats, getStreaks } from "@/lib/calc/stats";
import { formatDate, formatDecimal, formatNumber, formatPercent } from "@/lib/format";
import { CalendarHeatmap, Punchcard, SimpleAreaChart, SimpleBarChart } from "@/components/charts/Charts";
import { EmptyState, PageHeader, Segmented, Skeleton, StatBlock } from "@/components/ui/Controls";
import { Card, EntityLine } from "@/components/ui/EntityLine";
import { useDerived } from "@/components/ui/useDerived";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const WEEKDAYS_LONG = ["Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays", "Sundays"];

export function StatisticsView() {
  const { index } = useReadyArchive();
  const computed = useDerived(() => ({ overview: getOverviewStats(index), activity: getActivity(index), streaks: getStreaks(index) }), [index]);
  const [dailyRange, setDailyRange] = useState<"90" | "365">("90");
  const [year, setYear] = useState<number | null>(null);

  const dailyData = useMemo(() => {
    if (!computed || index.size === 0) return [];
    const { activity } = computed;
    const end = activity.dayOf[index.size - 1];
    const length = Number(dailyRange);
    return Array.from({ length }, (_, k) => {
      const day = end - (length - 1 - k);
      return { label: formatDayNumber(day, { year: undefined }), value: activity.dailyCounts.get(day) ?? 0 };
    });
  }, [computed, dailyRange, index]);

  if (!computed) {
    return (
      <>
        <PageHeader title="Statistics" />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      </>
    );
  }
  const { overview, activity, streaks } = computed;
  if (index.size === 0) return <EmptyState title="No scrobbles yet" />;

  const years = activity.yearly.map((y) => y.year);
  const selectedYear = year ?? years[years.length - 1];
  const topTrack = overview.topTrack && index.tracks[overview.topTrack.id];
  const topArtist = overview.topArtist && index.artists[overview.topArtist.id];
  const topAlbum = overview.topAlbum && index.albums[overview.topAlbum.id];

  const maxWeekday = Math.max(...activity.byWeekday);
  const maxHour = Math.max(...activity.byHour);
  const busiestWeekday = activity.byWeekday.indexOf(maxWeekday);
  const busiestHour = activity.byHour.indexOf(maxHour);

  return (
    <>
      <PageHeader title="Statistics" description="Everything on this page is calculated from your individual scrobbles. Times use your browser's local time zone." />

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatBlock label="Total scrobbles" value={formatNumber(overview.total)} />
        <StatBlock label="Unique tracks" value={formatNumber(overview.uniqueTracks)} />
        <StatBlock label="Unique artists" value={formatNumber(overview.uniqueArtists)} />
        <StatBlock label="Unique albums" value={formatNumber(overview.uniqueAlbums)} detail={overview.scrobblesWithoutAlbum > 0 ? `${formatNumber(overview.scrobblesWithoutAlbum)} scrobbles have no album` : undefined} />
        <StatBlock
          label="Average per day"
          value={overview.avgPerDay === null ? "n/a" : formatDecimal(overview.avgPerDay)}
          detail={`Across ${formatNumber(overview.spanDays)} calendar days, including days with no listening`}
        />
        <StatBlock label="Average per listening day" value={overview.avgPerActiveDay === null ? "n/a" : formatDecimal(overview.avgPerActiveDay)} detail={`${formatNumber(overview.activeDays)} days with at least one scrobble`} />
        <StatBlock
          label="Most active day"
          value={overview.mostActiveDay ? formatNumber(overview.mostActiveDay.count) : "n/a"}
          detail={overview.mostActiveDay ? formatDayNumber(overview.mostActiveDay.day) : undefined}
        />
        <StatBlock
          label="Longest daily streak"
          value={streaks.longest ? `${formatNumber(streaks.longest.length)} days` : "n/a"}
          detail={streaks.longest ? `${formatDayNumber(streaks.longest.startDay, { year: "2-digit" })} to ${formatDayNumber(streaks.longest.endDay, { year: "2-digit" })}` : undefined}
        />
      </div>

      <div className="mb-6 grid gap-4 lg:grid-cols-3">
        <Card title="Most-played track">
          {topTrack && overview.topTrack && (
            <EntityLine art={topTrack.art} title={topTrack.name} subtitle={index.artists[topTrack.artistId].name} right={<strong>{formatNumber(overview.topTrack.count)}</strong>} size={48} />
          )}
        </Card>
        <Card title="Most-played artist">
          {topArtist && overview.topArtist && (
            <EntityLine
              art={topArtist.art}
              title={topArtist.name}
              subtitle={`${formatPercent(overview.topArtist.count / overview.total)} of all scrobbles`}
              right={<strong>{formatNumber(overview.topArtist.count)}</strong>}
              size={48}
            />
          )}
        </Card>
        <Card title="Most-played album">
          {topAlbum && overview.topAlbum ? (
            <EntityLine art={topAlbum.art} title={topAlbum.title} subtitle={index.artists[topAlbum.artistId].name} right={<strong>{formatNumber(overview.topAlbum.count)}</strong>} size={48} />
          ) : (
            <p className="text-sm text-muted">No scrobbles with album information.</p>
          )}
        </Card>
      </div>

      <div className="mb-6 grid gap-4 lg:grid-cols-2">
        <Card title="By weekday" description={`You scrobble most on ${WEEKDAYS_LONG[busiestWeekday]} (${formatNumber(maxWeekday)} scrobbles).`}>
          <SimpleBarChart data={WEEKDAYS.map((label, i) => ({ label, value: activity.byWeekday[i] }))} highlight={maxWeekday} interval={0} />
        </Card>
        <Card title="By hour of day" description={`Your busiest hour is ${String(busiestHour).padStart(2, "0")}:00 to ${String(busiestHour).padStart(2, "0")}:59.`}>
          <SimpleBarChart data={activity.byHour.map((value, h) => ({ label: String(h).padStart(2, "0"), value }))} highlight={maxHour} interval={2} />
        </Card>
      </div>

      <Card title="Weekday and hour together" description="Darker cells are the times you listen most." className="mb-6">
        <Punchcard grid={activity.byWeekdayHour} />
      </Card>

      <Card
        title="Daily listening"
        description="Scrobbles per day, ending at your most recent scrobble."
        className="mb-6"
      >
        <div className="mb-3">
          <Segmented
            label="Range"
            value={dailyRange}
            onChange={setDailyRange}
            options={[
              { id: "90", label: "Last 90 days" },
              { id: "365", label: "Last 365 days" },
            ]}
          />
        </div>
        <SimpleAreaChart data={dailyData} />
      </Card>

      <div className="mb-6 grid gap-4 lg:grid-cols-2">
        <Card title="By month">
          <SimpleBarChart data={activity.monthly.map((m) => ({ label: formatMonthNumber(m.monthNumber), value: m.count }))} />
        </Card>
        <Card title="By year">
          <SimpleBarChart data={activity.yearly.map((y) => ({ label: String(y.year), value: y.count }))} interval={0} />
        </Card>
      </div>

      <Card title="Calendar" description="One square per day. Darker means more scrobbles." className="mb-6">
        <div className="mb-3">
          <Segmented label="Year" value={String(selectedYear)} onChange={(v) => setYear(Number(v))} options={years.slice().reverse().map((y) => ({ id: String(y), label: String(y) }))} />
        </div>
        <CalendarHeatmap year={selectedYear} daily={activity.dailyCounts} dayToDate={(d) => formatDayNumber(d)} />
      </Card>

      <p className="text-sm text-muted">
        Archive covers {overview.firstTs ? formatDate(overview.firstTs) : ""} to {overview.lastTs ? formatDate(overview.lastTs) : ""}. Track length isn&apos;t part of the scrobble data Last.fm provides, so no listening-time totals are shown.
      </p>
    </>
  );
}
