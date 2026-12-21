import { MODELS } from "./models";
import type { Answer } from "./answers/types";

const ignore = new Set(("a about an and are at be by can car correct do does factory find for from give goes have how i in into is it " +
  "list lists me my need needs of on or please recommended require should stock take takes the this to toyota supra use uses " +
  "was what whats when where which who will with you your check checking tell show specs spec specification specifications " +
  "engine engines mean means meaning get new after back there").split(" "));

const aliases: Record<string, string> = {
  plugs: "plug", electrode: "spark", filters: "filter",
  gearbox: "transmission", tranny: "transmission", diff: "differential", antifreeze: "coolant",
  relays: "relay", fuses: "fuse", codes: "code", dtc: "code", atf: "automatic",
  tighten: "torque", tightening: "torque", tight: "torque", lbs: "torque",
  quarts: "capacity", liters: "capacity", litres: "capacity", fill: "capacity", holds: "capacity",
  hold: "capacity", qty: "capacity", amount: "capacity", location: "where", located: "where",
  temp: "temperature", testing: "test", troubleshoot: "diagnostics",
};

const identifiers = MODELS.flatMap((model, i) => [
  { id: model.id, words: [model.id, model.generation.toLowerCase(), ["mkii", "mkiii", "mkiv"][i]], engine: "" },
  ...model.engines.split(" / ").map(engine => ({
    id: model.id, words: [engine.toLowerCase().replace("-", ""), engine.split("-")[0].toLowerCase()], engine,
  })),
]);

export function parseQuestion(raw: string) {
  const normalized = raw.toLowerCase()
    .replace(/\b1986\.5\b/g, "mk3")
    .replace(/\bmk[\s-]+(iv|iii|ii|[234])\b/g, "mk$1")
    .replace(/\b(5m|7m|2jz)[\s\-–—]*(gte|ge)\b/g, "$1$2")
    .replace(/\b(?:ma|jza)(6|7|8)\d\b/g, (_, n) => "a" + n + "0")
    .replace(/\b(how much|how many)\b/g, /pressure|torque|play/i.test(raw) ? "" : "capacity")
    .replace(/\bhow often\b/g, "interval")
    .replace(/\b(naturally aspirated|non[- ]?turbo|n\/a)\b/g, "nonturbo")
    .replace(/[’']s\b/g, "").replace(/[^\da-z]+/g, " ").trim();
  const words = normalized.split(" ").filter(Boolean);
  const hints = identifiers.filter(h => h.words.some(w => words.includes(w)));
  const year = Number(words.find(w => /^(?:198[2-9]|199\d|200[0-2])$/.test(w)));
  const modelIds = MODELS.filter(m => {
    const [from, to] = m.year.split("–").map(Number);
    return (!hints.length || hints.some(h => h.id === m.id)) && (!year || (Math.floor(from) <= year && year <= to));
  }).map(m => m.id);
  const engines = hints.map(h => h.engine).filter(Boolean);
  const turbo = words.includes("turbo") || words.includes("twin");
  const na = words.includes("nonturbo");
  const matchesEngine = (engine: string) => (!engines.length || engines.includes(engine)) &&
    (!turbo || engine.endsWith("GTE")) && (!na || engine.endsWith("GE"));
  const phrase = words.filter(w => !ignore.has(w) && !hints.some(h => h.words.includes(w)) &&
    !["twin", "turbo", "nonturbo"].includes(w) && !/^19\d\d$|^200[0-2]$/.test(w));
  const terms = Array.from(new Set(phrase.map(w => Object.hasOwn(aliases, w) ? aliases[w] : w)
    .filter(w => w !== "where")));
  return { terms, modelIds, matchesEngine };
}

export function appliesToEngine(a: Answer, engine: string) {
  if (a.engine) return a.engine === engine;
  return MODELS.find(m => m.id === a.model)?.engines.split(" / ").includes(engine);
}

export function matchAnswers(items: Answer[], parsed: ReturnType<typeof parseQuestion>, browse = false) {
  const { terms, modelIds, matchesEngine } = parsed;
  return items.flatMap(a => {
    if (!modelIds.includes(a.model)) return [];
    const engines = MODELS.find(m => m.id === a.model)!.engines.split(" / ");
    if (!engines.some(e => matchesEngine(e) && appliesToEngine(a, e))) return [];
    if (!terms.length) return browse ? [{ a, score: 0 }] : [];
    if (a.system === "Drivetrain" && terms.includes("oil") &&
        !terms.some(t => ["gear", "transmission", "manual", "automatic", "lsd", "differential", "rear", "v160"].includes(t))) return [];
    const main = parseQuestion(a.question).terms;
    const extra = parseQuestion(a.keywords || "").terms;
    const keywords = [...main, ...extra];
    if (keywords.includes("gap")) keywords.push("spark", "plug");
    if (keywords.includes("interval")) keywords.push("change");
    if (keywords.includes("capacity")) keywords.push("change", "refill");
    if (a.system === "Drivetrain") keywords.push("capacity", "fluid", "oil");
    if (keywords.includes("pressure")) keywords.push("psi", "test");
    if (keywords.includes("boost")) keywords.push("pressure");
    const matches = terms.every(t => keywords.some(k => k === t || (browse && t.length >= 3 && k.startsWith(t))));
    if (!matches) return [];
    const score = terms.filter(w => main.includes(w)).length * 10 - main.length;
    return [{ a, score }];
  }).sort((x, y) => y.score - x.score).map(hit => hit.a);
}
