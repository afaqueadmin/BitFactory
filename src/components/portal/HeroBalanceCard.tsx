"use client";

/** Balance, daily cost, estimated days left and lifetime earnings, with optional snow behind. */

import React from "react";
import { Box, IconButton, Skeleton, Tooltip } from "@mui/material";
import AcUnitRoundedIcon from "@mui/icons-material/AcUnitRounded";
import { focusRing, useDaylight } from "@/lib/daylight";
import { deepBlue } from "@/lib/portal/theme";
import { hostingRunway } from "@/lib/portal/format";
import { formatValue } from "@/lib/helpers/formatValue";
import { getDaysInCurrentMonth } from "@/lib/helpers/getDaysInCurrentMonth";
import { BigNumber, DataAsOf, SectionLabel } from "./ui";
import { usePortal } from "./PortalProvider";
import SantaHat from "./SantaHat";
import SnowCanvas from "./SnowCanvas";

interface Props {
  balance?: number;
  dailyCost?: number;
  lifetimeBtc?: number;
  btcPrice: number | null;
  loading: boolean;
  dataAsOf?: number;
  action?: React.ReactNode;
}

export default function HeroBalanceCard({
  balance,
  dailyCost,
  lifetimeBtc,
  btcPrice,
  loading,
  dataAsOf,
  action,
}: Props) {
  const { motion, snow, setSnow } = usePortal();
  const { darkMode } = useDaylight();
  const runway =
    balance !== undefined && dailyCost !== undefined
      ? hostingRunway(balance, dailyCost)
      : null;

  const figure = (
    value: string | undefined,
    size: React.ComponentProps<typeof BigNumber>["size"],
    unit?: string,
  ) =>
    value !== undefined ? (
      <BigNumber
        value={value}
        unit={unit}
        size={size}
        color={deepBlue.text}
        unitColor={deepBlue.muted}
      />
    ) : loading ? (
      <Skeleton
        variant="rounded"
        width={150}
        height={44}
        sx={{ bgcolor: "rgba(180,214,255,.14)" }}
      />
    ) : (
      <Box sx={{ fontSize: 16, lineHeight: "44px", color: deepBlue.muted }}>
        Unavailable right now
      </Box>
    );

  const note = (children: React.ReactNode) => (
    <Box sx={{ mt: "6px", fontSize: 13, color: deepBlue.muted }}>
      {children}
    </Box>
  );

  const secondary = { xs: 26, sm: 30, lg: 24, xl: 30 };

  return (
    <Box
      component="section"
      aria-label="Balance and costs"
      sx={{
        position: "relative",
        isolation: "isolate",
        borderRadius: "22px",
        border: `1px solid ${deepBlue.border}`,
        background: deepBlue.gradient,
        backgroundOrigin: "border-box",
        boxShadow: `${darkMode ? "0 24px 60px rgba(0,0,0,.35)" : "0 6px 16px rgba(0,51,102,.16)"}, inset 0 1px 0 rgba(180,214,255,.12)`,
        p: { xs: "20px", sm: "22px 28px" },
        color: deepBlue.text,
      }}
    >
      <Box
        sx={{
          position: "absolute",
          inset: 0,
          zIndex: -1,
          overflow: "hidden",
          borderRadius: "inherit",
        }}
      >
        <SnowCanvas />
      </Box>
      <SantaHat
        sx={{
          position: "absolute",
          top: { xs: -17, sm: -20 },
          right: { xs: -9, md: -14 },
          width: { xs: 48, sm: 58 },
          transform: "rotate(24deg)",
        }}
      />

      {motion && (
        <Tooltip title={snow ? "Turn snow off" : "Turn snow on"}>
          <IconButton
            onClick={() => setSnow(!snow)}
            aria-label="Snow"
            aria-pressed={snow}
            sx={{
              position: "absolute",
              top: { xs: 10, lg: 7 },
              right: 42,
              width: { xs: 40, lg: 30 },
              height: { xs: 40, lg: 30 },
              color: snow ? deepBlue.accent : deepBlue.muted,
              "&:hover": { bgcolor: deepBlue.hover },
              "&:focus-visible": focusRing(deepBlue.accent),
            }}
          >
            <AcUnitRoundedIcon sx={{ fontSize: 18 }} />
          </IconButton>
        </Tooltip>
      )}

      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: {
            xs: "1fr 1fr",
            lg: "minmax(0,1.5fr) repeat(3, minmax(0,1fr)) auto",
          },
          gap: { xs: "20px 18px", lg: "20px", xl: "28px" },
          alignItems: "end",
        }}
      >
        <Box sx={{ gridColumn: { xs: "1 / -1", lg: "auto" }, minWidth: 0 }}>
          <SectionLabel color={deepBlue.muted}>Balance</SectionLabel>
          <Box sx={{ mt: "10px" }}>
            {figure(
              balance === undefined
                ? undefined
                : formatValue(balance, "currency"),
              { xs: 42, sm: 48, lg: 36, xl: 48 },
            )}
          </Box>
          {note("Available for hosting costs")}
        </Box>

        <Box sx={{ minWidth: 0 }}>
          <SectionLabel color={deepBlue.muted}>Daily cost</SectionLabel>
          <Box sx={{ mt: "10px" }}>
            {figure(
              dailyCost === undefined
                ? undefined
                : formatValue(dailyCost, "currency"),
              secondary,
            )}
          </Box>
          {note(
            dailyCost === undefined
              ? "Charged per day"
              : `≈ ${formatValue(dailyCost * getDaysInCurrentMonth(), "currency")} / month`,
          )}
        </Box>

        <Box sx={{ minWidth: 0 }}>
          <SectionLabel color={deepBlue.muted}>Hosting left</SectionLabel>
          <Box sx={{ mt: "10px" }}>
            {runway?.kind === "no-cost"
              ? figure("No daily cost", { xs: 22, sm: 26, lg: 20, xl: 26 })
              : figure(
                  runway
                    ? formatValue(
                        runway.kind === "days" ? runway.days : 0,
                        "number",
                      )
                    : undefined,
                  secondary,
                  runway?.kind === "days" && runway.days === 1 ? "day" : "days",
                )}
          </Box>
          {note(
            runway?.kind === "no-cost"
              ? "No miners are being charged"
              : runway?.kind === "empty"
                ? "Your balance is used up"
                : "Estimate at this cost",
          )}
        </Box>

        <Box sx={{ gridColumn: { xs: "1 / -1", lg: "auto" }, minWidth: 0 }}>
          <SectionLabel color={deepBlue.muted}>Lifetime earnings</SectionLabel>
          <Box sx={{ mt: "10px" }}>
            {lifetimeBtc !== undefined && !btcPrice
              ? figure(lifetimeBtc.toFixed(8), { xs: 22, lg: 18 }, "BTC")
              : figure(
                  lifetimeBtc !== undefined && btcPrice
                    ? formatValue(lifetimeBtc * btcPrice, "currency")
                    : undefined,
                  secondary,
                )}
          </Box>
          {note(btcPrice ? "At today’s BTC price" : "Total BTC mined")}
        </Box>

        <Box
          sx={{
            display: "flex",
            alignItems: { xs: "center", lg: "flex-end" },
            justifyContent: { xs: "space-between", lg: "flex-end" },
            gap: "12px",
            gridColumn: { xs: "1 / -1", lg: "auto" },
            pt: { xs: "16px", lg: 0 },
            borderTop: { xs: `1px solid ${deepBlue.border}`, lg: 0 },
            flexDirection: { lg: "column" },
            flexWrap: { xs: "wrap", lg: "nowrap" },
            alignSelf: { lg: "stretch" },
          }}
        >
          {/* Below the button on desktop, clear of the snow switch and hat. */}
          <Box sx={{ order: { lg: 1 } }}>
            <DataAsOf at={dataAsOf} color={deepBlue.muted} />
          </Box>
          {action}
        </Box>
      </Box>
    </Box>
  );
}
