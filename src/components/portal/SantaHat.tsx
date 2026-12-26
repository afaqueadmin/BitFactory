/** Seasonal decoration for the corner of a card. Remove its use after the holidays. */

import React, { useId } from "react";
import { Box } from "@mui/material";
import type { SxProps, Theme } from "@mui/material/styles";

export default function SantaHat({ sx }: { sx?: SxProps<Theme> }) {
  const id = useId();
  return (
    <Box
      component="svg"
      viewBox="0 0 72 60"
      aria-hidden
      focusable="false"
      sx={[
        {
          display: "block",
          pointerEvents: "none",
          filter: "drop-shadow(0 4px 6px rgba(0,0,0,.45))",
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#F0444A" />
          <stop offset="1" stopColor="#A80F1C" />
        </linearGradient>
      </defs>
      <path
        d="M9 45C12 23 24 6 41 5c13-1 21 10 23 27-5-7-9-10-13-10 3 7 5 15 5 23Z"
        fill={`url(#${id})`}
      />
      <path
        d="M51 22c-5-3-10-3-14-1M55 38c-3-7-7-11-12-13"
        fill="none"
        stroke="#7E0A15"
        strokeOpacity=".55"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <rect x="3" y="41" width="59" height="14" rx="7" fill="#F4F7FB" />
      <path
        d="M11 51c8 2 34 2 43 0"
        fill="none"
        stroke="#C3CFDC"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <circle cx="64" cy="34" r="6.5" fill="#F4F7FB" />
      <path
        d="M60.5 37.5c2 2 5 2 7 0"
        fill="none"
        stroke="#C3CFDC"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </Box>
  );
}
