"use client";

/** Plays the miner ambience while mounted, with a button to mute it. */

import React, { useEffect, useRef, useState } from "react";
import { IconButton, Tooltip } from "@mui/material";
import VolumeUpOutlinedIcon from "@mui/icons-material/VolumeUpOutlined";
import VolumeOffOutlinedIcon from "@mui/icons-material/VolumeOffOutlined";
import { focusRing, useDaylight } from "@/lib/daylight";
import { buildMinerSound } from "@/lib/portal/minerSound";
import { usePortal } from "./PortalProvider";

const FADE_OUT = 0.25;

export default function MinerSound() {
  const { d } = useDaylight();
  const { sound, setSound } = usePortal();
  const button = useRef<HTMLButtonElement>(null);
  const context = useRef<AudioContext | null>(null);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!sound || typeof AudioContext === "undefined") return;
    const ctx = new AudioContext();
    context.current = ctx;
    let master: GainNode | null = null;

    ctx.onstatechange = () => {
      const running = ctx.state === "running";
      if (running) master ??= buildMinerSound(ctx);
      setPlaying(running);
    };
    const resume = () => {
      if (!document.hidden) ctx.resume().catch(() => {});
    };
    // Browsers hold sound back until the visitor interacts with the site.
    const onGesture = (e: Event) => {
      if (ctx.state === "running") return;
      if (button.current?.contains(e.target as Node)) return;
      resume();
    };
    const onVisibility = () => {
      if (document.hidden) ctx.suspend().catch(() => {});
      else resume();
    };
    resume();
    window.addEventListener("pointerup", onGesture);
    window.addEventListener("keydown", onGesture);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.removeEventListener("pointerup", onGesture);
      window.removeEventListener("keydown", onGesture);
      document.removeEventListener("visibilitychange", onVisibility);
      ctx.onstatechange = null;
      context.current = null;
      setPlaying(false);
      master?.gain.cancelScheduledValues(ctx.currentTime);
      master?.gain.setTargetAtTime(0, ctx.currentTime, FADE_OUT / 4);
      setTimeout(() => ctx.close().catch(() => {}), FADE_OUT * 1000);
    };
  }, [sound]);

  const onClick = () => {
    // Switched on but still held back by the browser: this click starts it.
    if (sound && !playing && context.current) {
      context.current.resume().catch(() => {});
      return;
    }
    setSound(!sound);
  };

  return (
    <Tooltip
      title={
        !sound
          ? "Turn miner sound on"
          : playing
            ? "Turn miner sound off"
            : "Play miner sound"
      }
    >
      <IconButton
        ref={button}
        onClick={onClick}
        aria-label="Miner sound"
        aria-pressed={sound && playing}
        sx={{
          width: 40,
          height: 40,
          border: `1px solid ${d.border}`,
          borderRadius: "10px",
          color: sound && playing ? d.action : d.muted,
          "&:hover": { bgcolor: d.hover },
          "&:focus-visible": focusRing(d.action),
        }}
      >
        {sound && playing ? (
          <VolumeUpOutlinedIcon sx={{ fontSize: 20 }} />
        ) : (
          <VolumeOffOutlinedIcon sx={{ fontSize: 20 }} />
        )}
      </IconButton>
    </Tooltip>
  );
}
