"use client";

/** Navigation tree shared by the desktop sidebar and the mobile drawer. */

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Box, ButtonBase, Collapse } from "@mui/material";
import HomeOutlinedIcon from "@mui/icons-material/HomeOutlined";
import MemoryOutlinedIcon from "@mui/icons-material/MemoryOutlined";
import AccountBalanceWalletOutlinedIcon from "@mui/icons-material/AccountBalanceWalletOutlined";
import InsightsOutlinedIcon from "@mui/icons-material/InsightsOutlined";
import SupportAgentOutlinedIcon from "@mui/icons-material/SupportAgentOutlined";
import GroupsOutlinedIcon from "@mui/icons-material/GroupsOutlined";
import ExpandMoreRoundedIcon from "@mui/icons-material/ExpandMoreRounded";
import { isGuildRole, isReadOnlyRole } from "@/lib/customerRoles";
import { focusRing, useDaylight } from "@/lib/daylight";
import { deepBlue } from "@/lib/portal/theme";

export interface NavLeaf {
  href: string;
  label: string;
}

interface NavEntry {
  id: string;
  label: string;
  icon: React.ReactNode;
  href?: string;
  children?: NavLeaf[];
}

const HOME: NavEntry = {
  id: "home",
  label: "Home",
  icon: <HomeOutlinedIcon />,
  href: "/dashboard",
};
const GUILD: NavEntry = {
  id: "guild",
  label: "Guild",
  icon: <GroupsOutlinedIcon />,
  href: "/guild",
};
const HOSTING: NavEntry = {
  id: "hosting",
  label: "Hosting",
  icon: <MemoryOutlinedIcon />,
  children: [
    { href: "/miners", label: "Miners" },
    { href: "/repair-charges", label: "Repair Charges" },
  ],
};
const BILLING: NavEntry = {
  id: "billing",
  label: "Billing",
  icon: <AccountBalanceWalletOutlinedIcon />,
  children: [
    { href: "/wallet", label: "Wallet" },
    { href: "/transaction", label: "Transactions" },
    { href: "/invoices", label: "Invoices" },
  ],
};
const MARKET: NavEntry = {
  id: "market",
  label: "Market & tools",
  icon: <InsightsOutlinedIcon />,
  children: [
    { href: "/btc-price-history", label: "BTC Price History" },
    { href: "/btc-price-predictor", label: "BTC Market Sentiments" },
    { href: "/btc-price-forecast", label: "BTC Price Predictor" },
    { href: "/hashprice-history", label: "Hash Rewards" },
    { href: "/payback-analysis", label: "Payback Analysis" },
  ],
};
const TICKET_LINKS: NavLeaf[] = [
  { href: "/support/new", label: "New Ticket" },
  { href: "/support", label: "My Tickets" },
];
const FAQ: NavLeaf = { href: "/faq", label: "FAQ" };

const OTHER_PAGES: NavLeaf[] = [
  { href: "/account-settings", label: "Account Settings" },
  { href: "/security-setting", label: "Security Settings" },
];

function navEntries(role?: string | null): NavEntry[] {
  return [
    HOME,
    ...(isGuildRole(role) ? [GUILD] : []),
    HOSTING,
    BILLING,
    MARKET,
    {
      id: "support",
      label: "Support",
      icon: <SupportAgentOutlinedIcon />,
      children: isReadOnlyRole(role) ? [FAQ] : [...TICKET_LINKS, FAQ],
    },
  ];
}

const matches = (pathname: string | null, href: string) =>
  pathname === href ||
  (!!pathname?.startsWith(`${href}/`) && pathname !== "/support/new");

export function currentPageLabel(pathname: string | null) {
  const leaves = [HOME, GUILD, HOSTING, BILLING, MARKET].flatMap(
    (e) => e.children ?? [{ href: e.href!, label: e.label }],
  );
  return (
    [...leaves, ...TICKET_LINKS, FAQ, ...OTHER_PAGES].find((l) =>
      matches(pathname, l.href),
    )?.label ?? "Home"
  );
}

export function trackTab(href: string, label: string) {
  fetch("/api/activity/tab-visit", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tabKey: href.replace(/^\//, ""), tabName: label }),
  }).catch(() => {});
}

export default function PortalNav({
  role,
  unpaidCount,
  touch = false,
  onNavigate,
}: {
  role?: string | null;
  unpaidCount: number;
  /** Larger rows for the drawer. */
  touch?: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const { d, fonts } = useDaylight();
  const [toggled, setToggled] = useState<Record<string, boolean>>({});

  const rowSx = (active: boolean) => ({
    display: "flex",
    width: "100%",
    justifyContent: "flex-start",
    alignItems: "center",
    gap: "11px",
    minHeight: touch ? 46 : 40,
    px: "12px",
    borderRadius: "10px",
    fontFamily: fonts.body,
    fontSize: 13.5,
    fontWeight: active ? 600 : 500,
    textAlign: "left",
    color: active ? "#fff" : deepBlue.muted,
    bgcolor: active ? deepBlue.active : "transparent",
    backgroundImage: active ? deepBlue.activeGradient : "none",
    boxShadow: active ? `inset 0 0 0 1px ${deepBlue.activeBorder}` : "none",
    transition: "background-color .2s, color .2s",
    "&:hover": {
      bgcolor: active ? deepBlue.active : deepBlue.hover,
      color: "#fff",
    },
    "&:focus-visible": { ...focusRing(d.action), outlineOffset: "-2px" },
    "& > svg": { fontSize: 20, flexShrink: 0 },
  });

  const go = (link: NavLeaf) => () => {
    trackTab(link.href, link.label);
    onNavigate?.();
  };

  return (
    <Box
      component="ul"
      sx={{ listStyle: "none", m: 0, p: 0, display: "grid", gap: "3px" }}
    >
      {navEntries(role).map((entry) => {
        if (entry.href) {
          const active = matches(pathname, entry.href);
          return (
            <li key={entry.id}>
              <ButtonBase
                component={Link}
                href={entry.href}
                aria-current={active ? "page" : undefined}
                onClick={go({ href: entry.href, label: entry.label })}
                sx={rowSx(active)}
              >
                {entry.icon}
                {entry.label}
              </ButtonBase>
            </li>
          );
        }
        const children = entry.children ?? [];
        const holdsCurrent = children.some((c) => matches(pathname, c.href));
        const open =
          toggled[entry.id] ?? (holdsCurrent || entry.id !== "market");
        const listId = `${touch ? "drawer" : "side"}-nav-${entry.id}`;
        return (
          <li key={entry.id}>
            <ButtonBase
              aria-expanded={open}
              aria-controls={listId}
              onClick={() =>
                setToggled((prev) => ({ ...prev, [entry.id]: !open }))
              }
              sx={{ ...rowSx(false), ...(holdsCurrent && { color: "#fff" }) }}
            >
              {entry.icon}
              {entry.label}
              <ExpandMoreRoundedIcon
                aria-hidden
                sx={{
                  ml: "auto",
                  transition: "transform .2s",
                  transform: open ? "none" : "rotate(-90deg)",
                }}
              />
            </ButtonBase>
            <Collapse in={open} timeout={200} unmountOnExit>
              <Box
                component="ul"
                id={listId}
                sx={{
                  listStyle: "none",
                  m: "2px 0 4px 21px",
                  p: "0 0 0 10px",
                  borderLeft: `1px solid ${deepBlue.border}`,
                }}
              >
                {children.map((link) => {
                  const active = matches(pathname, link.href);
                  return (
                    <li key={link.href}>
                      <ButtonBase
                        component={Link}
                        href={link.href}
                        aria-current={active ? "page" : undefined}
                        onClick={go(link)}
                        sx={{
                          ...rowSx(active),
                          minHeight: touch ? 44 : 34,
                          py: "6px",
                          lineHeight: 1.35,
                          fontSize: 13,
                        }}
                      >
                        {link.label}
                        {link.href === "/invoices" && unpaidCount > 0 && (
                          <Box
                            component="span"
                            aria-label={`${unpaidCount} unpaid`}
                            sx={{
                              ml: "auto",
                              minWidth: 20,
                              px: "6px",
                              borderRadius: 99,
                              bgcolor: deepBlue.active,
                              color: "#fff",
                              fontSize: 11,
                              fontWeight: 600,
                              lineHeight: "18px",
                              textAlign: "center",
                            }}
                          >
                            {unpaidCount}
                          </Box>
                        )}
                      </ButtonBase>
                    </li>
                  );
                })}
              </Box>
            </Collapse>
          </li>
        );
      })}
    </Box>
  );
}
