// src/lib/daylight.ts
"use client";

/**
 * BitFactory Daylight theme (v1.3) - design tokens for the client dashboard
 * and the client header.
 *
 * Light values are taken 1:1 from the Daylight style guide. The guide only
 * defines a light theme, but the portal has a dark-mode toggle, so a dark
 * counterpart is provided to keep that toggle working.
 */

import { createContext, useContext } from "react";
import { Geist, Inter, Manrope } from "next/font/google";
import { useTheme } from "@/app/theme-provider";

const inter = Inter({ subsets: ["latin"], display: "swap" });
const manrope = Manrope({ subsets: ["latin"], display: "swap" });
const geist = Geist({ subsets: ["latin"], display: "swap" });

/** Body / tables / navigation, then headings / big numbers (guide §1). */
export const daylightFonts = {
  body: `${inter.style.fontFamily}, Arial, sans-serif`,
  heading: `${manrope.style.fontFamily}, Arial, sans-serif`,
} as const;

/** Arctic theme (client portal): one family for text and big numbers. */
const arcticFonts = {
  body: `${geist.style.fontFamily}, system-ui, Arial, sans-serif`,
  heading: `${geist.style.fontFamily}, system-ui, Arial, sans-serif`,
} as const;

export interface DaylightPalette {
  canvas: string;
  surface: string;
  sky: string;
  brand: string;
  action: string;
  actionHover: string;
  /** Text and icons placed on an `action` fill. */
  onAction: string;
  skySoft: string;
  mint: string;
  success: string;
  amber: string;
  warning: string;
  dangerSoft: string;
  danger: string;
  text: string;
  muted: string;
  /** Secondary text on the full-colour KPI cards. */
  cardMuted: string;
  border: string;
  inputBorder: string;
  /** Slightly darker borders for the coloured KPI cards. */
  borderSky: string;
  borderMint: string;
  borderAmber: string;
  borderDanger: string;
  /** Hover fill for neutral controls / nav links. */
  hover: string;
  /** Data-table header row background (guide: "#FBFCFD" in light mode). */
  tableHead: string;
  shadow: string;
  /** Series colours for the two mining pools. */
  poolLuxor: string;
  poolBraiins: string;
  /** Marker for values aggregated across both pools (admin dashboard). */
  poolCombined: string;
  /** Single-series line charts (validated against each mode's surface). */
  chartLine: string;
}

const light: DaylightPalette = {
  canvas: "#F5F8FA",
  surface: "#FFFFFF",
  sky: "#38B6FF",
  brand: "#2491CF",
  action: "#1675A9",
  actionHover: "#126591",
  onAction: "#fff",
  skySoft: "#EAF6FE",
  mint: "#E9F7F1",
  success: "#257451",
  amber: "#FFF4DE",
  warning: "#8A5A13",
  dangerSoft: "#FFF0EF",
  danger: "#AD4840",
  text: "#414D58",
  muted: "#64727C",
  cardMuted: "#596873",
  border: "#DFE7ED",
  inputBorder: "#82939E",
  borderSky: "#CEE5F3",
  borderMint: "#CFE8DC",
  borderAmber: "#EEDDBB",
  borderDanger: "#E5B0AB",
  hover: "#F0F6F9",
  tableHead: "#FBFCFD",
  shadow: "0 4px 20px rgba(70,100,120,.035)",
  poolLuxor: "#1675A9",
  poolBraiins: "#E0A030",
  poolCombined: "#7E62B8",
  chartLine: "#1675A9",
};

const dark: DaylightPalette = {
  canvas: "#121212",
  surface: "#1E1E1E",
  sky: "#38B6FF",
  brand: "#4BB3F0",
  action: "#5CB8E8",
  actionHover: "#7CC8EF",
  onAction: "#fff",
  skySoft: "rgba(56,182,255,0.14)",
  mint: "rgba(80,190,140,0.14)",
  success: "#5FD3A0",
  amber: "rgba(255,190,80,0.14)",
  warning: "#F0C070",
  dangerSoft: "rgba(240,138,130,0.14)",
  danger: "#F08A82",
  text: "#E6EBEF",
  muted: "#9AA7B0",
  cardMuted: "#B4C0C8",
  border: "rgba(255,255,255,0.12)",
  inputBorder: "rgba(255,255,255,0.3)",
  borderSky: "rgba(56,182,255,0.25)",
  borderMint: "rgba(80,190,140,0.25)",
  borderAmber: "rgba(255,190,80,0.25)",
  borderDanger: "rgba(240,138,130,0.35)",
  hover: "rgba(255,255,255,0.06)",
  tableHead: "#242424",
  shadow: "0 4px 20px rgba(0,0,0,0.35)",
  poolLuxor: "#5CB8E8",
  poolBraiins: "#F0B34A",
  poolCombined: "#B49CE8",
  chartLine: "#3497D2",
};

/**
 * Arctic palettes: the client portal's own look. They reach a component only
 * inside <ArcticScope> (components/premium/ArcticScope.tsx), so admin,
 * franchise and print pages keep the Daylight values above.
 */
const arcticLight: DaylightPalette = {
  canvas: "#EFF4F8",
  surface: "#FFFFFF",
  sky: "#0EA5E9",
  brand: "#0284C7",
  action: "#026AA0",
  actionHover: "#025682",
  onAction: "#fff",
  skySoft: "#E3F2FB",
  mint: "#E2F5EC",
  success: "#0B7A50",
  amber: "#FFF1D6",
  warning: "#8F5500",
  dangerSoft: "#FDEBEB",
  danger: "#C22F2F",
  text: "#0B1620",
  muted: "#526577",
  cardMuted: "#46596B",
  border: "#DCE5EC",
  inputBorder: "#8296A6",
  borderSky: "#BFE0F3",
  borderMint: "#BFE6D3",
  borderAmber: "#F0D9A8",
  borderDanger: "#F0BDBD",
  hover: "#EDF4F9",
  tableHead: "#F5F9FC",
  shadow: "0 1px 2px rgba(11,32,50,.05), 0 20px 40px -30px rgba(11,32,50,.35)",
  poolLuxor: "#0284C7",
  poolBraiins: "#D98A00",
  poolCombined: "#7E62B8",
  chartLine: "#0284C7",
};

const arcticDark: DaylightPalette = {
  canvas: "#06080F",
  surface: "#0E1320",
  sky: "#38BDF8",
  brand: "#7DD3FC",
  action: "#7DD3FC",
  actionHover: "#BAE6FD",
  onAction: "#06131D",
  skySoft: "rgba(56,189,248,0.12)",
  mint: "rgba(62,207,142,0.13)",
  success: "#3ECF8E",
  amber: "rgba(245,181,68,0.13)",
  warning: "#F5B544",
  dangerSoft: "rgba(255,123,123,0.13)",
  danger: "#FF7B7B",
  text: "#F2F6FF",
  muted: "#94A3B8",
  cardMuted: "#A6B4C8",
  border: "rgba(148,190,255,0.11)",
  inputBorder: "rgba(255,255,255,0.32)",
  borderSky: "rgba(125,211,252,0.28)",
  borderMint: "rgba(62,207,142,0.26)",
  borderAmber: "rgba(245,181,68,0.28)",
  borderDanger: "rgba(255,123,123,0.32)",
  hover: "rgba(125,211,252,0.07)",
  tableHead: "#121929",
  shadow:
    "inset 0 1px 0 rgba(186,230,253,.07), 0 24px 48px -32px rgba(0,0,0,.9)",
  poolLuxor: "#38BDF8",
  poolBraiins: "#F5B544",
  poolCombined: "#B49CE8",
  chartLine: "#38BDF8",
};

/** True inside the client portal and the public pages; set by ArcticScope. */
export const ArcticContext = createContext(false);

export const RADIUS_CARD = "16px";
export const RADIUS_CONTROL = "8px";

/** Header heights: 76px top bar, 72px mobile top bar (guide §6 / preview). */
export const HEADER_HEIGHT = { desktop: 76, mobile: 72 } as const;

/** Media queries from the guide's responsive rules (§7). */
export const MQ = {
  /** Below 700px: mobile top bar + bottom navigation. */
  mobile: "@media (max-width:699.95px)",
  /** 700px and up: desktop top bar. */
  desktop: "@media (min-width:700px)",
  /** Below 960px: KPI cards go two columns, major panels stack. */
  stack: "@media (max-width:959.95px)",
  /** Below 1190px: tighter paddings / narrower side column. */
  compact: "@media (max-width:1190px)",
} as const;

/**
 * Sidebar width per breakpoint: 224px on large desktop, narrower on tablets,
 * gone below 700px (mobile top bar + bottom navigation take over).
 * `prop` is the CSS property the width drives (sidebar `width`, top bar
 * `left`, body `paddingLeft`).
 */
export const sidebarWidthStyles = (prop: string) => ({
  [prop]: "224px",
  [MQ.compact]: { [prop]: "200px" },
  [MQ.stack]: { [prop]: "180px" },
  [MQ.mobile]: { [prop]: "0px" },
});

/** Focus state from the guide: 3px solid action outline, 3px offset. */
export const focusRing = (color: string) => ({
  outline: `3px solid ${color}`,
  outlineOffset: "3px",
});

/**
 * Dark-mode filter for the BitFactory wordmark, whose navy diamond and "Bit"
 * text nearly vanish on the dark canvas. A brightness lift keeps the fine
 * interwoven lines crisp; a drop-shadow glow was tried and blurred into the
 * gaps between them. No-op in light mode.
 */
export const logoFilter = (darkMode: boolean) =>
  darkMode ? "brightness(1.7)" : "none";

export function useDaylight() {
  const { darkMode } = useTheme();
  const arctic = useContext(ArcticContext);
  if (arctic) {
    const d = darkMode ? arcticDark : arcticLight;
    return { d, darkMode, fonts: arcticFonts, arctic };
  }
  const d = darkMode ? dark : light;
  return { d, darkMode, fonts: daylightFonts, arctic };
}
