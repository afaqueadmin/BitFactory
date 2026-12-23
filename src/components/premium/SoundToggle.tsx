"use client";

import React from "react";
import { IconButton, Tooltip } from "@mui/material";
import VolumeOffOutlinedIcon from "@mui/icons-material/VolumeOffOutlined";
import { useSound } from "./SoundProvider";

export default function SoundToggle({ sx }: { sx?: object }) {
  const { enabled, toggle } = useSound();
  return (
    <Tooltip title={enabled ? "Turn sound off" : "Turn sound on"}>
      <IconButton
        onClick={toggle}
        aria-label="Sound"
        aria-pressed={enabled}
        data-sound-toggle
        sx={sx}
      >
        {enabled ? (
          <span className="bf-meter" data-on aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </span>
        ) : (
          <VolumeOffOutlinedIcon />
        )}
      </IconButton>
    </Tooltip>
  );
}
