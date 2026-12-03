"use client";

// Site style picker: Arcade · Brutal (default) · Logbook · Jelly · Gnar. A radio group (arrow keys move and select).
// Each option is drawn in its own style's font and colours (globals.css → Style switch), so it previews itself.
// Switching is instant (no transition) and saved per browser (lib/style.ts). In Arcade a second control
// turns the CRT scanlines on or off. Used in the TopBar and in the Welcome page nav.

import { useEffect, useRef, useState } from "react";
import { STYLES, STYLE_LABELS, SCANLINES_KEY, applyStyle, resolveStyle, type Style } from "@/lib/style";

export function StyleSwitch({ compact = false }: { compact?: boolean }) {
  const [style, setStyle] = useState<Style | null>(null);
  const [scan, setScan] = useState(true);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    const sync = () => {
      setStyle(resolveStyle(document.documentElement.dataset.style ?? null));
      setScan(document.documentElement.dataset.scanlines !== "off");
    };
    sync();
    window.addEventListener("ons-style", sync);
    return () => window.removeEventListener("ons-style", sync);
  }, []);

  function pick(s: Style, focus = false) {
    applyStyle(s);
    if (focus) refs.current[STYLES.indexOf(s)]?.focus();
  }

  function onKey(e: React.KeyboardEvent) {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step || !style) return;
    e.preventDefault();
    pick(STYLES[(STYLES.indexOf(style) + step + STYLES.length) % STYLES.length], true);
  }

  function toggleScan() {
    const next = !scan;
    document.documentElement.dataset.scanlines = next ? "on" : "off";
    try { localStorage.setItem(SCANLINES_KEY, next ? "on" : "off"); } catch {}
    setScan(next);
  }

  return (
    <div className={`ons-style-switch${compact ? " is-compact" : ""}`}>
      <div role="radiogroup" aria-label="Site style" className="ons-style-seg" onKeyDown={onKey}>
        {STYLES.map((s, i) => {
          const on = style === s;
          return (
            <button
              key={s}
              ref={(el) => { refs.current[i] = el; }}
              type="button"
              role="radio"
              data-swatch={s}
              aria-checked={on}
              tabIndex={on || (style === null && i === 0) ? 0 : -1}
              onClick={() => pick(s)}
            >
              {STYLE_LABELS[s]}
            </button>
          );
        })}
      </div>
      {style === "arcade" && (
        <button type="button" className="ons-scan-btn" aria-pressed={scan} onClick={toggleScan} title="CRT scanlines">
          CRT {scan ? "on" : "off"}
        </button>
      )}
    </div>
  );
}
