"use client";

import Image from "next/image";
import { Maximize, Minus, Plus, RotateCw, Text } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent } from "react";

interface Point { x: number; y: number }
const origin = { x: 0, y: 0 };
const fit = { zoom: 1, pan: origin };
const maxZoom = 5;
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export default function EwdViewer({ src, alt }: { src: string; alt: string }) {
  const stage = useRef<HTMLDivElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const fingers = useRef(new Map<number, Point>());
  const [turns, setTurns] = useState(0);
  const [view, setView] = useState(fit);
  const [dragging, setDragging] = useState(false);
  const sideways = turns % 2 === 1;

  useEffect(() => {
    const el = stage.current;
    const preventScroll = (event: WheelEvent) => event.preventDefault();
    el?.addEventListener("wheel", preventScroll, { passive: false });
    return () => el?.removeEventListener("wheel", preventScroll);
  }, []);

  // Keep the point under the cursor or between both fingers still while zooming.
  function changeView(factor: number, from = origin, to = from) {
    const el = stage.current;
    const scan = image.current;
    if (!el || !scan?.naturalWidth) return;
    const width = sideways ? scan.naturalHeight : scan.naturalWidth;
    const height = sideways ? scan.naturalWidth : scan.naturalHeight;
    const clamp = (v: number, limit: number) => Math.max(-limit, Math.min(limit, v));

    const stageWidth = el.clientWidth;
    const stageHeight = el.clientHeight;
    const scale = Math.min(stageWidth / width, stageHeight / height);
    setView(previous => {
      const zoom = Math.min(maxZoom, Math.max(1, previous.zoom * factor));
      if (zoom === 1) return fit;
      const ratio = zoom / previous.zoom;
      const xLimit = Math.max(0, (width * scale * zoom - stageWidth) / 2);
      const yLimit = Math.max(0, (height * scale * zoom - stageHeight) / 2);
      return {
        zoom,
        pan: {
          x: clamp(to.x + (previous.pan.x - from.x) * ratio, xLimit),
          y: clamp(to.y + (previous.pan.y - from.y) * ratio, yLimit),
        },
      };
    });
  }

  function point(event: React.MouseEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left - rect.width / 2, y: event.clientY - rect.top - rect.height / 2 };
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const pointers = fingers.current;
    const before = pointers.get(event.pointerId);
    if (!before) return;
    const after = point(event);
    pointers.set(event.pointerId, after);
    if (pointers.size === 1) {
      if (view.zoom > 1) changeView(1, before, after);
    } else if (pointers.size === 2) {
      const other = Array.from(pointers.values()).find(p => p !== after)!;
      const center = (p: Point) => ({ x: (other.x + p.x) / 2, y: (other.y + p.y) / 2 });
      changeView(distance(other, after) / Math.max(1, distance(other, before)), center(before), center(after));
    }
  }

  return (
    <div className="scan-viewer">
      <div
        ref={stage}
        className="scan-stage"
        style={{ cursor: view.zoom === 1 ? "zoom-in" : dragging ? "grabbing" : "grab" }}
        onWheel={e => changeView(e.deltaY > 0 ? 0.9 : 1.1, point(e))}
        onPointerDown={e => {
          e.currentTarget.setPointerCapture(e.pointerId);
          fingers.current.set(e.pointerId, point(e));
          setDragging(true);
        }}
        onPointerMove={move}
        onLostPointerCapture={e => {
          fingers.current.delete(e.pointerId);
          if (!fingers.current.size) setDragging(false);
        }}
        onDoubleClick={e => view.zoom > 1 ? setView(fit) : changeView(2.5, point(e))}
      >
        <div style={{
          position: "relative",
          width: sideways ? "100cqh" : "100%",
          height: sideways ? "100cqw" : "100%",
          transform: `translate(${view.pan.x}px, ${view.pan.y}px) scale(${view.zoom}) rotate(${turns * 90}deg)`,
        }}>
          <Image ref={image} src={src} alt={alt} fill priority quality={85} sizes="100vw" draggable={false} style={{ objectFit: "contain" }} />
        </div>
      </div>
      <div className="scan-tools">
        <button className="icon-btn" aria-label="Zoom out" disabled={view.zoom <= 1} onClick={() => changeView(1 / 1.3)}><Minus size={19} /></button>
        <span>{Math.round(view.zoom * 100)}%</span>
        <button className="icon-btn" aria-label="Zoom in" disabled={view.zoom >= maxZoom} onClick={() => changeView(1.3)}><Plus size={19} /></button>
        <button className="icon-btn" aria-label="Fit page" title="Fit page" onClick={() => setView(fit)}><Maximize size={17} /></button>
        <button className="icon-btn" aria-label="Rotate clockwise" title="Rotate clockwise" onClick={() => {
          setTurns(t => (t + 1) % 4);
          setView(fit);
        }}><RotateCw size={18} /></button>
        <button className="transcript-link" onClick={() => {
          const details = document.querySelector<HTMLDetailsElement>("#transcript");
          if (details) {
            details.open = true;
            details.scrollIntoView({ block: "start" });
            details.querySelector("summary")?.focus({ preventScroll: true });
          }
        }}><Text size={18} /> Page text</button>
      </div>
    </div>
  );
}
