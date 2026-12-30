// Where two players meet. Rooms live in the memory of the one server process: each player's browser
// drives their own car, and the room passes what it says on to the other and starts the race.

export type Line = { send: (message: object) => void; close: () => void };
type Seat = {
  me: string; // known only to the player who sits here
  state?: Record<string, unknown>;
  line?: Line; // while they are connected
  used: unknown; // the last "ready" that started a race
  since: number; // when the line was made or lost, ms
};
type Room = { code: string; open: boolean; race: number; seats: Seat[] };

const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const ROOM = /^[A-Z2-9]{8}$/;
export const PLAYER = /^[a-z0-9]{16,40}$/;
/** Friends may be off in the garage between races; strangers are not waited for. */
const PATIENCE = { friend: 10 * 60_000, stranger: 10_000 };

export class Rooms {
  private readonly rooms = new Map<string, Room>();
  constructor(
    private readonly now: () => number = Date.now,
    private readonly most = 500,
  ) {}

  get size() {
    return this.rooms.size;
  }

  /** Takes a seat, or the player's own again, and returns how to say that this line has dropped. */
  join(code: string | "any", me: string, line: Line): (() => void) | "full" | "busy" {
    this.sweep();
    const room = code === "any" ? this.match(me) : (this.rooms.get(code) ?? this.make(code, false));
    if (!room) return "busy";
    let seat = room.seats.find((other) => other.me === me);
    if (!seat) {
      if (room.seats.length > 1) return "full";
      room.seats.push((seat = { me, used: 0, since: 0 }));
    }
    const old = seat.line;
    seat.line = line;
    seat.since = this.now();
    old?.close();
    const foe = this.other(room, seat);
    line.send({ room: room.code, race: room.race, used: seat.used, foe: foe?.state ?? null, here: !!foe?.line });
    this.tell(room, seat);
    return () => {
      if (seat.line !== line) return;
      seat.line = undefined;
      seat.since = this.now();
      this.tell(room, seat);
    };
  }

  /** What a player last said of themselves. Two who are ready are sent off together. */
  say(code: string, me: string, state: Record<string, unknown>) {
    const room = this.rooms.get(code);
    const seat = room?.seats.find((other) => other.me === me);
    if (!room || !seat) return false;
    seat.state = state;
    this.tell(room, seat);
    if (room.seats.length === 2 && room.seats.every(({ line, state: said, used }) => line && said?.ready && said.ready !== used)) {
      // Never the number of an earlier race, even one from before the server restarted.
      room.race = Math.max(room.race + 1, this.now());
      for (const each of room.seats) {
        each.used = each.state!.ready;
        each.line!.send({ start: room.race });
      }
    }
    return true;
  }

  leave(code: string, me: string) {
    const room = this.rooms.get(code);
    const seat = room?.seats.find((other) => other.me === me);
    if (room && seat) this.empty(room, seat);
  }

  /** Clears the seats of players who have been gone too long. */
  sweep() {
    for (const room of [...this.rooms.values()])
      for (const seat of [...room.seats])
        if (!seat.line && this.now() - seat.since > PATIENCE[room.open ? "stranger" : "friend"]) this.empty(room, seat);
  }

  private match(me: string) {
    const open = [...this.rooms.values()].filter((room) => room.open);
    return (
      open.find(({ seats }) => seats.some((seat) => seat.me === me)) ??
      open.find(({ seats }) => seats.length === 1 && seats[0].line) ??
      this.make(Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => LETTERS[n % LETTERS.length]).join(""), true)
    );
  }
  private make(code: string, open: boolean) {
    if (this.rooms.size >= this.most) return;
    const room: Room = { code, open, race: 0, seats: [] };
    this.rooms.set(code, room);
    return room;
  }
  private other = (room: Room, seat: Seat) => room.seats.find((each) => each !== seat);
  private tell(room: Room, seat: Seat) {
    this.other(room, seat)?.line?.send({ foe: seat.state ?? null, here: !!seat.line });
  }
  private empty(room: Room, seat: Seat) {
    room.seats = room.seats.filter((each) => each !== seat);
    const { line } = seat;
    seat.line = undefined;
    line?.close();
    if (room.seats.length) room.seats[0].line?.send({ foe: null, here: false });
    else this.rooms.delete(room.code);
  }
}
