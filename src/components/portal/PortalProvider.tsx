"use client";

/** Theme, motion and background for the client portal. Everything here is
 * scoped to the routes that mount it; admin and franchise pages never do. */

import React from "react";
import { GlobalStyles } from "@mui/material";
import { ThemeProvider, createTheme } from "@mui/material/styles";
import { ThemeContext } from "@/app/theme-provider";
import { DaylightOverrideContext } from "@/lib/daylight";
import { buildDaylightMuiTheme } from "@/components/daylight/DaylightMuiScope";
import { pageGlow, portalFonts, portalPalette } from "@/lib/portal/theme";
import { PORTAL_COOKIES, PortalPrefs } from "@/lib/portal/prefs";

interface PortalContextValue {
  /** False when switched off here or by the device's reduced-motion setting. */
  motion: boolean;
  animations: boolean;
  reducedMotion: boolean;
  setAnimations: (on: boolean) => void;
  snow: boolean;
  setSnow: (on: boolean) => void;
  /** Miner ambience on the Miners page. */
  sound: boolean;
  setSound: (on: boolean) => void;
}

const PortalContext = React.createContext<PortalContextValue | null>(null);

export function usePortal() {
  const value = React.useContext(PortalContext);
  if (!value) throw new Error("usePortal must be used within PortalProvider");
  return value;
}

const saveCookie = (name: string, value: string) => {
  document.cookie = `${name}=${value}; path=/; max-age=31536000; samesite=lax`;
};

const REDUCED = "(prefers-reduced-motion: reduce)";
const subscribeReduced = (cb: () => void) => {
  const mq = window.matchMedia(REDUCED);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
};

export default function PortalProvider({
  prefs,
  children,
}: {
  prefs: PortalPrefs;
  children: React.ReactNode;
}) {
  const outer = React.useContext(ThemeContext);
  const [darkMode, setDarkMode] = React.useState(prefs.darkMode);
  const [animations, setAnimationsState] = React.useState(prefs.animations);
  const [snow, setSnowState] = React.useState(prefs.snow);
  const [sound, setSoundState] = React.useState(prefs.sound);
  const reducedMotion = React.useSyncExternalStore(
    subscribeReduced,
    () => window.matchMedia(REDUCED).matches,
    () => false,
  );
  const motion = animations && !reducedMotion;

  const d = portalPalette(darkMode);

  const themeValue = React.useMemo(
    () => ({
      darkMode,
      toggleDarkMode: () => {
        saveCookie(PORTAL_COOKIES.theme, darkMode ? "light" : "dark");
        setDarkMode(!darkMode);
      },
    }),
    [darkMode],
  );

  const portalValue = React.useMemo(
    () => ({
      motion,
      animations,
      reducedMotion,
      setAnimations: (on: boolean) => {
        saveCookie(PORTAL_COOKIES.animations, on ? "on" : "off");
        setAnimationsState(on);
      },
      snow,
      setSnow: (on: boolean) => {
        saveCookie(PORTAL_COOKIES.snow, on ? "on" : "off");
        setSnowState(on);
      },
      sound,
      setSound: (on: boolean) => {
        saveCookie(PORTAL_COOKIES.sound, on ? "on" : "off");
        setSoundState(on);
      },
    }),
    [motion, animations, reducedMotion, snow, sound],
  );

  const muiTheme = React.useMemo(
    () =>
      createTheme(buildDaylightMuiTheme(d, darkMode, portalFonts), {
        components: {
          MuiButton: {
            styleOverrides: {
              containedPrimary: {
                backgroundColor: d.fill,
                color: "#fff",
                "&:hover": { backgroundColor: d.fillHover },
              },
            },
          },
          MuiBackdrop: {
            styleOverrides: {
              root: {
                "&:not(.MuiBackdrop-invisible)": {
                  backgroundColor: "rgba(0,8,18,0.72)",
                },
              },
            },
          },
        },
      }),
    [d, darkMode],
  );

  // The root ThemeProvider writes these on mount too, and parent effects run
  // after child effects, so wait a tick to have the last word.
  const outerDark = outer?.darkMode ?? false;
  React.useEffect(() => {
    const apply = (dark: boolean, color: string) => {
      document.documentElement.style.colorScheme = dark ? "dark" : "light";
      document
        .querySelectorAll('meta[name="color-scheme"]')
        .forEach((m) =>
          m.setAttribute("content", dark ? "dark" : "only light"),
        );
      document
        .querySelectorAll('meta[name="theme-color"]')
        .forEach((m) => m.setAttribute("content", color));
    };
    const id = setTimeout(() => apply(darkMode, "#0A0F15"), 0);
    return () => {
      clearTimeout(id);
      apply(outerDark, outerDark ? "#090d16" : "#0f766e");
    };
  }, [darkMode, outerDark]);

  React.useEffect(() => {
    const root = document.documentElement;
    const sync = () => root.toggleAttribute("data-tab-hidden", document.hidden);
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      document.removeEventListener("visibilitychange", sync);
      root.removeAttribute("data-tab-hidden");
    };
  }, []);

  const line = darkMode ? "rgba(165,185,210,0.028)" : "rgba(0,85,170,0.045)";
  const globalStyles = React.useMemo(
    () => ({
      "html body": {
        backgroundColor: d.canvas,
        color: d.text,
        fontFamily: portalFonts.body,
        fontSynthesisWeight: "none",
      },
      "body::before": {
        content: '""',
        position: "fixed",
        inset: 0,
        zIndex: -1,
        pointerEvents: "none",
        backgroundImage: [
          `linear-gradient(${line} 1px, transparent 1px)`,
          `linear-gradient(90deg, ${line} 1px, transparent 1px)`,
          pageGlow(darkMode),
        ].join(","),
        backgroundSize: "56px 56px, 56px 56px, 100% 100%",
      },
      // Series colours are too pale for text in light mode; the swatch keeps them.
      ".recharts-legend-item-text": { color: `${d.muted} !important` },
      "main h1": {
        fontFamily: `${portalFonts.heading} !important`,
        fontWeight: "300 !important",
        fontSize: "clamp(30px, 3.4vw, 44px) !important",
        lineHeight: "1.15 !important",
        letterSpacing: "-0.02em !important",
      },
      "main h2": {
        fontWeight: "400 !important",
        letterSpacing: "-0.01em !important",
      },
      "html[data-tab-hidden] *, html[data-tab-hidden] *::before": {
        animationPlayState: "paused !important",
      },
      ...(!motion && {
        '*:not([class*="MuiCircularProgress"]), *::before, *::after': {
          animation: "none !important",
          transition: "none !important",
          scrollBehavior: "auto !important",
        },
      }),
      "@media print": {
        "html body": { backgroundColor: "#fff" },
        "body::before": { display: "none" },
      },
    }),
    [d, darkMode, line, motion],
  );

  const override = React.useMemo(() => ({ d, fonts: portalFonts }), [d]);

  return (
    <ThemeContext.Provider value={themeValue}>
      <DaylightOverrideContext.Provider value={override}>
        <PortalContext.Provider value={portalValue}>
          <ThemeProvider theme={muiTheme}>
            <GlobalStyles styles={globalStyles} />
            {children}
          </ThemeProvider>
        </PortalContext.Provider>
      </DaylightOverrideContext.Provider>
    </ThemeContext.Provider>
  );
}
