"use client";

import React, { useId } from "react";

const BLADES = [0, 1, 2, 3, 4, 5, 6];

interface FanRotorProps {
  spinning: boolean;
  /** Seconds per turn */
  speed?: number;
  /** "photo": shaded metal, for the machine. "icon": flat, uses currentColor. */
  variant?: "photo" | "icon";
}

/** Seven swept blades around a hub. Decorative: status is always given in text as well. */
export default function FanRotor({
  spinning,
  speed = 1.1,
  variant = "icon",
}: FanRotorProps) {
  const id = useId();
  const photo = variant === "photo";
  return (
    <svg
      className="bf-rotor"
      data-spinning={spinning}
      style={{ "--bf-rev": `${speed}s` } as React.CSSProperties}
      viewBox="-50 -50 100 100"
      aria-hidden="true"
      focusable="false"
    >
      {photo && (
        <defs>
          <linearGradient id={`${id}b`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#7b91a5" />
            <stop offset=".4" stopColor="#33424f" />
            <stop offset="1" stopColor="#0f171f" />
          </linearGradient>
          <radialGradient id={`${id}h`} cx=".38" cy=".32">
            <stop offset="0" stopColor="#4d6072" />
            <stop offset=".55" stopColor="#1b2631" />
            <stop offset="1" stopColor="#0a1016" />
          </radialGradient>
        </defs>
      )}
      {BLADES.map((n) => (
        <path
          key={n}
          transform={`rotate(${(n * 360) / BLADES.length})`}
          d="M9 -9 C15 -22 22 -33 21 -44 A48.7 48.7 0 0 1 43 -23 C35 -16 24 -8 13 0 Z"
          fill={photo ? `url(#${id}b)` : "currentColor"}
          opacity={photo ? 1 : 0.85}
        />
      ))}
      <circle
        r={photo ? 16 : 11}
        fill={photo ? `url(#${id}h)` : "currentColor"}
      />
      {photo && (
        <circle
          r="4.5"
          cx="0"
          cy="0"
          fill="#0a1016"
          stroke="#5d7387"
          strokeWidth=".6"
        />
      )}
    </svg>
  );
}
