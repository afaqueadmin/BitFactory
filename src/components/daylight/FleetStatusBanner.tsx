"use client";

/**
 * Fleet status banner at the top of the client dashboard: red when every
 * worker is offline, amber when some are, a slim green line when all run.
 * Display only; the caller hides it while loading or on error.
 */

import React from "react";
import { Box, Button } from "@mui/material";
import CheckCircleOutlineIcon from "@mui/icons-material/CheckCircleOutline";
import ErrorOutlineIcon from "@mui/icons-material/ErrorOutline";
import WarningAmberIcon from "@mui/icons-material/WarningAmber";
import Link from "next/link";
import { useDaylight } from "@/lib/daylight";

export default function FleetStatusBanner({
  running,
  inactive,
  canUseSupport,
}: {
  running: number;
  inactive: number;
  /** View-only accounts have no support tickets. */
  canUseSupport: boolean;
}) {
  const { d, fonts } = useDaylight();
  const total = running + inactive;
  if (total === 0) return null;

  const tone =
    inactive === 0
      ? { bg: d.mint, border: d.borderMint, color: d.success }
      : running === 0
        ? { bg: d.dangerSoft, border: d.borderDanger, color: d.danger }
        : { bg: d.amber, border: d.borderAmber, color: d.warning };

  const Icon =
    inactive === 0
      ? CheckCircleOutlineIcon
      : running === 0
        ? ErrorOutlineIcon
        : WarningAmberIcon;

  const message =
    inactive === 0
      ? `All ${total} miners are running`
      : running === 0
        ? `All ${total} miners are offline`
        : `${inactive} of ${total} miners ${inactive === 1 ? "is" : "are"} offline`;

  const buttonSx = {
    color: tone.color,
    borderColor: tone.border,
    fontFamily: fonts.body,
    textTransform: "none",
    fontWeight: 600,
    "&:hover": { borderColor: tone.color, bgcolor: "transparent" },
  } as const;

  return (
    <Box
      role="status"
      sx={{
        display: "flex",
        alignItems: "center",
        flexWrap: "wrap",
        gap: "10px",
        px: { xs: "14px", sm: "18px" },
        py: inactive === 0 ? "7px" : "12px",
        mb: { xs: "14px", sm: "18px" },
        bgcolor: tone.bg,
        border: `1px solid ${tone.border}`,
        borderRadius: "12px",
        color: tone.color,
        fontFamily: fonts.body,
        fontSize: inactive === 0 ? 12.5 : 14,
        fontWeight: 600,
      }}
    >
      <Icon aria-hidden sx={{ fontSize: inactive === 0 ? 17 : 22 }} />
      <Box component="span" sx={{ flex: "1 1 180px", minWidth: 0 }}>
        {message}
      </Box>
      {inactive > 0 && (
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
          {canUseSupport && (
            <Button
              component={Link}
              href="/support"
              variant="outlined"
              size="small"
              sx={buttonSx}
            >
              Contact support
            </Button>
          )}
          <Button
            component={Link}
            href="/miners"
            variant="outlined"
            size="small"
            sx={buttonSx}
          >
            View miners
          </Button>
        </Box>
      )}
    </Box>
  );
}
