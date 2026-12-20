"use client";

import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";

interface DailyData {
  day: string;
  visitors: number;
  views: number;
}

const periodLabels: Record<string, string> = {
  today: "Today",
  "7d": "7 Days",
  "30d": "30 Days",
  all: "All Time",
};

export function CumulativeChart({ data, period = "7d" }: { data: DailyData[]; period?: string }) {
  if (!data || data.length === 0) {
    return <div className="stats-panel stats-loading">No growth data yet</div>;
  }

  let cumulative = 0;
  const chartData = data.map((d) => {
    cumulative += d.visitors;
    return {
      label: new Date(d.day).toLocaleDateString([], { month: "short", day: "numeric", timeZone: "UTC" }),
      total: cumulative,
    };
  });

  const totalVisitors = cumulative;

  return (
    <section className="stats-panel">
      <div className="stats-panel-heading">
        <h2>Total Visitors — {periodLabels[period] ?? period}</h2>
        <span className="stats-summary">
          Total: <strong style={{ color: "var(--color-text)" }}>{totalVisitors.toLocaleString()}</strong>
        </span>
      </div>
      <ResponsiveContainer width="100%" height={220}>
        <AreaChart data={chartData} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
          <defs>
            <linearGradient id="cumulativeGradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#5797df" stopOpacity={0.2} />
              <stop offset="95%" stopColor="#5797df" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--color-surface-highest)" vertical={false} />
          <XAxis
            dataKey="label"
            tick={{ fontFamily: "monospace", fontSize: 10, fill: "var(--color-text-faint)" }}
            tickLine={false}
            axisLine={false}
            interval="preserveStartEnd"
            minTickGap={24}
          />
          <YAxis
            tick={{ fontFamily: "monospace", fontSize: 10, fill: "var(--color-text-faint)" }}
            tickLine={false}
            axisLine={false}
            allowDecimals={false}
          />
          <Tooltip
            contentStyle={{
              background: "var(--color-surface-high)",
              border: "1px solid var(--color-surface-highest)",
              borderRadius: "6px",
              fontFamily: "monospace",
              fontSize: "12px",
              color: "var(--color-text)",
            }}
            labelStyle={{ color: "var(--color-text)", marginBottom: "4px" }}
          />
          <Area
            isAnimationActive={false}
            type="monotone"
            dataKey="total"
            name="Total Visitors"
            stroke="#5797df"
            strokeWidth={2}
            fill="url(#cumulativeGradient)"
            dot={chartData.length === 1}
            activeDot={{ r: 4, fill: "#5797df" }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </section>
  );
}
