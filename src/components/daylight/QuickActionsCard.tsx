"use client";

/** Shortcuts to existing client pages, shown beside Factory Status. */

import React from "react";
import { Box, Typography } from "@mui/material";
import AccountBalanceWalletOutlinedIcon from "@mui/icons-material/AccountBalanceWalletOutlined";
import ReceiptLongOutlinedIcon from "@mui/icons-material/ReceiptLongOutlined";
import SwapHorizOutlinedIcon from "@mui/icons-material/SwapHorizOutlined";
import SupportAgentOutlinedIcon from "@mui/icons-material/SupportAgentOutlined";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";
import Link from "next/link";
import { focusRing, useDaylight } from "@/lib/daylight";

export default function QuickActionsCard({
  canUseSupport,
}: {
  /** View-only accounts have no support tickets. */
  canUseSupport: boolean;
}) {
  const { d, fonts } = useDaylight();
  const actions = [
    {
      href: "/wallet",
      label: "Open wallet",
      Icon: AccountBalanceWalletOutlinedIcon,
    },
    {
      href: "/invoices",
      label: "View invoices",
      Icon: ReceiptLongOutlinedIcon,
    },
    {
      href: "/transaction",
      label: "Transactions",
      Icon: SwapHorizOutlinedIcon,
    },
    ...(canUseSupport
      ? [
          {
            href: "/support",
            label: "Get support",
            Icon: SupportAgentOutlinedIcon,
          },
        ]
      : []),
  ];

  return (
    <Box
      component="section"
      aria-label="Quick actions"
      className="bf-card"
      sx={{
        display: "flex",
        flexDirection: "column",
        gap: "10px",
        minWidth: 0,
        p: { xs: "19px 18px", sm: "23px 24px" },
        bgcolor: d.surface,
        border: `1px solid ${d.border}`,
        boxShadow: d.shadow,
        fontFamily: fonts.body,
      }}
    >
      <Typography component="h2" className="bf-eyebrow" sx={{ mb: "4px" }}>
        Quick actions
      </Typography>
      {actions.map(({ href, label, Icon }) => (
        <Box
          key={href}
          component={Link}
          href={href}
          sx={{
            display: "flex",
            alignItems: "center",
            gap: "12px",
            minHeight: 56,
            px: "14px",
            border: `1px solid ${d.border}`,
            borderRadius: "11px",
            fontSize: 13.5,
            fontWeight: 600,
            color: d.text,
            textDecoration: "none",
            "&:hover": { bgcolor: d.hover, borderColor: d.borderSky },
            "&:focus-visible": focusRing(d.action),
          }}
        >
          <Box
            aria-hidden
            sx={{
              display: "grid",
              placeItems: "center",
              width: 34,
              height: 34,
              borderRadius: "10px",
              bgcolor: d.skySoft,
              color: d.action,
            }}
          >
            <Icon sx={{ fontSize: 19 }} />
          </Box>
          <Box component="span" sx={{ flex: 1 }}>
            {label}
          </Box>
          <ChevronRightRoundedIcon
            aria-hidden
            sx={{ fontSize: 18, color: d.muted }}
          />
        </Box>
      ))}
    </Box>
  );
}
