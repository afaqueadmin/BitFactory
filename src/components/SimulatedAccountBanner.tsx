"use client";

import { Alert } from "@mui/material";
import { useUser } from "@/lib/hooks/useUser";

/**
 * Shown to simulated (SIMULATED) accounts on every client page, so it's always
 * clear where the figures come from.
 */
export default function SimulatedAccountBanner() {
  const { user } = useUser();
  if (user?.role !== "SIMULATED") return null;

  return (
    <Alert severity="info" sx={{ mb: 2.5, alignItems: "center" }}>
      <strong>
        {user.igniteElevate
          ? "Live account for Ignite - Elevate project:"
          : "Live Demo Account:"}
      </strong>{" "}
      All data is live and based on actual machines, except that it does not
      transfer any Bitcoin rewards to the user&apos;s external wallet.
    </Alert>
  );
}
