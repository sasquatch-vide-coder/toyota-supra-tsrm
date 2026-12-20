"use client";

export function MetricCard({
  label,
  value,
  prevValue,
  currentValue,
  invertTrend = false,
}: {
  label: string;
  value: string | number;
  prevValue?: number;
  currentValue?: number;
  invertTrend?: boolean;
}) {
  let trendEl = null;
  if (prevValue !== undefined && currentValue !== undefined && prevValue > 0 && currentValue !== prevValue) {
    const change = ((currentValue - prevValue) / prevValue) * 100;
    const isPositive = change > 0;
    const isGood = invertTrend ? !isPositive : isPositive;
    const arrow = isPositive ? "▲" : "▼";
    trendEl = (
      <span className={isGood ? "stats-up" : "stats-down"}>
        {arrow} {Math.abs(change).toFixed(0)}%
      </span>
    );
  }

  return (
    <div className="stats-metric">
      <p>{label}</p>
      <strong>{value}</strong>
      {trendEl}
    </div>
  );
}
