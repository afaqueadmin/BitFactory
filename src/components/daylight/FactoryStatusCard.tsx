"use client";

/**
 * FactoryStatusCard - the fleet hero on the client dashboard: worker count,
 * online / hashrate / uptime tiles, per-pool rows and links onward. Display
 * only; every figure is passed in from data the dashboard already loads.
 */

import React, { useState } from "react";
import {
  Box,
  Button,
  CircularProgress,
  IconButton,
  Tooltip,
  Typography,
} from "@mui/material";
import RefreshIcon from "@mui/icons-material/Refresh";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import Link from "next/link";
import FanRotor from "@/components/premium/FanRotor";
import { focusRing, useDaylight } from "@/lib/daylight";
import { formatValue } from "@/lib/helpers/formatValue";

export interface FactoryStatusCardProps {
  runningCount: number;
  errorCount: number;
  loading?: boolean;
  error?: string | null;
  onRefresh?: () => void | Promise<void>;
  activePoolNames?: string[];
  totalMinerCount?: number;
  poolBreakdown?: {
    luxor: { activeWorkers: number; inactiveWorkers: number };
    braiins: { activeWorkers: number; inactiveWorkers: number };
  };
  /** Formatted 24 hour average, or "—" when it could not be loaded. */
  hashrate: string;
  /** 24 hour uptime as a fraction (0 to 1); null when not reported. */
  uptime: number | null;
  summaryLoading?: boolean;
  unpaidInvoices: number;
}

export default function FactoryStatusCard({
  runningCount,
  errorCount,
  loading = false,
  error = null,
  onRefresh,
  activePoolNames = [],
  totalMinerCount,
  poolBreakdown,
  hashrate,
  uptime,
  summaryLoading = false,
  unpaidInvoices,
}: FactoryStatusCardProps) {
  const { d, fonts } = useDaylight();
  const [isRefreshing, setIsRefreshing] = useState(false);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await onRefresh?.();
    } finally {
      setIsRefreshing(false);
    }
  };

  const total = runningCount + errorCount;
  const runningPct = total > 0 ? (runningCount / total) * 100 : 0;
  const known = !loading && !error;

  const status =
    total === 0
      ? { label: "No workers", bg: d.hover, color: d.muted }
      : errorCount === 0
        ? { label: "All running", bg: d.mint, color: d.success }
        : {
            label: `${errorCount} inactive`,
            bg: d.dangerSoft,
            color: d.danger,
          };

  const pools = [
    {
      key: "luxor",
      name: "Luxor",
      color: d.poolLuxor,
      stats: poolBreakdown?.luxor,
    },
    {
      key: "braiins",
      name: "Braiins",
      color: d.poolBraiins,
      stats: poolBreakdown?.braiins,
    },
  ].filter(
    (p) =>
      activePoolNames.includes(p.name) &&
      p.stats &&
      // A pool login with no workers counted (e.g. Braiins kept only for
      // earnings history) would show an empty "0/0 active" row.
      p.stats.activeWorkers + p.stats.inactiveWorkers > 0,
  );

  const showTotalMiners =
    typeof totalMinerCount === "number" &&
    activePoolNames.includes("Luxor") &&
    activePoolNames.includes("Braiins");

  return (
    <Box
      component="section"
      role="region"
      aria-label="Factory Status"
      className="bf-card bf-card-glow"
      sx={{
        display: "flex",
        flexDirection: "column",
        gap: "20px",
        minWidth: 0,
        p: { xs: "20px 18px", sm: "26px 28px" },
        bgcolor: d.surface,
        border: `1px solid ${d.borderSky}`,
        boxShadow: d.shadow,
        fontFamily: fonts.body,
        color: d.text,
      }}
    >
      {/* Head */}
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          gap: { xs: "10px", sm: "16px" },
        }}
      >
        <Box
          aria-hidden
          sx={{
            width: { xs: 44, sm: 58 },
            height: { xs: 44, sm: 58 },
            flexShrink: 0,
            color: d.action,
          }}
        >
          <FanRotor spinning={runningCount > 0} speed={2.4} />
        </Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography component="h2" className="bf-eyebrow" sx={{ m: 0 }}>
            Factory Status
          </Typography>
          <Typography
            sx={{
              fontFamily: fonts.heading,
              fontSize: { xs: 22, sm: 32 },
              fontWeight: 560,
              letterSpacing: "-.03em",
              lineHeight: 1.2,
              color: d.text,
            }}
          >
            {known ? `${total} ${total === 1 ? "worker" : "workers"}` : "—"}
          </Typography>
        </Box>
        {known && (
          <Box
            component="span"
            sx={{
              px: "10px",
              py: "4px",
              borderRadius: "20px",
              bgcolor: status.bg,
              color: status.color,
              fontSize: 12,
              fontWeight: 600,
              whiteSpace: "nowrap",
              display: { xs: "none", sm: "inline" },
            }}
          >
            {status.label}
          </Box>
        )}
        <Tooltip title="Refresh worker data">
          <span>
            <IconButton
              onClick={handleRefresh}
              disabled={loading || isRefreshing}
              aria-label="Refresh worker data"
              sx={{
                width: 38,
                height: 38,
                flexShrink: 0,
                border: `1px solid ${d.border}`,
                borderRadius: "11px",
                color: d.muted,
                "&:hover": { bgcolor: d.hover },
                "&:focus-visible": focusRing(d.action),
              }}
            >
              {isRefreshing ? (
                <CircularProgress size={16} sx={{ color: d.action }} />
              ) : (
                <RefreshIcon sx={{ fontSize: 18 }} />
              )}
            </IconButton>
          </span>
        </Tooltip>
      </Box>

      {error && (
        <Box
          role="alert"
          sx={{
            p: "12px",
            border: `1px solid ${d.borderDanger}`,
            borderRadius: "10px",
            bgcolor: d.dangerSoft,
            color: d.danger,
            fontSize: 12,
          }}
        >
          {error}
        </Box>
      )}

      {/* Online, hashrate, uptime */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns:
            "repeat(auto-fit, minmax(min(170px, 100%), 1fr))",
          gap: "12px",
        }}
      >
        <Tile
          label="Online"
          loading={loading}
          value={known ? String(runningCount) : "—"}
          suffix={known ? `/ ${total}` : undefined}
          percent={known && total > 0 ? runningPct : undefined}
          barColor={d.success}
          trackColor={errorCount > 0 ? d.danger : undefined}
        />
        <Tile
          label="Hashrate · 24 hours"
          loading={summaryLoading}
          value={hashrate}
        />
        <Tile
          label="Uptime · 24 hours"
          loading={summaryLoading}
          value={uptime === null ? "—" : formatValue(uptime, "percentage")}
          percent={uptime === null ? undefined : uptime * 100}
          barColor={d.success}
        />
      </Box>

      {/* Pool breakdown */}
      {known && (pools.length > 0 || showTotalMiners) && (
        <Box sx={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          {showTotalMiners && (
            <Typography sx={{ fontSize: 12, color: d.muted }}>
              <Box component="b" sx={{ color: d.text }}>
                {totalMinerCount}
              </Box>{" "}
              miners across both pools
            </Typography>
          )}
          {pools.map((pool) => (
            <PoolRow
              key={pool.key}
              name={pool.name}
              color={pool.color}
              active={pool.stats!.activeWorkers}
              inactive={pool.stats!.inactiveWorkers}
            />
          ))}
        </Box>
      )}

      <Box sx={{ display: "flex", flexWrap: "wrap", gap: "10px", mt: "auto" }}>
        <Button
          component={Link}
          href="/miners"
          variant="contained"
          endIcon={<ArrowForwardIcon />}
          sx={{ px: "20px", minHeight: 44 }}
        >
          View miners
        </Button>
        <Button
          component={Link}
          href="/invoices"
          variant="outlined"
          sx={{
            px: "18px",
            minHeight: 44,
            color: d.text,
            borderColor: d.border,
            "&:hover": { borderColor: d.borderSky, bgcolor: d.hover },
          }}
        >
          Invoices
          {unpaidInvoices > 0 ? ` · ${unpaidInvoices} unpaid` : ""}
        </Button>
      </Box>
    </Box>
  );
}

function Tile({
  label,
  value,
  suffix,
  loading,
  percent,
  barColor,
  trackColor,
}: {
  label: string;
  value: string;
  suffix?: string;
  loading: boolean;
  percent?: number;
  barColor?: string;
  trackColor?: string;
}) {
  const { d, fonts } = useDaylight();
  return (
    <Box
      sx={{
        minWidth: 0,
        p: "14px 16px",
        border: `1px solid ${d.border}`,
        borderRadius: "14px",
        bgcolor: d.hover,
      }}
    >
      <Box
        sx={{
          fontSize: 10.5,
          fontWeight: 600,
          letterSpacing: ".12em",
          textTransform: "uppercase",
          color: d.cardMuted,
        }}
      >
        {label}
      </Box>
      <Box
        sx={{
          mt: "8px",
          fontFamily: fonts.heading,
          fontSize: 26,
          fontWeight: 600,
          lineHeight: 1.2,
          color: d.text,
          fontVariantNumeric: "tabular-nums",
          overflowWrap: "anywhere",
        }}
      >
        {loading ? <CircularProgress size={20} /> : value}
        {!loading && suffix && (
          <Box
            component="span"
            sx={{ fontSize: 14, color: d.muted, ml: "4px" }}
          >
            {suffix}
          </Box>
        )}
      </Box>
      {!loading && percent !== undefined && (
        <Box
          aria-hidden
          sx={{
            mt: "10px",
            height: 6,
            borderRadius: "3px",
            overflow: "hidden",
            bgcolor: trackColor ?? d.border,
          }}
        >
          <Box
            sx={{
              width: `${Math.min(100, Math.max(0, percent))}%`,
              height: "100%",
              bgcolor: barColor,
            }}
          />
        </Box>
      )}
    </Box>
  );
}

function PoolRow({
  name,
  color,
  active,
  inactive,
}: {
  name: string;
  color: string;
  active: number;
  inactive: number;
}) {
  const { d } = useDaylight();
  const poolTotal = active + inactive;
  const pct = poolTotal > 0 ? (active / poolTotal) * 100 : 0;

  return (
    <Box>
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          gap: "8px",
          fontSize: 12,
          mb: "6px",
        }}
      >
        <Box
          component="span"
          aria-hidden
          sx={{
            width: 7,
            height: 7,
            borderRadius: "2px",
            bgcolor: color,
            flexShrink: 0,
          }}
        />
        <Box component="span" sx={{ fontWeight: 600, color: d.text }}>
          {name}
        </Box>
        <Box component="span" sx={{ ml: "auto", color: d.muted }}>
          <Box component="b" sx={{ color: d.text, fontWeight: 650 }}>
            {active}
          </Box>
          /{poolTotal} active
          {inactive > 0 && (
            <Box component="span" sx={{ color: d.danger, fontWeight: 600 }}>
              {" "}
              · {inactive} down
            </Box>
          )}
        </Box>
      </Box>
      <Box
        role="progressbar"
        aria-label={`${name}: ${active} of ${poolTotal} workers active`}
        aria-valuemin={0}
        aria-valuemax={poolTotal}
        aria-valuenow={active}
        sx={{
          height: 6,
          borderRadius: "3px",
          bgcolor: inactive > 0 ? d.dangerSoft : d.border,
          overflow: "hidden",
        }}
      >
        <Box sx={{ width: `${pct}%`, height: "100%", bgcolor: color }} />
      </Box>
    </Box>
  );
}
