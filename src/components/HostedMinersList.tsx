"use client";

import React, { useState } from "react";
import {
  Box,
  Typography,
  Button,
  Chip,
  Accordion,
  AccordionSummary,
  AccordionDetails,
  useTheme,
  alpha,
  CircularProgress,
} from "@mui/material";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import WaterDropOutlinedIcon from "@mui/icons-material/WaterDropOutlined";
import { useQuery } from "@tanstack/react-query";
import {
  normalizeLuxorWorker,
  formatHashrate,
} from "@/lib/workerNormalization";
import RepairNotesModal from "./admin/RepairNotesModal";
import MinerPoolHistoryModal from "./admin/MinerPoolHistoryModal";
import HashrateHistoryChart from "./HashrateHistoryChart";
import RequestFirmwareChangeModal from "./miners/RequestFirmwareChangeModal";
import { useFirmwareChangeRequests } from "@/lib/hooks/useFirmwareChangeRequests";
import { dedupeWorkers } from "@/lib/luxorWorkerDedupe";
import FanRotor from "@/components/premium/FanRotor";
import { RADIUS_CARD, useDaylight } from "@/lib/daylight";
import {
  formatWarrantyDate,
  getWarrantyStatus,
  WARRANTY_STATUS_LABEL,
} from "@/lib/minerWarranty";

// Types
interface Hardware {
  id: string;
  model: string;
  powerUsage: number;
  quantity: number;
  hashRate: number | string;
}

interface MinerData {
  id: string;
  name: string;
  model: string;
  workerName: string;
  location: string;
  connectedPool: string;
  status:
    | "Active"
    | "Inactive"
    | "Deployment in Progress"
    | "Under Maintenance"
    | "AUTO"
    | "DEPLOYMENT_IN_PROGRESS"
    | "UNDER_MAINTENANCE";
  hashRate: string;
  firmware: string;
  serialNumber?: string;
  macAddress?: string;
  warrantyExpiresAt?: string | null;
  hardware?: Hardware;
}

// Filter values
const FILTER_VALUES = [
  "ALL MINERS",
  "ACTIVE",
  "INACTIVE",
  "DEPLOYMENT IN PROGRESS",
  "UNDER MAINTENANCE",
] as const;
// Filter type
export type FilterType = (typeof FILTER_VALUES)[number];

interface HostedMinersListProps {
  customerId?: string;
  poolFilter?: "all" | "luxor" | "braiins";
  repairButtonLabel?: string;
  /**
   * Comma-separated Luxor subaccounts to scope worker status to, or "all".
   * On the CLIENT's own /miners page it's resolved server-side against the
   * caller's own subaccounts. In the admin view (customerId set) the admin
   * has no subaccounts of their own, so it must be the customer's explicit
   * names - it's sent as subaccount_names, and an empty value skips the
   * Luxor lookup rather than falling back to every worker on the site.
   */
  subaccountsParam?: string;
  /** Daylight styling: white cards, soft-tone status pills, Inter/Manrope
   * fonts. Doesn't touch data-fetching or the repair/pool-history modals. */
  daylight?: boolean;
}

export default function HostedMinersList({
  customerId,
  poolFilter = "all",
  repairButtonLabel = "🛠️ Previous Repair Notes",
  subaccountsParam = "all",
  daylight = false,
}: HostedMinersListProps) {
  const theme = useTheme();
  const { d, fonts, arctic } = useDaylight();
  // Pool history is an admin-only view; this component is also rendered on
  // the client's own /miners page without a customerId, so gate on that.
  const isAdminView = !!customerId;
  const [activeFilter, setActiveFilter] = useState<FilterType>("ALL MINERS");
  const [repairNotesOpen, setRepairNotesOpen] = useState(false);
  const [poolHistoryOpen, setPoolHistoryOpen] = useState(false);
  const [selectedMinerId, setSelectedMinerId] = useState<string | null>(null);
  const [selectedMinerName, setSelectedMinerName] = useState("");
  // Which accordions are open, so the per-miner hashrate chart only fetches
  // for a miner actually expanded on screen — not all of them at once.
  const [expandedMinerIds, setExpandedMinerIds] = useState<Set<string>>(
    new Set(),
  );
  const toggleExpanded = (minerId: string, isExpanded: boolean) => {
    setExpandedMinerIds((prev) => {
      const next = new Set(prev);
      if (isExpanded) next.add(minerId);
      else next.delete(minerId);
      return next;
    });
  };

  const handleOpenNotes = (id: string, name: string) => {
    setSelectedMinerId(id);
    setSelectedMinerName(name);
    setRepairNotesOpen(true);
  };

  // Firmware change requests are client-only - the admin customer view
  // doesn't fetch them or show the request button.
  const [firmwareChangeMiner, setFirmwareChangeMiner] =
    useState<MinerData | null>(null);
  const { requests: firmwareChangeRequests } = useFirmwareChangeRequests(
    undefined,
    { enabled: !isAdminView },
  );
  // A miner's open (PENDING/CONFIRMED) request - at most one per miner.
  const activeFirmwareChangeFor = (minerId: string) =>
    firmwareChangeRequests.find(
      (req) =>
        req.minerId === minerId &&
        (req.status === "PENDING" || req.status === "CONFIRMED"),
    );
  // Same eligibility the API enforces: live Luxor miners only.
  const canRequestFirmwareChange = (miner: MinerData) =>
    !isAdminView &&
    miner.connectedPool === "Luxor" &&
    (miner.status === "Active" || miner.status === "Inactive");

  const handleOpenPoolHistory = (id: string, name: string) => {
    setSelectedMinerId(id);
    setSelectedMinerName(name);
    setPoolHistoryOpen(true);
  };

  // TanStack Query hook to fetch and transform miners
  const { data: miners = [], isLoading: loading } = useQuery({
    queryKey: ["miners", customerId, subaccountsParam],
    queryFn: async () => {
      try {
        // Step 1: Fetch miners from database with pool and space relations
        const minerUrl = customerId
          ? `/api/miners/user?customerId=${customerId}`
          : "/api/miners/user";

        const minerResponse = await fetch(minerUrl, {
          method: "GET",
          headers: {
            "Content-Type": "application/json",
          },
        });

        if (!minerResponse.ok) {
          console.error("Failed to fetch miners from API");
          return [];
        }

        const minerData = await minerResponse.json();

        if (
          !minerData.miners ||
          !Array.isArray(minerData.miners) ||
          minerData.miners.length === 0
        ) {
          return [];
        }

        console.log(
          "[HostedMinersList] Raw API Response - First miner details:",
          minerData.miners[0]
            ? {
                id: minerData.miners[0].id,
                name: minerData.miners[0].name,
                serialNumber: minerData.miners[0].serialNumber,
                macAddress: minerData.miners[0].macAddress,
                status: minerData.miners[0].status,
                pool: minerData.miners[0].pool,
              }
            : "No miners",
        );

        console.log("[HostedMinersList] Fetched miners from DB:", {
          count: minerData.miners.length,
          poolNames: minerData.miners.map(
            (m: { pool?: { name?: string } }) => m.pool?.name || "no-pool",
          ),
          minerDetails: minerData.miners.map(
            (m: {
              name: string;
              poolId?: string;
              pool?: { name?: string };
              serialNumber?: string;
              macAddress?: string;
            }) => ({
              name: m.name,
              poolId: m.poolId,
              poolName: m.pool?.name,
              hasPool: !!m.pool,
              serialNumber: m.serialNumber,
              macAddress: m.macAddress,
            }),
          ),
        });

        // Step 2: Fetch worker status from Luxor API
        const luxorWorkers: Map<
          string,
          { status: string; hashrate: number; firmware: string }
        > = new Map();
        try {
          const skipLuxor =
            isAdminView && (!subaccountsParam || subaccountsParam === "all");
          const luxorUrl = isAdminView
            ? `/api/luxor?endpoint=workers&currency=BTC&page_size=1000&subaccount_names=${encodeURIComponent(subaccountsParam)}`
            : `/api/luxor?endpoint=workers&currency=BTC&page_size=1000&subaccounts=${subaccountsParam}`;

          const luxorResponse = skipLuxor
            ? null
            : await fetch(luxorUrl, {
                method: "GET",
                headers: {
                  "Content-Type": "application/json",
                },
              });

          if (!luxorResponse) {
            console.log(
              "[HostedMinersList] Customer has no Luxor subaccounts in view - skipping Luxor worker lookup",
            );
          } else if (luxorResponse.ok) {
            const luxorData = await luxorResponse.json();
            console.log(
              "[HostedMinersList] Luxor raw API response:",
              luxorData,
            );
            console.log("[HostedMinersList] Luxor data structure:", {
              has_data: !!luxorData.data,
              has_workers: !!luxorData.data?.workers,
              is_workers_array: Array.isArray(luxorData.data?.workers),
              workers_length: luxorData.data?.workers?.length,
              data_keys: Object.keys(luxorData.data || {}),
            });
            // Build a map of worker names to their status from Luxor
            if (
              luxorData.success &&
              luxorData.data?.workers &&
              Array.isArray(luxorData.data.workers)
            ) {
              // A moved miner is also listed under its old subaccount (as
              // INACTIVE) - keep one entry per name, preferring ACTIVE, rather
              // than whichever Luxor happened to return last. Keyed by the exact
              // name, since that's how miners are looked up below.
              dedupeWorkers(
                luxorData.data.workers as Array<{
                  name: string;
                  status: string;
                  hashrate: number;
                  firmware: string;
                  last_share_time?: string;
                }>,
                (w) => w.name,
              ).forEach(
                (worker: {
                  name: string;
                  status: string;
                  hashrate: number;
                  firmware: string;
                }) => {
                  // Normalize Luxor worker data to standard format
                  const normalized = normalizeLuxorWorker(worker);
                  luxorWorkers.set(normalized.name, normalized);
                  console.log(
                    `[HostedMinersList] Luxor worker normalized: ${normalized.name} → status=${normalized.status}, hashrate=${normalized.hashrate}`,
                  );
                },
              );
              console.log(
                "[HostedMinersList] Luxor workers loaded:",
                luxorWorkers.size,
                "Entries:",
                Array.from(luxorWorkers.entries()).map(([name, data]) => ({
                  name,
                  status: data.status,
                  hashrate: data.hashrate,
                })),
              );
            } else {
              console.warn(
                "[HostedMinersList] Luxor API response does not have expected structure",
                {
                  success: luxorData.success,
                  has_data: !!luxorData.data,
                  has_workers: !!luxorData.data?.workers,
                  is_array: Array.isArray(luxorData.data?.workers),
                },
              );
            }
          } else {
            console.warn("Failed to fetch worker status from Luxor API");
          }
        } catch (luxorErr) {
          console.warn("Error fetching Luxor workers:", luxorErr);
        }

        // Step 3: Fetch worker status from Braiins API
        const braiinsWorkers: Map<
          string,
          { status: string; hashrate: number; firmware: string }
        > = new Map();
        try {
          const braiinsUrl = "/api/braiins?endpoint=workers";

          const braiinsResponse = await fetch(braiinsUrl, {
            method: "GET",
            headers: {
              "Content-Type": "application/json",
            },
          });

          if (braiinsResponse.ok) {
            const braiinsData = await braiinsResponse.json();
            console.log(
              "[HostedMinersList] Braiins raw API response:",
              braiinsData,
            );
            // Build a map of worker names to their status from Braiins
            if (
              braiinsData.success &&
              braiinsData.data?.workers &&
              Array.isArray(braiinsData.data.workers)
            ) {
              // For Braiins, multiple workers can belong to one miner
              // Aggregate workers by minerName to get miner-level status
              const workersByMiner: Record<
                string,
                Array<{
                  name: string;
                  state: "ok" | "dis" | "low" | "off";
                  hash_rate_5m: number;
                  hash_rate_60m: number;
                  hash_rate_24h: number;
                  minerName?: string;
                }>
              > = {};

              // Group workers by minerName
              braiinsData.data.workers.forEach(
                (worker: {
                  name: string;
                  state: "ok" | "dis" | "low" | "off";
                  hash_rate_5m: number;
                  hash_rate_60m: number;
                  hash_rate_24h: number;
                  minerName?: string;
                }) => {
                  const minerName = worker.minerName || "unknown";
                  if (!workersByMiner[minerName]) {
                    workersByMiner[minerName] = [];
                  }
                  workersByMiner[minerName].push(worker);
                },
              );

              console.log(
                "[HostedMinersList] Braiins workers grouped by miner:",
                Object.entries(workersByMiner).map(([minerName, workers]) => ({
                  minerName,
                  workerCount: workers.length,
                  states: workers.map((w) => w.state),
                })),
              );

              // For each miner, aggregate worker data
              Object.entries(workersByMiner).forEach(([minerName, workers]) => {
                // Use best status: if any worker is "ok", miner is ACTIVE, otherwise INACTIVE
                const hasOkWorker = workers.some((w) => w.state === "ok");
                const status = hasOkWorker ? "ACTIVE" : "INACTIVE";

                // Aggregate hashrate: sum of all workers
                // IMPORTANT: Braiins workers return hash_rate_5m in Gh/s, convert to H/s
                const totalHashrate = workers.reduce(
                  (sum, w) => sum + (w.hash_rate_5m || 0) * 1000000000, // Gh/s * 10^9 = H/s
                  0,
                );

                braiinsWorkers.set(minerName, {
                  status,
                  hashrate: totalHashrate,
                  firmware: "N/A",
                });

                console.log(
                  `[HostedMinersList] Braiins miner aggregated: ${minerName} → status=${status}, totalHashrate=${totalHashrate} H/s`,
                );
              });

              console.log(
                "[HostedMinersList] Braiins miners processed:",
                braiinsWorkers.size,
                "Entries:",
                Array.from(braiinsWorkers.entries()).map(
                  ([minerName, data]) => ({
                    minerName,
                    status: data.status,
                    hashrate: data.hashrate,
                  }),
                ),
              );
            }
          } else {
            console.warn("Failed to fetch worker status from Braiins API");
          }
        } catch (braiinsErr) {
          console.warn("Error fetching Braiins workers:", braiinsErr);
        }

        // Step 4: Transform and merge data
        const transformedMiners: MinerData[] = minerData.miners.map(
          (miner: {
            id: string;
            name: string;
            model?: string;
            status: string;
            serialNumber?: string | null;
            macAddress?: string | null;
            warrantyExpiresAt?: string | null;
            hashRate?: number;
            hardware?: { model: string; hashRate: number | string };
            space?: { location: string; name: string };
            pool?: { name: string };
          }) => {
            // Determine which API pool this miner belongs to
            const poolName = miner.pool?.name || "Unknown";
            const isBraiins = poolName === "Braiins";

            // Select appropriate worker map based on pool
            const workerMap = isBraiins ? braiinsWorkers : luxorWorkers;
            const workerData = workerMap.get(miner.name);

            // Log for debugging
            console.log(`[HostedMinersList] Processing miner: ${miner.name}`, {
              poolName,
              isBraiins,
              workerFound: !!workerData,
              workerStatus: workerData?.status,
              workerHashrate: workerData?.hashrate,
              serialNumber: miner.serialNumber,
              macAddress: miner.macAddress,
            });

            // Check if miner is in deployment
            if (miner.status === "DEPLOYMENT_IN_PROGRESS") {
              console.log(
                `[HostedMinersList] Miner ${miner.name} is in deployment`,
              );
              return {
                id: miner.id,
                model: miner.hardware?.model || miner.model || "Unknown",
                workerName: miner.name,
                location: miner.space?.location || "Unknown",
                connectedPool: poolName, // Use pool.name instead of space.name
                status: "Deployment in Progress",
                hashRate: formatHashrate(0), // 0 H/s formatted
                firmware: "N/A",
                serialNumber: miner.serialNumber || "—",
                macAddress: miner.macAddress || "—",
                warrantyExpiresAt: miner.warrantyExpiresAt ?? null,
              };
            }

            if (miner.status === "UNDER_MAINTENANCE") {
              return {
                id: miner.id,
                model: miner.hardware?.model || miner.model || "Unknown",
                workerName: miner.name,
                location: miner.space?.location || "Unknown",
                connectedPool: poolName,
                status: "Under Maintenance",
                hashRate: formatHashrate(0),
                firmware: "N/A",
                serialNumber: miner.serialNumber || "—",
                macAddress: miner.macAddress || "—",
                warrantyExpiresAt: miner.warrantyExpiresAt ?? null,
              };
            }

            // Use API data if available, otherwise fallback to database
            const apiStatus = workerData?.status;
            const apiHashrate = workerData?.hashrate || 0;
            const apiFirmware = workerData?.firmware || "N/A";

            console.log(`[HostedMinersList] Final miner data: ${miner.name}`, {
              poolName,
              isBraiins,
              workerFound: !!workerData,
              apiStatus,
              apiHashrate,
              apiFirmware,
              formattedHashrate: formatHashrate(apiHashrate),
            });

            return {
              id: miner.id,
              model: miner.hardware?.model || miner.model || "Unknown",
              workerName: miner.name,
              location: miner.space?.location || "Unknown",
              connectedPool: poolName, // Use pool.name instead of space.name
              // Priority: API status > fallback to Inactive
              status:
                apiStatus === "ACTIVE"
                  ? "Active"
                  : apiStatus === "INACTIVE"
                    ? "Inactive"
                    : "Inactive",
              // Use normalized hashrate (in H/s) for display with proper unit conversion
              hashRate: formatHashrate(apiHashrate),
              firmware: apiFirmware,
              serialNumber: miner.serialNumber || "—",
              macAddress: miner.macAddress || "—",
              warrantyExpiresAt: miner.warrantyExpiresAt ?? null,
            };
          },
        );

        console.log("[HostedMinersList] Transformed miners:", {
          total: transformedMiners.length,
          luxor: transformedMiners.filter((m) => m.connectedPool === "Luxor")
            .length,
          braiins: transformedMiners.filter(
            (m) => m.connectedPool === "Braiins",
          ).length,
          poolBreakdown: transformedMiners.map((m) => ({
            name: m.workerName,
            connectedPool: m.connectedPool,
            status: m.status,
            hashRate: m.hashRate,
            serialNumber: m.serialNumber,
            macAddress: m.macAddress,
          })),
        });

        // Remove duplicates based on ID and return
        return Array.from(
          new Map(transformedMiners.map((m) => [m.id, m])).values(),
        );
      } catch (err) {
        console.error("Error fetching miners:", err);
        return [];
      }
    },
    staleTime: 1000 * 60 * 5, // 5 minutes
  });

  // Filter miners based on active filter AND pool filter
  const filteredMiners = miners.filter((miner) => {
    // First apply pool filter
    if (poolFilter === "luxor" && miner.connectedPool !== "Luxor") return false;
    if (poolFilter === "braiins" && miner.connectedPool !== "Braiins")
      return false;

    // Then apply status filter
    if (activeFilter === "ALL MINERS") return true;
    if (activeFilter === "ACTIVE") return miner.status === "Active";
    if (activeFilter === "INACTIVE") return miner.status === "Inactive";
    if (activeFilter === "DEPLOYMENT IN PROGRESS")
      return miner.status === "Deployment in Progress";
    if (activeFilter === "UNDER MAINTENANCE")
      return miner.status === "Under Maintenance";
    return true;
  });

  // Get counts for each category
  const allCount = miners.length;
  const activeCount = miners.filter((m) => m.status === "Active").length;
  const inactiveCount = miners.filter((m) => m.status === "Inactive").length;
  const deploymentCount = miners.filter(
    (m) => m.status === "Deployment in Progress",
  ).length;
  const maintenanceCount = miners.filter(
    (m) => m.status === "Under Maintenance",
  ).length;

  const filterCounts = [
    allCount,
    activeCount,
    inactiveCount,
    deploymentCount,
    maintenanceCount,
  ];
  const filterValuesWithCounts = FILTER_VALUES.map((value, index) => ({
    value,
    count: filterCounts[index],
  }));

  const getStatusChip = (status: MinerData["status"]) => {
    let bgColor = alpha(theme.palette.error.main, 0.1);
    let textColor = theme.palette.error.main;

    if (status === "Active") {
      bgColor = alpha(theme.palette.success.main, 0.1);
      textColor = theme.palette.success.main;
    } else if (status === "Deployment in Progress") {
      bgColor = alpha(theme.palette.warning.main, 0.1);
      textColor = theme.palette.warning.main;
    } else if (status === "Under Maintenance") {
      bgColor = alpha(theme.palette.secondary.main, 0.1);
      textColor = theme.palette.secondary.main;
    }

    if (daylight) {
      // Guide §4: status badges are soft-tone pills - mint/success for
      // healthy, red/danger for errors, amber/warning for in-progress,
      // soft-blue/info for maintenance.
      const tone =
        status === "Active"
          ? { bg: d.mint, text: d.success }
          : status === "Deployment in Progress"
            ? { bg: d.amber, text: d.warning }
            : status === "Under Maintenance"
              ? { bg: d.skySoft, text: d.action }
              : { bg: d.dangerSoft, text: d.danger };

      return (
        <Chip
          label={status}
          size="small"
          sx={{
            backgroundColor: tone.bg,
            color: tone.text,
            fontFamily: fonts.body,
            fontWeight: 550,
            minWidth: "70px",
            borderRadius: "20px",
          }}
        />
      );
    }

    return (
      <Chip
        label={status}
        size="small"
        sx={{
          backgroundColor: bgColor,
          color: textColor,
          fontWeight: 500,
          minWidth: "70px",
        }}
      />
    );
  };

  const getWarrantyChip = (expiresAt: string | null | undefined) => {
    const status = getWarrantyStatus(expiresAt);
    if (status === "NONE") return null;

    const tone = daylight
      ? status === "ACTIVE"
        ? { bg: d.mint, text: d.success }
        : status === "EXPIRING"
          ? { bg: d.amber, text: d.warning }
          : { bg: d.dangerSoft, text: d.danger }
      : status === "ACTIVE"
        ? {
            bg: alpha(theme.palette.success.main, 0.1),
            text: theme.palette.success.main,
          }
        : status === "EXPIRING"
          ? {
              bg: alpha(theme.palette.warning.main, 0.1),
              text: theme.palette.warning.main,
            }
          : {
              bg: alpha(theme.palette.error.main, 0.1),
              text: theme.palette.error.main,
            };

    return (
      <Chip
        label={WARRANTY_STATUS_LABEL[status]}
        size="small"
        sx={{
          mt: 0.5,
          height: 20,
          fontSize: "0.68rem",
          backgroundColor: tone.bg,
          color: tone.text,
          fontWeight: daylight ? 550 : 500,
          ...(daylight && { fontFamily: fonts.body, borderRadius: "20px" }),
        }}
      />
    );
  };

  return (
    <Box sx={{ width: "100%" }}>
      {/* Header — Filter Buttons */}
      <Box
        sx={{
          display: "flex",
          gap: 0.75,
          overflowX: "auto",
          pb: { xs: 0.5, sm: 0 },
          mb: { xs: 2, sm: 3 },
          scrollbarWidth: "none",
          "&::-webkit-scrollbar": { display: "none" },
        }}
      >
        {filterValuesWithCounts.map(({ value, count }) => {
          const active = activeFilter === value;
          return (
            <Button
              key={value}
              variant={active ? "contained" : "outlined"}
              onClick={() => setActiveFilter(value)}
              size="small"
              sx={{
                textTransform: "none",
                fontWeight: active ? 700 : 500,
                fontSize: { xs: "0.72rem", sm: "0.78rem" },
                px: { xs: 1.25, sm: 1.75 },
                py: { xs: 0.5, sm: 0.65 },
                borderRadius: daylight ? "7px" : 2.5,
                whiteSpace: "nowrap",
                flexShrink: 0,
                backgroundColor: active
                  ? daylight
                    ? d.action
                    : theme.palette.primary.main
                  : daylight
                    ? "transparent"
                    : theme.palette.mode === "dark"
                      ? "rgba(255, 255, 255, 0.04)"
                      : "rgba(0, 0, 0, 0.03)",
                color: active
                  ? daylight
                    ? d.onAction
                    : theme.palette.primary.contrastText
                  : daylight
                    ? d.muted
                    : theme.palette.text.secondary,
                borderColor: active
                  ? daylight
                    ? d.action
                    : theme.palette.primary.main
                  : daylight
                    ? d.border
                    : theme.palette.divider,
                boxShadow: active
                  ? daylight
                    ? "none"
                    : "0 2px 8px rgba(0, 198, 255, 0.3)"
                  : "none",
                transition: "all 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
                ...(daylight && {
                  fontFamily: fonts.body,
                  minHeight: 40,
                  "&:hover": {
                    backgroundColor: active ? d.actionHover : d.hover,
                    borderColor: d.action,
                  },
                }),
              }}
            >
              {value} ({count})
            </Button>
          );
        })}
      </Box>

      {/* Miners List */}
      <Box sx={{ mt: { xs: 1, md: 2 } }}>
        {loading ? (
          <Box
            sx={{
              display: "flex",
              justifyContent: "center",
              alignItems: "center",
              p: 6,
            }}
          >
            <CircularProgress sx={daylight ? { color: d.action } : undefined} />
          </Box>
        ) : filteredMiners.length === 0 ? (
          <Box sx={{ p: 4, textAlign: "center" }}>
            <Typography
              variant="h6"
              color="text.secondary"
              sx={
                daylight
                  ? { fontFamily: fonts.body, color: d.muted }
                  : undefined
              }
            >
              No miners found for the selected filter.
            </Typography>
          </Box>
        ) : (
          filteredMiners.map((miner) => (
            <Accordion
              key={miner.id}
              expanded={expandedMinerIds.has(miner.id)}
              onChange={(_, isExpanded) => toggleExpanded(miner.id, isExpanded)}
              sx={{
                mb: 1.5,
                border: `1px solid ${daylight ? d.border : alpha(theme.palette.divider, 0.12)}`,
                borderRadius: daylight
                  ? `${RADIUS_CARD} !important`
                  : "12px !important",
                overflow: "hidden",
                backgroundColor: daylight ? d.surface : undefined,
                backgroundImage: daylight ? "none" : undefined,
                boxShadow: daylight ? d.shadow : "0 2px 8px rgba(0,0,0,0.04)",
                fontFamily: daylight ? fonts.body : undefined,
                "&:before": {
                  display: "none",
                },
                "&.Mui-expanded": {
                  margin: "0 0 12px 0",
                },
              }}
            >
              <AccordionSummary
                expandIcon={<ExpandMoreIcon />}
                sx={{
                  px: { xs: 1.5, sm: 2.5 },
                  py: { xs: 1, sm: 1.5 },
                  "& .MuiAccordionSummary-content": {
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 1,
                    my: { xs: 0.5, sm: 1 },
                  },
                }}
              >
                {arctic && (
                  <Box
                    aria-hidden
                    sx={{
                      display: "grid",
                      placeItems: "center",
                      flexShrink: 0,
                      width: { xs: 38, sm: 46 },
                      height: { xs: 38, sm: 46 },
                      p: "7px",
                      mr: { xs: 0.5, sm: 1 },
                      borderRadius: "13px",
                      border: `1px solid ${miner.status === "Active" ? d.borderSky : d.border}`,
                      bgcolor: miner.status === "Active" ? d.skySoft : d.canvas,
                      color: miner.status === "Active" ? d.action : d.muted,
                    }}
                  >
                    {/hydro/i.test(miner.model) ? (
                      <WaterDropOutlinedIcon />
                    ) : (
                      <FanRotor
                        spinning={miner.status === "Active"}
                        speed={1.3}
                      />
                    )}
                  </Box>
                )}
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Box
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      gap: 1,
                      mb: 0.5,
                      flexWrap: "wrap",
                    }}
                  >
                    <Typography
                      variant="h6"
                      fontWeight="700"
                      sx={{
                        fontSize: { xs: "0.92rem", sm: "1.05rem" },
                        lineHeight: 1.3,
                        ...(daylight && {
                          fontFamily: fonts.heading,
                          color: d.text,
                        }),
                      }}
                    >
                      {miner.model}
                    </Typography>
                    <Box sx={{ display: { xs: "block", sm: "none" } }}>
                      {getStatusChip(miner.status)}
                    </Box>
                  </Box>
                  <Box
                    sx={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: { xs: 1, sm: 2 },
                      rowGap: 0.25,
                    }}
                  >
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      sx={{
                        fontSize: { xs: "0.75rem", sm: "0.82rem" },
                        ...(daylight && {
                          fontFamily: fonts.body,
                          color: d.muted,
                        }),
                      }}
                    >
                      <strong>Worker:</strong> {miner.workerName}
                    </Typography>
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      sx={{
                        fontSize: { xs: "0.75rem", sm: "0.82rem" },
                        ...(daylight && {
                          fontFamily: fonts.body,
                          color: d.muted,
                        }),
                      }}
                    >
                      <strong>Location:</strong> {miner.location}
                    </Typography>
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      sx={{
                        fontSize: { xs: "0.75rem", sm: "0.82rem" },
                        ...(daylight && {
                          fontFamily: fonts.body,
                          color: d.muted,
                        }),
                      }}
                    >
                      <strong>Pool:</strong> {miner.connectedPool}
                    </Typography>
                  </Box>
                </Box>

                <Box
                  sx={{
                    ml: 1,
                    flexShrink: 0,
                    display: { xs: "none", sm: "block" },
                  }}
                >
                  {getStatusChip(miner.status)}
                </Box>
              </AccordionSummary>

              <AccordionDetails
                sx={{ px: { xs: 1.25, sm: 2.5 }, py: 1.5, pt: 0 }}
              >
                <Box
                  sx={{
                    backgroundColor: daylight
                      ? d.canvas
                      : alpha(theme.palette.background.paper, 0.6),
                    borderRadius: daylight ? "10px" : 2,
                    p: { xs: 1.5, sm: 2.5 },
                    border: `1px solid ${daylight ? d.border : alpha(theme.palette.divider, 0.08)}`,
                  }}
                >
                  <Typography
                    variant="subtitle2"
                    fontWeight="700"
                    sx={{
                      mb: 1.5,
                      fontSize: { xs: "0.85rem", sm: "0.95rem" },
                      ...(daylight && {
                        fontFamily: fonts.heading,
                        color: d.text,
                      }),
                    }}
                  >
                    Miner Details
                  </Typography>

                  <Box
                    sx={{
                      display: "grid",
                      gridTemplateColumns: {
                        xs: "1fr 1fr",
                        sm: "repeat(3, 1fr)",
                        md: "repeat(7, 1fr)",
                      },
                      gap: { xs: 1.5, sm: 2.5 },
                    }}
                  >
                    <Box>
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        sx={{
                          mb: 0.25,
                          display: "block",
                          fontSize: "0.72rem",
                          ...(daylight && {
                            fontFamily: fonts.body,
                            color: d.muted,
                          }),
                        }}
                      >
                        Firmware
                      </Typography>
                      <Typography
                        variant="body2"
                        fontWeight="600"
                        sx={{
                          fontSize: { xs: "0.8rem", sm: "0.875rem" },
                          ...(daylight && {
                            fontFamily: fonts.body,
                            color: d.text,
                          }),
                        }}
                      >
                        {miner.firmware || "N/A"}
                      </Typography>
                      {canRequestFirmwareChange(miner) &&
                        (() => {
                          const active = activeFirmwareChangeFor(miner.id);
                          if (active) {
                            return (
                              <Chip
                                label={`Change to ${active.requestedFirmwareName} ${active.status === "CONFIRMED" ? "confirmed" : "pending"}`}
                                size="small"
                                sx={{
                                  mt: 0.5,
                                  height: "auto",
                                  minHeight: 20,
                                  fontSize: "0.68rem",
                                  "& .MuiChip-label": {
                                    whiteSpace: "normal",
                                    py: 0.25,
                                  },
                                  backgroundColor: daylight
                                    ? d.amber
                                    : alpha(theme.palette.warning.main, 0.1),
                                  color: daylight
                                    ? d.warning
                                    : theme.palette.warning.main,
                                  fontWeight: daylight ? 550 : 500,
                                  ...(daylight && {
                                    fontFamily: fonts.body,
                                    borderRadius: "20px",
                                  }),
                                }}
                              />
                            );
                          }
                          return (
                            <Button
                              variant="outlined"
                              size="small"
                              onClick={() => setFirmwareChangeMiner(miner)}
                              sx={{
                                mt: 0.5,
                                textTransform: "none",
                                borderRadius: daylight ? "8px" : 2,
                                py: 0.2,
                                px: 1,
                                minWidth: 0,
                                fontSize: "0.7rem",
                                fontWeight: 600,
                                ...(daylight && {
                                  fontFamily: fonts.body,
                                  color: d.action,
                                  borderColor: d.action,
                                  "&:hover": {
                                    borderColor: d.actionHover,
                                    backgroundColor: d.hover,
                                  },
                                }),
                              }}
                            >
                              Request change
                            </Button>
                          );
                        })()}
                    </Box>

                    <Box>
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        sx={{
                          mb: 0.25,
                          display: "block",
                          fontSize: "0.72rem",
                          ...(daylight && {
                            fontFamily: fonts.body,
                            color: d.muted,
                          }),
                        }}
                      >
                        Serial No.
                      </Typography>
                      <Typography
                        variant="body2"
                        fontWeight="600"
                        sx={{
                          fontFamily: "monospace",
                          wordBreak: "break-all",
                          fontSize: { xs: "0.75rem", sm: "0.85rem" },
                          ...(daylight && { color: d.text }),
                        }}
                      >
                        {miner.serialNumber || "—"}
                      </Typography>
                    </Box>

                    <Box>
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        sx={{
                          mb: 0.25,
                          display: "block",
                          fontSize: "0.72rem",
                          ...(daylight && {
                            fontFamily: fonts.body,
                            color: d.muted,
                          }),
                        }}
                      >
                        MAC Address
                      </Typography>
                      <Typography
                        variant="body2"
                        fontWeight="600"
                        sx={{
                          fontFamily: "monospace",
                          wordBreak: "break-all",
                          fontSize: { xs: "0.75rem", sm: "0.85rem" },
                          ...(daylight && { color: d.text }),
                        }}
                      >
                        {miner.macAddress || "—"}
                      </Typography>
                    </Box>

                    <Box>
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        sx={{
                          mb: 0.25,
                          display: "block",
                          fontSize: "0.72rem",
                          ...(daylight && {
                            fontFamily: fonts.body,
                            color: d.muted,
                          }),
                        }}
                      >
                        Warranty Until
                      </Typography>
                      <Typography
                        variant="body2"
                        fontWeight="600"
                        sx={{
                          fontSize: { xs: "0.8rem", sm: "0.875rem" },
                          ...(daylight && {
                            fontFamily: fonts.body,
                            color: d.text,
                          }),
                        }}
                      >
                        {miner.warrantyExpiresAt
                          ? formatWarrantyDate(miner.warrantyExpiresAt)
                          : WARRANTY_STATUS_LABEL.NONE}
                      </Typography>
                      {getWarrantyChip(miner.warrantyExpiresAt)}
                    </Box>

                    <Box>
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        sx={{
                          mb: 0.25,
                          display: "block",
                          fontSize: "0.72rem",
                          ...(daylight && {
                            fontFamily: fonts.body,
                            color: d.muted,
                          }),
                        }}
                      >
                        Hash Rate
                      </Typography>
                      <Typography
                        variant="body2"
                        fontWeight="700"
                        color={daylight ? undefined : "primary.main"}
                        sx={{
                          fontSize: { xs: "0.8rem", sm: "0.875rem" },
                          ...(daylight && {
                            fontFamily: fonts.body,
                            color: d.action,
                          }),
                        }}
                      >
                        {miner.hashRate || "N/A"}
                      </Typography>
                    </Box>

                    <Box>
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        sx={{
                          mb: 0.25,
                          display: "block",
                          fontSize: "0.72rem",
                          ...(daylight && {
                            fontFamily: fonts.body,
                            color: d.muted,
                          }),
                        }}
                      >
                        Status
                      </Typography>
                      <Typography
                        variant="body2"
                        fontWeight="700"
                        sx={{
                          fontSize: { xs: "0.8rem", sm: "0.875rem" },
                          ...(daylight && { fontFamily: fonts.body }),
                          color: daylight
                            ? miner.status === "Active"
                              ? d.success
                              : d.danger
                            : miner.status === "Active"
                              ? theme.palette.success.main
                              : theme.palette.error.main,
                        }}
                      >
                        {miner.status}
                      </Typography>
                    </Box>

                    <Box sx={{ gridColumn: { xs: "1 / -1", sm: "auto" } }}>
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        sx={{
                          mb: 0.5,
                          display: "block",
                          fontSize: "0.72rem",
                          ...(daylight && {
                            fontFamily: fonts.body,
                            color: d.muted,
                          }),
                        }}
                      >
                        Actions
                      </Typography>
                      <Box
                        sx={{
                          display: "flex",
                          flexDirection: { xs: "row", sm: "column" },
                          gap: 1,
                        }}
                      >
                        <Button
                          variant="outlined"
                          size="small"
                          fullWidth
                          onClick={() =>
                            handleOpenNotes(miner.id, miner.workerName)
                          }
                          sx={{
                            textTransform: "none",
                            borderRadius: daylight ? "8px" : 2,
                            py: 0.6,
                            fontSize: { xs: "0.72rem", sm: "0.78rem" },
                            fontWeight: 600,
                            ...(daylight && {
                              fontFamily: fonts.body,
                              color: d.text,
                              borderColor: d.inputBorder,
                              "&:hover": {
                                borderColor: d.action,
                                backgroundColor: d.hover,
                              },
                            }),
                          }}
                        >
                          {repairButtonLabel}
                        </Button>
                        {isAdminView && (
                          <Button
                            variant="outlined"
                            size="small"
                            fullWidth
                            onClick={() =>
                              handleOpenPoolHistory(miner.id, miner.workerName)
                            }
                            sx={{
                              textTransform: "none",
                              borderRadius: daylight ? "8px" : 2,
                              py: 0.6,
                              fontSize: { xs: "0.72rem", sm: "0.78rem" },
                              fontWeight: 600,
                              ...(daylight && {
                                fontFamily: fonts.body,
                                color: d.text,
                                borderColor: d.inputBorder,
                                "&:hover": {
                                  borderColor: d.action,
                                  backgroundColor: d.hover,
                                },
                              }),
                            }}
                          >
                            Pool History
                          </Button>
                        )}
                      </Box>
                    </Box>
                  </Box>
                </Box>

                {/* Client-only for now, matching the phased rollout of the
                    subaccount-level chart on the main /miners page. Only
                    fetches once this miner's accordion is actually open. */}
                {!isAdminView && expandedMinerIds.has(miner.id) && (
                  <Box sx={{ mt: 2 }}>
                    <HashrateHistoryChart
                      minerId={miner.id}
                      height={300}
                      daylight={daylight}
                    />
                  </Box>
                )}
              </AccordionDetails>
            </Accordion>
          ))
        )}
      </Box>

      <RepairNotesModal
        open={repairNotesOpen}
        onClose={() => setRepairNotesOpen(false)}
        minerId={selectedMinerId}
        minerName={selectedMinerName}
      />

      <MinerPoolHistoryModal
        open={poolHistoryOpen}
        onClose={() => setPoolHistoryOpen(false)}
        minerId={selectedMinerId}
        minerName={selectedMinerName}
      />

      {firmwareChangeMiner && (
        <RequestFirmwareChangeModal
          open={!!firmwareChangeMiner}
          onClose={() => setFirmwareChangeMiner(null)}
          minerId={firmwareChangeMiner.id}
          minerName={firmwareChangeMiner.workerName}
          currentFirmware={firmwareChangeMiner.firmware}
        />
      )}
    </Box>
  );
}
