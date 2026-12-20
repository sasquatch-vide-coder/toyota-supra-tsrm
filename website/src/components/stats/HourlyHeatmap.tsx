"use client";

import { Fragment } from "react";

interface HeatmapPoint {
  dow: number;
  hour: number;
  views: number;
}

const dayLabels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function formatHour(h: number): string {
  if (h === 0) return "12a";
  if (h < 12) return `${h}a`;
  if (h === 12) return "12p";
  return `${h - 12}p`;
}

export function HourlyHeatmap({ data }: { data: HeatmapPoint[] }) {
  if (!data.length) {
    return <div className="stats-panel stats-loading">No heatmap data yet</div>;
  }

  const grid: number[][] = Array.from({ length: 7 }, () => Array(24).fill(0));
  let maxViews = 1;
  for (const point of data) {
    grid[point.dow][point.hour] = point.views;
    maxViews = Math.max(maxViews, point.views);
  }

  function color(intensity: number) {
    return intensity === 0 ? "var(--color-surface-high)" : `rgba(240, 58, 48, ${intensity * 0.85 + 0.15})`;
  }

  return (
    <section className="stats-panel">
      <div className="stats-panel-heading">
        <h2>Traffic Heatmap</h2>
        <div className="stats-heat-key">
          Less
          {[0, 0.25, 0.5, 0.75, 1].map(v => <span key={v} style={{ background: color(v) }} />)}
          More
        </div>
      </div>
      <div className="stats-heatmap">
        <span />
        {Array.from({ length: 8 }, (_, i) => <span key={i} className="stats-hour">{formatHour(i * 3)}</span>)}
        {dayLabels.map((day, dow) => (
          <Fragment key={day}>
            <span>{day}</span>
            {grid[dow].map((views, hour) => (
              <div
                key={hour}
                style={{ background: color(views / maxViews) }}
                title={`${day} ${formatHour(hour)}: ${views} views`}
              />
            ))}
          </Fragment>
        ))}
      </div>
    </section>
  );
}
