"use client";

/** Small shared building blocks for the client portal pages. */

import React from "react";
import Link from "next/link";
import { Box, Button, ButtonProps, Skeleton, Typography } from "@mui/material";
import type { SxProps, Theme } from "@mui/material/styles";
import ErrorOutlineRoundedIcon from "@mui/icons-material/ErrorOutlineRounded";
import { RADIUS_CARD, focusRing, useDaylight } from "@/lib/daylight";
import { cardSurface } from "@/lib/portal/theme";

export function PageHeader({
  title,
  subtitle,
  actions,
  compact,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  compact?: boolean;
}) {
  const { d } = useDaylight();
  return (
    <Box
      sx={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "flex-end",
        flexWrap: "wrap",
        gap: 2,
        mb: compact ? "16px" : { xs: "24px", md: "32px" },
      }}
    >
      <Box sx={{ minWidth: 0 }}>
        <Typography
          component="h1"
          sx={{
            color: d.text,
            ...(compact && { fontSize: "clamp(27px, 2.5vw, 32px) !important" }),
          }}
        >
          {title}
        </Typography>
        {subtitle && (
          <Typography
            sx={{ fontSize: 14, color: d.muted, mt: compact ? "4px" : "8px" }}
          >
            {subtitle}
          </Typography>
        )}
      </Box>
      {actions && (
        <Box
          sx={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: "12px",
          }}
        >
          {actions}
        </Box>
      )}
    </Box>
  );
}

export function Card({
  children,
  sx,
  ...rest
}: {
  children: React.ReactNode;
  sx?: SxProps<Theme>;
} & Omit<React.HTMLAttributes<HTMLDivElement>, "color">) {
  const { d, darkMode, fonts } = useDaylight();
  return (
    <Box
      {...rest}
      sx={[
        {
          minWidth: 0,
          background: cardSurface(darkMode),
          border: `1px solid ${d.border}`,
          borderRadius: RADIUS_CARD,
          boxShadow: d.shadow,
          fontFamily: fonts.body,
          color: d.text,
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      {children}
    </Box>
  );
}

export function SectionLabel({
  children,
  color,
  component = "p",
  id,
}: {
  children: React.ReactNode;
  color?: string;
  component?: React.ElementType;
  id?: string;
}) {
  const { d, fonts } = useDaylight();
  return (
    <Typography
      id={id}
      component={component}
      sx={{
        fontFamily: `${fonts.body} !important`,
        fontSize: "11px !important",
        fontWeight: "600 !important",
        lineHeight: "1.4 !important",
        letterSpacing: "0.14em !important",
        textTransform: "uppercase",
        color: color ?? d.muted,
      }}
    >
      {children}
    </Typography>
  );
}

/** Large light number with a small unit, digits aligned. */
export function BigNumber({
  value,
  unit,
  size = 34,
  color,
  unitColor,
}: {
  value: React.ReactNode;
  unit?: string;
  size?: number | Record<string, number>;
  color?: string;
  unitColor?: string;
}) {
  const { d, fonts } = useDaylight();
  return (
    <Box
      component="span"
      sx={{
        display: "inline-block",
        fontFamily: fonts.heading,
        fontWeight: 300,
        fontSize: size,
        lineHeight: 1.1,
        letterSpacing: "-0.02em",
        color: color ?? d.text,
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
            fontSize: 14,
            letterSpacing: 0,
            ml: "6px",
            color: unitColor ?? d.muted,
          }}
        >
          {unit}
        </Box>
      )}
    </Box>
  );
}

export interface MetricProps {
  label: string;
  value: React.ReactNode;
  unit?: string;
  caption?: React.ReactNode;
  icon?: React.ReactNode;
  loading?: boolean;
  /** The request failed: say so instead of showing a zero. */
  failed?: boolean;
  valueColor?: string;
  compact?: boolean;
}

export function MetricCard({
  label,
  value,
  unit,
  caption,
  icon,
  loading,
  failed,
  valueColor,
  compact,
}: MetricProps) {
  const { d } = useDaylight();
  return (
    <Card sx={{ p: compact ? "14px 18px" : { xs: "16px", sm: "20px 22px" } }}>
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 1,
          mb: compact ? "8px" : "14px",
        }}
      >
        <SectionLabel>{label}</SectionLabel>
        {icon && (
          <Box
            aria-hidden
            sx={{
              display: "flex",
              color: d.action,
              "& svg": { fontSize: 19 },
            }}
          >
            {icon}
          </Box>
        )}
      </Box>
      {loading ? (
        <Skeleton variant="rounded" width="70%" height={36} />
      ) : failed ? (
        <Typography sx={{ fontSize: 15, color: d.muted, lineHeight: "36px" }}>
          Unavailable
        </Typography>
      ) : (
        <BigNumber
          value={value}
          unit={unit}
          size={compact ? { xs: 23, sm: 28 } : { xs: 28, sm: 34 }}
          color={valueColor}
        />
      )}
      <Box
        sx={{
          mt: compact ? "4px" : "8px",
          minHeight: 18,
          fontSize: 12.5,
          color: d.muted,
        }}
      >
        {loading ? (
          <Skeleton width="55%" />
        ) : failed ? (
          "Couldn't load this figure"
        ) : (
          caption
        )}
      </Box>
    </Card>
  );
}

export type PillTone = "success" | "danger" | "accent" | "warning" | "neutral";

/** Status word with a dot; never colour alone. */
export function StatusPill({
  tone,
  icon,
  children,
}: {
  tone: PillTone;
  icon?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { d, fonts } = useDaylight();
  const t = {
    success: { bg: d.mint, fg: d.success, bd: d.borderMint },
    danger: { bg: d.dangerSoft, fg: d.danger, bd: d.borderDanger },
    accent: { bg: d.skySoft, fg: d.action, bd: d.borderSky },
    warning: { bg: d.amber, fg: d.warning, bd: d.borderAmber },
    neutral: { bg: d.hover, fg: d.muted, bd: d.border },
  }[tone];
  return (
    <Box
      component="span"
      sx={{
        display: "inline-flex",
        alignItems: "center",
        gap: "6px",
        flexShrink: 0,
        px: "10px",
        height: 24,
        borderRadius: 99,
        border: `1px solid ${t.bd}`,
        bgcolor: t.bg,
        color: t.fg,
        fontFamily: fonts.body,
        fontSize: 12,
        fontWeight: 600,
        whiteSpace: "nowrap",
        "& svg": { fontSize: 14 },
      }}
    >
      {icon ?? (
        <Box
          component="span"
          aria-hidden
          sx={{
            width: 6,
            height: 6,
            borderRadius: "50%",
            bgcolor: "currentColor",
          }}
        />
      )}
      {children}
    </Box>
  );
}

type ActionProps = ButtonProps & { href?: string };

export function PrimaryButton({ sx, ...props }: ActionProps) {
  const { d } = useDaylight();
  return (
    <Button
      variant="contained"
      {...(props.href ? { component: Link } : {})}
      {...props}
      sx={[
        {
          minHeight: 44,
          px: "20px",
          borderRadius: "10px",
          fontSize: 14,
          fontWeight: 600,
          boxShadow: "0 4px 14px rgba(0,85,170,0.28)",
          transition: "background-color .2s, box-shadow .2s, transform .2s",
          "&:hover": {
            boxShadow: "0 6px 18px rgba(0,85,170,0.42)",
            transform: "translateY(-1px)",
          },
          "&:focus-visible": focusRing(d.action),
          "&.Mui-disabled": {
            bgcolor: d.hover,
            color: d.muted,
            boxShadow: "none",
          },
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    />
  );
}

export function QuietButton({ sx, ...props }: ActionProps) {
  const { d } = useDaylight();
  return (
    <Button
      variant="outlined"
      {...(props.href ? { component: Link } : {})}
      {...props}
      sx={[
        {
          minHeight: 44,
          px: "18px",
          borderRadius: "10px",
          fontSize: 14,
          fontWeight: 500,
          color: d.text,
          bgcolor: "transparent",
          borderColor: d.borderSky,
          transition: "background-color .2s, border-color .2s",
          "&:hover": { bgcolor: d.hover, borderColor: d.action },
          "&:focus-visible": focusRing(d.action),
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    />
  );
}

export function DataAsOf({ at, color }: { at?: number; color?: string }) {
  const { d } = useDaylight();
  if (!at) return null;
  return (
    <Box
      component="span"
      sx={{
        fontSize: 12.5,
        color: color ?? d.muted,
        fontVariantNumeric: "tabular-nums",
      }}
    >
      Data as of{" "}
      <time dateTime={new Date(at).toISOString()}>
        {new Date(at).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        })}
      </time>
    </Box>
  );
}

export function EmptyState({
  icon,
  title,
  children,
  action,
}: {
  icon?: React.ReactNode;
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  const { d, fonts } = useDaylight();
  return (
    <Box sx={{ py: { xs: 4, sm: 6 }, px: 3, textAlign: "center" }}>
      {icon && (
        <Box
          aria-hidden
          sx={{ color: d.action, opacity: 0.8, "& svg": { fontSize: 38 } }}
        >
          {icon}
        </Box>
      )}
      <Typography
        sx={{
          mt: 1.5,
          fontFamily: fonts.heading,
          fontWeight: 300,
          fontSize: 22,
          color: d.text,
        }}
      >
        {title}
      </Typography>
      {children && (
        <Typography
          component="div"
          sx={{
            mt: 1,
            mx: "auto",
            maxWidth: 420,
            fontSize: 14,
            color: d.muted,
          }}
        >
          {children}
        </Typography>
      )}
      {action && <Box sx={{ mt: 2.5 }}>{action}</Box>}
    </Box>
  );
}

export function ErrorState({
  title = "We couldn't load this",
  message = "Please check your connection and try again.",
  onRetry,
}: {
  title?: string;
  message?: string;
  onRetry?: () => void;
}) {
  return (
    <Box role="alert">
      <EmptyState
        icon={<ErrorOutlineRoundedIcon />}
        title={title}
        action={
          onRetry && <QuietButton onClick={onRetry}>Try again</QuietButton>
        }
      >
        {message}
      </EmptyState>
    </Box>
  );
}
