import { useState, type RefObject } from "react";
import { invitation, myName, nameMe, NAME_LENGTH, type Message } from "./online";
import styles from "./drag.module.css";

/** The room this player is in, if any, as shown on the page. */
export type LobbyState = {
  room?: string;
  open?: boolean; // to anyone, not only a friend with the link
  lost?: boolean;
  error?: Message["error"];
  ready?: boolean;
  foe?: { name: string; car: string; league: string; ready: boolean; here: boolean; crash?: boolean };
};
export type Net = { join: (room?: string) => void; leave: () => void; rename: () => void };

/** Where two players find each other. */
export function Lobby({ lobby, net, idle, anyone, name, setName }: { lobby: LobbyState; net: RefObject<Net>; idle: string; anyone: string; name: string; setName: (name: string) => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className={styles.lobby}>
      <p role="status">
        {lobby.error === "full"
          ? "Two drivers are already racing on that link."
          : lobby.error
            ? "The track is full right now. Try again in a minute."
            : lobby.lost
              ? "Connection lost, trying again"
              : lobby.foe
                ? <><b>{lobby.foe.name}</b> {lobby.foe.here ? (lobby.foe.ready ? "is ready" : "isn’t ready yet") : "is away, maybe in the garage"}. {lobby.foe.car}, {lobby.foe.league} class.</>
                : lobby.open
                  ? "Looking for another driver. Race the computer while you wait."
                  : lobby.room
                    ? "Send this link to a friend. Race the computer while you wait."
                    : idle}
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          (document.activeElement as HTMLElement | null)?.blur();
          if (lobby.room === undefined) net.current.join();
        }}
      >
        {!lobby.open && (
          <input
            aria-label="Your name"
            placeholder="Your name"
            maxLength={NAME_LENGTH}
            value={name}
            autoComplete="off"
            onChange={(event) => {
              nameMe(event.target.value);
              setName(myName());
            }}
            onBlur={() => net.current.rename()}
          />
        )}
        {lobby.room === undefined ? (
          <>
            <button type="submit">Invite a friend</button>
            <button type="button" onClick={() => net.current.join(anyone)}>
              Find a driver
            </button>
          </>
        ) : (
          <>
            {!lobby.foe && lobby.room && (
              <>
                <input aria-label="Link to this race" readOnly value={invitation(lobby.room)} onFocus={(event) => event.target.select()} />
                <button
                  type="button"
                  onClick={async (event) => {
                    const link = invitation(lobby.room!);
                    const field = event.currentTarget.previousElementSibling as HTMLInputElement;
                    try {
                      await navigator.clipboard.writeText(link);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 2000);
                    } catch {
                      field.focus(); // selected, ready to be copied by hand
                    }
                  }}
                >
                  {copied ? "Copied" : "Copy link"}
                </button>
              </>
            )}
            <button type="button" onClick={() => net.current.leave()}>
              {lobby.foe ? "Leave" : "Cancel"}
            </button>
          </>
        )}
      </form>
    </div>
  );
}
