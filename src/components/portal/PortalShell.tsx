"use client";

import React from "react";
import { Box } from "@mui/material";
import { keyframes } from "@mui/material/styles";
import { usePathname } from "next/navigation";
import AppBarComponent from "@/components/AppBar";
import UserFooter from "@/components/UserFooter";
import PasskeySetupPrompt from "@/components/PasskeySetupPrompt";
import TwoFactorReminder from "@/components/TwoFactorReminder";
import SimulatedAccountBanner from "@/components/SimulatedAccountBanner";
import { SubaccountFilterProvider } from "@/lib/contexts/subaccountFilter-context";
import { HEADER_HEIGHT, MQ } from "@/lib/daylight";

const enter = keyframes`from{opacity:0;transform:translateY(8px)}`;

export default function PortalShell({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  return (
    <SubaccountFilterProvider>
      <Box
        sx={{ display: "flex", flexDirection: "column", minHeight: "100vh" }}
      >
        <AppBarComponent />
        <PasskeySetupPrompt />
        <TwoFactorReminder />
        <Box
          component="main"
          sx={{
            flexGrow: 1,
            marginTop: `${HEADER_HEIGHT.desktop}px`,
            [MQ.mobile]: { marginTop: `${HEADER_HEIGHT.mobile}px` },
            "@media print": { marginTop: 0 },
            overflow: "auto",
            padding: { xs: "26px 18px", md: "24px 36px 38px" },
          }}
        >
          <SimulatedAccountBanner />
          <Box key={pathname} sx={{ animation: `${enter} 240ms ease-out` }}>
            {children}
          </Box>
        </Box>
        <UserFooter />
      </Box>
    </SubaccountFilterProvider>
  );
}
