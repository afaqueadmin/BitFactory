"use client";

/** Characters scramble, then resolve, once per browser session. For words
 * only: never use it on figures. */

import React, { useEffect, useState } from "react";
import { usePortal } from "./PortalProvider";

const GLYPHS = "ABCDEFGHKLMNPRSTUVXYZ#%&*+=<>/";
const DURATION = 900;

export default function ScrambleText({
  text,
  onceKey,
}: {
  text: string;
  onceKey: string;
}) {
  const { motion } = usePortal();
  const [shown, setShown] = useState(text);

  useEffect(() => {
    setShown(text);
    const storageKey = `bf_scramble_${onceKey}`;
    if (!motion || sessionStorage.getItem(storageKey)) return;

    const start = performance.now();
    let frame = 0;
    let last = 0;
    const tick = (now: number) => {
      const progress = Math.min((now - start) / DURATION, 1);
      if (progress === 1) {
        setShown(text);
        sessionStorage.setItem(storageKey, "1");
        return;
      }
      if (now - last > 45) {
        last = now;
        const settled = Math.floor(progress * text.length);
        setShown(
          Array.from(text, (ch, i) =>
            i < settled || ch === " "
              ? ch
              : GLYPHS[Math.floor(Math.random() * GLYPHS.length)],
          ).join(""),
        );
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [text, onceKey, motion]);

  return (
    <>
      <span aria-hidden>{shown}</span>
      <span
        style={{
          position: "absolute",
          width: 1,
          height: 1,
          overflow: "hidden",
          clipPath: "inset(50%)",
        }}
      >
        {text}
      </span>
    </>
  );
}
