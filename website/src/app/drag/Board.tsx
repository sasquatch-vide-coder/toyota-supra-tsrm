import { Ghost, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CARS } from "./cars";
import { cleanName, myName, nameMe, NAME_LENGTH } from "./online";
import { board, COURSE_NAMES, mine, share, sharing, withdraw, type Course, type Row } from "./times";
import { CLASSES } from "./upgrades";
import styles from "./board.module.css";

const clock = (seconds: number, course: Course) => (course === "quarter-mile" ? seconds.toFixed(3) : `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(3).padStart(6, "0")}`);

/** The best times on a course, class by class. */
export function Board({ course, league: first, close, race }: { course: Course; league: string; close: () => void; race?: (row: Row) => Promise<boolean> }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [league, setLeague] = useState(first);
  const [rows, setRows] = useState<Row[] | "missing">();
  const [name, setName] = useState("");
  const [shared, setShared] = useState(false);
  const [busy, setBusy] = useState("");
  const [trouble, setTrouble] = useState("");
  const [turn, setTurn] = useState(0); // asks for the board again

  useEffect(() => {
    dialog.current?.showModal();
    setName(myName());
    setShared(sharing());
  }, []);
  useEffect(() => {
    const ending = new AbortController();
    board(course, league, ending.signal)
      .then(setRows)
      .catch(() => ending.signal.aborted || setRows("missing"));
    return () => ending.abort();
  }, [course, league, turn]);

  const own = mine(course, league);
  async function act(what: string, how: () => Promise<unknown>, failed: string) {
    setBusy(what);
    setTrouble("");
    try {
      if ((await how()) === false) setTrouble(failed);
    } catch {
      setTrouble(failed);
    }
    setBusy("");
    setShared(sharing());
    setTurn((n) => n + 1);
  }

  return (
    <dialog ref={dialog} className={styles.board} aria-label={`Best times, ${COURSE_NAMES[course]}`} onClose={close} onClick={(event) => event.target === dialog.current && dialog.current.close()}>
      <div className={styles.inside}>
        <header>
          <h2>{COURSE_NAMES[course]}</h2>
          <button aria-label="Close" title="Close (Esc)" onClick={() => dialog.current?.close()}>
            <X size={18} />
          </button>
        </header>
        <div className={styles.classes} role="group" aria-label="Class">
          {CLASSES.map(({ name }) => (
            <button key={name} aria-pressed={name === league} onClick={() => (setRows(undefined), setLeague(name))}>
              {name}
            </button>
          ))}
        </div>
        {rows === "missing" ? (
          <p className={styles.empty}>The leaderboards aren’t available right now.</p>
        ) : !rows ? (
          <p className={styles.empty}>Loading the times</p>
        ) : !rows.length ? (
          <p className={styles.empty}>Nobody has set a time in this class yet.</p>
        ) : (
          <ol className={styles.rows}>
            {rows.map((row, i) => (
              <li key={row.id} data-self={own?.sent === row.id}>
                <b>{i + 1}</b>
                <strong>{row.name}</strong>
                <span>
                  {CARS[row.car]?.name}, {row.hp.toLocaleString("en-US")} hp
                </span>
                <em>{clock(row.time, course)}</em>
                {race && (
                  <button disabled={!!busy} title={`Race the ghost of ${row.name}’s lap`} onClick={() => act(row.id, async () => (await race(row)) && (dialog.current?.close(), true), "Couldn’t load that lap. Try again.")}>
                    <Ghost size={15} /> {busy === row.id ? "Loading" : "Race it"}
                  </button>
                )}
              </li>
            ))}
          </ol>
        )}
        <footer>
          <p>
            Your best here <b>{own ? clock(own.time, course) : "–"}</b>
          </p>
          {shared ? (
            <p>
              Your times are posted as <b>{name}</b>
              <button disabled={!!busy} onClick={() => act("off", withdraw, "Couldn’t remove your times. Try again.")}>
                {busy === "off" ? "Removing" : "Remove my times"}
              </button>
            </p>
          ) : (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                nameMe(name.trim());
                void act("on", share, "Couldn’t post your times. Try again.");
              }}
            >
              <label>
                Name
                <input value={name} maxLength={NAME_LENGTH} placeholder="Shown to everyone" onChange={(event) => setName(cleanName(event.target.value))} />
              </label>
              <button disabled={!name.trim() || !!busy}>{busy === "on" ? "Posting" : "Post my best times"}</button>
            </form>
          )}
          {trouble && <p role="alert">{trouble}</p>}
        </footer>
      </div>
    </dialog>
  );
}
