// src/components/daylight/StatCard.tsx
"use client";

/**
 * StatCard - Daylight KPI card (guide §4).
 *
 * Full soft-blue / soft-mint / soft-amber background, no gradient. Label and
 * icon on top, big Manrope value, small footnote underneath.
 */

import React from "react";
import { Box, Skeleton, Typography } from "@mui/material";
import Link from "next/link";
import { RADIUS_CARD, focusRing, useDaylight } from "@/lib/daylight";

export type StatCardTone = "sky" | "mint" | "amber" | "danger";

export interface StatCardProps {
  title: string;
  value: string | number;
  /** Small trailing unit, e.g. "days". */
  unit?: string;
  /** Footnote under the value. */
  caption?: string;
  tone: StatCardTone;
  icon: React.ReactNode;
  isLoading?: boolean;
  /** Overrides the value's default text colour, e.g. success/danger for a
   * signed delta (24h change) where the number itself carries meaning. */
  valueColor?: string;
  /** Makes the whole card a link. */
  href?: string;
  /** Extra lines under a divider, e.g. a related second figure. */
  footer?: React.ReactNode;
}

export default function StatCard({
  title,
  value,
  unit,
  caption,
  tone,
  icon,
  isLoading = false,
  valueColor,
  href,
  footer,
}: StatCardProps) {
  const { d, fonts, arctic } = useDaylight();

  const toneStyles = {
    sky: { bg: d.skySoft, border: d.borderSky, icon: d.action },
    mint: { bg: d.mint, border: d.borderMint, icon: d.success },
    amber: { bg: d.amber, border: d.borderAmber, icon: d.warning },
    danger: { bg: d.dangerSoft, border: d.borderDanger, icon: d.danger },
  }[tone];

  return (
    <Box
      {...(href
        ? { component: Link, href }
        : { role: "article", "aria-label": title })}
      className={arctic ? "bf-lift bf-card" : undefined}
      sx={{
        minWidth: 0,
        height: "100%",
        bgcolor: toneStyles.bg,
        border: `1px solid ${toneStyles.border}`,
        borderRadius: RADIUS_CARD,
        boxShadow: d.shadow,
        p: { xs: "15px 13px", sm: "19px 20px" },
        fontFamily: fonts.body,
        ...(href && {
          display: "block",
          color: "inherit",
          textDecoration: "none",
          "&:focus-visible": focusRing(d.action),
        }),
        // Arctic: one quiet surface; the tone only lights the icon corner.
        ...(arctic && {
          bgcolor: d.surface,
          // Wins over the shared .bf-card gradient.
          backgroundImage: `radial-gradient(150px 110px at 100% 0%, ${toneStyles.bg}, transparent) !important`,
          borderColor: d.border,
          "@media (hover: hover)": {
            "&:hover": { borderColor: toneStyles.border },
          },
        }),
      }}
    >
      <Box
        sx={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 1,
          fontSize: { xs: 11, sm: 12 },
          color: d.cardMuted,
        }}
      >
        <span>{title}</span>
        <Box
          aria-hidden
          sx={{
            display: "grid",
            placeItems: "center",
            flexShrink: 0,
            width: { xs: 23, sm: 29 },
            height: { xs: 23, sm: 29 },
            borderRadius: { xs: "6px", sm: "8px" },
            bgcolor: d.surface,
            color: toneStyles.icon,
            "& svg": { fontSize: { xs: 13, sm: 16 } },
            ...(arctic && {
              bgcolor: toneStyles.bg,
              border: `1px solid ${toneStyles.border}`,
              width: { xs: 26, sm: 34 },
              height: { xs: 26, sm: 34 },
              borderRadius: "10px",
            }),
          }}
        >
          {icon}
        </Box>
      </Box>

      {isLoading ? (
        <Skeleton
          variant="rounded"
          sx={{ mt: "9px", mb: "5px", height: 32, width: "70%" }}
        />
      ) : (
        <Typography
          component="p"
          sx={{
            fontFamily: fonts.heading,
            fontWeight: 750,
            fontSize: { xs: arctic ? "clamp(17px, 5.6vw, 24px)" : 24, sm: 28 },
            lineHeight: 1.4,
            letterSpacing: { xs: "-.8px", sm: "-1px" },
            color: valueColor || d.text,
            m: "9px 0 5px",
            fontVariantNumeric: "tabular-nums",
            overflowWrap: "anywhere",
          }}
        >
          {value}
          {unit && (
            <Box
              component="span"
              sx={{
                fontFamily: fonts.body,
                fontWeight: 500,
                fontSize: { xs: 11, sm: 13 },
                letterSpacing: 0,
                ml: "5px",
                color: d.cardMuted,
              }}
            >
              {unit}
            </Box>
          )}
        </Typography>
      )}

      {caption && (
        <Box sx={{ fontSize: { xs: 10, sm: 11 }, color: d.cardMuted }}>
          {caption}
        </Box>
      )}

      {footer && !isLoading && (
        <Box
          sx={{
            mt: "8px",
            pt: "8px",
            borderTop: `1px solid ${d.border}`,
            fontSize: { xs: 10, sm: 11 },
            lineHeight: 1.7,
            color: d.cardMuted,
          }}
        >
          {footer}
        </Box>
      )}
    </Box>
  );
}
