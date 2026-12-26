"use client";

/** Slow ribbon of linked blocks. Decoration only: the blocks carry no text or
 * numbers, so nothing here can be mistaken for real chain data. */

import React, { useRef } from "react";
import { Box } from "@mui/material";
import { keyframes } from "@mui/material/styles";
import { useDaylight } from "@/lib/daylight";
import { useActiveInView } from "./useInView";

const BLOCKS = 16;
const STEP = 84;
const slide = keyframes`from{transform:translate3d(0,0,0)}to{transform:translate3d(-${BLOCKS * STEP}px,0,0)}`;

export default function BlockChain() {
  const { d } = useDaylight();
  const ref = useRef<HTMLDivElement>(null);
  const active = useActiveInView(ref);
  return (
    <Box
      ref={ref}
      aria-hidden
      sx={{
        height: 34,
        my: { xs: "18px", md: "22px" },
        overflow: "hidden",
        opacity: 0.55,
        color: d.action,
        maskImage:
          "linear-gradient(90deg, transparent, #000 18%, #000 82%, transparent)",
      }}
    >
      <Box
        component="svg"
        width={BLOCKS * STEP * 2}
        height={34}
        fill="none"
        stroke="currentColor"
        sx={{
          display: "block",
          animation: `${slide} 140s linear infinite`,
          animationPlayState: active ? "running" : "paused",
        }}
      >
        {Array.from({ length: BLOCKS * 2 }, (_, i) => {
          const x = i * STEP;
          const lit = i % BLOCKS === 3 || i % BLOCKS === 10;
          return (
            <g key={i}>
              <rect
                x={x + 1}
                y={5}
                width={24}
                height={24}
                rx={6}
                fill="currentColor"
                fillOpacity={lit ? 0.35 : 0.07}
                strokeOpacity={lit ? 0.9 : 0.5}
              />
              <path
                d={`M${x + 8} 13h10M${x + 8} 17h10M${x + 8} 21h6`}
                strokeOpacity={0.45}
              />
              <path d={`M${x + 25} 17H${x + STEP + 1}`} strokeOpacity={0.35} />
              <rect
                x={x + 47}
                y={13}
                width={16}
                height={8}
                rx={4}
                strokeOpacity={0.55}
              />
            </g>
          );
        })}
      </Box>
    </Box>
  );
}
