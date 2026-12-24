// src/app/(auth)/dashboard/page.tsx
"use client";

/**
 * Dashboard page (authenticated) - BitFactory Daylight theme (v1.3)
 *
 * Composes:
 * - DashboardHeader (Daylight variant)
 * - FleetStatusBanner, then FactoryStatusCard beside QuickActionsCard
 * - Four KPI StatCards (balance, days left, daily + monthly cost, earnings)
 * - Mining Performance chart card (MiningEarningsChart, Daylight variant)
 *
 * Layout (guide §6 / §7):
 * - Max content width 1600px (page padding is set by the (auth) layout)
 * - KPI row: 4 columns, 2 columns below 1200px
 * - Chart full width at the bottom
 */

import React from "react";
import {
  Box,
  Typography,
  CircularProgress,
  Alert,
  useTheme,
  useMediaQuery,
} from "@mui/material";
import AccountBalanceWalletOutlinedIcon from "@mui/icons-material/AccountBalanceWalletOutlined";
import PaidOutlinedIcon from "@mui/icons-material/PaidOutlined";
import HourglassBottomOutlinedIcon from "@mui/icons-material/HourglassBottomOutlined";
import SavingsOutlinedIcon from "@mui/icons-material/SavingsOutlined";
import DashboardHeader from "@/components/DashboardHeader";
import SimulationRequestCard from "@/components/daylight/SimulationRequestCard";
import FactoryStatusCard from "@/components/daylight/FactoryStatusCard";
import StatCard from "@/components/daylight/StatCard";
import Segmented from "@/components/daylight/Segmented";
import PillTab from "@/components/daylight/PillTab";
import MiningEarningsChart from "@/components/MiningEarningsChart";
import FleetStatusBanner from "@/components/daylight/FleetStatusBanner";
import QuickActionsCard from "@/components/daylight/QuickActionsCard";
import { isReadOnlyRole } from "@/lib/customerRoles";
import { useUser } from "@/lib/hooks/useUser";
import { useBitcoinLivePrice } from "@/components/useBitcoinLivePrice";
import { formatValue } from "@/lib/helpers/formatValue";
import { getDaysInCurrentMonth } from "@/lib/helpers/getDaysInCurrentMonth";
import { useQuery } from "@tanstack/react-query";
import { formatHashrate } from "@/lib/workerNormalization";
import { useSubaccountFilter } from "@/lib/contexts/subaccountFilter-context";
import { RADIUS_CARD, useDaylight } from "@/lib/daylight";
import UpdatedAgo from "@/components/daylight/UpdatedAgo";

type ChartMode = "total" | "luxor" | "braiins" | "sideBySide";
type Granularity = "daily" | "monthly";

const GRANULARITY_OPTIONS = [
  { id: "daily" as const, label: "Daily", title: "Show the last 31 days" },
  {
    id: "monthly" as const,
    label: "Monthly",
    title: "Show every fully-closed month",
  },
];

export default function DashboardPage() {
  const { user, loading, error } = useUser();

  // Same query as the sidebar's unpaid badge, so the two always agree.
  const { data: invoicesData } = useQuery<{ invoices: { status: string }[] }>({
    queryKey: ["invoices-unread", user?.id],
    queryFn: async () => {
      if (!user?.id) return { invoices: [] };
      const res = await fetch(
        `/api/accounting/invoices?customerId=${user.id}`,
        { method: "GET", credentials: "include" },
      );
      if (!res.ok) throw new Error("Failed to fetch invoices");
      return res.json();
    },
    enabled: !!user?.id,
    staleTime: 60 * 1000,
  });
  const unpaidInvoices =
    invoicesData?.invoices?.filter((inv) => inv.status !== "PAID").length || 0;
  const { queryParam: subaccountsParam } = useSubaccountFilter();
  const theme = useTheme();
  const { d, fonts } = useDaylight();
  const isMobile = useMediaQuery(theme.breakpoints.down("sm"));
  const [balance, setBalance] = React.useState<number>(0);
  const [balanceLoading, setBalanceLoading] = React.useState(true);
  const [dailyCost, setDailyCost] = React.useState<number>(0);
  const [dailyCostLoading, setDailyCostLoading] = React.useState(true);
  const [totalEarningsBtc, setTotalEarningsBtc] = React.useState<number>(0);
  const [totalEarningsLoading, setTotalEarningsLoading] = React.useState(true);
  const [minersSummary, setMinersSummary] = React.useState<{
    activePoolNames: string[];
    totalHashrate?: number;
    uptime_24h?: number;
    failed?: boolean;
    pools: {
      luxor: { miners: number };
      braiins: { miners: number };
    };
  }>({
    activePoolNames: [],
    pools: {
      luxor: { miners: 0 },
      braiins: { miners: 0 },
    },
  });
  const [minersSummaryLoading, setMinersSummaryLoading] = React.useState(true);

  // Workers stats state
  const [workersStats, setWorkersStats] = React.useState<{
    activeWorkers: number;
    inactiveWorkers: number;
    activePoolNames: string[];
    poolBreakdown?: {
      luxor: { activeWorkers: number; inactiveWorkers: number };
      braiins: { activeWorkers: number; inactiveWorkers: number };
    };
  }>({
    activeWorkers: 0,
    inactiveWorkers: 0,
    activePoolNames: [],
  });
  const [workersLoading, setWorkersLoading] = React.useState(true);
  const [workersError, setWorkersError] = React.useState<string | null>(null);

  const [workersAt, setWorkersAt] = React.useState<number | null>(null);

  // Chart view mode state
  const [chartMode, setChartMode] = React.useState<ChartMode>("total");

  // Mining Performance chart granularity: daily (last 31 days) or monthly
  // (every fully-closed calendar month since data began).
  const [granularity, setGranularity] = React.useState<Granularity>("daily");

  const { btcLiveData } = useBitcoinLivePrice();
  const btcPriceUsd = btcLiveData?.price
    ? typeof btcLiveData.price === "string"
      ? parseFloat(btcLiveData.price)
      : btcLiveData.price
    : null;

  const totalEarningsUsd = React.useMemo(() => {
    if (totalEarningsLoading || !btcPriceUsd) return 0;
    return totalEarningsBtc * btcPriceUsd;
  }, [totalEarningsBtc, totalEarningsLoading, btcPriceUsd]);

  const estimatedMonthlyCost = React.useMemo(() => {
    if (dailyCostLoading) return 0;
    return dailyCost * getDaysInCurrentMonth();
  }, [dailyCost, dailyCostLoading]);

  const daysLeft = React.useMemo(() => {
    if (balanceLoading || dailyCostLoading) return 0;
    if (dailyCost === 0) return "∞";
    return Number(
      formatValue(balance / dailyCost, "number", { maximumFractionDigits: 0 }),
    );
  }, [balance, balanceLoading, dailyCost, dailyCostLoading]);

  // Fetch balance on component mount
  React.useEffect(() => {
    const fetchBalance = async () => {
      try {
        setBalanceLoading(true);
        const response = await fetch("/api/user/balance", {
          method: "GET",
          headers: {
            "Content-Type": "application/json",
          },
        });

        if (!response.ok) {
          console.error("Failed to fetch balance");
          setBalance(0);
          return;
        }

        const data = await response.json();
        setBalance(data.balance || 0);
      } catch (err) {
        console.error("Error fetching balance:", err);
        setBalance(0);
      } finally {
        setBalanceLoading(false);
      }
    };

    fetchBalance();
  }, []);

  // Fetch daily costs on component mount
  React.useEffect(() => {
    const fetchDailyCosts = async () => {
      try {
        setDailyCostLoading(true);
        const response = await fetch("/api/miners/daily-costs", {
          method: "GET",
          headers: {
            "Content-Type": "application/json",
          },
        });

        if (!response.ok) {
          console.error("Failed to fetch daily costs");
          setDailyCost(0);
          return;
        }

        const data = await response.json();
        setDailyCost(data.totalDailyCost || 0);
      } catch (err) {
        console.error("Error fetching daily costs:", err);
        setDailyCost(0);
      } finally {
        setDailyCostLoading(false);
      }
    };

    fetchDailyCosts();
  }, []);

  // Fetch total (lifetime) earnings on component mount / subaccount change
  React.useEffect(() => {
    const fetchTotalEarnings = async () => {
      try {
        setTotalEarningsLoading(true);
        const response = await fetch(
          `/api/wallet/earnings-summary?subaccounts=${subaccountsParam}`,
        );

        if (!response.ok) {
          console.error("Failed to fetch earnings summary");
          setTotalEarningsBtc(0);
          return;
        }

        const data = await response.json();
        setTotalEarningsBtc(data.totalEarnings?.btc || 0);
      } catch (err) {
        console.error("Error fetching earnings summary:", err);
        setTotalEarningsBtc(0);
      } finally {
        setTotalEarningsLoading(false);
      }
    };

    fetchTotalEarnings();
  }, [subaccountsParam]);

  // Fetch workers stats on component mount
  React.useEffect(() => {
    const fetchWorkersStats = async () => {
      try {
        setWorkersLoading(true);
        setWorkersError(null);

        const response = await fetch(
          `/api/workers/stats?subaccounts=${subaccountsParam}`,
          {
            method: "GET",
            headers: {
              "Content-Type": "application/json",
            },
          },
        );

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error || "Failed to fetch workers stats");
        }

        if (data.success) {
          setWorkersAt(Date.now());
          setWorkersStats({
            activeWorkers: data.data.activeWorkers || 0,
            inactiveWorkers: data.data.inactiveWorkers || 0,
            activePoolNames: data.data.activePoolNames || [],
            poolBreakdown: data.data.poolBreakdown,
          });
          // Reset chart mode if not applicable
          if (
            data.data.activePoolNames &&
            !data.data.activePoolNames.includes("Luxor") &&
            chartMode === "luxor"
          ) {
            setChartMode("total");
          }
          if (
            data.data.activePoolNames &&
            !data.data.activePoolNames.includes("Braiins") &&
            chartMode === "braiins"
          ) {
            setChartMode("total");
          }
        } else {
          throw new Error(data.error || "Failed to fetch workers");
        }
      } catch (err) {
        console.error("Error fetching workers stats:", err);
        setWorkersError(
          err instanceof Error ? err.message : "Failed to fetch workers",
        );
        setWorkersStats({
          activeWorkers: 0,
          inactiveWorkers: 0,
          activePoolNames: [],
        });
      } finally {
        setWorkersLoading(false);
      }
    };

    fetchWorkersStats();
  }, [subaccountsParam]);

  // Fetch miner summary counts on component mount
  React.useEffect(() => {
    const fetchMinersSummary = async () => {
      try {
        setMinersSummaryLoading(true);

        const response = await fetch(
          `/api/miners/summary?subaccounts=${subaccountsParam}`,
          {
            method: "GET",
            headers: {
              "Content-Type": "application/json",
            },
          },
        );

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error || "Failed to fetch miners summary");
        }

        if (data.success) {
          setMinersSummary({
            activePoolNames: data.data.activePoolNames || [],
            totalHashrate: data.data.totalHashrate,
            uptime_24h: data.data.uptime_24h,
            pools: {
              luxor: { miners: data.data.pools?.luxor?.miners || 0 },
              braiins: { miners: data.data.pools?.braiins?.miners || 0 },
            },
          });
        }
      } catch (err) {
        console.error("Error fetching miners summary:", err);
        setMinersSummary({
          failed: true,
          activePoolNames: [],
          pools: {
            luxor: { miners: 0 },
            braiins: { miners: 0 },
          },
        });
      } finally {
        setMinersSummaryLoading(false);
      }
    };

    fetchMinersSummary();
  }, [subaccountsParam]);

  const hosted = {
    runningCount: workersStats.activeWorkers,
    errorCount: workersStats.inactiveWorkers,
  };

  const showTotalMinersHeading =
    minersSummary.activePoolNames.includes("Luxor") &&
    minersSummary.activePoolNames.includes("Braiins");

  const combinedMinerCount =
    minersSummary.pools.luxor.miners + minersSummary.pools.braiins.miners;

  const marketplace = {
    runningCount: 0,
    comingSoon: true,
  };

  const handleRefreshWorkers = async () => {
    try {
      setWorkersLoading(true);
      setWorkersError(null);

      const response = await fetch(
        `/api/workers/stats?subaccounts=${subaccountsParam}`,
        {
          method: "GET",
          headers: {
            "Content-Type": "application/json",
          },
        },
      );

      if (!response.ok) {
        throw new Error("Failed to fetch workers stats");
      }

      const data = await response.json();

      if (data.success) {
        setWorkersAt(Date.now());
        setWorkersStats({
          activeWorkers: data.data.activeWorkers || 0,
          inactiveWorkers: data.data.inactiveWorkers || 0,
          activePoolNames: data.data.activePoolNames || [],
          poolBreakdown: data.data.poolBreakdown,
        });
        // Reset chart mode if not applicable
        if (
          data.data.activePoolNames &&
          !data.data.activePoolNames.includes("Luxor") &&
          chartMode === "luxor"
        ) {
          setChartMode("total");
        }
        if (
          data.data.activePoolNames &&
          !data.data.activePoolNames.includes("Braiins") &&
          chartMode === "braiins"
        ) {
          setChartMode("total");
        }
      } else {
        throw new Error(data.error || "Failed to fetch workers");
      }
    } catch (err) {
      console.error("Error refreshing workers stats:", err);
      setWorkersError(
        err instanceof Error ? err.message : "Failed to refresh workers",
      );
    } finally {
      setWorkersLoading(false);
    }
  };

  if (loading) {
    return (
      <Box
        sx={{
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
          height: "100vh",
        }}
      >
        <CircularProgress />
      </Box>
    );
  }

  if (error) {
    return (
      <Box sx={{ p: 2 }}>
        <Alert severity="error">{error}</Alert>
      </Box>
    );
  }

  const statsLoading = balanceLoading || dailyCostLoading;

  // Display only: how urgently the top cards should draw the eye.
  const daysTone =
    typeof daysLeft !== "number" || daysLeft > 14
      ? "mint"
      : daysLeft > 7
        ? "amber"
        : "danger";
  const canUseSupport = !isReadOnlyRole(user?.role);
  const summaryKnown =
    !minersSummary.failed && minersSummary.totalHashrate !== undefined;
  // Braiins publishes no uptime, so a Braiins-only fleet has none to show.
  const uptimeReported =
    summaryKnown && minersSummary.activePoolNames.includes("Luxor");

  return (
    <Box
      sx={{
        maxWidth: 1600,
        mx: "auto",
        fontFamily: fonts.body,
        color: d.text,
      }}
    >
      {/* Fleet status, only once the worker counts are really known */}
      {!workersLoading && !workersError && (
        <FleetStatusBanner
          running={workersStats.activeWorkers}
          inactive={workersStats.inactiveWorkers}
          canUseSupport={canUseSupport}
        />
      )}

      {/* Page heading */}
      <p className="bf-eyebrow">Home</p>
      <DashboardHeader daylight />
      <Box sx={{ mt: { xs: "-14px", md: "-20px" }, mb: "14px" }}>
        <UpdatedAgo at={workersAt} />
      </Box>

      {/* Factory Status + Quick actions */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: {
            xs: "minmax(0, 1fr)",
            md: "minmax(0, 1fr) 300px",
          },
          gap: { xs: "14px", md: "20px" },
          mb: { xs: "14px", sm: "18px" },
        }}
      >
        <FactoryStatusCard
          hashrate={
            summaryKnown
              ? formatHashrate(minersSummary.totalHashrate || 0)
              : "—"
          }
          uptime={uptimeReported ? (minersSummary.uptime_24h ?? 0) : null}
          summaryLoading={minersSummaryLoading}
          unpaidInvoices={unpaidInvoices}
          runningCount={hosted.runningCount}
          errorCount={hosted.errorCount}
          activePoolNames={workersStats.activePoolNames}
          poolBreakdown={workersStats.poolBreakdown}
          totalMinerCount={
            showTotalMinersHeading ? combinedMinerCount : undefined
          }
          loading={workersLoading}
          error={workersError}
          onRefresh={handleRefreshWorkers}
        />
        <QuickActionsCard canUseSupport={canUseSupport} />
      </Box>

      {/* Potential Customers only: request a simulated account. */}
      <SimulationRequestCard />

      {/* Key figures: four in a row on desktop, 2 by 2 below. */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: {
            xs: "repeat(2, minmax(0, 1fr))",
            lg: "repeat(4, minmax(0, 1fr))",
          },
          gap: { xs: "10px", sm: "16px" },
          mb: { xs: "18px", sm: "22px" },
        }}
      >
        <StatCard
          href="/wallet"
          title="Balance"
          value={formatValue(balance, "currency")}
          caption="Available balance"
          tone="sky"
          icon={<AccountBalanceWalletOutlinedIcon />}
          isLoading={balanceLoading}
        />
        <StatCard
          href="/wallet"
          title="Estimated mining days left"
          value={daysLeft}
          unit={daysLeft === 1 ? "day" : "days"}
          caption={
            daysTone === "danger"
              ? "Low balance. Please top up soon"
              : daysTone === "amber"
                ? "Balance is getting low"
                : "At your current daily cost"
          }
          tone={statsLoading ? "mint" : daysTone}
          valueColor={
            daysTone === "danger"
              ? d.danger
              : daysTone === "amber"
                ? d.warning
                : undefined
          }
          icon={<HourglassBottomOutlinedIcon />}
          isLoading={statsLoading}
        />
        <StatCard
          href="/invoices"
          title="Daily cost"
          value={formatValue(dailyCost, "currency")}
          caption="Charged per day"
          tone="amber"
          icon={<PaidOutlinedIcon />}
          isLoading={dailyCostLoading}
          footer={
            <>
              Estimated monthly cost{" "}
              <Box component="b" sx={{ color: d.text }}>
                {formatValue(estimatedMonthlyCost, "currency")}
              </Box>
              <br />
              Based on {getDaysInCurrentMonth()} days this month
            </>
          }
        />
        <StatCard
          href="/transaction"
          title="Total Earning"
          value={formatValue(totalEarningsUsd, "currency")}
          caption={`${formatValue(totalEarningsBtc, "BTC")} · Lifetime mining revenue`}
          tone="mint"
          icon={<SavingsOutlinedIcon />}
          isLoading={totalEarningsLoading || !btcPriceUsd}
        />
      </Box>

      {/* Mining Performance, full width */}
      <Box
        component="section"
        aria-labelledby="mining-performance-title"
        className="bf-card"
        sx={{
          minWidth: 0,
          bgcolor: d.surface,
          border: `1px solid ${d.border}`,
          borderRadius: RADIUS_CARD,
          boxShadow: d.shadow,
          pb: { xs: "6px", sm: "10px" },
        }}
      >
        <Box
          sx={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            flexWrap: "wrap",
            gap: "12px",
            p: { xs: "19px 18px 0", sm: "23px 24px 0" },
          }}
        >
          <Box>
            <Typography
              id="mining-performance-title"
              component="h2"
              sx={{
                fontFamily: fonts.heading,
                fontWeight: 750,
                fontSize: { xs: 16, sm: 18 },
                letterSpacing: "-.035em",
                color: d.text,
              }}
            >
              Mining Performance
            </Typography>
            <Typography
              sx={{
                fontSize: { xs: 10, sm: 11 },
                color: d.muted,
                mt: "4px",
              }}
            >
              Revenue in BTC
            </Typography>
          </Box>

          <Segmented
            value={granularity}
            onChange={setGranularity}
            options={GRANULARITY_OPTIONS}
            ariaLabel="Chart granularity"
          />
        </Box>

        {/* Pool selector - only when the customer has more than one pool */}
        {workersStats.activePoolNames.length > 1 && (
          <Box
            role="group"
            aria-label="Pool filter"
            sx={{
              display: "flex",
              flexWrap: "wrap",
              gap: "4px",
              px: { xs: "12px", sm: "18px" },
              pt: "14px",
            }}
          >
            <PillTab
              active={chartMode === "total"}
              onClick={() => setChartMode("total")}
              title="Show total earnings from all pools"
            >
              All Pools
            </PillTab>

            {workersStats.activePoolNames.includes("Luxor") && (
              <PillTab
                active={chartMode === "luxor"}
                onClick={() => setChartMode("luxor")}
                title="Show Luxor pool earnings only"
                dot={d.poolLuxor}
              >
                Luxor
              </PillTab>
            )}

            {workersStats.activePoolNames.includes("Braiins") && (
              <PillTab
                active={chartMode === "braiins"}
                onClick={() => setChartMode("braiins")}
                title="Show Braiins pool earnings only"
                dot={d.poolBraiins}
              >
                Braiins
              </PillTab>
            )}

            <PillTab
              active={chartMode === "sideBySide"}
              onClick={() => setChartMode("sideBySide")}
              title="Show side-by-side comparison of both pools"
            >
              Side by Side
            </PillTab>
          </Box>
        )}

        <MiningEarningsChart
          daylight
          height={isMobile ? 300 : 340}
          days={31}
          viewMode={chartMode}
          granularity={granularity}
        />
      </Box>
    </Box>
  );
}
