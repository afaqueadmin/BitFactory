"use client";

/**
 * Welcome / landing page - BitFactory Daylight theme (v1.3)
 *
 * Public, unauthenticated entry point: the brand mark and a Login call to
 * action beside the running machine.
 */

import React from "react";
import { Box, Typography, Button } from "@mui/material";
import Link from "next/link";
import ArcticScope from "@/components/premium/ArcticScope";
import BrandLogo from "@/components/premium/BrandLogo";
import MachineRoom from "@/components/premium/MachineRoom";
import { useDaylight } from "@/lib/daylight";
import ForceLightTheme from "@/components/ForceLightTheme";

// The welcome page is always light, like login.
export default function Home() {
  return (
    <ForceLightTheme>
      <ArcticScope>
        <MachineRoom>
          <Welcome />
        </MachineRoom>
      </ArcticScope>
    </ForceLightTheme>
  );
}

function Welcome() {
  const { d, fonts } = useDaylight();

  return (
    <Box sx={{ fontFamily: fonts.body }}>
      <BrandLogo width={250} label="Bitfactory logo" />

      <Typography
        sx={{
          fontFamily: fonts.heading,
          fontSize: { xs: 32, sm: 44 },
          fontWeight: 600,
          lineHeight: 1.12,
          letterSpacing: "-.035em",
          textWrap: "balance",
          color: d.text,
          mt: { xs: 4, md: 6 },
          mb: 4,
        }}
      >
        Login to your Bitcoin mining Factory
      </Typography>

      <Button
        component={Link}
        href="/login"
        size="large"
        sx={{
          px: 6,
          minHeight: 52,
          fontSize: 16,
          fontWeight: 650,
          borderRadius: "14px",
          color: d.onAction,
          bgcolor: d.action,
          boxShadow: `0 18px 34px -18px ${d.action}`,
          transition: "background-color .2s, transform .2s",
          "&:hover": {
            bgcolor: d.actionHover,
            boxShadow: `0 18px 34px -18px ${d.action}`,
            transform: "translateY(-2px)",
          },
        }}
      >
        Login
      </Button>
    </Box>
  );
}
