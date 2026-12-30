"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowUpRight, Bookmark, ChevronDown, Download, Menu, Moon, Search, Sun, X, Zap,
} from "lucide-react";
import { MODELS } from "@/lib/models";
import { getDownloadInfo } from "@/lib/downloads";
import { Bookmarks } from "./Bookmarks";
import { OfflineLibrary } from "./OfflineLibrary";
import SearchPanel from "./SearchPanel";

type Panel = "search" | "bookmarks" | "models" | "wiring" | "downloads" | "menu";

const panelTitles: Record<Panel, string> = {
  search: "Search manuals",
  bookmarks: "Bookmarks",
  models: "Select your Supra",
  wiring: "Wiring diagrams",
  downloads: "Offline downloads",
  menu: "Menu",
};

export function Logo() {
  return (
    <Link href="/" className="logo" aria-label="TSRM home">
      <span className="stripes" aria-hidden="true" />TSRM
    </Link>
  );
}

function OfflineDownloads() {
  return (
    <>
      <div className="panel-nav">
        {MODELS.map(model => {
          const download = getDownloadInfo(model.id);
          return download && (
            <a key={model.id} href={`/api/download/${model.id}`} download={download.filename}>
              <span>{model.name} <small>{model.year} · ZIP · {download.sizeFormatted}</small></span>
              <Download size={20} />
            </a>
          );
        })}
      </div>
      <p className="hint">Extract the entire ZIP and open <strong>viewer.html</strong> to search the repair manual and wiring diagrams offline.</p>
    </>
  );
}

export default function WorkshopHeader({ model, doc, children }: {
  model?: string;
  doc?: "tsrm" | "ewd";
  children?: ReactNode;
}) {
  const path = usePathname();
  const offline = useContext(OfflineLibrary);
  const dialog = useRef<HTMLDialogElement>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [light, setLight] = useState(false);

  useEffect(() => {
    setLight(document.documentElement.dataset.theme === "light");
    function keys(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (!document.querySelector("dialog[open]") || dialog.current?.open) {
          setPanel(current => current === "search" ? null : "search");
        }
      }
    }
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, []);

  useEffect(() => { setPanel(null); }, [path]);
  useEffect(() => {
    if (!panel) {
      dialog.current?.close();
      return;
    }
    dialog.current?.showModal();
    if (panel === "search") dialog.current?.querySelector("input")?.focus();
    if (panel === "downloads") dialog.current?.querySelector("a")?.focus();
  }, [panel]);

  function changeTheme() {
    const theme = light ? "dark" : "light";
    document.documentElement.dataset.theme = theme;
    setLight(!light);
    try { localStorage.setItem("tsrm-theme", theme); } catch { /* Private browsing */ }
  }

  const links = (
    <>
      <Link href="/#collections" aria-current={path === "/" ? "page" : undefined}>Manuals</Link>
      <button onClick={() => setPanel("wiring")}>Wiring diagrams</button>
      <button aria-haspopup="dialog" onClick={() => setPanel("downloads")}>Downloads</button>
      <Link href="/stats" aria-current={path === "/stats" ? "page" : undefined}>Stats</Link>
      <Link href="/drag" prefetch={false}>Drag strip</Link>
    </>
  );

  return (
    <header className={doc ? "site-header reader-header" : "site-header"}>
      <div className="wrap header-content">
        {children}
        <Logo />
        {offline ? (
          <Link className="model-switch" href="/" aria-label="Offline manual home">
            {offline.model.toUpperCase()} <span>Supra</span>
          </Link>
        ) : model ? (
          <button className="model-switch" onClick={() => setPanel("models")} aria-label="Switch Supra model">
            {model.toUpperCase()} <span>Supra</span><ChevronDown size={16} />
          </button>
        ) : (
          <nav aria-label="Main" className="top-links">{links}</nav>
        )}
        {doc && (
          <nav className="doc-links" aria-label="Document">
            <Link href={`/${model}/tsrm`} aria-current={doc === "tsrm" ? "page" : undefined}>Repair manual</Link>
            <Link href={`/${model}/ewd`} aria-current={doc === "ewd" ? "page" : undefined}>Wiring diagrams</Link>
          </nav>
        )}
        <div className="utilities">
          <button className="icon-btn" onClick={() => setPanel("search")} aria-label="Search manuals" title="Search (Ctrl or ⌘ + K)">
            <Search size={20} />
          </button>
          <button className="bookmark-link" onClick={() => setPanel("bookmarks")} aria-label="Bookmarks">
            <Bookmark size={19} /><span>Bookmarks</span>
          </button>
          <button className="icon-btn theme-switch" onClick={changeTheme} aria-label={light ? "Use dark theme" : "Use light theme"}>
            {light ? <Moon size={20} /> : <Sun size={21} />}
          </button>
          {!doc && !offline && <button className="icon-btn menu-toggle" onClick={() => setPanel("menu")} aria-label="Open menu"><Menu /></button>}
        </div>
      </div>
      <dialog ref={dialog} className="panel" aria-labelledby="panel-title" onCancel={() => setPanel(null)}
        onClick={event => {
          if (event.target === event.currentTarget || (event.target as Element).closest("a:not([download])")) setPanel(null);
        }}>
        <div className="panel-inner">
          <div className="panel-heading">
            <h2 id="panel-title" className="display">{panel && panelTitles[panel]}</h2>
            <button className="icon-btn" aria-label="Close" onClick={() => setPanel(null)}><X /></button>
          </div>
          {panel === "search" && <SearchPanel initialModel={model} initialDoc={doc} onNavigate={() => setPanel(null)} />}
          {panel === "bookmarks" && <Bookmarks />}
          {panel === "menu" && <nav className="panel-nav">{links}</nav>}
          {panel === "downloads" && <OfflineDownloads />}
          {(panel === "wiring" || panel === "models") && (
            <nav className="panel-nav">
              {MODELS.map(m => (
                <Link key={m.id} href={`/${m.id}${panel === "wiring" ? "/ewd" : doc ? "/" + doc : ""}`}>
                  <span>{m.name} <small>{m.generation} · {m.year}</small></span>
                  {panel === "wiring" ? <Zap size={18} /> : <ArrowUpRight size={18} />}
                </Link>
              ))}
              {panel === "models" && <button onClick={() => setPanel("downloads")}>Offline downloads <Download size={18} /></button>}
            </nav>
          )}
        </div>
      </dialog>
    </header>
  );
}
