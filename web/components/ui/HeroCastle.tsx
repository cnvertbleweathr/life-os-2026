"use client";

// The Welcome hero's castle: a text-cell scene per site style (lib/castleScenes.js). It follows <html data-style>
// and data-theme on its own, so the style switch redraws it without a remount. Click pauses (remembered, shared
// with PixelScene); it stops offscreen and in hidden tabs; reduced motion shows a still frame.

import { useEffect, useRef } from "react";
import { mountCastle } from "@/lib/castleScenes";

export function HeroCastle({ className }: { className?: string }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => (ref.current ? mountCastle(ref.current) : undefined), []);
  return (
    <button ref={ref} type="button" className={className} aria-label="Pause animation: a castle drawn in text characters, in this site style">
      <canvas aria-hidden="true" />
    </button>
  );
}
