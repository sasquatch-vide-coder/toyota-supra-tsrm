"use client";

import { useEffect, useState } from "react";
import { MODELS } from "@/lib/models";
import { MetricCard } from "@/components/stats/MetricCard";
import { GrowthChart } from "@/components/stats/GrowthChart";
import { ContentBreakdown } from "@/components/stats/ContentBreakdown";
import { HourlyHeatmap } from "@/components/stats/HourlyHeatmap";
import { CumulativeChart } from "@/components/stats/CumulativeChart";
import { SystemMetricsChart } from "@/components/stats/SystemMetricsChart";

type Period = "today" | "7d" | "30d" | "all";

interface Stats {
  unique_sessions: number;
  prev_unique_sessions: number;
  active_now: number;
  ai_referrals?: { source: string; visits: number }[];
  content_breakdown: { model: string; views: number; pct: number }[];
  daily_visitors: { day: string; visitors: number; views: number }[];
  hourly_heatmap: { dow: number; hour: number; views: number }[];
  system_metrics: { recorded_at: string; cpu_pct: number; mem_pct: number; net_rx_mb: number; net_tx_mb: number }[];
  download_counts: { model: string; downloads: number }[];
}

const periods: { value: Period; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "7d", label: "7 Days" },
  { value: "30d", label: "30 Days" },
  { value: "all", label: "All Time" },
];

export default function StatsClient() {
  const [period, setPeriod] = useState<Period>("7d");
  const [report, setReport] = useState<{ period: Period; data: Stats; updated: Date } | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    async function refresh() {
      try {
        const res = await fetch(`/api/stats?period=${period}`, { signal });
        if (!res.ok) throw new Error("Stats unavailable");
        const data: Stats = await res.json();
        if (signal.aborted) return;
        setReport({ period, data, updated: new Date() });
        setFailed(false);
      } catch {
        if (!signal.aborted) setFailed(true);
      }
    }

    setFailed(false);
    refresh();
    const timer = window.setInterval(refresh, 30_000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [period, retry]);

  // Keep the last successful refresh, but never label it as a different period.
  const stats = report?.period === period ? report.data : null;
  const downloads = new Map(stats?.download_counts.map(d => [d.model, d.downloads]));

  return (
    <main className="wrap stats-container">
      <div className="stats-header">
        <div>
          <h1 className="display">Site Stats</h1>
          <p className="stats-updated">
            {stats && report ? `Updated ${report.updated.toLocaleTimeString()} · ` : ""}
            Refreshes every 30s
          </p>
        </div>
        <div className="stats-metrics">
          <MetricCard
            label="Total Visitors"
            value={stats?.unique_sessions.toLocaleString() ?? "—"}
            currentValue={stats?.unique_sessions}
            prevValue={stats?.prev_unique_sessions}
          />
          <MetricCard label="Active Now" value={stats?.active_now ?? "—"} />
        </div>
        <div className="stats-periods" role="group" aria-label="Time period">
          {periods.map(p => (
            <button key={p.value} aria-pressed={period === p.value} onClick={() => setPeriod(p.value)}>
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {failed && (
        <div className="stats-error" role="alert">
          {stats ? "Refresh failed. Showing the last available data." : "Site analytics are temporarily unavailable."}
          <button className="text-link" onClick={() => setRetry(n => n + 1)}>Retry</button>
        </div>
      )}

      {stats ? (
        <>
          <CumulativeChart data={stats.daily_visitors} period={period} />
          <GrowthChart data={stats.daily_visitors} period={period} />
          <SystemMetricsChart data={stats.system_metrics} />
          <div className="stats-bottom-grid">
            <ContentBreakdown data={stats.content_breakdown} />
            <HourlyHeatmap data={stats.hourly_heatmap} />
          </div>
          <section className="stats-panel">
            <h2>Downloads</h2>
            <dl className="stats-downloads">
              {MODELS.map(model => (
                <div key={model.id}>
                  <dt>{model.name}</dt>
                  <dd>{(downloads.get(model.id) ?? 0).toLocaleString()}</dd>
                </div>
              ))}
            </dl>
          </section>
          {stats.ai_referrals && (
            <section className="stats-panel">
              <h2>AI referrals</h2>
              <p className="hint">
                {stats.ai_referrals.length ? "Sessions with a known AI referrer. Visits without a referrer are excluded." : "No recognized AI referrals in this period."}
              </p>
              <dl className="stats-downloads">
                {stats.ai_referrals.map(({ source, visits }) => (
                  <div key={source}><dt>{source}</dt><dd>{visits.toLocaleString()}</dd></div>
                ))}
              </dl>
            </section>
          )}
        </>
      ) : !failed && (
        <div className="stats-panel stats-loading" role="status">Loading stats…</div>
      )}
    </main>
  );
}
