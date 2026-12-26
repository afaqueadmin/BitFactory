"use client";

/** Client Home page. The route stays /dashboard; clients see "Home". */

import React from "react";
import Link from "next/link";
import {
  Box,
  ButtonBase,
  IconButton,
  Skeleton,
  Tooltip,
  Typography,
  useMediaQuery,
  useTheme,
} from "@mui/material";
import MemoryOutlinedIcon from "@mui/icons-material/MemoryOutlined";
import SpeedOutlinedIcon from "@mui/icons-material/SpeedOutlined";
import BoltOutlinedIcon from "@mui/icons-material/BoltOutlined";
import ScheduleOutlinedIcon from "@mui/icons-material/ScheduleOutlined";
import RefreshRoundedIcon from "@mui/icons-material/RefreshRounded";
import ArrowForwardRoundedIcon from "@mui/icons-material/ArrowForwardRounded";
import ReceiptLongOutlinedIcon from "@mui/icons-material/ReceiptLongOutlined";
import AccountBalanceWalletOutlinedIcon from "@mui/icons-material/AccountBalanceWalletOutlined";
import ConfirmationNumberOutlinedIcon from "@mui/icons-material/ConfirmationNumberOutlined";
import SavingsOutlinedIcon from "@mui/icons-material/SavingsOutlined";
import CurrencyBitcoinRoundedIcon from "@mui/icons-material/CurrencyBitcoinRounded";
import ShowChartOutlinedIcon from "@mui/icons-material/ShowChartOutlined";
import BtcPriceLabel from "@/components/BtcPriceLabel";
import MiningEarningsChart from "@/components/MiningEarningsChart";
import PillTab from "@/components/daylight/PillTab";
import Segmented from "@/components/daylight/Segmented";
import SimulationRequestCard from "@/components/daylight/SimulationRequestCard";
import BlockChain from "@/components/portal/BlockChain";
import HeroBalanceCard from "@/components/portal/HeroBalanceCard";
import ScrambleText from "@/components/portal/ScrambleText";
import {
  BigNumber,
  Card,
  DataAsOf,
  EmptyState,
  ErrorState,
  MetricCard,
  PageHeader,
  PrimaryButton,
  QuietButton,
  SectionLabel,
  StatusPill,
} from "@/components/portal/ui";
import { useBitcoinLivePrice } from "@/components/useBitcoinLivePrice";
import { useSubaccountFilter } from "@/lib/contexts/subaccountFilter-context";
import { INVOICE_STATUS_LABELS } from "@/lib/constants/accounting";
import { isReadOnlyRole } from "@/lib/customerRoles";
import { focusRing, useDaylight } from "@/lib/daylight";
import { formatValue } from "@/lib/helpers/formatValue";
import { useUser } from "@/lib/hooks/useUser";
import { formatKw, hashrateParts } from "@/lib/portal/format";
import {
  useBalance,
  useDailyCosts,
  useEarnings,
  useMined30d,
  useMinersSummary,
  useRecentInvoices,
  useWorkersStats,
} from "@/lib/portal/hooks";
import { invoiceTone } from "@/lib/portal/invoiceTone";
import { nameGradient } from "@/lib/portal/theme";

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

export default function HomePage() {
  const { user, loading: userLoading, error: userError } = useUser();
  const { queryParam: subaccounts } = useSubaccountFilter();
  const { d, darkMode } = useDaylight();
  const isMobile = useMediaQuery(useTheme().breakpoints.down("sm"));

  const balance = useBalance();
  const costs = useDailyCosts();
  const workers = useWorkersStats(subaccounts);
  const summary = useMinersSummary(subaccounts);
  const earnings = useEarnings(subaccounts);
  const mined30d = useMined30d();

  const [chartMode, setChartMode] = React.useState<ChartMode>("total");
  const [granularity, setGranularity] = React.useState<Granularity>("daily");

  const { btcLiveData } = useBitcoinLivePrice();
  const btcPrice = btcLiveData?.price ? Number(btcLiveData.price) : null;

  const pools = workers.data?.activePoolNames ?? [];
  const effectiveMode: ChartMode =
    (chartMode === "luxor" && !pools.includes("Luxor")) ||
    (chartMode === "braiins" && !pools.includes("Braiins"))
      ? "total"
      : chartMode;

  if (userError) {
    return (
      <Card>
        <ErrorState message={userError} />
      </Card>
    );
  }

  const firstName = user?.name?.trim().split(/\s+/)[0] || "there";
  const canUseSupport = !isReadOnlyRole(user?.role);
  const online = workers.data?.activeWorkers ?? 0;
  const offline = workers.data?.inactiveWorkers ?? 0;
  const hashrate = hashrateParts(summary.data?.totalHashrate ?? 0);
  const servicePower = (costs.data?.miners ?? [])
    .filter((m) => m.status === "AUTO")
    .reduce((sum, m) => sum + Number(m.powerUsage || 0), 0);
  // Braiins publishes no uptime or hashprice, so only Luxor
  // accounts have these figures.
  const hasLuxor = !!summary.data?.activePoolNames.includes("Luxor");

  const live = [workers, summary, costs, balance, earnings, mined30d];
  const usd = (btc?: number) =>
    btc !== undefined && btcPrice
      ? `≈ ${formatValue(btc * btcPrice, "currency")}`
      : undefined;
  const refreshing = live.some((q) => q.isFetching);
  const stamps = [workers, summary, earnings, mined30d]
    .map((q) => q.dataUpdatedAt)
    .filter(Boolean);
  const moneyStamps = [balance, costs, earnings]
    .map((q) => q.dataUpdatedAt)
    .filter(Boolean);

  return (
    <Box sx={{ maxWidth: 1480, mx: "auto" }}>
      <PageHeader
        compact
        title={
          userLoading ? (
            <Skeleton width={300} />
          ) : (
            <>
              Welcome back,{" "}
              <Box
                component="span"
                sx={{
                  position: "relative",
                  backgroundImage: nameGradient(darkMode),
                  backgroundClip: "text",
                  WebkitBackgroundClip: "text",
                  color: "transparent",
                  overflowWrap: "anywhere",
                }}
              >
                <ScrambleText text={firstName} onceKey="home" />
              </Box>
            </>
          )
        }
        subtitle="Here’s how your mining operation is doing today."
        actions={<BtcPriceLabel daylight />}
      />

      <SimulationRequestCard />

      <HeroBalanceCard
        balance={balance.data}
        dailyCost={costs.data?.totalDailyCost}
        lifetimeBtc={earnings.data?.lifetime}
        btcPrice={btcPrice}
        loading={balance.isLoading || costs.isLoading || earnings.isLoading}
        dataAsOf={moneyStamps.length ? Math.min(...moneyStamps) : undefined}
        action={
          <PrimaryButton href="/invoices" endIcon={<ArrowForwardRoundedIcon />}>
            View invoices
          </PrimaryButton>
        }
      />

      <Box
        sx={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 2,
          mt: { xs: "14px", md: "10px" },
          mb: "6px",
        }}
      >
        <SectionLabel component="h2">Hosting</SectionLabel>
        <Box sx={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <DataAsOf at={stamps.length ? Math.min(...stamps) : undefined} />
          <Tooltip title="Refresh">
            <span>
              <IconButton
                aria-label="Refresh data"
                disabled={refreshing}
                onClick={() => live.forEach((q) => q.refetch())}
                sx={{
                  width: { xs: 40, lg: 32 },
                  height: { xs: 40, lg: 32 },
                  color: d.muted,
                  "&:focus-visible": focusRing(d.action),
                }}
              >
                <RefreshRoundedIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
        </Box>
      </Box>

      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: {
            xs: "repeat(2, minmax(0,1fr))",
            lg: "repeat(4, minmax(0,1fr))",
          },
          gap: { xs: "10px", sm: "14px" },
          mb: { xs: "14px", md: "18px" },
        }}
      >
        <MetricCard
          compact
          label="Miners online"
          value={online}
          unit={`of ${online + offline}`}
          icon={<MemoryOutlinedIcon />}
          loading={workers.isLoading}
          failed={workers.isError}
          caption={
            offline > 0 ? (
              <Box component="span" sx={{ color: d.danger, fontWeight: 600 }}>
                {offline} offline
              </Box>
            ) : online > 0 ? (
              <Box component="span" sx={{ color: d.success, fontWeight: 600 }}>
                All online
              </Box>
            ) : (
              "No miners reporting yet"
            )
          }
        />
        <MetricCard
          compact
          label="Total hashrate"
          value={hashrate.value}
          unit={hashrate.unit}
          caption="24-hour average"
          icon={<SpeedOutlinedIcon />}
          loading={summary.isLoading}
          failed={summary.isError}
        />
        <MetricCard
          compact
          label="Power"
          value={formatKw(servicePower)}
          unit="kW"
          caption="Rated, miners in service"
          icon={<BoltOutlinedIcon />}
          loading={costs.isLoading}
          failed={costs.isError}
        />
        <MetricCard
          compact
          label="Uptime"
          value={
            hasLuxor
              ? ((summary.data?.uptime_24h ?? 0) * 100).toFixed(2)
              : "Not reported"
          }
          unit={hasLuxor ? "%" : undefined}
          caption={hasLuxor ? "Last 24 hours" : "Your pool doesn’t share this"}
          icon={<ScheduleOutlinedIcon />}
          loading={summary.isLoading}
          failed={summary.isError}
        />
        <MetricCard
          compact
          label="Mined in 30 days"
          value={(mined30d.data ?? 0).toFixed(8)}
          unit="BTC"
          caption={
            subaccounts === "all"
              ? (usd(mined30d.data) ?? "Up to yesterday")
              : "All subaccounts"
          }
          icon={<CurrencyBitcoinRoundedIcon />}
          loading={mined30d.isLoading}
          failed={mined30d.isError}
        />
        <MetricCard
          compact
          label="Pending payouts"
          value={(earnings.data?.pending ?? 0).toFixed(8)}
          unit="BTC"
          caption={usd(earnings.data?.pending) ?? "Not paid out yet"}
          icon={<AccountBalanceWalletOutlinedIcon />}
          loading={earnings.isLoading}
          failed={earnings.isError}
        />
        <MetricCard
          compact
          label="Hashprice"
          value={
            hasLuxor
              ? (summary.data?.hashprice ?? 0).toFixed(5)
              : "Not reported"
          }
          unit={hasLuxor ? "BTC" : undefined}
          caption={
            hasLuxor ? "Per PH/s per day" : "Your pool doesn’t share this"
          }
          icon={<ShowChartOutlinedIcon />}
          loading={summary.isLoading}
          failed={summary.isError}
        />
        <MetricCard
          compact
          label="Lifetime BTC mined"
          value={(earnings.data?.lifetime ?? 0).toFixed(8)}
          unit="BTC"
          caption={usd(earnings.data?.lifetime) ?? "Since you joined"}
          icon={<SavingsOutlinedIcon />}
          loading={earnings.isLoading}
          failed={earnings.isError}
        />
      </Box>

      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: {
            xs: "minmax(0,1fr)",
            lg: "minmax(0,1fr) 360px",
          },
          gap: { xs: "18px", md: "24px" },
          alignItems: "start",
        }}
      >
        <Card sx={{ pb: "10px" }}>
          <Box
            sx={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "flex-start",
              flexWrap: "wrap",
              gap: "16px",
              p: { xs: "20px 18px 0", sm: "26px 26px 0" },
            }}
          >
            <Box>
              <SectionLabel component="h2">Lifetime earnings</SectionLabel>
              <Box sx={{ mt: "10px" }}>
                {earnings.isLoading ? (
                  <Skeleton variant="rounded" width={190} height={36} />
                ) : earnings.isError ? (
                  <Typography sx={{ color: d.muted }}>Unavailable</Typography>
                ) : (
                  <BigNumber
                    value={(earnings.data?.lifetime ?? 0).toFixed(8)}
                    unit="BTC"
                    size={{ xs: 28, sm: 34 }}
                  />
                )}
              </Box>
              {earnings.data && btcPrice && (
                <Typography sx={{ mt: "6px", fontSize: 13, color: d.muted }}>
                  {formatValue(earnings.data.lifetime * btcPrice, "currency")}{" "}
                  at the current BTC price
                </Typography>
              )}
            </Box>
            <Segmented
              value={granularity}
              onChange={setGranularity}
              options={GRANULARITY_OPTIONS}
              ariaLabel="Chart granularity"
            />
          </Box>

          {pools.length > 1 && (
            <Box
              role="group"
              aria-label="Pool filter"
              sx={{
                display: "flex",
                flexWrap: "wrap",
                gap: "4px",
                px: { xs: "10px", sm: "18px" },
                pt: "14px",
              }}
            >
              <PillTab
                active={effectiveMode === "total"}
                onClick={() => setChartMode("total")}
              >
                All Pools
              </PillTab>
              {pools.includes("Luxor") && (
                <PillTab
                  active={effectiveMode === "luxor"}
                  onClick={() => setChartMode("luxor")}
                  dot={d.poolLuxor}
                >
                  Luxor
                </PillTab>
              )}
              {pools.includes("Braiins") && (
                <PillTab
                  active={effectiveMode === "braiins"}
                  onClick={() => setChartMode("braiins")}
                  dot={d.poolBraiins}
                >
                  Braiins
                </PillTab>
              )}
              <PillTab
                active={effectiveMode === "sideBySide"}
                onClick={() => setChartMode("sideBySide")}
              >
                Side by Side
              </PillTab>
            </Box>
          )}

          <MiningEarningsChart
            daylight
            height={isMobile ? 300 : 340}
            days={31}
            viewMode={effectiveMode}
            granularity={granularity}
          />
        </Card>

        <Box sx={{ display: "grid", gap: { xs: "18px", md: "24px" } }}>
          <QuickActions canUseSupport={canUseSupport} />
          <RecentInvoices userId={user?.id} />
        </Box>
      </Box>

      <BlockChain />
    </Box>
  );
}

function QuickActions({ canUseSupport }: { canUseSupport: boolean }) {
  const { d } = useDaylight();
  const actions = [
    ...(canUseSupport
      ? [
          {
            href: "/support/new",
            label: "Raise a ticket",
            icon: <ConfirmationNumberOutlinedIcon />,
          },
        ]
      : []),
    { href: "/miners", label: "View miners", icon: <MemoryOutlinedIcon /> },
    {
      href: "/wallet",
      label: "Open wallet",
      icon: <AccountBalanceWalletOutlinedIcon />,
    },
    {
      href: "/payback-analysis",
      label: "Payback",
      icon: <SavingsOutlinedIcon />,
    },
  ];
  return (
    <Card sx={{ p: "22px" }}>
      <SectionLabel component="h2">Quick actions</SectionLabel>
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gap: "10px",
          mt: "14px",
        }}
      >
        {actions.map((a) => (
          <ButtonBase
            key={a.href}
            component={Link}
            href={a.href}
            sx={{
              flexDirection: "column",
              alignItems: "flex-start",
              gap: "12px",
              p: "14px",
              borderRadius: "12px",
              border: `1px solid ${d.border}`,
              fontFamily: "inherit",
              fontSize: 13.5,
              fontWeight: 500,
              color: d.text,
              transition: "background-color .2s, border-color .2s",
              "& svg": { fontSize: 21, color: d.action },
              "&:hover": { bgcolor: d.hover, borderColor: d.borderSky },
              "&:focus-visible": focusRing(d.action),
            }}
          >
            {a.icon}
            {a.label}
          </ButtonBase>
        ))}
      </Box>
    </Card>
  );
}

function RecentInvoices({ userId }: { userId?: string }) {
  const { d } = useDaylight();
  const invoices = useRecentInvoices(userId);
  return (
    <Card>
      <Box sx={{ p: "22px 22px 10px" }}>
        <SectionLabel component="h2">Recent invoices</SectionLabel>
      </Box>
      {invoices.isPending ? (
        <Box sx={{ px: "22px", pb: "18px" }}>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} height={52} />
          ))}
        </Box>
      ) : invoices.isError ? (
        <ErrorState onRetry={() => invoices.refetch()} />
      ) : invoices.data.length === 0 ? (
        <EmptyState icon={<ReceiptLongOutlinedIcon />} title="No invoices yet">
          New invoices will show up here.
        </EmptyState>
      ) : (
        <>
          {invoices.data.map((inv) => (
            <Box
              key={inv.id}
              component={Link}
              href={`/invoices/${inv.id}`}
              sx={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 2,
                px: "22px",
                py: "12px",
                borderTop: `1px solid ${d.border}`,
                color: d.text,
                textDecoration: "none",
                transition: "background-color .2s",
                "&:hover": { bgcolor: d.hover },
                "&:focus-visible": {
                  ...focusRing(d.action),
                  outlineOffset: "-3px",
                },
              }}
            >
              <Box sx={{ minWidth: 0 }}>
                <Box sx={{ fontSize: 13.5, fontWeight: 500 }}>
                  {inv.invoiceNumber}
                </Box>
                <Box sx={{ mt: "2px", fontSize: 12, color: d.muted }}>
                  {new Date(inv.issuedDate ?? inv.createdAt).toLocaleDateString(
                    "en-US",
                    { month: "short", day: "numeric", year: "numeric" },
                  )}
                </Box>
              </Box>
              <Box sx={{ textAlign: "right", flexShrink: 0 }}>
                <Box
                  sx={{
                    mb: "4px",
                    fontSize: 14,
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {formatValue(Number(inv.totalAmount), "currency")}
                </Box>
                <StatusPill tone={invoiceTone(inv.status)}>
                  {INVOICE_STATUS_LABELS[inv.status]}
                </StatusPill>
              </Box>
            </Box>
          ))}
          <Box sx={{ p: "14px 22px 20px", borderTop: `1px solid ${d.border}` }}>
            <QuietButton href="/invoices" fullWidth>
              All invoices
            </QuietButton>
          </Box>
        </>
      )}
    </Card>
  );
}
