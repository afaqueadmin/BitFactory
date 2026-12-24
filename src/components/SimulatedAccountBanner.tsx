"use client";

import { useState } from "react";
import { Alert, Box, Button } from "@mui/material";
import { useUser } from "@/lib/hooks/useUser";

/**
 * Shown to simulated (SIMULATED) accounts on every client page, so it's always
 * clear where the figures come from. Phones get a short line, with the full
 * text behind "Details".
 */
export default function SimulatedAccountBanner() {
  const { user } = useUser();
  const [open, setOpen] = useState(false);
  if (user?.role !== "SIMULATED") return null;

  return (
    <Alert severity="info" sx={{ mb: 2.5, alignItems: "center" }}>
      <strong>
        {user.igniteElevate
          ? "Live account for Ignite - Elevate project:"
          : "Live Demo Account:"}
      </strong>{" "}
      {!open && (
        <Box component="span" sx={{ display: { sm: "none" } }}>
          No Bitcoin is sent to your wallet.
        </Box>
      )}
      <Box
        component="span"
        id="demo-account-details"
        sx={{ display: { xs: open ? "inline" : "none", sm: "inline" } }}
      >
        All data is live and based on actual machines, except that it does not
        transfer any Bitcoin rewards to the user&apos;s external wallet.
      </Box>
      <Button
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls="demo-account-details"
        size="small"
        color="inherit"
        sx={{
          display: { sm: "none" },
          ml: 0.5,
          textTransform: "none",
          textDecoration: "underline",
        }}
      >
        {open ? "Hide" : "Details"}
      </Button>
    </Alert>
  );
}
