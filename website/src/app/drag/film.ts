import type { PerspectiveCamera } from "three";
import type { Circling } from "./driven";
import type { PadButton } from "./gamepad";
import { ANGLES, Rig, type Angle, type Hand, type Site } from "./reel";
import type { Puppet, Tape } from "./tape";

export const SPEEDS = [0.1, 0.25, 0.5, 1, 2] as const;
/** How a renderer is told to look at another car than the player's, from another place. */
export type View = { on: Circling; aim(camera: PerspectiveCamera, seconds: number): boolean; pace: number };
type Pad = { look: [number, number]; move: [number, number]; gas: number; brake: number; pressed: PadButton[] };

const HELD = ["KeyW", "KeyA", "KeyS", "KeyD", "KeyR", "KeyF"] as const;

/** A tape being watched: where it is, how fast it runs, and who holds the camera. */
export class Film {
  readonly cast: Puppet[];
  readonly rig: Rig;
  at: number;
  paused = false;
  speed = 1;
  focus = 0;
  bare = false; // nothing but the picture
  over = false; // the player has seen enough
  private wanted = false; // a picture of the next one drawn
  private shown: number;
  private readonly down = new Set<string>();
  private pad: Omit<Pad, "pressed"> = { look: [0, 0], move: [0, 0], gas: 0, brake: 0 };
  private camera?: PerspectiveCamera;

  constructor(
    readonly tape: Tape,
    readonly names: readonly string[],
    site: Site,
    canvas: HTMLCanvasElement,
    signal: AbortSignal,
  ) {
    this.cast = tape.cast();
    this.rig = new Rig(site);
    this.at = this.shown = tape.from;
    let grip: { id: number; x: number; y: number } | undefined;
    canvas.addEventListener("pointerdown", (event) => {
      if (!event.button) grip = { id: event.pointerId, x: event.clientX, y: event.clientY };
    }, { signal });
    canvas.addEventListener("pointermove", ({ pointerId, clientX, clientY }) => {
      if (grip?.id !== pointerId) return;
      this.rig.drag(clientX - grip.x, clientY - grip.y);
      grip = { id: pointerId, x: clientX, y: clientY };
    }, { signal });
    canvas.addEventListener("lostpointercapture", () => (grip = undefined), { signal });
    canvas.addEventListener("wheel", (event) => {
      event.preventDefault();
      this.rig.zoom(Math.exp(Math.max(-120, Math.min(120, event.deltaY)) * 0.0011));
    }, { signal, passive: false });
  }

  /** The cameras that there are for the car in the picture: only the player's own has a seat to look from. */
  get angles() {
    return ANGLES.filter((angle) => angle !== "cockpit" || this.focus === 0);
  }
  get angle() {
    return this.rig.angle;
  }
  use(angle: Angle) {
    if (this.camera && this.angles.includes(angle)) this.rig.use(angle, this.camera);
  }
  next() {
    const { angles } = this;
    this.use(angles[(angles.indexOf(this.angle) + 1) % angles.length]);
  }
  follow(by: number) {
    this.focus = (this.focus + by + this.cast.length) % this.cast.length;
    if (!this.angles.includes(this.angle)) this.use("follow");
    this.rig.jump();
  }
  seek(at: number) {
    const { from, to } = this.tape;
    this.at = Math.max(from, Math.min(to, at));
    this.rig.jump();
  }
  play() {
    if (this.paused && this.at >= this.tape.to) this.seek(this.tape.from);
    this.paused = !this.paused;
  }
  pace(by: number) {
    const i = SPEEDS.indexOf(this.speed as (typeof SPEEDS)[number]);
    this.speed = SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, i + by))];
  }
  shoot() {
    this.wanted = true;
  }
  close() {
    this.over = true;
  }

  /** Does what a key says. Tells whether it says anything here. */
  key(code: string, held: boolean) {
    if ((HELD as readonly string[]).includes(code)) {
      if (held) this.down.add(code);
      else this.down.delete(code);
      return true;
    }
    const does: Record<string, () => void> = {
      Space: () => this.play(),
      ArrowLeft: () => this.seek(this.at - 5),
      ArrowRight: () => this.seek(this.at + 5),
      ArrowUp: () => this.pace(1),
      ArrowDown: () => this.pace(-1),
      KeyC: () => this.next(),
      KeyQ: () => this.follow(-1),
      KeyE: () => this.follow(1),
      KeyP: () => this.shoot(),
      KeyH: () => (this.bare = !this.bare),
      KeyB: () => this.close(),
      Escape: () => this.close(),
    };
    if (held) does[code]?.();
    return code in does;
  }
  release() {
    this.down.clear();
  }
  hold({ pressed, ...pad }: Pad) {
    this.pad = pad;
    const does: Partial<Record<PadButton, () => void>> = {
      A: () => this.play(),
      B: () => this.close(),
      X: () => this.shoot(),
      Y: () => this.next(),
      LB: () => this.follow(-1),
      RB: () => this.follow(1),
      Left: () => this.seek(this.at - 5),
      Right: () => this.seek(this.at + 5),
      Up: () => this.pace(1),
      Down: () => this.pace(-1),
      View: () => (this.bare = !this.bare),
    };
    for (const button of pressed) does[button]?.();
  }

  /** Runs on for so many seconds of the player's time. */
  advance(seconds: number) {
    const { tape, down, pad } = this;
    if (!this.paused) this.at += seconds * this.speed;
    if (this.at >= tape.to) {
      this.at = tape.to;
      this.paused = true;
    }
    const passed = this.at - this.shown;
    tape.show(this.at, this.cast, Math.abs(passed) < 0.5 ? passed : 0);
    this.shown = this.at;
    const key = (code: (typeof HELD)[number]) => Number(down.has(code));
    const hand: Hand = {
      move: [key("KeyD") - key("KeyA") || pad.move[0], key("KeyS") - key("KeyW") || pad.move[1]],
      look: pad.look,
      rise: key("KeyR") - key("KeyF"),
      zoom: pad.brake - pad.gas,
    };
    this.rig.steer(hand, seconds);
  }
  get view(): View {
    return {
      pace: this.paused ? 0 : this.speed,
      on: this.cast[this.focus],
      aim: (camera, seconds) => {
        this.camera = camera;
        return this.rig.aim(camera, this.cast[this.focus], seconds);
      },
    };
  }
  /** Once it is drawn, and before the browser clears it, a picture can be kept. */
  drawn(canvas: HTMLCanvasElement, name: string) {
    if (!this.wanted) return;
    this.wanted = false;
    canvas.toBlob((blob) => {
      if (!blob) return;
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `${name}-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, "-")}.png`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    }, "image/png");
  }
  /** What the page shows of it. */
  get state() {
    const { at, tape, paused, speed, focus, names, angle, angles, bare } = this;
    return { at: at - tape.from, length: tape.length, paused, speed, focus, name: names[focus], alone: names.length < 2, angle, angles, bare };
  }
}
export type Showing = Film["state"];
