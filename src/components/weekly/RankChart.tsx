"use client";

import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ChartDatabase } from "@/lib/calc/chartDatabase";
import { formatWeekCompact, formatWeekRange } from "@/lib/calc/weekLabels";
import { CHART_COLORS } from "@/components/charts/Charts";

export interface RankSeries {
  key: string;
  name: string;
  /** One value per week of the database: the rank, or null when it didn't chart. */
  ranks: (number | null)[];
  counts: number[];
}

interface Row {
  week: number;
  label: string;
  [key: string]: number | string | null;
}

/**
 * Chart position over time. Rank 1 is at the TOP. A gap in a line means the item did not chart that week
 * (we never draw a line across weeks where it wasn't played). Click a point to open that week's chart.
 */
export function RankChart({ db, series, fromWeek, toWeek, cap, onWeek, height = 340 }: { db: ChartDatabase; series: RankSeries[]; fromWeek: number; toWeek: number; cap: number; onWeek?: (week: number) => void; height?: number }) {
  const data: Row[] = [];
  for (let w = fromWeek; w <= toWeek; w++) {
    const row: Row = { week: w, label: formatWeekCompact(db.slots[w].start) };
    for (const s of series) {
      const rank = s.ranks[w];
      row[s.key] = rank !== null && rank <= cap ? rank : null;
      row[`${s.key}:plays`] = s.counts[w];
    }
    data.push(row);
  }
  const ticks = [1, 5, 10, 25, 50, 100, 250, 500, 1000].filter((t) => t < cap).concat(cap);
  return (
    <div style={{ height }} role="img" aria-label="Chart position over time. Position 1 is at the top.">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart
          data={data}
          margin={{ top: 8, right: 12, left: -8, bottom: 0 }}
          onClick={(state) => {
            const i = (state as { activeTooltipIndex?: number } | null)?.activeTooltipIndex;
            if (onWeek && typeof i === "number" && data[i]) onWeek(data[i].week);
          }}
          style={{ cursor: onWeek ? "pointer" : undefined }}
        >
          <CartesianGrid vertical={false} stroke="#E2E4E9" />
          <XAxis dataKey="label" tick={{ fontSize: 12, fill: "#62656E" }} tickLine={false} axisLine={{ stroke: "#E2E4E9" }} minTickGap={48} />
          <YAxis reversed domain={[1, cap]} ticks={ticks} allowDecimals={false} tick={{ fontSize: 12, fill: "#62656E" }} tickLine={false} axisLine={false} width={44} />
          <Tooltip
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const row = payload[0].payload as Row;
              return (
                <div className="rounded border border-line bg-surface p-2 text-xs">
                  <p className="mb-1 font-semibold">{formatWeekRange(db.slots[row.week].start, db.slots[row.week].end)}</p>
                  {series.map((s, i) => (
                    <p key={s.key} style={{ color: CHART_COLORS[i % CHART_COLORS.length] === "#F3EC5A" ? "#1B1C20" : CHART_COLORS[i % CHART_COLORS.length] }}>
                      {s.name}: {s.ranks[row.week] === null ? "not charted" : `#${s.ranks[row.week]}, ${s.counts[row.week]} plays`}
                    </p>
                  ))}
                  {onWeek && <p className="mt-1 text-muted">Click to open this week</p>}
                </div>
              );
            }}
          />
          {series.length > 1 && <Legend iconType="plainline" wrapperStyle={{ fontSize: 12 }} />}
          {series.map((s, i) => (
            <Line key={s.key} dataKey={s.key} name={s.name} type="linear" stroke={i === 0 ? "#3342F0" : CHART_COLORS[(i + 1) % CHART_COLORS.length]} strokeWidth={2} dot={{ r: 2.5 }} activeDot={{ r: 5 }} connectNulls={false} isAnimationActive={false} />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
