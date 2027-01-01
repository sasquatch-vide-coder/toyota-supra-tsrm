import type { NextRequest } from "next/server";
import { ANYONE, PLAYER, ROOM, Rooms } from "@/app/drag/rooms";

// Multiplayer for the drag strip: GET is a player's seat in a room for as long as it stays open, and
// POST is what they have to say. Works while the site runs as a single process, as it does.
export const dynamic = "force-dynamic";

const LINES = 16; // at once from one address
const TALK = 40; // messages a second from one address, enough for a few players at home
const WORDS = 2048; // characters in a message
const BEAT = 15_000; // ms; Nginx drops a line that is silent for 60 s

type Host = { rooms: Rooms; lines: Map<string, number>; talk: Map<string, number>; second: number };
// Kept across hot reloads.
const shared = globalThis as { dragHost?: Host };
const host = (shared.dragHost ??= { rooms: new Rooms(), lines: new Map(), talk: new Map(), second: 0 });

/** Nginx adds the address it saw to the end; anything before that is the visitor's own claim. */
const address = (request: NextRequest) => request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "local";

export function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const room = searchParams.get("room") ?? "";
  const me = searchParams.get("me") ?? "";
  if ((!Object.values<string>(ANYONE).includes(room) && !ROOM.test(room)) || !PLAYER.test(me)) return new Response(null, { status: 400 });
  const from = address(request);
  const text = new TextEncoder();
  let end = () => {};
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      let open = true;
      let beat: ReturnType<typeof setInterval> | undefined;
      let left: ReturnType<Rooms["join"]> | undefined;
      const lines = host.lines.get(from) ?? 0;
      host.lines.set(from, lines + 1);
      end = () => {
        if (!open) return;
        open = false;
        clearInterval(beat);
        const others = host.lines.get(from)! - 1;
        if (others) host.lines.set(from, others);
        else host.lines.delete(from);
        if (typeof left === "function") left();
        try {
          controller.close();
        } catch {
          /* The browser closed it first. */
        }
      };
      const send = (message: object) => {
        if (!open) return;
        // Nobody is reading at the other end.
        if ((controller.desiredSize ?? 0) < -200) return end();
        controller.enqueue(text.encode(`data: ${JSON.stringify(message)}\n\n`));
      };
      controller.enqueue(text.encode("retry: 1500\n\n"));
      left = lines < LINES ? host.rooms.join(room, me, { send, close: end }) : "busy";
      if (typeof left === "string") {
        send({ error: left });
        return end();
      }
      beat = setInterval(() => {
        send({});
        host.rooms.sweep();
      }, BEAT);
      if (!open) clearInterval(beat);
    },
    cancel: () => end(),
  });
  request.signal.addEventListener("abort", () => end(), { once: true });
  return new Response(body, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no", // Nginx passes each message on at once
    },
  });
}

export async function POST(request: NextRequest) {
  const second = Math.floor(Date.now() / 1000);
  if (second !== host.second) {
    host.second = second;
    host.talk.clear();
  }
  const from = address(request);
  const said = (host.talk.get(from) ?? 0) + 1;
  host.talk.set(from, said);
  if (said > TALK) return new Response(null, { status: 429 });
  if (Number(request.headers.get("content-length") ?? Infinity) > WORDS) return new Response(null, { status: 413 });
  try {
    const { room, me, state, leave } = await request.json();
    if (typeof room !== "string" || typeof me !== "string") return new Response(null, { status: 400 });
    if (leave) host.rooms.leave(room, me);
    else if (!state || typeof state !== "object" || Array.isArray(state)) return new Response(null, { status: 400 });
    else if (!host.rooms.say(room, me, state)) return new Response(null, { status: 410 });
    return new Response(null, { status: 204 });
  } catch {
    return new Response(null, { status: 400 });
  }
}
