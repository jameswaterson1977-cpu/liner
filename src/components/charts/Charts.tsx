"use client";

import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatNumber } from "@/lib/format";

export const CHART_COLORS = ["#3342F0", "#1B1C20", "#8D97FF", "#F3EC5A", "#62656E", "#C9CDFB", "#D1345B", "#B7B9C2"];
const AXIS = { fontSize: 12, fill: "#62656E" };

const tooltipStyle = { border: "1px solid #E2E4E9", borderRadius: 6, boxShadow: "none", fontSize: 13 };

export interface Point {
  label: string;
  value: number;
}

export function SimpleBarChart({ data, height = 220, highlight, unit = "scrobbles", interval }: { data: Point[]; height?: number; highlight?: number; unit?: string; interval?: number }) {
  const max = Math.max(0, ...data.map((d) => d.value));
  return (
    <div style={{ height }} role="img" aria-label={`Bar chart. Highest value ${formatNumber(max)} ${unit}.`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="#E2E4E9" />
          <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: "#E2E4E9" }} interval={interval ?? "preserveStartEnd"} />
          <YAxis tick={AXIS} tickLine={false} axisLine={false} tickFormatter={(v: number) => formatNumber(v)} width={52} />
          <Tooltip cursor={{ fill: "#EDEEF2" }} contentStyle={tooltipStyle} formatter={(v: number) => [`${formatNumber(v)} ${unit}`, ""]} separator="" />
          <Bar dataKey="value" fill="#3342F0" radius={[2, 2, 0, 0]} isAnimationActive={false} shape={(props: { x?: number; y?: number; width?: number; height?: number; payload?: Point }) => {
            const { x = 0, y = 0, width = 0, height: h = 0, payload } = props;
            const isMax = highlight !== undefined && payload?.value === highlight;
            return <rect x={x} y={y} width={width} height={Math.max(0, h)} rx={2} fill={isMax ? "#1B1C20" : "#3342F0"} />;
          }} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function SimpleAreaChart({ data, height = 220, unit = "scrobbles" }: { data: Point[]; height?: number; unit?: string }) {
  return (
    <div style={{ height }} role="img" aria-label="Area chart of listening over time">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="#E2E4E9" />
          <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: "#E2E4E9" }} minTickGap={40} />
          <YAxis tick={AXIS} tickLine={false} axisLine={false} tickFormatter={(v: number) => formatNumber(v)} width={52} />
          <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => [`${formatNumber(v)} ${unit}`, ""]} separator="" />
          <Area type="monotone" dataKey="value" stroke="#3342F0" strokeWidth={2} fill="#E8EAFE" isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function StackedAreaChart({ data, series, height = 300 }: { data: Record<string, number | string>[]; series: { key: string; name: string }[]; height?: number }) {
  return (
    <div style={{ height }} role="img" aria-label="Stacked area chart of monthly scrobbles for your top artists">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="#E2E4E9" />
          <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: "#E2E4E9" }} minTickGap={50} />
          <YAxis tick={AXIS} tickLine={false} axisLine={false} tickFormatter={(v: number) => formatNumber(v)} width={52} />
          <Tooltip contentStyle={tooltipStyle} formatter={(v: number, name: string) => [formatNumber(v), name]} />
          <Legend iconType="square" wrapperStyle={{ fontSize: 12 }} />
          {series.map((s, i) => (
            <Area key={s.key} type="monotone" stackId="1" dataKey={s.key} name={s.name} stroke={CHART_COLORS[i % CHART_COLORS.length]} fill={CHART_COLORS[i % CHART_COLORS.length]} fillOpacity={0.85} isAnimationActive={false} />
          ))}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Weekday × hour grid. Darker cells mean more scrobbles. */
export function Punchcard({ grid }: { grid: number[] }) {
  const max = Math.max(1, ...grid);
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  return (
    <div className="overflow-x-auto">
      <div className="min-w-[34rem]" role="img" aria-label="Heat map of scrobbles by weekday and hour">
        <div className="grid grid-cols-[2.5rem_repeat(24,minmax(0,1fr))] gap-[2px] text-xs text-muted">
          <span />
          {Array.from({ length: 24 }, (_, h) => (
            <span key={h} className="text-center">
              {h % 3 === 0 ? h : ""}
            </span>
          ))}
          {days.map((day, d) => (
            <div key={day} className="contents">
              <span className="pr-1 text-right leading-5">{day}</span>
              {Array.from({ length: 24 }, (_, h) => {
                const value = grid[d * 24 + h];
                const level = value === 0 ? 0 : 0.12 + 0.88 * (value / max);
                return (
                  <span
                    key={h}
                    title={`${day} ${String(h).padStart(2, "0")}:00, ${formatNumber(value)} scrobbles`}
                    className="h-5 rounded-[2px]"
                    style={{ background: value === 0 ? "#EDEEF2" : `rgba(51,66,240,${level})` }}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** GitHub-style calendar for one year. Weeks run left to right, Monday at the top. */
export function CalendarHeatmap({ year, daily, dayToDate }: { year: number; daily: Map<number, number>; dayToDate: (day: number) => string }) {
  const start = Date.UTC(year, 0, 1) / 86_400_000;
  const end = Date.UTC(year, 11, 31) / 86_400_000;
  const startWeekday = (new Date(start * 86_400_000).getUTCDay() + 6) % 7;
  let max = 1;
  for (let d = start; d <= end; d++) max = Math.max(max, daily.get(d) ?? 0);

  const cell = 12;
  const gap = 3;
  const weeks = Math.ceil((end - start + 1 + startWeekday) / 7);
  const cells: React.ReactNode[] = [];
  for (let d = start; d <= end; d++) {
    const offset = d - start + startWeekday;
    const count = daily.get(d) ?? 0;
    const level = count === 0 ? 0 : 0.18 + 0.82 * (count / max);
    cells.push(
      <rect key={d} x={Math.floor(offset / 7) * (cell + gap)} y={(offset % 7) * (cell + gap)} width={cell} height={cell} rx={2} fill={count === 0 ? "#EDEEF2" : `rgba(51,66,240,${level})`}>
        <title>{`${dayToDate(d)}: ${formatNumber(count)} scrobbles`}</title>
      </rect>,
    );
  }
  return (
    <div className="overflow-x-auto pb-1">
      <svg width={weeks * (cell + gap)} height={7 * (cell + gap)} role="img" aria-label={`Calendar of daily scrobbles in ${year}`}>
        {cells}
      </svg>
    </div>
  );
}
