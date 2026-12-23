"use client";

import React, { useEffect, useRef } from "react";
import Image from "next/image";
import machine from "@/assets/s21pro.webp";
import grille from "@/assets/s21pro-grille.webp";
import FanRotor from "./FanRotor";
import { useSound } from "./SoundProvider";

// Fan openings on the 1200 x 1200 photo: centre x, centre y, radius x, radius y, seconds per turn
const FANS = [
  [401, 454, 207, 215, 1.15],
  [413.5, 888.5, 197, 198, 1.05],
  [844, 383, 78, 82, 0.8],
  [842, 565, 77, 81, 0.84],
  [840, 741, 75, 78, 0.78],
] as const;

const AIR = [
  [24, 0],
  [31, -1.3],
  [40, -0.6],
  [47, -2.1],
  [62, -0.9],
  [70, -1.8],
  [79, -0.3],
  [86, -2.4],
] as const;

interface MinerHeroProps {
  running: boolean;
  /** Load straight away when it is the first thing on the page */
  priority?: boolean;
}

/** Product photo of the S21 Pro. The rotors turn behind the photo's own fan grilles. */
export default function MinerHero({
  running,
  priority = false,
}: MinerHeroProps) {
  const ref = useRef<HTMLDivElement>(null);
  const { addHum } = useSound();

  // Hum only while the running machine is actually on screen
  useEffect(() => {
    if (!running || !ref.current) return;
    let stop: (() => void) | null = null;
    const io = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && !stop) stop = addHum();
      else if (!entry.isIntersecting && stop) {
        stop();
        stop = null;
      }
    });
    io.observe(ref.current);
    return () => {
      io.disconnect();
      stop?.();
    };
  }, [running, addHum]);

  return (
    <div className="bf-machine" ref={ref} aria-hidden="true">
      <Image
        src={machine}
        alt=""
        sizes="(max-width: 900px) 90vw, 760px"
        priority={priority}
      />
      {FANS.map(([cx, cy, rx, ry, speed]) => (
        <div
          key={`${cx}-${cy}`}
          className="bf-fan"
          style={
            {
              left: `${(cx - rx) / 12}%`,
              top: `${(cy - ry) / 12}%`,
              width: `${rx / 6}%`,
              height: `${ry / 6}%`,
              "--sy": ry / rx,
            } as React.CSSProperties
          }
        >
          <div className="bf-fan-square">
            <FanRotor variant="photo" spinning={running} speed={speed} />
          </div>
        </div>
      ))}
      <Image
        src={grille}
        alt=""
        sizes="(max-width: 900px) 90vw, 760px"
        priority={priority}
      />
      {running && (
        <div className="bf-air">
          {AIR.map(([top, delay]) => (
            <i
              key={top}
              style={{ top: `${top}%`, animationDelay: `${delay}s` }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
