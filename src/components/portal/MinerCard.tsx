"use client";

import React from "react";
import { Box, ButtonBase } from "@mui/material";
import PowerOffOutlinedIcon from "@mui/icons-material/PowerOffOutlined";
import BuildOutlinedIcon from "@mui/icons-material/BuildOutlined";
import LocalShippingOutlinedIcon from "@mui/icons-material/LocalShippingOutlined";
import HelpOutlineRoundedIcon from "@mui/icons-material/HelpOutlineRounded";
import { focusRing, useDaylight } from "@/lib/daylight";
import type { ClientMiner, MinerState } from "@/lib/portal/miners";
import { formatKw, hashrateParts } from "@/lib/portal/format";
import { cardSurface } from "@/lib/portal/theme";
import { BigNumber, PillTone, StatusPill } from "./ui";
import MinerIllustration from "./MinerIllustration";

const STATE: Record<
  MinerState,
  { label: string; tone: PillTone; icon?: React.ReactNode }
> = {
  online: { label: "Online", tone: "success" },
  offline: {
    label: "Offline",
    tone: "danger",
    icon: <PowerOffOutlinedIcon />,
  },
  deploying: {
    label: "Deploying",
    tone: "accent",
    icon: <LocalShippingOutlinedIcon />,
  },
  maintenance: {
    label: "Maintenance",
    tone: "warning",
    icon: <BuildOutlinedIcon />,
  },
  unknown: {
    label: "No live data",
    tone: "neutral",
    icon: <HelpOutlineRoundedIcon />,
  },
};

export const minerStateLabel = (state: MinerState) => STATE[state].label;

export function MinerStatePill({ state }: { state: MinerState }) {
  const { label, tone, icon } = STATE[state];
  return (
    <StatusPill tone={tone} icon={icon}>
      {label}
    </StatusPill>
  );
}

interface Props {
  miner: ClientMiner;
  onOpen: (miner: ClientMiner) => void;
}

const ellipsis = {
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
} as const;

function MinerCardBase({ miner, onOpen }: Props) {
  const { d, darkMode, fonts } = useDaylight();
  const online = miner.state === "online";
  const rate = miner.hashrate === null ? null : hashrateParts(miner.hashrate);
  return (
    <ButtonBase
      onClick={() => onOpen(miner)}
      aria-label={`${miner.name}, ${minerStateLabel(miner.state)}. Open details`}
      sx={{
        display: "flex",
        flexDirection: "column",
        alignItems: "stretch",
        justifyContent: "flex-start",
        width: "100%",
        textAlign: "left",
        // Off-screen cards skip rendering, which also stops their fans.
        contentVisibility: "auto",
        containIntrinsicSize: "auto 340px",
        p: "18px",
        borderRadius: "18px",
        border: `1px solid ${online ? d.borderSky : d.border}`,
        background: cardSurface(darkMode),
        boxShadow: online
          ? "0 10px 30px rgba(0,0,0,.22)"
          : "0 10px 30px rgba(0,0,0,.18)",
        fontFamily: fonts.body,
        color: d.text,
        transition: "transform .2s, border-color .2s",
        "&:hover": { transform: "translateY(-3px)", borderColor: d.action },
        "&:focus-visible": focusRing(d.action),
      }}
    >
      <Box
        sx={{
          display: "flex",
          alignItems: "flex-start",
          justifyContent: "space-between",
          gap: 1,
        }}
      >
        <Box sx={{ minWidth: 0 }}>
          <Box sx={{ fontSize: 15, fontWeight: 600, ...ellipsis }}>
            {miner.name}
          </Box>
        </Box>
        <MinerStatePill state={miner.state} />
      </Box>
      <Box sx={{ mt: "2px", fontSize: 12.5, color: d.muted, ...ellipsis }}>
        {miner.model}
      </Box>

      <Box sx={{ my: "20px" }}>
        <MinerIllustration state={miner.state} />
      </Box>

      <Box sx={{ mt: "auto" }}>
        <Box sx={{ fontSize: 12, color: d.muted, mb: "4px" }}>Hashrate</Box>
        {rate ? (
          <BigNumber value={rate.value} unit={rate.unit} size={30} />
        ) : (
          <Box sx={{ fontSize: 15, lineHeight: "33px", color: d.muted }}>
            No reading
          </Box>
        )}
      </Box>
      <Box
        sx={{
          display: "flex",
          justifyContent: "space-between",
          gap: 1,
          mt: "14px",
          pt: "12px",
          borderTop: `1px solid ${d.border}`,
          fontSize: 12.5,
          color: d.muted,
        }}
      >
        <span>
          {miner.powerKw === null
            ? "Power not recorded"
            : `${formatKw(miner.powerKw)} kW rated`}
        </span>
        <span>{miner.pool}</span>
      </Box>
    </ButtonBase>
  );
}

export const MinerCard = React.memo(MinerCardBase);

function MinerListRowBase({ miner, onOpen }: Props) {
  const { d, fonts } = useDaylight();
  const rate = miner.hashrate === null ? null : hashrateParts(miner.hashrate);
  return (
    <ButtonBase
      onClick={() => onOpen(miner)}
      aria-label={`${miner.name}, ${minerStateLabel(miner.state)}. Open details`}
      sx={{
        display: "grid",
        gridTemplateColumns: {
          xs: "minmax(0,1fr) auto",
          md: "minmax(0,2fr) 140px 130px 110px 110px",
        },
        gap: "6px 16px",
        alignItems: "center",
        width: "100%",
        px: { xs: "16px", sm: "22px" },
        py: "14px",
        textAlign: "left",
        contentVisibility: "auto",
        containIntrinsicSize: "auto 66px",
        borderBottom: `1px solid ${d.border}`,
        fontFamily: fonts.body,
        fontSize: 13.5,
        color: d.text,
        fontVariantNumeric: "tabular-nums",
        transition: "background-color .2s",
        "&:hover": { bgcolor: d.hover },
        "&:focus-visible": { ...focusRing(d.action), outlineOffset: "-3px" },
      }}
    >
      <Box sx={{ minWidth: 0 }}>
        <Box sx={{ fontWeight: 600, ...ellipsis }}>{miner.name}</Box>
        <Box sx={{ mt: "2px", fontSize: 12.5, color: d.muted, ...ellipsis }}>
          {miner.model}
        </Box>
      </Box>
      <Box sx={{ justifySelf: { xs: "end", md: "start" } }}>
        <MinerStatePill state={miner.state} />
      </Box>
      <Box>{rate ? `${rate.value} ${rate.unit}` : "No reading"}</Box>
      <Box sx={{ color: d.muted, justifySelf: { xs: "end", md: "start" } }}>
        {miner.powerKw === null ? "—" : `${formatKw(miner.powerKw)} kW`}
      </Box>
      <Box sx={{ color: d.muted, display: { xs: "none", md: "block" } }}>
        {miner.pool}
      </Box>
    </ButtonBase>
  );
}

export const MinerListRow = React.memo(MinerListRowBase);
