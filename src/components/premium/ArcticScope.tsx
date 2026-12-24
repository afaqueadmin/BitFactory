"use client";

/**
 * Gives everything inside it the client portal's Arctic look: `useDaylight()`
 * returns the Arctic palette and fonts, and plain MUI parts follow the same
 * tokens. React context also reaches dialogs and menus, which render outside
 * the page. Admin, franchise and print pages are not wrapped, so they keep the
 * Daylight look.
 */

import React from "react";
import { GlobalStyles } from "@mui/material";
import { ThemeProvider, createTheme } from "@mui/material/styles";
import { buildDaylightMuiTheme } from "@/components/daylight/DaylightMuiScope";
import { SoundProvider } from "@/components/premium/SoundProvider";
import { ThemeContext, useTheme } from "@/app/theme-provider";
import { ArcticContext, useDaylight } from "@/lib/daylight";
import "./premium.css";

function ArcticTheme({ children }: { children: React.ReactNode }) {
  const { d, darkMode, fonts } = useDaylight();
  const theme = React.useMemo(
    () =>
      createTheme(buildDaylightMuiTheme(d, darkMode, fonts), {
        components: {
          MuiButton: {
            styleOverrides: {
              root: { borderRadius: 12 },
              containedPrimary: {
                backgroundImage: darkMode
                  ? "linear-gradient(135deg, #BAE6FD, #38BDF8)"
                  : "linear-gradient(135deg, #0274AD, #025682)",
                boxShadow: "0 14px 28px -16px rgba(14,165,233,.8)",
              },
            },
          },
          MuiButtonBase: {
            styleOverrides: {
              // MUI drops the browser outline; keyboard users need one.
              root: {
                "&.Mui-focusVisible": {
                  outline: `2px solid ${d.action}`,
                  outlineOffset: 2,
                },
                // Comfortable touch targets on phones.
                "@media (max-width:699.95px)": {
                  "&:not(.MuiSwitch-switchBase)": {
                    minHeight: 44,
                    minWidth: 44,
                  },
                },
              },
            },
          },
          MuiBackdrop: {
            styleOverrides: {
              root: {
                "&:not(.MuiBackdrop-invisible)": {
                  backgroundColor: darkMode
                    ? "rgba(3,6,10,.72)"
                    : "rgba(11,32,50,.35)",
                  backdropFilter: "blur(6px)",
                },
              },
            },
          },
          MuiDialog: {
            styleOverrides: {
              paper: {
                borderRadius: 20,
                border: `1px solid ${d.borderSky}`,
                boxShadow: "0 40px 90px -30px rgba(0,0,0,.6)",
              },
            },
          },
        },
      }),
    [d, darkMode, fonts],
  );

  return (
    <ThemeProvider theme={theme}>
      <GlobalStyles
        styles={{
          body: {
            backgroundColor: d.canvas,
            color: d.text,
            // A soft light from the top right over a faint grid.
            backgroundImage: darkMode
              ? "radial-gradient(900px 520px at 85% -8%, rgba(14,165,233,.16), transparent 70%), linear-gradient(rgba(148,190,255,.035) 1px, transparent 1px), linear-gradient(90deg, rgba(148,190,255,.035) 1px, transparent 1px)"
              : "radial-gradient(900px 520px at 85% -8%, rgba(14,165,233,.13), transparent 70%), linear-gradient(rgba(11,32,50,.028) 1px, transparent 1px), linear-gradient(90deg, rgba(11,32,50,.028) 1px, transparent 1px)",
            backgroundSize: "100% 100%, 56px 56px, 56px 56px",
            backgroundAttachment: "fixed",
          },
        }}
      />
      <div className="bf-scope" data-mode={darkMode ? "dark" : "light"}>
        {children}
      </div>
    </ThemeProvider>
  );
}

/**
 * The client portal opens dark until the visitor picks a theme. Pages that
 * force light (public ones) pass no `choice` and stay as they are.
 */
function DarkByDefault({ children }: { children: React.ReactNode }) {
  const outer = useTheme();
  const darkMode = outer.choice === null ? true : outer.darkMode;

  React.useEffect(() => {
    if (outer.choice !== null) return;
    const root = document.documentElement;
    const previous = root.style.colorScheme;
    root.style.colorScheme = "dark";
    return () => {
      root.style.colorScheme = previous;
    };
  }, [outer.choice]);

  const value = {
    ...outer,
    darkMode,
    toggleDarkMode: outer.setDarkMode
      ? () => outer.setDarkMode?.(!darkMode)
      : outer.toggleDarkMode,
  };

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export default function ArcticScope({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <ArcticContext.Provider value={true}>
      <SoundProvider>
        <DarkByDefault>
          <ArcticTheme>{children}</ArcticTheme>
        </DarkByDefault>
      </SoundProvider>
    </ArcticContext.Provider>
  );
}
