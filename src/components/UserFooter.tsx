"use client";

import React from "react";
import { Box } from "@mui/material";
import { useDaylight } from "@/lib/daylight";

export default function UserFooter() {
  const { d, fonts } = useDaylight();
  return (
    <Box
      component="footer"
      sx={{
        py: 3,
        px: 2,
        mt: "auto",
        borderTop: `1px solid ${d.border}`,
        color: d.muted,
        fontFamily: fonts.body,
        fontSize: 12.5,
        textAlign: "center",
        "@media print": { display: "none" },
      }}
    >
      © {new Date().getFullYear()} BitFactory. All rights reserved.
    </Box>
  );
}
