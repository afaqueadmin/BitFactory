"use client";

/**
 * Client navigation.
 *
 * - >= 700px: fixed blue sidebar plus a slim top bar. The page is shifted
 *   right with a body padding so pages keep their own layout.
 * - < 700px: mobile top bar plus bottom navigation; "Menu" opens the drawer.
 */

import React, { useState } from "react";
import {
  AppBar,
  Box,
  ButtonBase,
  Checkbox,
  CircularProgress,
  Divider,
  Drawer,
  GlobalStyles,
  IconButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Switch,
  Toolbar,
} from "@mui/material";
import MenuRoundedIcon from "@mui/icons-material/MenuRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import AccountCircle from "@mui/icons-material/AccountCircle";
import CheckIcon from "@mui/icons-material/Check";
import AccountTreeOutlinedIcon from "@mui/icons-material/AccountTreeOutlined";
import DarkModeIcon from "@mui/icons-material/DarkModeOutlined";
import LightModeIcon from "@mui/icons-material/LightModeOutlined";
import HomeOutlinedIcon from "@mui/icons-material/HomeOutlined";
import MemoryOutlinedIcon from "@mui/icons-material/MemoryOutlined";
import AccountBalanceWalletOutlinedIcon from "@mui/icons-material/AccountBalanceWalletOutlined";
import ReceiptLongOutlinedIcon from "@mui/icons-material/ReceiptLongOutlined";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import type { Invoice } from "@prisma/client";
import { isReadOnlyRole } from "@/lib/customerRoles";
import RelationshipManagerCard from "@/components/daylight/RelationshipManagerCard";
import { usePortal } from "@/components/portal/PortalProvider";
import PortalNav, {
  currentPageLabel,
  trackTab,
} from "@/components/portal/PortalNav";
import { useRelationshipManager } from "@/lib/hooks/useRelationshipManager";
import { useAuth } from "@/lib/contexts/auth-context";
import { useSubaccountFilter } from "@/lib/contexts/subaccountFilter-context";
import { useUser } from "@/lib/hooks/useUser";
import { useTheme } from "@/app/theme-provider";
import {
  DaylightOverrideContext,
  HEADER_HEIGHT,
  MQ,
  focusRing,
  sidebarWidthStyles,
  useDaylight,
} from "@/lib/daylight";
import { deepBlue, portalDark, portalFonts } from "@/lib/portal/theme";

const BOTTOM_NAV_HEIGHT = 72;
const SAFE_BOTTOM = "env(safe-area-inset-bottom, 0px)";

/** The sidebar and drawer are deep blue in light mode too. */
const DEEP_BLUE_SCOPE = { d: portalDark, fonts: portalFonts };

const MOBILE_TABS = [
  { href: "/dashboard", label: "Home", icon: <HomeOutlinedIcon /> },
  { href: "/miners", label: "Miners", icon: <MemoryOutlinedIcon /> },
  {
    href: "/wallet",
    label: "Wallet",
    icon: <AccountBalanceWalletOutlinedIcon />,
  },
  { href: "/invoices", label: "Invoices", icon: <ReceiptLongOutlinedIcon /> },
];

const getInitials = (name?: string | null) => {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  const first = parts[0][0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1][0] ?? "") : "";
  return (first + last).toUpperCase();
};

export default function AppBarComponent() {
  const { darkMode, toggleDarkMode } = useTheme();
  const { d, fonts } = useDaylight();
  const { animations, setAnimations, reducedMotion, snow, setSnow } =
    usePortal();
  const [anchorEl, setAnchorEl] = useState<null | HTMLElement>(null);
  const [subaccountAnchorEl, setSubaccountAnchorEl] =
    useState<null | HTMLElement>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const { logout } = useAuth();
  const {
    available: availableSubaccounts,
    selected: selectedSubaccounts,
    setSelected: setSelectedSubaccounts,
  } = useSubaccountFilter();
  const pathname = usePathname();

  const { user } = useUser();
  const { rm } = useRelationshipManager();

  const { data: invoicesData } = useQuery<{ invoices: Invoice[] }>({
    queryKey: ["invoices-unread", user?.id],
    queryFn: async () => {
      if (!user?.id) return { invoices: [] };
      const res = await fetch(
        `/api/accounting/invoices?customerId=${user.id}`,
        {
          method: "GET",
          credentials: "include",
        },
      );
      if (!res.ok) throw new Error("Failed to fetch invoices");
      return res.json();
    },
    enabled: !!user?.id,
    staleTime: 60 * 1000,
  });

  const unpaidCount =
    invoicesData?.invoices?.filter((inv: Invoice) => inv.status !== "PAID")
      .length || 0;

  const closeMenu = () => setAnchorEl(null);
  const closeMobileNav = () => setMobileNavOpen(false);

  const toggleSubaccount = (authKey: string) => {
    if (selectedSubaccounts === "all") {
      setSelectedSubaccounts([authKey]);
      return;
    }
    const isSelected = selectedSubaccounts.includes(authKey);
    if (isSelected && selectedSubaccounts.length === 1) return; // keep at least one selected
    const next = isSelected
      ? selectedSubaccounts.filter((k) => k !== authKey)
      : [...selectedSubaccounts, authKey];
    setSelectedSubaccounts(
      next.length === availableSubaccounts.length ? "all" : next,
    );
  };

  const handleLogout = async () => {
    try {
      setIsLoggingOut(true);
      await logout();
    } catch (error) {
      console.error("Logout failed:", error);
    } finally {
      setIsLoggingOut(false);
      closeMenu();
    }
  };

  const isActive = (href: string) =>
    pathname === href || pathname?.startsWith(`${href}/`);

  const initials = getInitials(user?.name);
  // Guildmembers are view-only: no support tickets.
  const canUseSupport = !isReadOnlyRole(user?.role);

  const iconBtnSx = {
    width: 42,
    height: 42,
    border: `1px solid ${d.border}`,
    borderRadius: "11px",
    color: d.muted,
    transition: "background-color .2s, color .2s",
    "&:hover": { bgcolor: d.hover, color: d.text },
    "&:focus-visible": focusRing(d.action),
    [MQ.mobile]: { width: 44, height: 44 },
  } as const;

  const menuPaperSx = {
    mt: 1,
    minWidth: 230,
    border: `1px solid ${d.border}`,
    bgcolor: d.surface,
    "& .MuiMenuItem-root": { minHeight: 44, px: 2, color: d.text },
  } as const;

  /** The source image has generous transparent padding, so "cover" crops it
   * to sit snugly in the given box. */
  const logo = (width: number, height: number, onDark: boolean) => (
    <Box sx={{ position: "relative", width, height, maxWidth: "100%" }}>
      <Image
        src="/BitfactoryLogo.webp"
        alt="BitFactory Logo"
        fill
        priority
        sizes={`${width}px`}
        style={{
          objectFit: "cover",
          filter: onDark ? "brightness(2.4) saturate(.8)" : "none",
        }}
      />
    </Box>
  );

  const userCard = (
    <Box
      sx={{
        display: "flex",
        alignItems: "center",
        gap: "11px",
        p: "11px 12px",
        mb: "18px",
        bgcolor: "rgba(255,255,255,0.03)",
        border: `1px solid ${deepBlue.border}`,
        borderRadius: "12px",
        minWidth: 0,
      }}
    >
      <Box
        aria-hidden
        sx={{
          display: "grid",
          placeItems: "center",
          flexShrink: 0,
          width: 34,
          height: 34,
          borderRadius: "50%",
          bgcolor: "#0055AA",
          color: "#fff",
          fontSize: 12,
          fontWeight: 600,
          boxShadow: "none",
        }}
      >
        {initials || <AccountCircle fontSize="small" />}
      </Box>
      <Box
        sx={{
          minWidth: 0,
          "& > div": {
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          },
        }}
      >
        <Box sx={{ fontSize: 13, fontWeight: 600, color: deepBlue.text }}>
          {user?.name || "Client account"}
        </Box>
        <Box sx={{ fontSize: 11, color: deepBlue.muted }}>
          {user?.email ?? ""}
        </Box>
      </Box>
    </Box>
  );

  return (
    <>
      {/* Make room for the sidebar, or for the bottom navigation on phones. */}
      <GlobalStyles
        styles={{
          body: sidebarWidthStyles("paddingLeft"),
          [MQ.mobile]: {
            body: {
              paddingBottom: `calc(${BOTTOM_NAV_HEIGHT}px + ${SAFE_BOTTOM})`,
            },
          },
          "@media print": { body: { paddingLeft: "0 !important" } },
        }}
      />

      <DaylightOverrideContext.Provider value={DEEP_BLUE_SCOPE}>
        <Box
          component="aside"
          aria-label="Sidebar"
          sx={{
            position: "fixed",
            top: 0,
            bottom: 0,
            left: 0,
            display: "flex",
            flexDirection: "column",
            ...sidebarWidthStyles("width"),
            [MQ.mobile]: { display: "none" },
            "@media print": { display: "none" },
            overflowY: "auto",
            scrollbarWidth: "none",
            "&::-webkit-scrollbar": { display: "none" },
            p: "22px 12px 14px",
            background: deepBlue.sidebar,
            borderRight: `1px solid ${deepBlue.border}`,
            zIndex: 1202,
            fontFamily: fonts.body,
            color: deepBlue.text,
          }}
        >
          <Link
            href="/dashboard"
            aria-label="BitFactory home"
            style={{ display: "block", padding: "0 4px", marginBottom: 18 }}
          >
            {logo(168, 52, true)}
          </Link>
          {userCard}
          <Box component="nav" aria-label="Primary">
            <PortalNav role={user?.role} unpaidCount={unpaidCount} />
          </Box>
          <Box sx={{ mt: "auto", pt: "18px" }}>
            <RelationshipManagerCard compact />
            <Box sx={{ px: "12px", fontSize: 11, color: deepBlue.muted }}>
              © {new Date().getFullYear()} BitFactory
            </Box>
          </Box>
        </Box>
      </DaylightOverrideContext.Provider>

      <AppBar
        position="fixed"
        elevation={0}
        sx={{
          zIndex: 1201,
          ...sidebarWidthStyles("left"),
          right: 0,
          width: "auto",
          borderRadius: 0,
          border: 0,
          backgroundColor: darkMode
            ? "rgba(10,15,21,0.94)"
            : "rgba(255,255,255,0.95)",
          color: d.text,
          borderBottom: `1px solid ${d.border}`,
          boxShadow: "none",
          fontFamily: fonts.body,
          "@media print": { display: "none" },
        }}
      >
        <Toolbar
          disableGutters
          sx={{
            height: HEADER_HEIGHT.mobile,
            minHeight: HEADER_HEIGHT.mobile,
            px: "18px",
            gap: 1.25,
            [MQ.desktop]: {
              height: HEADER_HEIGHT.desktop,
              minHeight: HEADER_HEIGHT.desktop,
              px: "24px",
            },
            "@media (min-width:1191px)": { px: "36px" },
          }}
        >
          <Box
            sx={{
              display: "block",
              [MQ.desktop]: { display: "none" },
              flexShrink: 0,
            }}
          >
            <Link
              href="/dashboard"
              aria-label="BitFactory home"
              style={{ display: "block" }}
            >
              {logo(132, 40, darkMode)}
            </Link>
          </Box>

          <Box
            component="nav"
            aria-label="Breadcrumb"
            sx={{
              display: "none",
              [MQ.desktop]: { display: "flex" },
              alignItems: "center",
              gap: "12px",
              fontSize: 13,
              color: d.muted,
              minWidth: 0,
            }}
          >
            <span>BitFactory</span>
            <span aria-hidden>/</span>
            <Box component="span" aria-current="page" sx={{ color: d.text }}>
              {currentPageLabel(pathname)}
            </Box>
          </Box>

          <Box sx={{ flexGrow: 1 }} />

          {/* Only for CLIENT users with more than one Luxor subaccount. */}
          {user?.role === "CLIENT" && availableSubaccounts.length > 1 && (
            <>
              <IconButton
                onClick={(e) => setSubaccountAnchorEl(e.currentTarget)}
                aria-label="Filter by subaccount"
                aria-haspopup="menu"
                aria-expanded={Boolean(subaccountAnchorEl)}
                sx={iconBtnSx}
              >
                <AccountTreeOutlinedIcon />
              </IconButton>
              <Menu
                anchorEl={subaccountAnchorEl}
                open={Boolean(subaccountAnchorEl)}
                onClose={() => setSubaccountAnchorEl(null)}
                slotProps={{ paper: { sx: menuPaperSx } }}
              >
                <MenuItem onClick={() => setSelectedSubaccounts("all")} dense>
                  <ListItemIcon>
                    {selectedSubaccounts === "all" && (
                      <CheckIcon fontSize="small" />
                    )}
                  </ListItemIcon>
                  <ListItemText>All subaccounts</ListItemText>
                </MenuItem>
                {availableSubaccounts.map((sub) => (
                  <MenuItem
                    key={sub.authKey}
                    onClick={() => toggleSubaccount(sub.authKey)}
                    dense
                  >
                    <ListItemIcon>
                      <Checkbox
                        edge="start"
                        size="small"
                        checked={
                          selectedSubaccounts === "all" ||
                          selectedSubaccounts.includes(sub.authKey)
                        }
                        tabIndex={-1}
                        disableRipple
                      />
                    </ListItemIcon>
                    <ListItemText>{sub.authKey}</ListItemText>
                  </MenuItem>
                ))}
              </Menu>
            </>
          )}

          <IconButton
            onClick={toggleDarkMode}
            aria-label={
              darkMode ? "Switch to light mode" : "Switch to dark mode"
            }
            sx={iconBtnSx}
          >
            {darkMode ? <LightModeIcon /> : <DarkModeIcon />}
          </IconButton>

          <IconButton
            onClick={(e) => setAnchorEl(e.currentTarget)}
            aria-label="Account menu"
            aria-haspopup="menu"
            aria-expanded={Boolean(anchorEl)}
            sx={{
              ...iconBtnSx,
              borderRadius: "50%",
              bgcolor: d.skySoft,
              color: d.action,
              fontFamily: fonts.body,
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            {initials || <AccountCircle />}
          </IconButton>

          <Menu
            anchorEl={anchorEl}
            open={Boolean(anchorEl)}
            onClose={closeMenu}
            slotProps={{ paper: { sx: menuPaperSx } }}
          >
            {/* Phones have no sidebar, so the RM card leads the menu. */}
            {rm && (
              <Box
                sx={{
                  display: "none",
                  [MQ.mobile]: { display: "block" },
                  minWidth: 260,
                  p: "4px 4px 0",
                  mb: "4px",
                  borderBottom: `1px solid ${d.border}`,
                }}
              >
                <RelationshipManagerCard compact />
              </Box>
            )}
            {user?.role === "FRANCHISEE" && (
              <MenuItem
                component={Link}
                href="/franchise/dashboard"
                onClick={closeMenu}
              >
                Franchise Dashboard
              </MenuItem>
            )}
            <MenuItem
              component={Link}
              href="/account-settings"
              onClick={closeMenu}
            >
              Account Settings
            </MenuItem>
            <MenuItem
              component={Link}
              href="/security-setting"
              onClick={closeMenu}
            >
              Security Settings
            </MenuItem>
            {canUseSupport && (
              <MenuItem component={Link} href="/support" onClick={closeMenu}>
                Support
              </MenuItem>
            )}
            <Divider />
            <MenuItem
              role="menuitemcheckbox"
              aria-checked={animations && !reducedMotion}
              disabled={reducedMotion}
              onClick={() => setAnimations(!animations)}
            >
              <ListItemText
                secondary={
                  reducedMotion ? "Off in your device settings" : undefined
                }
              >
                Animations
              </ListItemText>
              <Switch
                size="small"
                checked={animations && !reducedMotion}
                tabIndex={-1}
                slotProps={{ input: { "aria-hidden": true } }}
              />
            </MenuItem>
            <MenuItem
              role="menuitemcheckbox"
              aria-checked={snow}
              disabled={reducedMotion || !animations}
              onClick={() => setSnow(!snow)}
            >
              <ListItemText>Snow on Home</ListItemText>
              <Switch
                size="small"
                checked={snow}
                tabIndex={-1}
                slotProps={{ input: { "aria-hidden": true } }}
              />
            </MenuItem>
            <Divider />
            <MenuItem
              onClick={handleLogout}
              disabled={isLoggingOut}
              sx={{ gap: 1 }}
            >
              {isLoggingOut ? (
                <>
                  <CircularProgress size={16} />
                  Signing Out...
                </>
              ) : (
                "Sign Out"
              )}
            </MenuItem>
          </Menu>
        </Toolbar>
      </AppBar>

      <Drawer
        anchor="left"
        open={mobileNavOpen}
        onClose={closeMobileNav}
        // Above the header (1201) and sidebar (1202).
        sx={{ zIndex: 1300 }}
        slotProps={{
          paper: {
            sx: {
              width: "100%",
              maxWidth: 300,
              borderRadius: 0,
              background: deepBlue.sidebar,
              color: deepBlue.text,
              borderRight: `1px solid ${deepBlue.border}`,
              fontFamily: fonts.body,
            },
          },
        }}
      >
        <DaylightOverrideContext.Provider value={DEEP_BLUE_SCOPE}>
          <Box
            sx={{
              px: 2,
              height: HEADER_HEIGHT.mobile,
              flexShrink: 0,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <Link
              href="/dashboard"
              onClick={closeMobileNav}
              aria-label="BitFactory home"
              style={{ display: "block" }}
            >
              {logo(132, 40, true)}
            </Link>
            <IconButton
              onClick={closeMobileNav}
              aria-label="Close navigation menu"
              sx={{
                ...iconBtnSx,
                color: deepBlue.text,
                borderColor: deepBlue.border,
              }}
            >
              <CloseRoundedIcon />
            </IconButton>
          </Box>
          <Box
            component="nav"
            aria-label="All pages"
            sx={{ p: 1.5, overflowY: "auto" }}
          >
            {userCard}
            <PortalNav
              role={user?.role}
              unpaidCount={unpaidCount}
              touch
              onNavigate={closeMobileNav}
            />
            <Box sx={{ mt: "18px" }}>
              <RelationshipManagerCard compact />
            </Box>
          </Box>
        </DaylightOverrideContext.Provider>
      </Drawer>

      <Box
        component="nav"
        aria-label="Quick navigation"
        sx={{
          display: "none",
          [MQ.mobile]: { display: "flex" },
          "@media print": { display: "none" },
          position: "fixed",
          left: 0,
          right: 0,
          bottom: 0,
          height: `calc(${BOTTOM_NAV_HEIGHT}px + ${SAFE_BOTTOM})`,
          pb: SAFE_BOTTOM,
          bgcolor: d.surface,
          borderTop: `1px solid ${d.border}`,
          // Above page content, below the drawer/menus (which sit at 1300+).
          zIndex: 1200,
          justifyContent: "space-around",
        }}
      >
        {MOBILE_TABS.map((tab) => {
          const active = isActive(tab.href);
          return (
            <ButtonBase
              key={tab.href}
              component={Link}
              href={tab.href}
              aria-current={active ? "page" : undefined}
              onClick={() => trackTab(tab.href, tab.label)}
              sx={{
                flex: 1,
                flexDirection: "column",
                gap: "4px",
                fontFamily: fonts.body,
                fontSize: 11,
                fontWeight: active ? 600 : 500,
                color: active ? d.action : d.muted,
                boxShadow: active ? `inset 0 2px 0 ${d.action}` : "none",
                "&:focus-visible": {
                  ...focusRing(d.action),
                  outlineOffset: "-3px",
                },
              }}
            >
              <Box sx={{ position: "relative", display: "flex" }}>
                {tab.icon}
                {tab.href === "/invoices" && unpaidCount > 0 && (
                  <Box
                    component="span"
                    aria-label={`${unpaidCount} unpaid`}
                    sx={{
                      position: "absolute",
                      top: -5,
                      right: -11,
                      minWidth: 17,
                      px: "4px",
                      borderRadius: 99,
                      bgcolor: d.fill,
                      color: "#fff",
                      fontSize: 10,
                      fontWeight: 600,
                      lineHeight: "16px",
                      textAlign: "center",
                    }}
                  >
                    {unpaidCount}
                  </Box>
                )}
              </Box>
              {tab.label}
            </ButtonBase>
          );
        })}
        <ButtonBase
          onClick={() => setMobileNavOpen(true)}
          aria-label="Open navigation menu"
          aria-haspopup="dialog"
          sx={{
            flex: 1,
            flexDirection: "column",
            gap: "4px",
            fontFamily: fonts.body,
            fontSize: 11,
            fontWeight: 500,
            color: d.muted,
            "&:focus-visible": {
              ...focusRing(d.action),
              outlineOffset: "-3px",
            },
          }}
        >
          <MenuRoundedIcon />
          Menu
        </ButtonBase>
      </Box>
    </>
  );
}
