"use client";

/**
 * Interface sound, generated with Web Audio (no audio files).
 * Off by default. When on: a soft tick on buttons and links, and a quiet
 * fan hum while a running machine is on screen. Silent in background tabs.
 */

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

const STORAGE_KEY = "bf-sound";
const HUM_LEVEL = 0.05;

interface SoundContextType {
  enabled: boolean;
  toggle: () => void;
  /** Register a running machine; returns a function that unregisters it. */
  addHum: () => () => void;
}

const SoundContext = createContext<SoundContextType | undefined>(undefined);

export function useSound() {
  const context = useContext(SoundContext);
  if (!context) throw new Error("useSound must be used within a SoundProvider");
  return context;
}

class Engine {
  ctx = new AudioContext();
  hum = this.ctx.createGain();

  constructor() {
    const { ctx, hum } = this;
    hum.gain.value = 0;
    hum.connect(ctx.destination);

    // Moving air: looped noise through a low-pass filter
    const seconds = 4;
    const buffer = ctx.createBuffer(
      1,
      ctx.sampleRate * seconds,
      ctx.sampleRate,
    );
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const fade = ctx.sampleRate * 0.2; // blend the loop point so it never clicks
    for (let i = 0; i < fade; i++) {
      const t = i / fade;
      data[data.length - 1 - i] =
        data[data.length - 1 - i] * t + data[fade - i] * (1 - t);
    }
    const air = ctx.createBufferSource();
    air.buffer = buffer;
    air.loop = true;
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = "lowpass";
    lowpass.frequency.value = 520;
    air.connect(lowpass).connect(hum);
    air.start();

    // Motor: two close low tones that beat slowly against each other
    for (const [frequency, level] of [
      [96, 0.28],
      [97.1, 0.22],
      [192, 0.07],
    ]) {
      const tone = ctx.createOscillator();
      tone.frequency.value = frequency;
      const gain = ctx.createGain();
      gain.gain.value = level;
      tone.connect(gain).connect(hum);
      tone.start();
    }
  }

  setHum(on: boolean) {
    this.hum.gain.setTargetAtTime(
      on ? HUM_LEVEL : 0,
      this.ctx.currentTime,
      on ? 0.9 : 0.25,
    );
  }

  blip(from: number, to: number, length: number, level: number, delay = 0) {
    const t = this.ctx.currentTime + delay;
    const tone = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    tone.type = "sine";
    tone.frequency.setValueAtTime(from, t);
    tone.frequency.exponentialRampToValueAtTime(to, t + length);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(level, t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
    tone.connect(gain).connect(this.ctx.destination);
    tone.start(t);
    tone.stop(t + length + 0.02);
  }
}

export function SoundProvider({ children }: { children: React.ReactNode }) {
  const [enabled, setEnabled] = useState(false);
  const engine = useRef<Engine | null>(null);
  const machines = useRef(0);
  const enabledRef = useRef(false);

  const sync = useCallback(() => {
    engine.current?.setHum(enabledRef.current && machines.current > 0);
  }, []);

  /** Browsers only allow audio after a click or key press, so this runs from one. */
  const wake = useCallback(() => {
    if (!engine.current) engine.current = new Engine();
    if (engine.current.ctx.state === "suspended" && !document.hidden)
      void engine.current.ctx.resume();
    return engine.current;
  }, []);

  useEffect(() => {
    if (localStorage.getItem(STORAGE_KEY) === "on") {
      enabledRef.current = true;
      setEnabled(true);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const onPress = (e: Event) => {
      const target = e.target as Element | null;
      const audio = wake();
      sync();
      const control = target?.closest(
        'button, a, [role="menuitem"], [role="option"], label',
      );
      if (control && !control.hasAttribute("data-sound-toggle"))
        audio.blip(1500, 900, 0.045, 0.05);
    };
    const onVisibility = () => {
      const ctx = engine.current?.ctx;
      if (ctx) void (document.hidden ? ctx.suspend() : ctx.resume());
    };
    document.addEventListener("pointerdown", onPress);
    document.addEventListener("keydown", wake);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("pointerdown", onPress);
      document.removeEventListener("keydown", wake);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [enabled, sync, wake]);

  const toggle = useCallback(() => {
    const next = !enabledRef.current;
    enabledRef.current = next;
    setEnabled(next);
    localStorage.setItem(STORAGE_KEY, next ? "on" : "off");
    const audio = wake();
    if (next) {
      audio.blip(520, 620, 0.14, 0.06);
      audio.blip(780, 930, 0.2, 0.05, 0.09);
    } else {
      audio.blip(700, 420, 0.16, 0.05);
    }
    sync();
  }, [sync, wake]);

  const addHum = useCallback(() => {
    machines.current += 1;
    sync();
    return () => {
      machines.current -= 1;
      sync();
    };
  }, [sync]);

  const value = useMemo(
    () => ({ enabled, toggle, addHum }),
    [enabled, toggle, addHum],
  );
  return (
    <SoundContext.Provider value={value}>{children}</SoundContext.Provider>
  );
}
