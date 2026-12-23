"use client";

import React from "react";
import { Box, Skeleton } from "@mui/material";
import { RADIUS_CARD, useDaylight } from "@/lib/daylight";

/** Outline of a client page: heading, a row of cards, one large panel. */
export default function PageSkeleton() {
  const { d } = useDaylight();
  const block = {
    bgcolor: d.surface,
    border: `1px solid ${d.border}`,
    borderRadius: RADIUS_CARD,
    transform: "none",
  } as const;
  return (
    <Box
      className="bf-still"
      role="status"
      aria-label="Loading page"
      sx={{ maxWidth: 1600, mx: "auto" }}
    >
      <Skeleton width={220} height={44} />
      <Skeleton width={320} height={20} sx={{ maxWidth: "80%", mb: "26px" }} />
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: {
            xs: "repeat(2, minmax(0, 1fr))",
            md: "repeat(4, minmax(0, 1fr))",
          },
          gap: { xs: "10px", sm: "16px" },
          mb: "20px",
        }}
      >
        {[0, 1, 2, 3].map((n) => (
          <Skeleton key={n} variant="rounded" height={118} sx={block} />
        ))}
      </Box>
      <Skeleton variant="rounded" height={420} sx={block} />
    </Box>
  );
}
