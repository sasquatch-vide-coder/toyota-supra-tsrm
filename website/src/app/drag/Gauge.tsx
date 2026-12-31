import { useMemo } from "react";
import type { Car } from "./cars";
import type { Driven } from "./driven";
import { MPH } from "./simulation";
import styles from "./drag.module.css";

function ticks({ redline, shift }: Car["drive"]) {
  return Array.from({ length: 81 }, (_, i) => {
    const label = i % 10 === 0;
    const angle = -129 + i * 3.225;
    const color = i * 100 >= redline ? "#fe5042" : i * 100 >= shift ? "#6fe5ae" : "currentColor";
    return (
      <g key={i} transform={`rotate(${angle} 130 130)`} fill={color}>
        <rect
          x={label ? 128.8 : 129.45}
          y={17}
          width={label ? 2.4 : 1.1}
          height={label ? 13 : i % 5 === 0 ? 9 : 5}
        />
        {label && (
          <text x={130} y={47} fontSize={15} fontWeight={700} transform={`rotate(${-angle} 130 42)`}>
            {i / 10}
          </text>
        )}
      </g>
    );
  });
}

/** The tachometer, with the speed and the gear inside it. */
export function Gauge({ rpm, speed, gear, car, mark }: Pick<Driven, "rpm" | "speed" | "gear" | "car"> & { mark?: number }) {
  const { redline, shift } = car.drive;
  const angle = -129 + (258 * rpm) / 8000;
  const color = rpm >= redline - 40 ? "#ff5143" : rpm >= shift ? "#60ffab" : "#ffbc39";
  const scale = useMemo(() => ticks(car.drive), [car]);
  return (
    <div className={styles.gauge}>
      <svg viewBox="0 0 260 249" aria-hidden="true">
        <defs>
          <radialGradient id="dial">
            <stop offset=".44" stopColor="#080a10" stopOpacity=".48" />
            <stop offset=".9" stopColor="#090b10" stopOpacity=".83" />
            <stop offset="1" stopColor="#090b10" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle cx="130" cy="130" r="129" fill="url(#dial)" />
        <g transform="rotate(141 130 130)" fill="none">
          <circle
            cx="130"
            cy="130"
            r="120"
            stroke="#ffffff42"
            strokeWidth="4"
            pathLength="360"
            strokeDasharray="258 360"
          />
          <circle
            cx="130"
            cy="130"
            r="120"
            stroke={color}
            strokeWidth="5"
            pathLength="360"
            strokeDasharray={`${angle + 129} 360`}
          />
        </g>
        {scale}
        {!!mark && <path transform={`rotate(${-129 + (258 * mark) / 8000} 130 130)`} d="M130 21 L137 6 H123 Z" fill="#fff" />}
        <path transform={`rotate(${angle} 130 130)`} d="M130 8 L134 58 L126 58 Z" fill={color} />
        <text x="130" y="86" fill="#d5d8de" fontSize="10" letterSpacing="1.5">
          RPM × 1000
        </text>
        <text x="127" y="151" className={styles.speed} fill="white">
          {Math.round(speed * MPH)}
        </text>
        <text x="130" y="172" fontWeight="700" letterSpacing="2" fontSize="12" fill="white">
          MPH
        </text>
        <path d="M115 187 H158 L146 227 H103Z" fill={color} />
        <text x="129" y="218" className={styles.gear}>
          {gear || "R"}
        </text>
      </svg>
      <span className="sr-only">
        {Math.round(speed * MPH)} mph, gear {gear || "reverse"}, {Math.round(rpm)} rpm
      </span>
    </div>
  );
}
