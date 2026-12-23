"use client";

import React from "react";
import { Box, Typography, useTheme } from "@mui/material";
import Link from "next/link";
import BrandLogo from "@/components/premium/BrandLogo";

export default function UserFooter() {
  const theme = useTheme();

  return (
    <Box
      component="footer"
      sx={{
        py: 4,
        px: 2,
        mt: "auto",
        borderTop: `1px solid ${theme.palette.divider}`,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 2,
      }}
    >
      {/* Logo */}
      <Link href="/dashboard">
        <BrandLogo width={150} />
      </Link>

      {/* Copyright Text */}
      <Typography
        variant="body2"
        sx={{
          color: theme.palette.text.secondary,
          textAlign: "center",
          fontSize: "0.875rem",
        }}
      >
        © {new Date().getFullYear()} BitFactory. All rights reserved.
      </Typography>
    </Box>
  );
}
