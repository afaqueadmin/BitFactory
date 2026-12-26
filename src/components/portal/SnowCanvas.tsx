"use client";

/** Decorative snow for the Home hero card. Sits behind the text and fades out
 * under the figures so it never affects reading. */

import React, { useEffect, useRef } from "react";
import { usePortal } from "./PortalProvider";
import { useActiveInView } from "./useInView";

const FRAME_MS = 1000 / 30;

interface Flake {
  x: number;
  y: number;
  r: number;
  speed: number;
  drift: number;
  phase: number;
  alpha: number;
}

export default function SnowCanvas() {
  const { motion, snow } = usePortal();
  const ref = useRef<HTMLCanvasElement>(null);
  const flakes = useRef<Flake[]>([]);
  const enabled = motion && snow;
  const active = useActiveInView(ref);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || !enabled || !active) return;

    let width = 0;
    let height = 0;
    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      const count = width < 600 ? 18 : 38;
      if (flakes.current.length !== count) {
        flakes.current = Array.from({ length: count }, () => ({
          x: Math.random(),
          y: Math.random(),
          r: 0.8 + Math.random() * 1.7,
          speed: 8 + Math.random() * 14,
          drift: 4 + Math.random() * 8,
          phase: Math.random() * Math.PI * 2,
          alpha: 0.2 + Math.random() * 0.4,
        }));
      }
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    let frame = 0;
    let last = performance.now();
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      const elapsed = now - last;
      if (elapsed < FRAME_MS) return;
      last = now;
      const dt = Math.min(elapsed, 100) / 1000;
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = "#DCEBFF";
      for (const f of flakes.current) {
        f.y += (f.speed * dt) / height;
        if (f.y > 1.02) {
          f.y = -0.02;
          f.x = Math.random();
        }
        const x = f.x * width + Math.sin(now / 2600 + f.phase) * f.drift;
        ctx.globalAlpha = f.alpha;
        ctx.beginPath();
        ctx.arc(x, f.y * height, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [enabled, active]);

  return (
    <canvas
      ref={ref}
      aria-hidden
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        pointerEvents: "none",
        opacity: enabled ? 1 : 0,
        maskImage: "linear-gradient(90deg, rgba(0,0,0,.35), #000 70%)",
        WebkitMaskImage: "linear-gradient(90deg, rgba(0,0,0,.35), #000 70%)",
      }}
    />
  );
}
