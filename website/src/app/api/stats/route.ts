import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";

// 60-second response cache per period key
const cache = new Map<string, { data: object; ts: number }>();
const CACHE_TTL = 60_000;

export async function GET(request: NextRequest) {
  const requested = request.nextUrl.searchParams.get("period");
  const period = requested === "7d" || requested === "30d" || requested === "all" ? requested : "today";

  // A preview can read the existing public dashboard without sharing database credentials.
  if (!db) {
    const previewUrl = process.env.TSRM_STATS_PREVIEW_URL;
    if (previewUrl) {
      try {
        const url = new URL(previewUrl);
        url.searchParams.set("period", period);
        const response = await fetch(url, { signal: AbortSignal.timeout(10_000), cache: "no-store" });
        if (response.ok) return NextResponse.json(await response.json());
      } catch {
        console.error("Unable to reach the stats preview feed");
      }
    }
    return NextResponse.json({ error: "Analytics unavailable" }, { status: 503 });
  }

  // Check cache
  const cached = cache.get(period);
  if (cached && Date.now() - cached.ts < CACHE_TTL) {
    return NextResponse.json(cached.data);
  }

  let since: string;
  const now = new Date();
  switch (period) {
    case "7d":
      since = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
      break;
    case "30d":
      since = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
      break;
    case "all":
      since = new Date(0).toISOString();
      break;
    case "today":
    default:
      since = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
      break;
  }

  try {
    await db.query("SELECT public.refresh_stats_daily()");
    const { rows: [row] } = await db.query(
      `SELECT public.get_stats_metrics($1) AS metrics,
              public.get_stats_content($1) AS content_breakdown,
              public.get_stats_visitors($1) AS daily_visitors,
              json_array_length(public.get_live_sessions()) AS active_now,
              public.get_hourly_heatmap($1) AS hourly_heatmap,
              public.get_system_metrics($1) AS system_metrics,
              public.get_download_counts($1) AS download_counts`,
      [since],
    );
    const data = {
      unique_sessions: row.metrics.unique_sessions,
      prev_unique_sessions: row.metrics.prev_unique_sessions,
      ai_referrals: row.metrics.ai_referrals,
      active_now: row.active_now ?? 0,
      content_breakdown: row.content_breakdown ?? [],
      daily_visitors: row.daily_visitors ?? [],
      hourly_heatmap: row.hourly_heatmap ?? [],
      system_metrics: row.system_metrics ?? [],
      download_counts: row.download_counts ?? [],
    };
    cache.set(period, { data, ts: Date.now() });
    return NextResponse.json(data);
  } catch {
    console.error("PostgreSQL statistics query failed");
    return NextResponse.json({ error: "Failed to fetch metrics" }, { status: 500 });
  }
}
