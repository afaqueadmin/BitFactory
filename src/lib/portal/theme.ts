"use client";

/** Client portal design tokens. Same shape as the Daylight tokens, so shared
 * components pick them up through DaylightOverrideContext. */

import { Manrope, Outfit } from "next/font/google";
import type { DaylightFonts, DaylightPalette } from "@/lib/daylight";

const outfit = Outfit({
  subsets: ["latin"],
  weight: ["200", "300", "400"],
  display: "swap",
});
const manrope = Manrope({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

export const portalFonts: DaylightFonts = {
  body: `${manrope.style.fontFamily}, Arial, sans-serif`,
  heading: `${outfit.style.fontFamily}, Arial, sans-serif`,
  displayWeight: 300,
};

export const portalDark: DaylightPalette = {
  canvas: "#05080F",
  surface: "#0E1422",
  sky: "#4DA3FF",
  brand: "#4DA3FF",
  action: "#4DA3FF",
  actionHover: "#7ABAFF",
  fill: "#0055AA",
  fillHover: "#0A66C2",
  skySoft: "rgba(77,163,255,0.10)",
  mint: "rgba(52,211,153,0.12)",
  success: "#34D399",
  amber: "rgba(251,191,36,0.12)",
  warning: "#FBBF24",
  dangerSoft: "rgba(248,113,113,0.12)",
  danger: "#F87171",
  text: "#F2F7FC",
  muted: "#9DB0C4",
  cardMuted: "#A9BACB",
  border: "rgba(165,185,210,0.13)",
  inputBorder: "#5A6878",
  borderSky: "rgba(120,165,215,0.22)",
  borderMint: "rgba(52,211,153,0.30)",
  borderAmber: "rgba(251,191,36,0.30)",
  borderDanger: "rgba(248,113,113,0.35)",
  hover: "rgba(255,255,255,0.05)",
  tableHead: "#131C2A",
  shadow: "0 16px 40px rgba(0,0,0,0.45)",
  poolLuxor: "#4DA3FF",
  poolBraiins: "#F0B34A",
  poolCombined: "#B49CE8",
  chartLine: "#4DA3FF",
  monoStats: true,
};

export const portalLight: DaylightPalette = {
  canvas: "#F2F6FB",
  surface: "#FFFFFF",
  sky: "#0055AA",
  brand: "#0055AA",
  action: "#0055AA",
  actionHover: "#003F80",
  fill: "#0055AA",
  fillHover: "#003F80",
  skySoft: "#E6F0FB",
  mint: "#E4F7EF",
  success: "#0B6B47",
  amber: "#FFF4DA",
  warning: "#7A4B00",
  dangerSoft: "#FDECEC",
  danger: "#B42323",
  text: "#0B1F33",
  muted: "#4F6275",
  cardMuted: "#4F6275",
  border: "#D7E2EE",
  inputBorder: "#74879B",
  borderSky: "#BBD5F0",
  borderMint: "#B5E3CF",
  borderAmber: "#EBD5A0",
  borderDanger: "#F0B9B9",
  hover: "#EDF4FC",
  tableHead: "#F6F9FD",
  shadow: "0 8px 28px rgba(0,51,102,0.07)",
  poolLuxor: "#0055AA",
  poolBraiins: "#C98A14",
  poolCombined: "#7E62B8",
  chartLine: "#0055AA",
  monoStats: true,
};

/** One soft light for the whole page, from the upper right. Cards are
 * see-through, so it runs across them instead of each having its own. */
export const pageGlow = (darkMode: boolean) =>
  darkMode
    ? "radial-gradient(85% 100% at 100% 0%, rgba(24,115,155,0.34), rgba(24,115,155,0.13) 50%, transparent)"
    : "radial-gradient(85% 100% at 100% 0%, rgba(0,110,170,0.13), rgba(0,110,170,0.05) 50%, transparent)";

export const cardSurface = (darkMode: boolean) =>
  darkMode ? "rgba(20,29,45,0.5)" : "rgba(255,255,255,0.68)";

/** The hero and sidebar stay near-black in both modes. */
export const deepBlue = {
  gradient:
    "radial-gradient(26% 150% at 100% 0%, rgba(30,100,135,0.45), transparent), linear-gradient(180deg, #141B2B, #0D131F 55%)",
  sidebar:
    "radial-gradient(340px 260px at 0 0, rgba(34,120,155,0.20), transparent), #0A0F15",
  text: "#F2F7FC",
  muted: "#B4C6D9",
  accent: "#7ABAFF",
  border: "rgba(165,185,210,0.15)",
  hover: "rgba(255,255,255,0.06)",
  active: "rgba(56,160,205,0.18)",
  activeGradient: "linear-gradient(100deg, #152F3F, #0E2332)",
  activeBorder: "rgba(86,180,220,0.38)",
} as const;

export const portalPalette = (darkMode: boolean) =>
  darkMode ? portalDark : portalLight;

export const nameGradient = (darkMode: boolean) =>
  darkMode
    ? "linear-gradient(95deg, #7DD3FC 0%, #7CB8FB 55%, #818CF8 100%)"
    : "linear-gradient(95deg, #0055AA 0%, #0B6FD1 100%)";
