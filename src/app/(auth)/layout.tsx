"use client";

import React from "react";
import { Box } from "@mui/material";
import { usePathname } from "next/navigation";
import AppBarComponent from "@/components/AppBar";
import UserFooter from "@/components/UserFooter";
import PasskeySetupPrompt from "@/components/PasskeySetupPrompt";
import TwoFactorReminder from "@/components/TwoFactorReminder";
import SimulatedAccountBanner from "@/components/SimulatedAccountBanner";
import { useAuth } from "@/lib/contexts/auth-context";
import { SubaccountFilterProvider } from "@/lib/contexts/subaccountFilter-context";
import { useTheme } from "@/app/theme-provider";
import ArcticScope from "@/components/premium/ArcticScope";
import { HEADER_HEIGHT, MQ } from "@/lib/daylight";

/** The sidebar group a page belongs to, shown above its heading. */
function sectionFor(pathname: string | null) {
  const starts = (...paths: string[]) =>
    paths.some((p) => pathname === p || pathname?.startsWith(`${p}/`));
  if (starts("/btc-price-history", "/btc-price-forecast")) return "Market";
  if (starts("/hashprice-history", "/payback-analysis")) return "Market";
  if (starts("/support", "/faq")) return "Support";
  if (starts("/account-settings", "/security-setting")) return "Account";
  return "Hosting";
}

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <ArcticScope>
      <AuthShell>{children}</AuthShell>
    </ArcticScope>
  );
}

function AuthShell({ children }: { children: React.ReactNode }) {
  // This will throw if not within AuthProvider or ThemeProvider, which is what we want
  useAuth();
  useTheme();
  const pathname = usePathname();

  // The Daylight page treatment (pale canvas, guide padding) is currently
  // rolled out on the client dashboard, miners, wallet, transaction,
  // invoices, BTC price history, BTC price predictor, hashprice history, payback analysis,
  // repair charges, account settings, security settings, support and FAQ pages; other client
  // pages keep their existing look and only pick up the new header.
  const isDaylightPage =
    pathname === "/dashboard" ||
    pathname === "/miners" ||
    pathname === "/wallet" ||
    pathname === "/transaction" ||
    pathname === "/invoices" ||
    pathname === "/btc-price-history" ||
    pathname === "/btc-price-forecast" ||
    pathname === "/hashprice-history" ||
    pathname === "/payback-analysis" ||
    pathname === "/repair-charges" ||
    pathname === "/account-settings" ||
    pathname === "/security-setting" ||
    pathname === "/support" ||
    pathname === "/faq" ||
    pathname === "/guild" ||
    (pathname?.startsWith("/support/") ?? false) ||
    (pathname?.startsWith("/invoices/") ?? false);

  return (
    <SubaccountFilterProvider>
      <Box
        sx={{
          display: "flex",
          flexDirection: "column",
          minHeight: "100vh",
        }}
      >
        <AppBarComponent />
        <PasskeySetupPrompt />
        <TwoFactorReminder />
        <Box
          component="main"
          className="bf-main"
          sx={{
            flexGrow: 1,
            // Clear the fixed header: 76px top bar, 72px mobile top bar.
            marginTop: `${HEADER_HEIGHT.desktop}px`,
            [MQ.mobile]: { marginTop: `${HEADER_HEIGHT.mobile}px` },
            overflow: "auto",
            padding: isDaylightPage
              ? { xs: "24px 18px", md: "32px 36px" }
              : "clamp(12px, 5vw, 24px)",
          }}
        >
          <SimulatedAccountBanner />
          {/* The dashboard places its own label under the status banner. */}
          {pathname !== "/dashboard" && (
            <p
              className="bf-eyebrow"
              style={{ maxWidth: 1600, margin: "0 auto 8px" }}
            >
              {sectionFor(pathname)}
            </p>
          )}
          {children}
        </Box>
        <UserFooter />
      </Box>
    </SubaccountFilterProvider>
  );
}
