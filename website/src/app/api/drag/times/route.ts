import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import type { NextRequest } from "next/server";
import { readCircuit, soaked, type Circuit } from "@/app/drag/laguna-seca/circuit";
import { isCourse, isLeague, isPlayer, judged } from "@/app/drag/times";
import { store } from "./store";

// The best times: GET is a board or somebody's lap, POST puts a time on it or takes a player's own off.
export const dynamic = "force-dynamic";

const WORDS = 200_000; // characters; a lap is some 25,000
const TALK = 20; // messages a minute from one address
const talk = { minute: 0, from: new Map<string, number>() };

let roads: Promise<Circuit> | undefined;
const road = () =>
  (roads ??= readFile(path.join(process.cwd(), "public", "drag", "laguna", "circuit.bin")).then((packed) => {
    const file = gunzipSync(packed);
    return readCircuit(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
  }));
const away = () => Response.json({ error: "The leaderboards are not available" }, { status: 503 });

export async function GET(request: NextRequest) {
  const times = store();
  if (!times) return away();
  const { searchParams } = request.nextUrl;
  const [id, course, league] = ["id", "course", "league"].map((key) => searchParams.get(key));
  try {
    if (id !== null) {
      if (!/^\d{1,18}$/.test(id)) return new Response(null, { status: 400 });
      const lap = await times.lap(id);
      if (!lap) return new Response(null, { status: 404 });
      const { name, setup, time, path } = lap;
      return Response.json({ name, setup, time, path });
    }
    if (!isCourse(course) || !isLeague(league)) return new Response(null, { status: 400 });
    return Response.json({ rows: await times.top(course, league) });
  } catch {
    console.error("The leaderboard could not be read");
    return away();
  }
}

export async function POST(request: NextRequest) {
  const minute = Math.floor(Date.now() / 60_000);
  if (minute !== talk.minute) {
    talk.minute = minute;
    talk.from.clear();
  }
  // Nginx adds the address it saw to the end; anything before that is the visitor's own claim.
  const from = request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "local";
  const said = (talk.from.get(from) ?? 0) + 1;
  talk.from.set(from, said);
  if (said > TALK) return new Response(null, { status: 429 });
  if (Number(request.headers.get("content-length") ?? Infinity) > WORDS) return new Response(null, { status: 413 });
  const times = store();
  if (!times) return away();
  let body: { key?: unknown; entry?: { course?: unknown }; forget?: unknown };
  try {
    body = await request.json();
  } catch {
    return new Response(null, { status: 400 });
  }
  if (!body || !isPlayer(body.key)) return new Response(null, { status: 400 });
  const player = createHash("sha256").update(body.key).digest("hex");
  try {
    if (body.forget === true) {
      await times.forget(player);
      return new Response(null, { status: 204 });
    }
    const course = body.entry?.course;
    const circuit = course === "laguna-seca" ? await road() : course === "laguna-seca-wet" ? soaked(await road()) : undefined;
    const entry = judged(body.entry, circuit);
    if (!entry) return new Response(null, { status: 422 });
    return Response.json(await times.put(player, entry));
  } catch {
    console.error("The leaderboard could not be written");
    return away();
  }
}
