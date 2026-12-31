import { useEffect, useRef } from "react";
import styles from "./drag.module.css";

/** How many pictures a second the browser gets to show, renewed twice a second. */
export function Fps() {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let frame = 0,
      count = 0,
      since = 0;
    function tick(now: number) {
      frame = requestAnimationFrame(tick);
      if (!since || now - since > 2000) [count, since] = [0, now]; // just begun, or away in another tab
      else count++;
      if (now - since < 500) return;
      if (box.current) box.current.textContent = `${Math.round((count * 1000) / (now - since))} FPS`;
      [count, since] = [0, now];
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);
  return <div ref={box} className={styles.fps} aria-hidden="true" />;
}
