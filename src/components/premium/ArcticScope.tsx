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
import { ArcticContext, useDaylight } from "@/lib/daylight";
import "./premium.css";

function ArcticTheme({ children }: { children: React.ReactNode }) {
  const { d, darkMode, fonts } = useDaylight();
  const theme = React.useMemo(
    () =>
      createTheme(buildDaylightMuiTheme(d, darkMode, fonts), {
        components: {
          MuiButtonBase: {
            styleOverrides: {
              // MUI drops the browser outline; keyboard users need one.
              root: {
                "&.Mui-focusVisible": {
                  outline: `2px solid ${d.action}`,
                  outlineOffset: 2,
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
      <GlobalStyles styles={{ body: { backgroundColor: d.canvas } }} />
      <div className="bf-scope" data-mode={darkMode ? "dark" : "light"}>
        {children}
      </div>
    </ThemeProvider>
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
        <ArcticTheme>{children}</ArcticTheme>
      </SoundProvider>
    </ArcticContext.Provider>
  );
}
