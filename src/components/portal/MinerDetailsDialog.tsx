"use client";

import React, { useState } from "react";
import {
  Box,
  Dialog,
  DialogContent,
  DialogTitle,
  IconButton,
  useMediaQuery,
  useTheme,
} from "@mui/material";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import HashrateHistoryChart from "@/components/HashrateHistoryChart";
import RepairNotesModal from "@/components/admin/RepairNotesModal";
import RequestFirmwareChangeModal from "@/components/miners/RequestFirmwareChangeModal";
import { useDaylight } from "@/lib/daylight";
import { useFirmwareChangeRequests } from "@/lib/hooks/useFirmwareChangeRequests";
import {
  WARRANTY_STATUS_LABEL,
  formatWarrantyDate,
  getWarrantyStatus,
} from "@/lib/minerWarranty";
import type { ClientMiner } from "@/lib/portal/miners";
import { formatKw, hashrateParts } from "@/lib/portal/format";
import { MinerStatePill } from "./MinerCard";
import { QuietButton, SectionLabel } from "./ui";

export default function MinerDetailsDialog({
  miner,
  onClose,
}: {
  miner: ClientMiner;
  onClose: () => void;
}) {
  const { d, fonts } = useDaylight();
  const fullScreen = useMediaQuery(useTheme().breakpoints.down("sm"));
  const [notesOpen, setNotesOpen] = useState(false);
  const [firmwareOpen, setFirmwareOpen] = useState(false);
  const { requests } = useFirmwareChangeRequests();
  const openRequest = requests.find(
    (r) =>
      r.minerId === miner.id &&
      (r.status === "PENDING" || r.status === "CONFIRMED"),
  );
  // Same rule the API enforces: live Luxor miners only.
  const canRequestFirmware =
    miner.pool === "Luxor" &&
    ["online", "offline", "unknown"].includes(miner.state);

  const rate = miner.hashrate === null ? null : hashrateParts(miner.hashrate);
  const warranty = getWarrantyStatus(miner.warrantyExpiresAt);
  const specs: [string, React.ReactNode][] = [
    ["Hashrate", rate ? `${rate.value} ${rate.unit}` : "No reading"],
    [
      "Rated power",
      miner.powerKw === null ? "Not recorded" : `${formatKw(miner.powerKw)} kW`,
    ],
    ["Pool", miner.pool],
    ["Location", miner.location],
    ["Firmware", miner.firmware ?? "Not reported"],
    ["Serial no.", miner.serialNumber ?? "Not recorded"],
    ["MAC address", miner.macAddress ?? "Not recorded"],
    [
      "Warranty",
      warranty === "NONE"
        ? WARRANTY_STATUS_LABEL.NONE
        : `${WARRANTY_STATUS_LABEL[warranty]} (${formatWarrantyDate(miner.warrantyExpiresAt)})`,
    ],
  ];

  return (
    <>
      <Dialog
        open
        onClose={onClose}
        maxWidth="md"
        fullWidth
        fullScreen={fullScreen}
        aria-labelledby="miner-details-title"
      >
        <DialogTitle
          component="div"
          sx={{
            display: "flex",
            alignItems: "flex-start",
            gap: 2,
            pt: 3,
          }}
        >
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Box
              component="h2"
              id="miner-details-title"
              sx={{
                m: 0,
                fontFamily: fonts.heading,
                fontWeight: 300,
                fontSize: 28,
                lineHeight: 1.2,
                overflowWrap: "anywhere",
              }}
            >
              {miner.name}
            </Box>
            <Box
              sx={{
                mt: "6px",
                fontFamily: fonts.body,
                fontWeight: 400,
                fontSize: 14,
                color: d.muted,
              }}
            >
              {miner.model}
            </Box>
          </Box>
          <MinerStatePill state={miner.state} />
          <IconButton
            onClick={onClose}
            aria-label="Close miner details"
            sx={{ mt: "-8px", mr: "-8px", color: d.muted }}
          >
            <CloseRoundedIcon />
          </IconButton>
        </DialogTitle>
        <DialogContent sx={{ fontFamily: fonts.body }}>
          <Box
            component="dl"
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "1fr 1fr", sm: "repeat(4, 1fr)" },
              gap: "20px 16px",
              m: "8px 0 24px",
            }}
          >
            {specs.map(([label, value]) => (
              <Box key={label} sx={{ minWidth: 0 }}>
                <Box component="dt" sx={{ fontSize: 12, color: d.muted }}>
                  {label}
                </Box>
                <Box
                  component="dd"
                  sx={{
                    m: "3px 0 0",
                    fontSize: 14,
                    fontWeight: 500,
                    overflowWrap: "anywhere",
                  }}
                >
                  {value}
                </Box>
              </Box>
            ))}
          </Box>
          <Box
            sx={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: "10px",
              mb: "26px",
            }}
          >
            <QuietButton onClick={() => setNotesOpen(true)}>
              Repair history
            </QuietButton>
            {canRequestFirmware &&
              (openRequest ? (
                <Box sx={{ fontSize: 13, color: d.muted }}>
                  Firmware change to {openRequest.requestedFirmwareName}{" "}
                  {openRequest.status === "CONFIRMED" ? "confirmed" : "pending"}
                </Box>
              ) : (
                <QuietButton onClick={() => setFirmwareOpen(true)}>
                  Request firmware change
                </QuietButton>
              ))}
          </Box>
          <SectionLabel>Hashrate history</SectionLabel>
          <Box sx={{ mt: "12px" }}>
            <HashrateHistoryChart minerId={miner.id} height={300} daylight />
          </Box>
        </DialogContent>
      </Dialog>
      <RepairNotesModal
        open={notesOpen}
        onClose={() => setNotesOpen(false)}
        minerId={miner.id}
        minerName={miner.name}
      />
      {firmwareOpen && (
        <RequestFirmwareChangeModal
          open
          onClose={() => setFirmwareOpen(false)}
          minerId={miner.id}
          minerName={miner.name}
          currentFirmware={miner.firmware}
        />
      )}
    </>
  );
}
