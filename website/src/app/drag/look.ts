import type { Car, CarId } from "./cars";
import { spend } from "./purse";
import { keep, recall } from "./storage";

// What a car looks like: paint, wheels and glass. None of it changes how it drives.

export type Coat = "gloss" | "metallic" | "pearl" | "satin";
export type Design = "stock" | "five" | "mesh" | "six" | "deep" | "turbine" | "split";
export type Look = {
  paint?: string; // #rrggbb; without it, the color it left the factory in
  coat: Coat;
  wheels: Design;
  metal: string; // the color of the wheels
  calipers: string;
  tint: number; // how dark the glass is, 0 to 3
};
export const PLAIN: Look = { coat: "gloss", wheels: "stock", metal: "#c9cacb", calipers: "#b3160f", tint: 0 };

type Choice<T> = { id: T; name: string; price: number };
export const PAINTS: { name: string; color: string }[] = [
  { name: "Super white", color: "#f2f2ee" },
  { name: "Silver", color: "#a9adb1" },
  { name: "Gunmetal", color: "#3c4046" },
  { name: "Black", color: "#0b0b0d" },
  { name: "Red", color: "#a30d12" },
  { name: "Burgundy", color: "#4a0a16" },
  { name: "Orange", color: "#d4510b" },
  { name: "Yellow", color: "#e8b308" },
  { name: "Lime", color: "#7fae16" },
  { name: "Forest green", color: "#0d3b25" },
  { name: "Teal", color: "#0b6f76" },
  { name: "Sky blue", color: "#4f95c9" },
  { name: "Royal blue", color: "#113a9c" },
  { name: "Midnight purple", color: "#2a1448" },
  { name: "Bronze", color: "#6f4a25" },
  { name: "Pink", color: "#d0588f" },
];
export const COATS: Choice<Coat>[] = [
  { id: "gloss", name: "Gloss", price: 600 },
  { id: "metallic", name: "Metallic", price: 900 },
  { id: "pearl", name: "Pearl", price: 1500 },
  { id: "satin", name: "Satin", price: 1100 },
];
export const DESIGNS: (Choice<Design> & { text: string })[] = [
  { id: "stock", name: "Factory", price: 0, text: "The wheels it came with." },
  { id: "five", name: "Five-spoke", price: 1200, text: "Thick, plain spokes that show off the brakes." },
  { id: "six", name: "Six-spoke", price: 1600, text: "A forged classic from the nineties." },
  { id: "split", name: "Split-spoke", price: 1900, text: "Ten slim spokes in five pairs." },
  { id: "mesh", name: "Mesh", price: 2200, text: "Crossed spokes and a polished lip." },
  { id: "turbine", name: "Turbine", price: 2000, text: "Swept blades that pull air over the brakes." },
  { id: "deep", name: "Deep dish", price: 2800, text: "Three pieces, with as much lip as fits." },
];
export const METALS = ["#c9cacb", "#5b5e62", "#17181a", "#8c6a3c", "#b08d3e", "#ececea"];
export const METAL_NAMES = ["Silver", "Gunmetal", "Black", "Bronze", "Gold", "White"];
export const CALIPERS = ["#b3160f", "#17181a", "#d8a50a", "#1247a8", "#c9cacb"];
export const CALIPER_NAMES = ["Red", "Black", "Yellow", "Blue", "Silver"];
export const TINTS: Choice<number>[] = [
  { id: 0, name: "Clear", price: 0 },
  { id: 1, name: "Light", price: 150 },
  { id: 2, name: "Dark", price: 250 },
  { id: 3, name: "Limo", price: 350 },
];

const HEX = /^#[0-9a-f]{6}$/;
const one = <T,>(from: readonly { id: T }[], said: unknown, plain: T) => from.find(({ id }) => id === said)?.id ?? plain;
/** Only what a car can really look like, whoever says so. */
export function seen(said: unknown): Look {
  const told = (said && typeof said === "object" ? said : {}) as Record<string, unknown>;
  const hex = (key: string) => (typeof told[key] === "string" && HEX.test(told[key].toLowerCase()) ? told[key].toLowerCase() : undefined);
  return {
    ...(hex("paint") && { paint: hex("paint") }),
    coat: one(COATS, told.coat, PLAIN.coat),
    wheels: one(DESIGNS, told.wheels, PLAIN.wheels),
    metal: hex("metal") ?? PLAIN.metal,
    calipers: hex("calipers") ?? PLAIN.calipers,
    tint: one(TINTS, told.tint, PLAIN.tint),
  };
}

const lookKey = (id: CarId) => `tsrm-${id}-look`;
type Wardrobe = { look: Look; owned: Design[] };
export function wardrobe(id: CarId): Wardrobe {
  try {
    const { look, owned } = JSON.parse(recall(lookKey(id)) ?? "{}");
    return { look: seen(look), owned: DESIGNS.filter(({ id }) => id === "stock" || (Array.isArray(owned) && owned.includes(id))).map(({ id }) => id) };
  } catch {
    return { look: PLAIN, owned: ["stock"] };
  }
}
/** What it costs to make the car look like this. Wheels bought before go back on for nothing, and so does the factory paint job's color. */
export function bill({ look, owned }: Wardrobe, next: Look): [what: string, price: number][] {
  const lines: [string, number][] = [];
  if (next.paint !== look.paint || (next.paint && next.coat !== look.coat)) lines.push(["Paint", next.paint ? COATS.find(({ id }) => id === next.coat)!.price : 500]);
  const wheels = DESIGNS.find(({ id }) => id === next.wheels)!;
  if (!owned.includes(wheels.id)) lines.push([wheels.name + " wheels", wheels.price]);
  else if (next.metal !== look.metal && next.wheels !== "stock") lines.push(["Wheel color", 200]);
  if (next.calipers !== look.calipers) lines.push(["Brake caliper color", 80]);
  if (next.tint > look.tint) lines.push(["Window tint", TINTS[next.tint].price]);
  return lines;
}
export function dressUp(id: CarId, next: Look) {
  const now = wardrobe(id);
  const total = bill(now, next).reduce((sum, [, price]) => sum + price, 0);
  if (total && !spend(total)) return false;
  keep(lookKey(id), JSON.stringify({ look: next, owned: [...new Set([...now.owned, next.wheels])] } satisfies Wardrobe));
  return true;
}

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
/** A color as the light of the scene takes it. Pure white and black do not exist in paint. */
export const pigment = (hex: string) => [1, 3, 5].map((i) => 0.004 + 0.86 * linear(parseInt(hex.slice(i, i + 2), 16) / 255)) as [number, number, number];
export const SHEENS: Record<Coat, { rough: number; metal: number; coat: number; flop: number }> = {
  gloss: { rough: 0.42, metal: 0, coat: 0.03, flop: 0 },
  metallic: { rough: 0.36, metal: 0.55, coat: 0.03, flop: 0 },
  pearl: { rough: 0.34, metal: 0.35, coat: 0.02, flop: 0.5 },
  satin: { rough: 0.52, metal: 0.1, coat: 0.42, flop: 0 },
};
/** The color a car is known by on the page and on the map. */
export const colorOf = (car: Car): [number, number, number] =>
  car.look?.paint ? pigment(car.look.paint) : ((car.finishes?.paint?.color as [number, number, number] | undefined) ?? [0.8, 0.8, 0.775]);
export const dressed = (car: Car, look: Look): Car => ({ ...car, look });
