"use client";

/** Client miners page: fleet summary, then a card or row per miner. */

import React, { useCallback, useDeferredValue, useMemo, useState } from "react";
import {
  Box,
  InputAdornment,
  MenuItem,
  Skeleton,
  Tab,
  Tabs,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
} from "@mui/material";
import SearchRoundedIcon from "@mui/icons-material/SearchRounded";
import GridViewRoundedIcon from "@mui/icons-material/GridViewRounded";
import ViewListRoundedIcon from "@mui/icons-material/ViewListRounded";
import MemoryOutlinedIcon from "@mui/icons-material/MemoryOutlined";
import FirmwareChangeRequestHistory from "@/components/miners/FirmwareChangeRequestHistory";
import {
  MinerCard,
  MinerListRow,
  minerStateLabel,
} from "@/components/portal/MinerCard";
import MinerDetailsDialog from "@/components/portal/MinerDetailsDialog";
import PoolPerformance from "@/components/portal/PoolPerformance";
import {
  BigNumber,
  Card,
  DataAsOf,
  EmptyState,
  ErrorState,
  PageHeader,
  QuietButton,
  SectionLabel,
} from "@/components/portal/ui";
import MinerSound from "@/components/portal/MinerSound";
import { useSubaccountFilter } from "@/lib/contexts/subaccountFilter-context";
import { focusRing, useDaylight } from "@/lib/daylight";
import { formatKw, hashrateParts } from "@/lib/portal/format";
import { useClientMiners } from "@/lib/portal/hooks";
import {
  ClientMiner,
  FleetSummary,
  MinerSort,
  MinerState,
  selectMiners,
  summariseFleet,
} from "@/lib/portal/miners";

type View = "miners" | "performance" | "firmware";

const STATES: MinerState[] = [
  "online",
  "offline",
  "maintenance",
  "deploying",
  "unknown",
];

const cardGrid = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 260px), 1fr))",
  gap: { xs: "14px", sm: "20px" },
} as const;

export default function MinersPage() {
  const { queryParam: subaccounts } = useSubaccountFilter();
  const { d } = useDaylight();
  const miners = useClientMiners(subaccounts);

  const [view, setView] = useState<View>("miners");
  const [layout, setLayout] = useState<"grid" | "list">("grid");
  const [search, setSearch] = useState("");
  const [state, setState] = useState<MinerState | "all">("all");
  const [pool, setPool] = useState("all");
  const [sort, setSort] = useState<MinerSort>("status");
  const [selected, setSelected] = useState<ClientMiner | null>(null);
  const open = useCallback((miner: ClientMiner) => setSelected(miner), []);

  const deferredSearch = useDeferredValue(search);
  const all = useMemo(() => miners.data ?? [], [miners.data]);
  const fleet = useMemo(() => summariseFleet(all), [all]);
  const pools = useMemo(() => [...new Set(all.map((m) => m.pool))], [all]);
  const shown = useMemo(
    () => selectMiners(all, { search: deferredSearch, state, pool, sort }),
    [all, deferredSearch, state, pool, sort],
  );

  const resetFilters = () => {
    setSearch("");
    setState("all");
    setPool("all");
  };

  return (
    <Box sx={{ maxWidth: 1480, mx: "auto" }}>
      <PageHeader
        title="Miners"
        subtitle="Every machine you host with us, and how it’s running."
        actions={
          <>
            <DataAsOf at={miners.dataUpdatedAt} />
            <MinerSound />
          </>
        }
      />

      <SummaryStrip
        fleet={fleet}
        loading={miners.isLoading}
        failed={miners.isError}
      />

      <Tabs
        value={view}
        onChange={(_, next: View) => setView(next)}
        variant="scrollable"
        scrollButtons={false}
        aria-label="Miners sections"
        sx={{ my: { xs: "22px", md: "28px" }, "& button": { minHeight: 46 } }}
      >
        <Tab value="miners" label="Miners" />
        <Tab value="performance" label="Performance" />
        <Tab value="firmware" label="Firmware requests" />
      </Tabs>

      {view === "performance" && <PoolPerformance subaccounts={subaccounts} />}
      {view === "firmware" && <FirmwareChangeRequestHistory daylight />}

      {view === "miners" && (
        <>
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: {
                xs: "1fr 1fr",
                md: `minmax(200px,1fr) repeat(${pools.length > 1 ? 3 : 2}, 170px) auto`,
              },
              gap: "12px",
              mb: "20px",
            }}
          >
            <TextField
              size="small"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, model, serial…"
              sx={{ gridColumn: { xs: "1 / -1", md: "auto" } }}
              slotProps={{
                htmlInput: { "aria-label": "Search miners" },
                input: {
                  startAdornment: (
                    <InputAdornment position="start">
                      <SearchRoundedIcon fontSize="small" />
                    </InputAdornment>
                  ),
                },
              }}
            />
            <TextField
              select
              size="small"
              label="Status"
              value={state}
              onChange={(e) => setState(e.target.value as MinerState | "all")}
            >
              <MenuItem value="all">All ({all.length})</MenuItem>
              {STATES.map((s) => {
                const count = all.filter((m) => m.state === s).length;
                return count > 0 || state === s ? (
                  <MenuItem key={s} value={s}>
                    {minerStateLabel(s)} ({count})
                  </MenuItem>
                ) : null;
              })}
            </TextField>
            {pools.length > 1 && (
              <TextField
                select
                size="small"
                label="Pool"
                value={pool}
                onChange={(e) => setPool(e.target.value)}
              >
                <MenuItem value="all">All pools</MenuItem>
                {pools.map((p) => (
                  <MenuItem key={p} value={p}>
                    {p}
                  </MenuItem>
                ))}
              </TextField>
            )}
            <TextField
              select
              size="small"
              label="Sort by"
              value={sort}
              onChange={(e) => setSort(e.target.value as MinerSort)}
            >
              <MenuItem value="status">Needs attention</MenuItem>
              <MenuItem value="name">Name</MenuItem>
              <MenuItem value="hashrate">Hashrate</MenuItem>
              <MenuItem value="power">Power</MenuItem>
            </TextField>
            <ToggleButtonGroup
              exclusive
              size="small"
              value={layout}
              onChange={(_, next) => next && setLayout(next)}
              aria-label="Layout"
              sx={{
                "& button": {
                  width: 44,
                  height: 40,
                  color: d.muted,
                  borderColor: d.inputBorder,
                  "&.Mui-selected": { color: d.action, bgcolor: d.skySoft },
                  "&:focus-visible": focusRing(d.action),
                },
              }}
            >
              <ToggleButton value="grid" aria-label="Grid view">
                <GridViewRoundedIcon fontSize="small" />
              </ToggleButton>
              <ToggleButton value="list" aria-label="List view">
                <ViewListRoundedIcon fontSize="small" />
              </ToggleButton>
            </ToggleButtonGroup>
          </Box>

          {miners.isLoading ? (
            <Box sx={cardGrid} role="status" aria-label="Loading miners">
              {Array.from({ length: 8 }, (_, i) => (
                <Skeleton
                  key={i}
                  variant="rounded"
                  height={340}
                  sx={{ borderRadius: "18px" }}
                />
              ))}
            </Box>
          ) : miners.isError ? (
            <Card>
              <ErrorState
                title="We couldn’t load your miners"
                onRetry={() => miners.refetch()}
              />
            </Card>
          ) : all.length === 0 ? (
            <Card>
              <EmptyState icon={<MemoryOutlinedIcon />} title="No miners yet">
                Your machines will appear here once they’re assigned to your
                account.
              </EmptyState>
            </Card>
          ) : (
            <>
              {fleet.unknown > 0 && (
                <Box
                  role="status"
                  sx={{
                    mb: "18px",
                    p: "12px 16px",
                    borderRadius: "10px",
                    border: `1px solid ${d.borderAmber}`,
                    bgcolor: d.amber,
                    color: d.warning,
                    fontSize: 13.5,
                  }}
                >
                  Live pool data isn’t available for {fleet.unknown}{" "}
                  {fleet.unknown === 1 ? "miner" : "miners"} right now, so their
                  status can’t be confirmed.
                </Box>
              )}
              <Box
                role="status"
                sx={{ mb: "14px", fontSize: 13, color: d.muted }}
              >
                Showing {shown.length} of {all.length}
              </Box>
              {shown.length === 0 ? (
                <Card>
                  <EmptyState
                    icon={<SearchRoundedIcon />}
                    title="No miners match"
                    action={
                      <QuietButton onClick={resetFilters}>
                        Clear filters
                      </QuietButton>
                    }
                  >
                    Try a different search or status.
                  </EmptyState>
                </Card>
              ) : layout === "grid" ? (
                <Box sx={cardGrid}>
                  {shown.map((m) => (
                    <MinerCard key={m.id} miner={m} onOpen={open} />
                  ))}
                </Box>
              ) : (
                <Card sx={{ overflow: "hidden" }}>
                  {shown.map((m) => (
                    <MinerListRow key={m.id} miner={m} onOpen={open} />
                  ))}
                </Card>
              )}
            </>
          )}
        </>
      )}

      {selected && (
        <MinerDetailsDialog
          miner={selected}
          onClose={() => setSelected(null)}
        />
      )}
    </Box>
  );
}

function SummaryStrip({
  fleet,
  loading,
  failed,
}: {
  fleet: FleetSummary;
  loading: boolean;
  failed: boolean;
}) {
  const { d } = useDaylight();
  const rate = hashrateParts(fleet.hashrate);
  const idle = fleet.total - fleet.online - fleet.offline - fleet.unknown;
  const items = [
    {
      label: "Total miners",
      value: fleet.total,
      note: idle > 0 ? `${idle} not in service` : undefined,
    },
    { label: "Online", value: fleet.online, color: d.success },
    {
      label: "Offline",
      value: fleet.offline,
      color: fleet.offline > 0 ? d.danger : undefined,
    },
    { label: "Hashrate now", ...rate },
    { label: "Rated power online", value: formatKw(fleet.powerKw), unit: "kW" },
  ];
  return (
    <Card
      sx={{
        display: "grid",
        gridTemplateColumns: {
          xs: "repeat(6, 1fr)",
          md: "repeat(3, 1fr) 1.4fr 1.4fr",
        },
        gap: { xs: "22px 12px", md: "24px" },
        p: { xs: "20px 18px", sm: "26px 28px" },
      }}
    >
      {items.map((item, i) => (
        <Box
          key={item.label}
          sx={{
            minWidth: 0,
            gridColumn: { xs: i < 3 ? "span 2" : "span 3", md: "auto" },
          }}
        >
          <SectionLabel>{item.label}</SectionLabel>
          <Box sx={{ mt: "8px" }}>
            {loading ? (
              <Skeleton variant="rounded" width="65%" height={36} />
            ) : failed ? (
              <Box sx={{ lineHeight: "36px", color: d.muted }}>Unavailable</Box>
            ) : (
              <BigNumber
                value={item.value}
                unit={"unit" in item ? item.unit : undefined}
                color={"color" in item ? item.color : undefined}
                size={{ xs: 28, sm: 36 }}
              />
            )}
            {!loading && !failed && "note" in item && item.note && (
              <Box sx={{ mt: "4px", fontSize: 12, color: d.muted }}>
                {item.note}
              </Box>
            )}
          </Box>
        </Box>
      ))}
    </Card>
  );
}
