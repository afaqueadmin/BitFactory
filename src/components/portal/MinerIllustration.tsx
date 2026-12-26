"use client";

/** Original drawing of a hosted miner: fans spin only while it is online. Fans
 * and status light are separate elements so they animate on the compositor. */

import React from "react";
import { Box } from "@mui/material";
import { keyframes } from "@mui/material/styles";
import type { MinerState } from "@/lib/portal/miners";

const spin = keyframes`to{transform:rotate(360deg)}`;
const pulse = keyframes`50%{opacity:.35}`;

const BLADE = "M50 44C46 30 50 14 64 9C74 17 71 34 56 45Z";

function Fan({ left, running }: { left: string; running: boolean }) {
  return (
    <Box
      component="svg"
      viewBox="0 0 100 100"
      sx={{
        position: "absolute",
        left,
        top: "25.5%",
        width: "31%",
        animation: running ? `${spin} 0.9s linear infinite` : "none",
      }}
    >
      {running && (
        <circle
          cx="50"
          cy="50"
          r="29"
          fill="none"
          stroke="#7ABAFF"
          strokeOpacity=".22"
          strokeWidth="26"
          strokeDasharray="62 29"
        />
      )}
      {Array.from({ length: 7 }, (_, i) => (
        <path
          key={i}
          d={BLADE}
          fill="#3C86D1"
          fillOpacity={0.8}
          transform={`rotate(${(i * 360) / 7} 50 50)`}
        />
      ))}
      <circle cx="50" cy="50" r="11" fill="#0B2A4A" stroke="#7ABAFF" />
      <circle cx="50" cy="50" r="3" fill="#7ABAFF" />
    </Box>
  );
}

function MinerIllustration({ state }: { state: MinerState }) {
  const running = state === "online";
  const light = running
    ? "#34D399"
    : state === "offline"
      ? "#F87171"
      : "#FBBF24";
  return (
    <Box
      aria-hidden
      sx={{
        position: "relative",
        width: "100%",
        maxWidth: 220,
        aspectRatio: "220 / 124",
        mx: "auto",
        // The light keeps its colour when the machine is greyed out.
        ...(!running && {
          "& > :not([data-light])": { filter: "grayscale(1)", opacity: 0.55 },
        }),
      }}
    >
      {running && (
        <Box
          sx={{
            position: "absolute",
            inset: "-12% -6%",
            background:
              "radial-gradient(closest-side, rgba(30,120,160,.34), transparent)",
          }}
        />
      )}
      <Box
        component="svg"
        viewBox="0 0 220 124"
        sx={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
      >
        <path d="M24 14 38 4h158l12 10z" fill="#2A333F" />
        <rect x="12" y="14" width="196" height="96" rx="9" fill="#171D26" />
        <rect
          x="12.5"
          y="14.5"
          width="195"
          height="95"
          rx="8.5"
          fill="none"
          stroke="#5C9FE0"
          strokeOpacity=".6"
        />
        <circle cx="61" cy="66" r="37" fill="#06080B" stroke="#3A4757" />
        <circle cx="137" cy="66" r="37" fill="#06080B" stroke="#3A4757" />
        <rect x="181" y="26" width="18" height="72" rx="4" fill="#0D1117" />
        <path
          d="M185 52h10M185 59h10M185 66h10M185 73h10M185 80h10"
          stroke="#3C78B5"
          strokeWidth="2"
        />
        <rect x="28" y="110" width="26" height="7" rx="2" fill="#0D1117" />
        <rect x="166" y="110" width="26" height="7" rx="2" fill="#0D1117" />
      </Box>
      <Fan left="12.2%" running={running} />
      <Fan left="46.8%" running={running} />
      <Box
        component="svg"
        viewBox="0 0 220 124"
        fill="none"
        stroke="#7ABAFF"
        strokeOpacity=".28"
        sx={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
      >
        {[61, 137].map((cx) => (
          <g key={cx}>
            <circle cx={cx} cy="66" r="25" />
            <path d={`M${cx - 37} 66h74M${cx} 29v74`} />
          </g>
        ))}
      </Box>
      <Box
        data-light
        sx={{
          position: "absolute",
          left: "84.3%",
          top: "26%",
          width: "4.1%",
          aspectRatio: "1",
          borderRadius: "50%",
          bgcolor: light,
          boxShadow: `0 0 8px ${light}`,
          animation: running ? `${pulse} 1.8s ease-in-out infinite` : "none",
        }}
      />
    </Box>
  );
}

export default React.memo(MinerIllustration);
