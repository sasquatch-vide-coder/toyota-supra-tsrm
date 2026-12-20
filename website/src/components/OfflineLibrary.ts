import { createContext } from "react";
import type { SearchResult } from "@/types";

// Only provided by the standalone viewer. The website searches through its API.
export const OfflineLibrary = createContext<{
  model: string;
  search: (term: string, doc: string) => (SearchResult & { model: string; doc: string })[];
} | null>(null);
