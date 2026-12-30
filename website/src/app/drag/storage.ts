export const CAR_KEY = "tsrm-drag-car";

// Without storage, as in some private windows, choices and records last for the visit.
const kept = new Map<string, string>();
export function recall(key: string) {
  try {
    return localStorage.getItem(key) ?? kept.get(key);
  } catch {
    return kept.get(key);
  }
}
export function keep(key: string, value: string) {
  kept.set(key, value);
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Kept for this visit only. */
  }
}
