"use client";

import { Bookmark, BookmarkCheck, Trash2 } from "lucide-react";
import Link from "next/link";
import { useContext, useEffect, useState } from "react";
import { OfflineLibrary } from "./OfflineLibrary";

interface SavedPage {
  href: string;
  title: string;
  reference: string;
}

function read(key: string): SavedPage[] {
  try {
    const pages = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(pages) ? pages.filter(p => /^\/mk[234]\/(tsrm|ewd)\/\w+\/\d+$/.test(p?.href)) : [];
  } catch {
    return [];
  }
}

function useBookmarks() {
  const offline = useContext(OfflineLibrary);
  const key = offline ? `tsrm-bookmarks-${offline.model}` : "tsrm-bookmarks";
  const [pages, setPages] = useState<SavedPage[]>([]);
  const [error, setError] = useState(false);
  useEffect(() => {
    function sync() { setPages(read(key)); }
    sync();
    window.addEventListener("storage", sync);
    window.addEventListener(key, sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(key, sync);
    };
  }, [key]);
  function toggle(page: SavedPage) {
    const current = read(key);
    const next = current.filter(p => p.href !== page.href);
    if (next.length === current.length) next.unshift(page);
    try {
      localStorage.setItem(key, JSON.stringify(next));
      window.dispatchEvent(new Event(key));
      setError(false);
    } catch {
      setError(true);
    }
  }
  return { pages, toggle, error };
}

export function SaveButton({ page }: { page: SavedPage }) {
  const { pages, toggle, error } = useBookmarks();
  const saved = pages.some(p => p.href === page.href);
  const label = saved ? "Remove bookmark" : "Bookmark this page";
  return (
    <>
      <button className="icon-btn" aria-label={label} title={label} aria-pressed={saved} onClick={() => toggle(page)}>
        {saved ? <BookmarkCheck size={20} /> : <Bookmark size={20} />}
      </button>
      {error && <span role="alert">Storage blocked</span>}
    </>
  );
}

export function Bookmarks() {
  const { pages, toggle, error } = useBookmarks();
  return (
    <div>
      <p className="hint">{pages.length ? "Saved on this device" : "Use the bookmark icon on a manual page to save it here on this device."}</p>
      {error && <p role="alert">Bookmarks could not be updated. Check your browser storage settings.</p>}
      {pages.map(page => (
        <div key={page.href} className="saved-page">
          <Link href={page.href}><small>{page.reference}</small>{page.title}</Link>
          <button className="icon-btn" aria-label={`Remove ${page.reference}`} onClick={() => toggle(page)}><Trash2 size={17} /></button>
        </div>
      ))}
    </div>
  );
}
