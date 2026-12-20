import { NextRequest } from "next/server";
import { db } from "@/lib/db";

// CIDR ranges excluded from analytics (owner IPs)
const EXCLUDED_RANGES: { network: number; mask: number }[] = [];

function parseIp(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let n = 0;
  for (const p of parts) {
    const v = parseInt(p, 10);
    if (isNaN(v) || v < 0 || v > 255) return null;
    n = (n << 8) | v;
  }
  return n >>> 0; // unsigned
}

function addCidr(cidr: string) {
  const [ipStr, bitsStr] = cidr.split("/");
  const ip = parseIp(ipStr);
  if (ip === null) return;
  const bits = parseInt(bitsStr, 10);
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  EXCLUDED_RANGES.push({ network: (ip & mask) >>> 0, mask });
}

addCidr("66.219.208.0/20");

function isExcludedIp(ip: string): boolean {
  const n = parseIp(ip);
  if (n === null) return false;
  return EXCLUDED_RANGES.some((r) => (n & r.mask) >>> 0 === r.network);
}

// In-memory rate limiting
const rateMap = new Map<string, { count: number; resetAt: number }>();
const RATE_LIMIT = 120;
const RATE_WINDOW_MS = 60_000;

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = rateMap.get(ip);
  if (!entry || now > entry.resetAt) {
    rateMap.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return false;
  }
  entry.count++;
  return entry.count > RATE_LIMIT;
}

// Periodic cleanup to prevent memory leak
setInterval(() => {
  const now = Date.now();
  for (const [ip, entry] of rateMap) {
    if (now > entry.resetAt) rateMap.delete(ip);
  }
}, RATE_WINDOW_MS);

export async function POST(request: NextRequest) {
  if (!db) return new Response(null, { status: 204 });
  try {
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    if (isExcludedIp(ip)) {
      return new Response(null, { status: 204 });
    }
    if (isRateLimited(ip)) {
      return new Response(null, { status: 429 });
    }

    const body = await request.json();
    const { sid, path, referrer, sw, sh, type = "pageview" } = body;

    if (!sid || typeof sid !== "string") {
      return new Response(null, { status: 400 });
    }

    if (type === "heartbeat") {
      await db.query("SELECT public.heartbeat_session($1)", [sid]);
      return new Response(null, { status: 204 });
    }

    // Pageview validation
    if (!path || typeof path !== "string" || !path.startsWith("/") || path.length > 500) {
      return new Response(null, { status: 400 });
    }

    const safeReferrer = typeof referrer === "string" && referrer.length <= 2000 ? referrer : null;
    const ua = request.headers.get("user-agent") || null;
    const screenW = typeof sw === "number" && sw > 0 && sw < 10000 ? sw : null;
    const screenH = typeof sh === "number" && sh > 0 && sh < 10000 ? sh : null;

    // Record both halves of a visit atomically in one round trip.
    await db.query(
      `WITH view_event AS (
         INSERT INTO public.page_views
           (session_id, path, referrer, user_agent, screen_width, screen_height)
         VALUES ($1, $2, $3, $4, $5, $6)
       )
       SELECT public.upsert_session($1, $2, $3, $4, $5, $6)`,
      [sid, path, safeReferrer, ua, screenW, screenH],
    );

    return new Response(null, { status: 204 });
  } catch {
    return new Response(null, { status: 500 });
  }
}
