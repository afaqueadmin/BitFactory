"use client";

import React from "react";
import { Box } from "@mui/material";
import MinerHero from "./MinerHero";
import SoundToggle from "./SoundToggle";

/** Full-screen scene for the pages before login: content on one side, the machine on the other. */
export default function MachineRoom({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Box
      component="main"
      sx={{
        position: "relative",
        minHeight: "100dvh",
        overflow: "hidden",
        display: "grid",
        gridTemplateColumns: {
          xs: "minmax(0,1fr)",
          md: "minmax(420px, 1fr) minmax(0, 1.35fr)",
        },
        gridTemplateRows: { xs: "auto 1fr", md: "1fr" },
      }}
    >
      {/* Machine side: always dark, like the product photo */}
      <Box
        sx={{
          position: "relative",
          overflow: "hidden",
          order: { md: 2 },
          height: { xs: "34dvh", md: "auto" },
          minHeight: { xs: 220 },
          display: "grid",
          placeItems: "center",
          background:
            "radial-gradient(60% 55% at 52% 45%, rgba(56,189,248,.20), transparent 72%), linear-gradient(180deg, #0a1118, #05080c)",
          borderLeft: { md: "1px solid var(--bf-line)" },
          "&::after": {
            content: '""',
            position: "absolute",
            inset: 0,
            pointerEvents: "none",
            background:
              "radial-gradient(75% 75% at 50% 48%, transparent 55%, #05080c 100%)",
          },
        }}
      >
        <Box
          className="bf-rise"
          sx={{
            "--i": 2,
            width: { xs: "min(92vw, 420px)", md: "min(52vw, 92dvh)" },
            // Fades the photo's square edge into the room
            maskImage:
              "linear-gradient(90deg, transparent, #000 14%, #000 88%, transparent), linear-gradient(180deg, transparent, #000 6%, #000 84%, transparent)",
            maskComposite: "intersect",
          }}
        >
          <MinerHero running priority />
        </Box>
      </Box>

      {/* Content side */}
      <Box
        sx={{
          position: "relative",
          display: "flex",
          flexDirection: "column",
          px: { xs: 3, sm: 6, lg: 9 },
          py: { xs: 3, md: 5 },
          background:
            "radial-gradient(520px 360px at 0% 0%, rgba(14,165,233,.14), transparent 75%), var(--bf-canvas)",
        }}
      >
        <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
          <SoundToggle
            sx={{
              color: "text.secondary",
              border: "1px solid var(--bf-line-2)",
              width: 42,
              height: 42,
            }}
          />
        </Box>
        <Box
          sx={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            width: "100%",
            maxWidth: 420,
            mx: { xs: "auto", md: 0 },
            py: 4,
          }}
        >
          {children}
        </Box>
      </Box>
    </Box>
  );
}
