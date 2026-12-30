import type { Run } from "./simulation";
import { keep, recall } from "./storage";

const PURSE_KEY = "tsrm-drag-money";

export const dollars = (amount: number) => "$" + amount.toLocaleString("en-US");

export function balance() {
  const saved = Number(recall(PURSE_KEY));
  return Number.isSafeInteger(saved) && saved > 0 ? saved : 0;
}
export function earn(amount: number) {
  const total = balance() + amount;
  keep(PURSE_KEY, String(total));
  return total;
}

/** Takes money out of the bank, unless there is too little. */
export function spend(amount: number) {
  const left = balance() - amount;
  if (left < 0) return false;
  keep(PURSE_KEY, String(left));
  return true;
}

export type Prize = { lines: [what: string, amount: number][]; total: number };

/** What a won race pays: the purse, and extra for driving it well and for a quicker car. */
export function prize(run: Run, won: boolean, purse: number, record: boolean): Prize {
  if (!won) return { lines: [], total: 0 };
  const fives = (amount: number) => Math.max(0, Math.round(amount / 5) * 5);
  const lines: Prize["lines"] = [
    ["Win", purse],
    ["Quick time", fives((run.car.par - run.elapsed) * 200)],
    ["Reaction", fives((0.5 - run.reaction) * 200)],
    ["Clean launch", run.clean ? 75 : 0],
    [run.perfect === 1 ? "1 perfect shift" : run.perfect + " perfect shifts", run.perfect * 25],
    ["New best", record ? 100 : 0],
  ];
  const paid = lines.filter(([, amount]) => amount > 0);
  return { lines: paid, total: paid.reduce((sum, [, amount]) => sum + amount, 0) };
}
