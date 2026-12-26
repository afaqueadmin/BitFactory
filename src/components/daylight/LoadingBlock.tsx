"use client";

import React, { useContext } from "react";
import { Box, CircularProgress, Skeleton } from "@mui/material";
import {
  DaylightOverrideContext,
  RADIUS_CARD,
  useDaylight,
} from "@/lib/daylight";

type Shape = "page" | "rows" | "block";

/**
 * Loading state for components shared with admin: a skeleton in the client
 * portal, a spinner (children, or a centred default) everywhere else.
 */
export default function LoadingBlock({
  shape = "rows",
  rows = 5,
  height = 320,
  children,
}: {
  shape?: Shape;
  rows?: number;
  height?: number;
  children?: React.ReactNode;
}) {
  const { d } = useDaylight();
  if (useContext(DaylightOverrideContext) === null) {
    return (
      children ?? (
        <Box sx={{ display: "grid", placeItems: "center", minHeight: 400 }}>
          <CircularProgress sx={{ color: d.action }} />
        </Box>
      )
    );
  }
  return (
    <Box role="status" aria-label="Loading" sx={{ width: "100%" }}>
      {shape === "block" && <Skeleton variant="rounded" height={height} />}
      {shape === "rows" && (
        <Box sx={{ display: "grid", gap: "12px", p: "18px" }}>
          {Array.from({ length: rows }, (_, i) => (
            <Skeleton key={i} variant="rounded" height={30} />
          ))}
        </Box>
      )}
      {shape === "page" && (
        <Box sx={{ maxWidth: 1480, mx: "auto" }}>
          <Skeleton variant="rounded" width="min(280px, 70%)" height={44} />
          <Skeleton width="min(380px, 90%)" height={22} sx={{ mt: "10px" }} />
          {[170, 300].map((h) => (
            <Skeleton
              key={h}
              variant="rounded"
              height={h}
              sx={{ mt: "24px", borderRadius: RADIUS_CARD }}
            />
          ))}
        </Box>
      )}
    </Box>
  );
}
