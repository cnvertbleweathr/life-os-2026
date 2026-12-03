// Site styles (docs/superpowers/specs/2026-12-02-narcisystem-styles-and-welcome-design.md).
// <html data-style> picks the token set in globals.css; <html data-theme> picks light/dark within it.
// No imports: middleware (edge) and node --test both load this file directly.

export type Style = "arcade" | "brutalist" | "logbook" | "jelly" | "gnar";
export type Theme = "light" | "dark";

export const STYLES: readonly Style[] = ["arcade", "brutalist", "logbook", "jelly", "gnar"];
export const STYLE_LABELS: Record<Style, string> = { arcade: "Arcade", brutalist: "Brutal", logbook: "Logbook", jelly: "Jelly", gnar: "Gnar" };
export const STYLE_KEY = "ons-style";
export const THEME_KEY = "ons-theme";
export const SCANLINES_KEY = "ons-scanlines";
export const OWNER_COOKIE = "ons-owner";

export function resolveStyle(saved: string | null): Style {
  return (STYLES as readonly string[]).includes(saved ?? "") ? (saved as Style) : "brutalist"; // default since 2026-12-02
}

/** Arcade and Gnarcisystem are dark only; the others have both modes. */
export function hasLightMode(s: Style): boolean {
  return s !== "arcade" && s !== "gnar";
}

/** The saved choice wins (and is kept, so it returns after Arcade). With nothing saved, Brutalist starts on
 *  light paper (its signature look); Logbook and Jelly follow the OS setting. */
export function resolveTheme(style: Style, saved: string | null, osDark: boolean): Theme {
  if (!hasLightMode(style)) return "dark";
  if (saved === "light" || saved === "dark") return saved;
  if (style === "brutalist") return "light";
  return osDark ? "dark" : "light";
}

/** The phone browser bar (<meta name="theme-color">): each style/theme's --frame. */
const FRAME: Record<string, string> = {
  "arcade/dark": "#0b0b1a",
  "brutalist/light": "#f1efe9", "brutalist/dark": "#000000",
  "logbook/light": "#edf1ee", "logbook/dark": "#0f1210",
  "jelly/light": "#f4f0e8", "jelly/dark": "#101010",
  "gnar/dark": "#0a0a0a",
};
export function themeColorFor(style: Style, theme: Theme): string {
  return FRAME[`${style}/${theme}`] ?? FRAME["arcade/dark"];
}

/** Browser only: point the theme-color meta at the current data-style/data-theme. */
export function syncThemeColor(): void {
  const d = document.documentElement.dataset;
  const meta = document.querySelector('meta[name="theme-color"]') as HTMLMetaElement | null;
  if (meta) meta.content = themeColorFor(resolveStyle(d.style ?? null), d.theme === "dark" ? "dark" : "light");
}

/** Where `/` goes: the owner's devices carry ons-owner=1 (set when the write key is saved). */
export function landingFor(cookieHeader: string | null): "/week" | "/welcome" {
  const owner = (cookieHeader ?? "").split(";").some((c) => c.trim() === `${OWNER_COOKIE}=1`);
  return owner ? "/week" : "/welcome";
}

/** Browser only. Picks the landing page; grants no access (the write key still guards data). */
export function setOwnerCookie(): void {
  const secure = location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${OWNER_COOKIE}=1; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
}

/** Apply a style now (StyleSwitch): sets data-style + data-theme and tells listeners. */
export function applyStyle(style: Style): void {
  const root = document.documentElement;
  let saved: string | null = null;
  try { localStorage.setItem(STYLE_KEY, style); saved = localStorage.getItem(THEME_KEY); } catch {}
  root.dataset.style = style;
  root.dataset.theme = resolveTheme(style, saved, matchMedia("(prefers-color-scheme: dark)").matches);
  syncThemeColor();
  window.dispatchEvent(new Event("ons-style"));
}

// Runs before first paint (app/layout.tsx). Mirrors resolveStyle/resolveTheme above — keep in step;
// the rules are pinned by lib/style.test.ts.
export const STYLE_INIT = `(function(){var d=document.documentElement,F=${JSON.stringify(FRAME)};try{var s=localStorage.getItem('${STYLE_KEY}');if(s!=='arcade'&&s!=='brutalist'&&s!=='logbook'&&s!=='jelly'&&s!=='gnar')s='brutalist';var t=localStorage.getItem('${THEME_KEY}');if(t!=='light'&&t!=='dark')t=s==='brutalist'?'light':matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';if(s==='arcade'||s==='gnar')t='dark';d.dataset.style=s;d.dataset.theme=t;d.dataset.scanlines=localStorage.getItem('${SCANLINES_KEY}')==='off'?'off':'on'}catch(e){d.dataset.style='brutalist';d.dataset.theme='light';d.dataset.scanlines='on'}var m=document.querySelector('meta[name="theme-color"]');if(m)m.content=F[d.dataset.style+'/'+d.dataset.theme]||F['brutalist/light']})();`;
