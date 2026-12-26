"use client";

/** Pool-reported efficiency, uptime and hashprice, plus hashrate history. */

import React, { useState } from "react";
import { Box } from "@mui/material";
import SsidChartOutlinedIcon from "@mui/icons-material/SsidChartOutlined";
import SpeedOutlinedIcon from "@mui/icons-material/SpeedOutlined";
import ScheduleOutlinedIcon from "@mui/icons-material/ScheduleOutlined";
import ShowChartOutlinedIcon from "@mui/icons-material/ShowChartOutlined";
import HashrateHistoryChart from "@/components/HashrateHistoryChart";
import Segmented from "@/components/daylight/Segmented";
import { useDaylight } from "@/lib/daylight";
import { hashrateParts } from "@/lib/portal/format";
import { useMinersSummary } from "@/lib/portal/hooks";
import { Card, DataAsOf, MetricCard, SectionLabel } from "./ui";

type PoolMode = "total" | "luxor" | "braiins";

export default function PoolPerformance({
  subaccounts,
}: {
  subaccounts: string;
}) {
  const { d } = useDaylight();
  const [mode, setMode] = useState<PoolMode>("total");
  const { data, isLoading, isError, dataUpdatedAt } =
    useMinersSummary(subaccounts);

  const names = data?.activePoolNames ?? [];
  const multiple = names.length > 1;
  const poolMode = multiple ? mode : "total";
  const source =
    poolMode === "total"
      ? data && { ...data, hashrate: data.totalHashrate }
      : data?.pools[poolMode];
  // Braiins publishes no efficiency, uptime or hashprice.
  const reported = names.includes("Luxor") && poolMode !== "braiins";
  const rate = hashrateParts(source?.hashrate ?? 0);
  const status = { loading: isLoading, failed: isError };
  const figure = (value: string, unit: string, caption: string) =>
    reported
      ? { value, unit, caption }
      : { value: "Not reported", caption: "Your pool doesn’t share this" };

  return (
    <>
      <Box
        sx={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 2,
          mb: "16px",
        }}
      >
        <DataAsOf at={dataUpdatedAt} />
        {multiple && (
          <Segmented
            value={mode}
            onChange={setMode}
            ariaLabel="Pool"
            options={[
              { id: "total", label: "Total" },
              { id: "luxor", label: "Luxor" },
              { id: "braiins", label: "Braiins" },
            ]}
          />
        )}
      </Box>
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: {
            xs: "repeat(2, minmax(0,1fr))",
            lg: "repeat(4, minmax(0,1fr))",
          },
          gap: { xs: "12px", sm: "18px" },
          mb: { xs: "18px", md: "24px" },
        }}
      >
        <MetricCard
          label="Hashrate"
          {...rate}
          caption="24-hour average"
          icon={<SpeedOutlinedIcon />}
          {...status}
        />
        <MetricCard
          label="Uptime"
          {...figure(
            ((source?.uptime_24h ?? 0) * 100).toFixed(2),
            "%",
            "Last 24 hours",
          )}
          icon={<ScheduleOutlinedIcon />}
          {...status}
        />
        <MetricCard
          label="Share efficiency"
          {...figure(
            ((source?.efficiency_5m ?? 0) * 100).toFixed(2),
            "%",
            "Last 5 minutes",
          )}
          icon={<SsidChartOutlinedIcon />}
          {...status}
        />
        <MetricCard
          label="Hashprice"
          {...figure(
            (source?.hashprice ?? 0).toFixed(5),
            "BTC",
            "Per PH/s per day",
          )}
          icon={<ShowChartOutlinedIcon />}
          {...status}
        />
      </Box>

      <HashrateHistoryChart
        daylight
        poolMode={poolMode}
        subaccountsParam={subaccounts}
      />

      {data && multiple && poolMode === "total" && (
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" },
            gap: { xs: "12px", sm: "18px" },
          }}
        >
          {(["luxor", "braiins"] as const).map((key) => {
            const pool = data.pools[key];
            const r = hashrateParts(pool.hashrate);
            return (
              <Card key={key} sx={{ p: "20px 22px" }}>
                <SectionLabel>{key}</SectionLabel>
                <Box
                  sx={{
                    display: "flex",
                    flexWrap: "wrap",
                    gap: "6px 24px",
                    mt: "12px",
                    fontSize: 14,
                    fontVariantNumeric: "tabular-nums",
                    "& span": { color: d.muted },
                  }}
                >
                  <div>
                    {pool.miners} <span>miners</span>
                  </div>
                  <div>
                    {pool.activeWorkers} <span>active</span>
                  </div>
                  <div>
                    {r.value} <span>{r.unit}</span>
                  </div>
                </Box>
              </Card>
            );
          })}
        </Box>
      )}
    </>
  );
}
