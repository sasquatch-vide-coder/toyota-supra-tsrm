"use client";

import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";

interface MetricPoint {
  recorded_at: string;
  cpu_pct: number;
  mem_pct: number;
  net_rx_mb: number;
  net_tx_mb: number;
}

export function SystemMetricsChart({ data }: { data: MetricPoint[] }) {
  if (!data || data.length === 0) {
    return <div className="stats-panel stats-loading">No server metrics yet</div>;
  }

  const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
  const dateFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
  const chartData = data.map((d) => ({
    ...d,
    bandwidth: +(d.net_rx_mb + d.net_tx_mb).toFixed(3),
    timestamp: Date.parse(d.recorded_at),
  }));

  // Label whole hours or local calendar days while retaining every sample for tooltips.
  const start = chartData[0].timestamp;
  const end = chartData[chartData.length - 1].timestamp;
  const days = (end - start) / 86_400_000;
  const multiDay = days > 1;
  const ticks: number[] = [];
  const cursor = new Date(start);
  cursor.setMinutes(0, 0, 0);
  if (multiDay) cursor.setHours(0);
  while (cursor.getTime() <= end) {
    if (cursor.getTime() >= start) ticks.push(cursor.getTime());
    if (multiDay) cursor.setDate(cursor.getDate() + Math.ceil(days / 10));
    else cursor.setHours(cursor.getHours() + 3);
  }

  const maxBw = Math.max(...chartData.map((d) => d.bandwidth), 0.1);
  const avgCpu = (chartData.reduce((s, d) => s + d.cpu_pct, 0) / chartData.length).toFixed(1);
  const avgMem = (chartData.reduce((s, d) => s + d.mem_pct, 0) / chartData.length).toFixed(1);
  const totalBw = chartData.reduce((s, d) => s + d.bandwidth, 0);
  const bwLabel = totalBw >= 1024 ? `${(totalBw / 1024).toFixed(1)} GB` : `${totalBw.toFixed(1)} MB`;

  return (
    <section className="stats-panel">
      <div className="stats-panel-heading">
        <h2>Server Metrics</h2>
        <div className="stats-summary">
          <span>
            Avg CPU: <strong style={{ color: "var(--color-primary)" }}>{avgCpu}%</strong>
          </span>
          <span>
            Avg Mem: <strong style={{ color: "#5797df" }}>{avgMem}%</strong>
          </span>
          <span>
            Bandwidth: <strong style={{ color: "#d78f31" }}>{bwLabel}</strong>
          </span>
        </div>
      </div>
      <ResponsiveContainer width="100%" height={220}>
        <LineChart data={chartData} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--color-surface-highest)" vertical={false} />
          <XAxis
            dataKey="timestamp"
            type="number"
            scale="time"
            domain={["dataMin", "dataMax"]}
            ticks={ticks.length > 1 ? ticks : undefined}
            tickFormatter={time => (multiDay ? dateFormat : timeFormat).format(time)}
            tick={{ fontFamily: "monospace", fontSize: 10, fill: "var(--color-text-faint)" }}
            tickLine={false}
            axisLine={false}
            interval="preserveStartEnd"
            minTickGap={24}
          />
          <YAxis
            yAxisId="pct"
            domain={[0, 100]}
            tick={{ fontFamily: "monospace", fontSize: 10, fill: "var(--color-text-faint)" }}
            tickLine={false}
            axisLine={false}
            tickFormatter={(v: number) => `${v}%`}
          />
          <YAxis
            yAxisId="bw"
            orientation="right"
            domain={[0, Math.ceil(maxBw * 1.2)]}
            tick={{ fontFamily: "monospace", fontSize: 10, fill: "var(--color-text-faint)" }}
            tickLine={false}
            axisLine={false}
            tickFormatter={(v: number) => v >= 1024 ? `${(v / 1024).toFixed(1)}\u00a0GB` : `${v}\u00a0MB`}
          />
          <Tooltip
            labelFormatter={time => `${dateFormat.format(Number(time))} · ${timeFormat.format(Number(time))}`}
            contentStyle={{
              background: "var(--color-surface-high)",
              border: "1px solid var(--color-surface-highest)",
              borderRadius: "6px",
              fontFamily: "monospace",
              fontSize: "12px",
              color: "var(--color-text)",
            }}
            labelStyle={{ color: "var(--color-text)", marginBottom: "4px" }}
            formatter={(value, name) => name === "Bandwidth"
              ? `${Number(value).toFixed(2)} MB`
              : `${Number(value).toFixed(1)}%`}
          />
          <Line
            isAnimationActive={false}
            yAxisId="pct"
            type="monotone"
            dataKey="cpu_pct"
            name="CPU"
            stroke="var(--color-primary)"
            strokeWidth={1.5}
            dot={false}
            activeDot={{ r: 3, fill: "var(--color-primary)" }}
          />
          <Line
            isAnimationActive={false}
            yAxisId="pct"
            type="monotone"
            dataKey="mem_pct"
            name="Memory"
            stroke="#5797df"
            strokeWidth={1.5}
            dot={false}
            activeDot={{ r: 3, fill: "#5797df" }}
          />
          <Line
            isAnimationActive={false}
            yAxisId="bw"
            type="monotone"
            dataKey="bandwidth"
            name="Bandwidth"
            stroke="#d78f31"
            strokeWidth={1.5}
            dot={false}
            activeDot={{ r: 3, fill: "#d78f31" }}
          />
        </LineChart>
      </ResponsiveContainer>
    </section>
  );
}
