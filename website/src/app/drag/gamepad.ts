/** Where an Xbox controller has its buttons in the browser's standard layout. */
const BUTTONS = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, View: 8, Menu: 9, LS: 10, RS: 11, Up: 12, Down: 13, Left: 14, Right: 15 } as const;
export type PadButton = keyof typeof BUTTONS;
const NAMES = Object.keys(BUTTONS) as PadButton[];

/** Sticks never quite rest in the middle: nothing below `from`, and all of the way from there on. */
export function past(value: number, from: number) {
  return Math.sign(value) * Math.min(1, Math.max(0, (Math.abs(value) - from) / (0.98 - from)));
}
/** A stick pushed off center in any direction. */
function stick(x = 0, y = 0): [x: number, y: number] {
  const push = Math.hypot(x, y);
  return push ? [(x / push) * past(push, 0.18), (y / push) * past(push, 0.18)] : [0, 0];
}

/** The controller in the player's hands. */
export function controller() {
  let seen = -1; // the controller read last
  let before = new Set<PadButton>();
  let stale = new Set<PadButton>(NAMES); // down since before anyone was looking, so they do nothing until let go
  let pad: Gamepad | undefined;
  return {
    /** What it does right now, and which buttons went down since the last time. Nothing while another window is in use. */
    read() {
      const all = document.hasFocus() ? (navigator.getGamepads?.() ?? []) : [];
      pad = all.reduce<Gamepad | undefined>((best, one) => (one?.connected && one.mapping === "standard" && (!best || one.timestamp > best.timestamp) ? one : best), undefined);
      if (!pad || pad.index !== seen) {
        seen = pad?.index ?? -1;
        stale = new Set(NAMES);
      }
      const { buttons = [], axes = [] } = pad ?? {};
      const now = new Set(NAMES.filter((name) => buttons[BUTTONS[name]]?.pressed || (buttons[BUTTONS[name]]?.value ?? 0) > 0.08));
      for (const name of stale) if (!now.has(name)) stale.delete(name);
      for (const name of stale) now.delete(name);
      const pressed = [...now].filter((name) => !before.has(name));
      before = now;
      const trigger = (name: "LT" | "RT") => (now.has(name) ? past(buttons[BUTTONS[name]].value, 0.06) : 0);
      // A lane is held with small movements, so the middle of the stick is the gentle part.
      const turn = past(axes[0] ?? 0, 0.14);
      const look = stick(axes[2], axes[3]);
      return {
        gas: trigger("RT"),
        brake: trigger("LT"),
        steer: -Math.sign(turn) * Math.abs(turn) ** 1.4 || 0, // to the left, as the car has it
        move: stick(axes[0], axes[1]),
        look,
        down: now,
        pressed,
        used: now.size > 0 || !!turn || !!look[0] || !!look[1],
      };
    },
    /** Whatever is held now has to be let go before it counts again. */
    settle() {
      stale = new Set(NAMES);
    },
    live: () => !!pad,
    rumble(strong: number, weak: number, ms: number) {
      pad?.vibrationActuator?.playEffect?.("dual-rumble", { duration: ms, strongMagnitude: strong, weakMagnitude: weak }).catch(() => {});
    },
  };
}

/** Moves the highlight to the nearest button that way, for menus without a mouse. */
export function highlight(root: HTMLElement, way: "Up" | "Down" | "Left" | "Right", from: { x: number; y: number }) {
  const at = document.activeElement instanceof HTMLElement && document.activeElement !== document.body && root.contains(document.activeElement) ? document.activeElement : undefined;
  const middle = (box: DOMRect) => ({ x: box.left + box.width / 2, y: box.top + box.height / 2 });
  const start = at ? middle(at.getBoundingClientRect()) : from;
  const across = way === "Left" || way === "Right";
  const sign = way === "Right" || way === "Down" ? 1 : -1;
  let best: HTMLElement | undefined,
    least = Infinity;
  for (const one of root.querySelectorAll<HTMLElement>("button:not(:disabled), a[href]")) {
    const box = one.getBoundingClientRect();
    if (one === at || !box.width || getComputedStyle(one).visibility === "hidden") continue;
    const { x, y } = middle(box);
    // What a list has scrolled out of sight can only be reached from inside that list.
    const list = one.closest("ul");
    const frame = list?.getBoundingClientRect();
    if (frame && (y < frame.top || y > frame.bottom) && !(at && list!.contains(at))) continue;
    const [ahead, aside] = across ? [(x - start.x) * sign, Math.abs(y - start.y)] : [(y - start.y) * sign, Math.abs(x - start.x)];
    if (ahead < 4) continue;
    const far = ahead + aside * 2.2;
    if (far < least) [best, least] = [one, far];
  }
  best?.focus();
  best?.scrollIntoView({ block: "nearest" });
  return best ? middle(best.getBoundingClientRect()) : start;
}
