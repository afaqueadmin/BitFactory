"use client";

/**
 * "Updated 2 min ago": when this page last received its data. It is the time
 * of our own fetch, not the pool's measurement time. Client portal only.
 */

import React, { useEffect, useState } from "react";
import { Box } from "@mui/material";
import { useDaylight } from "@/lib/daylight";

export default function UpdatedAgo({ at }: { at?: number | null }) {
  const { d, arctic } = useDaylight();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [at]);

  if (!arctic || !at) return null;
  const minutes = Math.max(0, Math.floor((now - at) / 60_000));
  const text =
    minutes < 1
      ? "just now"
      : minutes < 60
        ? `${minutes} min ago`
        : `${Math.floor(minutes / 60)} h ago`;

  return (
    <Box
      component="span"
      title={new Date(at).toLocaleString()}
      sx={{
        display: "inline-flex",
        alignItems: "center",
        gap: "7px",
        mt: "8px",
        fontSize: 12,
        color: d.muted,
      }}
    >
      <Box
        component="span"
        aria-hidden
        sx={{ width: 7, height: 7, borderRadius: "50%", bgcolor: d.success }}
      />
      Updated {text}
    </Box>
  );
}
