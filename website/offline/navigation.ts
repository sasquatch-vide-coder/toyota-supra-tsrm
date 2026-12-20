import { useSyncExternalStore } from "react";

// Hash links keep history, deep links and keyboard navigation inside viewer.html.
function subscribe(update: () => void) {
  window.addEventListener("hashchange", update);
  return () => window.removeEventListener("hashchange", update);
}

export function usePathname() {
  return useSyncExternalStore(subscribe, () => window.location.hash.slice(1) || "/");
}

export function useRouter() {
  return { push: (href: string) => { window.location.hash = href; } };
}
