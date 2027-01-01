import { db } from "@/lib/db";
import { RULES, SHOWN, type Course, type Entry, type Row } from "@/app/drag/times";

// Where the best times are kept: in the table that scripts/race_times.sql makes, or, on a computer
// without a database, in memory for as long as the development server runs.

export type Store = {
  top(course: Course, league: string): Promise<Row[]>;
  lap(id: string): Promise<Pick<Entry, "name" | "setup" | "time" | "path"> | undefined>;
  /** Keeps it if it is the player's best. Returns their line on the board and its place. */
  put(player: string, entry: Entry): Promise<{ id: string; place: number }>;
  forget(player: string): Promise<void>;
};
const KEPT = 200; // of each class on each course

type Pool = NonNullable<typeof db>;
export const inDatabase = (pool: Pick<Pool, "query">): Store => ({
  async top(course, league) {
    const { rows } = await pool.query("SELECT id::text, name, car, hp, seconds AS time FROM public.race_times WHERE rules = $1 AND course = $2 AND league = $3 ORDER BY seconds, id LIMIT $4", [RULES, course, league, SHOWN]);
    return rows;
  },
  async lap(id) {
    const { rows } = await pool.query("SELECT name, setup, seconds AS time, path FROM public.race_times WHERE id = $1 AND path IS NOT NULL", [id]);
    return rows[0];
  },
  async put(player, { course, league, name, car, hp, time, setup, path }) {
    await pool.query("UPDATE public.race_times SET name = $2 WHERE player = $1 AND name <> $2", [player, name]);
    await pool.query(
      `INSERT INTO public.race_times AS old (rules, course, league, player, name, car, hp, seconds, setup, path)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (rules, course, league, player) DO UPDATE
         SET car = EXCLUDED.car, hp = EXCLUDED.hp, seconds = EXCLUDED.seconds, setup = EXCLUDED.setup, path = EXCLUDED.path, created_at = now()
         WHERE EXCLUDED.seconds < old.seconds`,
      [RULES, course, league, player, name, car, hp, time, JSON.stringify(setup), path ? JSON.stringify(path) : null],
    );
    const { rows } = await pool.query(
      `SELECT mine.id::text, (SELECT count(*)::int + 1 FROM public.race_times ahead
         WHERE ahead.rules = mine.rules AND ahead.course = mine.course AND ahead.league = mine.league AND ahead.seconds < mine.seconds) AS place
       FROM public.race_times mine WHERE mine.rules = $1 AND mine.course = $2 AND mine.league = $3 AND mine.player = $4`,
      [RULES, course, league, player],
    );
    await pool.query("DELETE FROM public.race_times WHERE id IN (SELECT id FROM public.race_times WHERE rules = $1 AND course = $2 AND league = $3 ORDER BY seconds, id OFFSET $4)", [RULES, course, league, KEPT]);
    return rows[0];
  },
  async forget(player) {
    await pool.query("DELETE FROM public.race_times WHERE player = $1", [player]);
  },
});

export function inMemory(): Store {
  let rows: (Entry & { id: string; player: string })[] = [];
  let last = 0;
  const on = (course: string, league: string) => rows.filter((row) => row.course === course && row.league === league).sort((a, b) => a.time - b.time);
  return {
    top: async (course, league) => on(course, league).slice(0, SHOWN).map(({ id, name, car, hp, time }) => ({ id, name, car, hp, time })),
    lap: async (id) => rows.find((row) => row.id === id && row.path),
    async put(player, entry) {
      const old = rows.find((row) => row.player === player && row.course === entry.course && row.league === entry.league);
      for (const row of rows) if (row.player === player) row.name = entry.name;
      if (old && entry.time < old.time) Object.assign(old, entry);
      const row = old ?? { ...entry, player, id: String(++last) };
      if (!old) rows.push(row);
      const all = on(entry.course, entry.league);
      const beyond = new Set(all.slice(KEPT));
      rows = rows.filter((one) => !beyond.has(one));
      return { id: row.id, place: 1 + all.filter(({ time }) => time < row.time).length };
    },
    async forget(player) {
      rows = rows.filter((row) => row.player !== player);
    },
  };
}

const shared = globalThis as { dragTimes?: Store };
export const store = (): Store | undefined => (db ? inDatabase(db) : process.env.NODE_ENV === "development" ? (shared.dragTimes ??= inMemory()) : undefined);
