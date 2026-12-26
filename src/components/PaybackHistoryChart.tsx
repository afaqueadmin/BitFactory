"use client";

import { useMemo, useState } from "react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";
import {
  Paper,
  Typography,
  Box,
  Alert,
  CircularProgress,
  ToggleButtonGroup,
  ToggleButton,
  useTheme,
  useMediaQuery,
  Chip,
} from "@mui/material";
import { formatValue } from "@/lib/helpers/formatValue";
import {
  calculateBreakevenBtcPrice,
  MinerModel,
  MINER_LABELS,
} from "@/lib/helpers/paybackCalculations";
import {
  usePaybackHistory,
  PaybackHistoryProfile,
} from "@/hooks/usePaybackHistory";
import {
  PAYBACK_HISTORY_RANGES,
  PaybackHistoryRange,
} from "@/lib/helpers/paybackHistoryRange";
import {
  mapSnapshotsToChartSeries,
  PaybackChartSeriesPoint,
} from "@/lib/helpers/paybackChartMapping";
import {
  buildPaybackChartHeading,
  PaybackOsFilter,
} from "@/lib/helpers/paybackChartHeading";
import { calculateAverageMiningAdvantage } from "@/lib/helpers/paybackBaseCase";
import { RADIUS_CARD, useDarkPortal, useDaylight } from "@/lib/daylight";
import LoadingBlock from "@/components/daylight/LoadingBlock";

const RANGE_LABELS: Record<PaybackHistoryRange, string> = {
  "30D": "30D",
  "90D": "90D",
  "1Y": "1Y",
  ALL: "All",
};

const COLOR_STOCK_OS = "#1976D2"; // blue
const COLOR_CUSTOM_OS = "#2E7D32"; // green
const COLOR_BTC_PRICE = "#F59E0B"; // amber / gold
const COLOR_DEPRECIATION = "#AD4840"; // muted red

const BASE_TITLE = "Buy BTC vs Mine BTC";

interface PaybackHistoryChartProps {
  profile: PaybackHistoryProfile;
  miner: MinerModel;
  os: PaybackOsFilter;
  height?: number;
  /** Daylight styling: white card chrome, Inter/Manrope fonts, neutral
   * tokens. The Stock OS / Custom OS / BTC price line colours are left
   * untouched - they're matched 1:1 to PaybackGraphicalView's legend. */
  daylight?: boolean;
  /** When set, adds a "Breakeven incl. Depreciation" line: the selected OS's
   * breakeven plus the monthly depreciation spread over that day's BTC
   * output. Hashrate and pool commission are for the selected OS. */
  depreciation?: {
    monthlyDepreciation: number;
    hashrateTh: number;
    poolCommission: number;
  };
  /** CLIENT only: breakevens at this location's monthly bill. */
  spaceId?: string | null;
}

interface TooltipEntry {
  name: string;
  value: number;
  color: string;
  dataKey?: string;
}

export default function PaybackHistoryChart({
  profile,
  miner,
  os,
  height = 320,
  daylight = false,
  depreciation,
  spaceId,
}: PaybackHistoryChartProps) {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down("sm"));
  const { d, fonts } = useDaylight();
  const darkPortal = useDarkPortal();
  const stockColor = darkPortal ? d.action : COLOR_STOCK_OS;
  const customColor = darkPortal ? d.success : COLOR_CUSTOM_OS;
  const depreciationColor = darkPortal ? d.danger : COLOR_DEPRECIATION;
  const [range, setRange] = useState<PaybackHistoryRange>("30D");

  const heading = useMemo(
    () => buildPaybackChartHeading(BASE_TITLE, MINER_LABELS[miner], os),
    [miner, os],
  );

  const { historyData, isLoading, isError, error } = usePaybackHistory(
    profile,
    miner,
    range,
    spaceId,
  );

  // Yearly average stays on the last 365 days whatever range is shown, so it
  // matches the base case the payback tables highlight.
  const { historyData: yearHistory } = usePaybackHistory(
    profile,
    miner,
    "1Y",
    spaceId,
  );
  const yearlyAdvantage = useMemo(
    () => calculateAverageMiningAdvantage(yearHistory, os),
    [yearHistory, os],
  );

  const chartData = useMemo((): Array<
    PaybackChartSeriesPoint & { breakevenWithDepreciation?: number }
  > => {
    const series = mapSnapshotsToChartSeries(historyData);
    if (!depreciation) return series;

    const hashpriceByDate = new Map(
      historyData.map((row) => [row.date, row.hashpriceBtcPerPhDay]),
    );

    return series.map((point) => {
      const hashprice = Number(hashpriceByDate.get(point.date));
      const breakeven =
        os === "STOCK" ? point.stockOsBreakeven : point.customOsBreakeven;
      // Breakeven is linear in monthly cost, so depreciation's share adds on.
      const depreciationAddon = calculateBreakevenBtcPrice(
        depreciation.monthlyDepreciation,
        hashprice,
        depreciation.hashrateTh,
        depreciation.poolCommission,
        NaN,
      );

      return {
        ...point,
        breakevenWithDepreciation:
          hashprice > 0 && Number.isFinite(depreciationAddon)
            ? breakeven + depreciationAddon
            : undefined,
      };
    });
  }, [historyData, depreciation, os]);

  const { yMin, yMax } = useMemo(() => {
    if (chartData.length === 0) return { yMin: 0, yMax: 1 };

    const values = chartData.flatMap((point) => {
      const list = [point.btcPriceUsd];
      if (os === "STOCK") list.push(point.stockOsBreakeven);
      if (os === "CUSTOM") list.push(point.customOsBreakeven);
      if (point.breakevenWithDepreciation)
        list.push(point.breakevenWithDepreciation);
      return list;
    });

    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = max - min || Math.max(max * 0.1, 1);
    const padding = span * 0.12;

    return {
      yMin: Math.max(0, Math.floor((min - padding) / 1000) * 1000),
      yMax: Math.ceil((max + padding) / 1000) * 1000,
    };
  }, [chartData, os]);

  return (
    <Paper
      sx={{
        p: { xs: 2, sm: 3 },
        width: "100%",
        mb: 3,
        borderRadius: daylight ? RADIUS_CARD : 3,
        border: "1px solid",
        borderColor: daylight ? d.border : (theme) => theme.palette.divider,
        boxShadow: daylight ? d.shadow : "0 4px 20px rgba(0, 0, 0, 0.05)",
        backgroundColor: daylight ? d.surface : undefined,
        backgroundImage: daylight ? "none" : undefined,
        fontFamily: daylight ? fonts.body : undefined,
      }}
    >
      <Box
        sx={{
          display: "flex",
          flexDirection: { xs: "column", sm: "row" },
          justifyContent: "space-between",
          alignItems: { xs: "stretch", sm: "center" },
          gap: 1.5,
          mb: 2.5,
        }}
      >
        <Box>
          <Typography
            variant="h6"
            sx={{
              fontWeight: daylight ? 750 : 700,
              fontSize: { xs: "1.05rem", sm: "1.25rem" },
              ...(daylight && { fontFamily: fonts.heading, color: d.text }),
            }}
          >
            {heading}
          </Typography>
          <Typography
            variant="caption"
            sx={{
              color: daylight ? d.muted : "text.secondary",
              display: "block",
              mt: 0.25,
              ...(daylight && { fontFamily: fonts.body }),
            }}
          >
            Comparing Breakeven Production Cost vs. Live BTC Spot Price
          </Typography>
        </Box>

        <ToggleButtonGroup
          value={range}
          exclusive
          size="small"
          onChange={(_event, value: PaybackHistoryRange | null) => {
            if (value) setRange(value);
          }}
          aria-label="History range"
          sx={{
            alignSelf: { xs: "flex-start", sm: "center" },
            "& .MuiToggleButton-root": {
              px: { xs: 1.25, sm: 1.75 },
              py: 0.4,
              fontSize: "0.75rem",
              fontWeight: 600,
              borderRadius: daylight ? "7px !important" : "6px !important",
              mx: 0.25,
              border: "1px solid transparent",
              ...(daylight && {
                fontFamily: fonts.body,
                color: d.muted,
                textTransform: "none",
                border: `1px solid ${d.border}`,
              }),
              "&.Mui-selected": {
                bgcolor: daylight ? d.fill : "primary.main",
                color: "#fff",
                borderColor: daylight ? d.fill : undefined,
                "&:hover": {
                  bgcolor: daylight ? d.fillHover : "primary.dark",
                },
              },
            },
          }}
        >
          {PAYBACK_HISTORY_RANGES.map((r) => (
            <ToggleButton key={r} value={r} aria-label={RANGE_LABELS[r]}>
              {RANGE_LABELS[r]}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
      </Box>

      {isLoading && (
        <LoadingBlock shape="block" height={height}>
          <Box
            sx={{
              display: "flex",
              justifyContent: "center",
              alignItems: "center",
              height,
            }}
          >
            <CircularProgress
              size={36}
              sx={daylight ? { color: d.action } : undefined}
            />
          </Box>
        </LoadingBlock>
      )}

      {!isLoading && isError && (
        <Box sx={{ height, display: "flex", alignItems: "center" }}>
          <Alert
            severity="error"
            sx={
              daylight
                ? {
                    width: "100%",
                    borderRadius: "8px",
                    bgcolor: d.dangerSoft,
                    color: d.danger,
                    fontFamily: fonts.body,
                    "& .MuiAlert-icon": { color: d.danger },
                  }
                : { width: "100%" }
            }
          >
            {error || "Failed to load historical payback data"}
          </Alert>
        </Box>
      )}

      {!isLoading && !isError && chartData.length === 0 && (
        <Box
          sx={{
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            height,
          }}
        >
          <Alert
            severity="info"
            sx={
              daylight
                ? {
                    width: "100%",
                    borderRadius: "8px",
                    bgcolor: d.skySoft,
                    color: d.action,
                    fontFamily: fonts.body,
                    "& .MuiAlert-icon": { color: d.action },
                  }
                : { width: "100%" }
            }
          >
            No historical data yet. Daily snapshots will appear here once
            collected.
          </Alert>
        </Box>
      )}

      {!isLoading && !isError && chartData.length > 0 && (
        <Box sx={{ width: "100%", height }}>
          <ResponsiveContainer width="100%" height={height}>
            <LineChart
              data={chartData}
              margin={{
                top: 12,
                right: isMobile ? 8 : 20,
                left: isMobile ? -10 : 10,
                bottom: 4,
              }}
            >
              <CartesianGrid
                vertical={false}
                strokeDasharray="3 3"
                stroke={
                  daylight
                    ? d.border
                    : theme.palette.mode === "dark"
                      ? "rgba(255,255,255,0.08)"
                      : "rgba(0,0,0,0.06)"
                }
              />
              <XAxis
                dataKey="dateLabel"
                axisLine={false}
                tickLine={false}
                tick={{
                  fontSize: isMobile ? 10 : 11,
                  fill: daylight ? d.muted : theme.palette.text.secondary,
                  ...(daylight && { fontFamily: fonts.body }),
                }}
                interval={isMobile ? "preserveStartEnd" : "preserveStartEnd"}
                minTickGap={24}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                tick={{
                  fontSize: isMobile ? 10 : 11,
                  fill: daylight ? d.muted : theme.palette.text.secondary,
                  ...(daylight && { fontFamily: fonts.body }),
                }}
                width={isMobile ? 54 : 64}
                domain={[yMin, yMax]}
                tickCount={isMobile ? 5 : 6}
                tickFormatter={(value: number) =>
                  `$${Math.round(value / 1000)}k`
                }
              />
              <Tooltip
                content={({ active, payload, label }) => {
                  if (!active || !payload || !payload.length) return null;

                  const entries = payload as unknown as TooltipEntry[];
                  const btcEntry = entries.find(
                    (e) =>
                      e.dataKey === "btcPriceUsd" ||
                      e.name.toLowerCase().includes("btc"),
                  );
                  // Mining Advantage stays against the bills-only breakeven.
                  const breakevenEntry = entries.find(
                    (e) =>
                      e.dataKey === "stockOsBreakeven" ||
                      e.dataKey === "customOsBreakeven" ||
                      (e.dataKey !== "breakevenWithDepreciation" &&
                        e.name.toLowerCase().includes("breakeven")),
                  );

                  let spreadText = null;
                  let isMiningProfitable = false;
                  if (btcEntry && breakevenEntry) {
                    const diff = btcEntry.value - breakevenEntry.value;
                    const pct =
                      breakevenEntry.value > 0
                        ? (diff / breakevenEntry.value) * 100
                        : 0;
                    isMiningProfitable = diff >= 0;
                    spreadText = `${diff >= 0 ? "+" : ""}${formatValue(diff, "currency")} (${diff >= 0 ? "+" : ""}${pct.toFixed(1)}%)`;
                  }

                  return (
                    <Box
                      sx={{
                        backgroundColor: daylight
                          ? d.surface
                          : theme.palette.mode === "dark"
                            ? "rgba(30, 30, 35, 0.95)"
                            : "rgba(255, 255, 255, 0.96)",
                        backdropFilter: daylight ? "none" : "blur(8px)",
                        border: `1px solid ${daylight ? d.border : theme.palette.divider}`,
                        borderRadius: "10px",
                        boxShadow: daylight
                          ? "0 8px 30px rgba(100,114,124,.13)"
                          : "0 8px 24px rgba(0,0,0,0.15)",
                        p: 1.5,
                        minWidth: 190,
                        ...(daylight && { fontFamily: fonts.body }),
                      }}
                    >
                      <Typography
                        variant="caption"
                        sx={{
                          fontWeight: 700,
                          color: daylight ? d.muted : "text.secondary",
                          display: "block",
                          mb: 0.75,
                          textTransform: "uppercase",
                          letterSpacing: "0.5px",
                        }}
                      >
                        {label}
                      </Typography>

                      <Box
                        sx={{
                          display: "flex",
                          flexDirection: "column",
                          gap: 0.5,
                        }}
                      >
                        {entries.map((entry) => (
                          <Box
                            key={entry.name}
                            sx={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 1.5,
                            }}
                          >
                            <Box
                              sx={{
                                display: "flex",
                                alignItems: "center",
                                gap: 0.75,
                              }}
                            >
                              <Box
                                sx={{
                                  width: 8,
                                  height: 8,
                                  borderRadius: "50%",
                                  backgroundColor: entry.color,
                                }}
                              />
                              <Typography
                                variant="body2"
                                sx={{
                                  color: daylight ? d.text : "text.primary",
                                  fontSize: "0.82rem",
                                  fontWeight: 500,
                                }}
                              >
                                {entry.name}
                              </Typography>
                            </Box>
                            <Typography
                              variant="body2"
                              sx={{
                                fontWeight: 700,
                                color: entry.color,
                                fontSize: "0.85rem",
                              }}
                            >
                              {formatValue(entry.value, "currency")}
                            </Typography>
                          </Box>
                        ))}
                      </Box>

                      {spreadText && (
                        <Box
                          sx={{
                            mt: 1,
                            pt: 0.75,
                            borderTop: `1px solid ${daylight ? d.border : theme.palette.divider}`,
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 1,
                          }}
                        >
                          <Typography
                            variant="caption"
                            sx={{
                              color: daylight ? d.muted : "text.secondary",
                              fontWeight: 600,
                            }}
                          >
                            Mining Advantage:
                          </Typography>
                          <Chip
                            label={
                              isMiningProfitable
                                ? `Mine +${spreadText.split(" ")[1] || ""}`
                                : `Buy BTC`
                            }
                            size="small"
                            color={isMiningProfitable ? "success" : "warning"}
                            sx={{
                              height: 20,
                              fontSize: "0.7rem",
                              fontWeight: 700,
                            }}
                          />
                        </Box>
                      )}
                    </Box>
                  );
                }}
              />
              <Legend
                verticalAlign="top"
                align="right"
                iconType="circle"
                wrapperStyle={{
                  paddingBottom: 14,
                  fontSize: isMobile ? 11 : 12.5,
                  fontWeight: 600,
                  ...(daylight && { color: d.muted, fontFamily: fonts.body }),
                }}
              />

              {/* Stock OS Breakeven Line (Shown when OS is STOCK) */}
              {os === "STOCK" && (
                <Line
                  type="monotone"
                  dataKey="stockOsBreakeven"
                  name="Stock OS Breakeven"
                  stroke={stockColor}
                  strokeWidth={2.5}
                  dot={false}
                  activeDot={{
                    r: 6,
                    stroke: "#FFFFFF",
                    strokeWidth: 2,
                    fill: stockColor,
                  }}
                />
              )}

              {/* Custom OS Breakeven Line (Shown when OS is CUSTOM) */}
              {os === "CUSTOM" && (
                <Line
                  type="monotone"
                  dataKey="customOsBreakeven"
                  name="Custom OS Breakeven"
                  stroke={customColor}
                  strokeWidth={2.5}
                  dot={false}
                  activeDot={{
                    r: 6,
                    stroke: "#FFFFFF",
                    strokeWidth: 2,
                    fill: customColor,
                  }}
                />
              )}

              {/* Breakeven incl. machine depreciation (opt-in) */}
              {depreciation && (
                <Line
                  type="monotone"
                  dataKey="breakevenWithDepreciation"
                  name="Breakeven incl. Depreciation"
                  stroke={depreciationColor}
                  strokeWidth={2.5}
                  strokeDasharray="6 4"
                  dot={false}
                  connectNulls
                  activeDot={{
                    r: 6,
                    stroke: "#FFFFFF",
                    strokeWidth: 2,
                    fill: depreciationColor,
                  }}
                />
              )}

              {/* BTC Market Price Reference Line */}
              <Line
                type="monotone"
                dataKey="btcPriceUsd"
                name="BTC Market Price"
                stroke={COLOR_BTC_PRICE}
                strokeWidth={2.5}
                dot={false}
                activeDot={{
                  r: 7,
                  stroke: "#FFFFFF",
                  strokeWidth: 2.5,
                  fill: COLOR_BTC_PRICE,
                }}
              />
            </LineChart>
          </ResponsiveContainer>
        </Box>
      )}

      {!isLoading && !isError && chartData.length > 0 && yearlyAdvantage && (
        <Typography
          variant="caption"
          sx={{
            display: "block",
            mt: 1,
            textAlign: "right",
            fontSize: 11,
            color: daylight ? d.muted : "text.secondary",
            ...(daylight && { fontFamily: fonts.body }),
          }}
        >
          Yearly average mining advantage:{" "}
          <Box
            component="span"
            sx={{
              fontWeight: 650,
              color:
                yearlyAdvantage.averageAdvantage >= 0
                  ? daylight
                    ? d.success
                    : "success.main"
                  : daylight
                    ? d.danger
                    : "error.main",
            }}
          >
            {yearlyAdvantage.averageAdvantage >= 0 ? "+" : ""}
            {(yearlyAdvantage.averageAdvantage * 100).toFixed(1)}%
          </Box>{" "}
          · BTC price vs breakeven, last {yearlyAdvantage.historyDays} days
        </Typography>
      )}
    </Paper>
  );
}
