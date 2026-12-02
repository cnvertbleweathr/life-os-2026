# narcisystem.com: Welcome page + switchable styles (Arcade default)

Date: 2026-12-02 · Status: approved in conversation, pending sign-off on this doc

## Intent

Two problems:

1. **narcisystem.com opens to This Week for everyone.** Friends and portfolio visitors land in the middle of the owner's dashboard with no idea what they're looking at. They should land on a **Welcome to the Narcisystem** page that presents ONS as a product: something a person could make part of their life. The tone is the README's: sarcastic and self-aware, but every joke lands on a real benefit.
2. **The app looks unexciting.** The owner wants an 80s/90s pixel video-game look as the **default**, with the ability to switch styles across the whole app.

The welcome page is **for visitors only**. The owner, recognised by the write key on their device, goes straight to This Week as today.

## Goals

- Visitors to `/` see the Welcome page. The owner (write key present) goes straight to This Week, with no flash of the wrong page.
- The Welcome page's two calls to action are **Take the tour** (the live dashboard as a guest, `/week`) and **GitHub** (the public repo, `https://github.com/cnvertbleweathr/life-os-2026`).
- There are three site-wide styles, switchable from the app's top bar **and** from the Welcome page:
  - **Arcade** (default): the "Cabinet" mockup. Neon on near-black, Press Start 2P headings, square corners, chunky borders with hard offset shadows, optional CRT scanlines, health-bar progress. **Dark only.**
  - **Brutalist**: the "release notes" mockup. Paper `#f1efe9` and ink `#0a0a0a`, an orange `#ff3b00` accent, oversized Space Grotesk headings, 3px black rules, terminal-style blocks with hard shadows. **Light by default, plus an inverted dark mode** (black with acid green `#b6ff3b` and the orange accent).
  - **Logbook**: today's design, unchanged, light and dark.
- The chosen style persists per browser and carries between the Welcome page and the app.

## Non-goals

- No accounts, sign-up or install flow for visitors. Nobody else can actually run ONS today (it is built around the owner's goals file and Mac mini), and the page must not promise otherwise.
- No new layouts per style. Styles restyle the existing layouts (approach B1). Arcade-only touches are limited to what CSS and small shared primitives can do.
- No change to what data guests can see. Owner-only endpoints stay behind the write key.

## Anti-goals (failing these means failure, even if everything works)

- **Daily use gets worse.** Arcade must stay readable on the dense surfaces (CFB slate, habits, goals): body text and numbers stay in a readable face (IBM Plex Sans/Mono). The pixel font is for headings, labels and chips only, never paragraphs or tables.
- **Motion creep.** CLAUDE.md's motion rules still hold: no new looping animation inside the app. CRT scanlines are a static overlay. The only blinking or animated element allowed is on the Welcome page hero, and it stops under `prefers-reduced-motion`.
- **A flash of the wrong page or style** on load.
- **Overclaiming.** Feature claims on the Welcome page must be true of the live site.

## Decisions made in conversation

| Decision | Choice |
|---|---|
| Who the Welcome page is for | Visitors (friends, portfolio). The owner skips it. |
| How "logged in" is detected | **A2:** an `ons-owner=1` cookie set whenever the write key is saved (and back-filled on any device that already has the key). Next.js middleware reads it on `/`. The cookie only picks the landing page; it grants no access. |
| Visitor CTAs | Guest tour (`/week`) + GitHub link. |
| How styles work | **B1:** a style layer on the existing token system (`html[data-style]`), plus a few Arcade-only touches on shared primitives. |
| Arcade palette | **Cabinet** (mockup A): bg `#0b0b1a`, panel `#141433`, cyan `#05d9e8`, magenta `#ff2a6d`, yellow `#f9f871`, ink `#e6e6ff`. |
| Welcome page look | Follows the active style: Arcade → **Launch keynote** layout, Brutalist → **Release notes** layout, Logbook → the same copy in Logbook tokens. |
| Third style | **Brutalist** becomes a full site style, not just a welcome-page look. |
| Light/dark | Arcade dark only; Brutalist light + inverted dark; Logbook light + dark. The sun/moon button hides when the active style has one mode. |

Mockups the owner chose from: `.superpowers/brainstorm/84285-1796233066/content/arcade-and-welcome.html` (Cabinet, Keynote, Brutalist).

## Approaches considered

**Detecting the owner**
- A1: client check on `/` after load. Simple, but visitors see the wrong page flash. Rejected.
- **A2: owner cookie + middleware (chosen).** The server decides before sending anything, so nothing flashes.

**Styles**
- **B1: style layer over existing tokens (chosen).** Every page changes at once and the light/dark switch keeps working. It restyles rather than rearranges.
- B2: per-style component variants. Deeper (health-bar goal cards, level-up states), but roughly doubles the front end. Rejected for now.
- B3: Arcade only on headers and frames. Cheap, but it's Logbook in a costume, which is the problem being solved. Rejected.

## Design

### Routing

- Wrap every existing page in a route group `web/app/(app)/` whose `layout.tsx` holds today's shell (Sidebar, TopBar, TopTicker, MobileNav). The root `layout.tsx` keeps `<html>`, `<head>` (init script, fonts) and `<body>` only. URLs don't change.
- Move today's Home (This Week) from `app/page.tsx` to `app/(app)/week/page.tsx`.
- Add `app/welcome/page.tsx`, outside the shell. It has its own full-bleed layout.
- Add `web/middleware.ts`, matching `/` only:
  - with the cookie `ons-owner=1` → **redirect** to `/week`;
  - without it → **rewrite** to `/welcome`, so the visitor's URL stays `narcisystem.com/`.
- Nav links that point at `/` (Sidebar "This week", MobileNav "Week", both logo links) now point at `/week`. The Sidebar logo could reasonably point at `/welcome`; builder's call, default `/week`.
- The Welcome page shows a small "Owner? Go to This Week →" link only when the cookie is present. The owner can reach `/welcome` directly; it is not hidden.

### Owner cookie

- In `web/lib/api.ts`, `askForToken()` sets `document.cookie = "ons-owner=1; Path=/; Max-Age=31536000; SameSite=Lax; Secure"` (drop `Secure` on `http://localhost`) after saving the key.
- A tiny client effect in the `(app)` layout back-fills the cookie when `localStorage.ons_write_token` exists and the cookie doesn't. Existing devices then switch over after one visit to any app page.
- The app never clears a saved key today (checked `web/lib/api.ts`), so the cookie has no clearing path either. The builder's call: keep it that way.

### Style system

- **Attribute:** `html[data-style="arcade|brutalist|logbook"]`, alongside the existing `html[data-theme="light|dark"]`.
- **Pre-paint script** (extend `THEME_INIT` in the root layout):
  - style = `localStorage['ons-style']`, else `arcade`;
  - theme = the saved `ons-theme`, else the OS setting;
  - then force `dark` when the style is `arcade`.

  This means a saved `light` choice is remembered for when the visitor switches back to Logbook or Brutalist.
- **Tokens:** `web/app/globals.css` gains blocks for `[data-style="arcade"]`, `[data-style="brutalist"][data-theme="light"]` and `[data-style="brutalist"][data-theme="dark"]`. Each redefines **every** token the Logbook blocks define:
  - the UI tokens;
  - each life-area tint/ink/mark trio;
  - the status pills;
  - the legacy names.

  The `--px-*` scene palette inherits from the matching Logbook light/dark block unless it clashes. Logbook's existing blocks become `[data-style="logbook"]…` and also stay the fallback.
- **New shape and type tokens**, introduced first and applied to Logbook with today's exact values so nothing changes visually:
  - `--r-sm`, `--r-md`, `--r-lg`, replacing the ~58 literal `border-radius` values in `globals.css`;
  - `--bw` (border width);
  - `--shadow-hard` (offset shadow);
  - `--font-display` (headings, labels, chips), `--font-body`, `--font-mono`.

  Arcade then sets radii to 0, `--bw: 3px`, and a hard magenta offset shadow on cards. Brutalist sets radii to 0, `--bw: 3px`, and a hard ink or orange shadow.
- **Fonts:** add Press Start 2P and Space Grotesk to the existing Google Fonts `@import`. Arcade: display = Press Start 2P (sized down about 30%, since it runs large), body/mono = Plex. Brutalist: display = Space Grotesk 700 (tight tracking, uppercase on page titles), body = Space Grotesk 500, mono = Plex Mono. Logbook: unchanged.
- **Life-area colours** must stay distinguishable in every style, and the today/selection/focus accent must stay unique. In Arcade, `--hue` is cyan and the life areas map to a neon set. In Brutalist, `--hue` is orange and the life areas use saturated flat colours. Contrast stays ≥ 4.5:1 for text (Muted included) in every style/theme pair.
- **Arcade-only touches (CSS on shared primitives only):**
  - progress bars in `components/ui/viz.tsx` / primitives render as segmented health bars (via a `repeating-linear-gradient` mask);
  - the TopBar gets a static scanline overlay, behind a "Scanlines" toggle in the style menu (default on). Scanlines are `pointer-events:none` and never cover text in a way that drops contrast below 4.5:1.

  No component forks.
- **Style switch UI:** a `StyleSwitch` component, a three-segment control (`ARCADE | BRUTAL | LOGBOOK`) with keyboard support (arrow keys; `role="radiogroup"`). It writes `ons-style`, sets `data-style` instantly (no transition), re-applies the theme rule above, and shows or hides `ThemeToggle`. It sits in the TopBar next to `ThemeToggle`, and in the Welcome page nav. The `T` shortcut does nothing in Arcade.

### Welcome page content

The voice is the README's: dry, sarcastic, benefit-first. Sections, top to bottom:

1. **Nav:** ONS wordmark · "NOW SHIPPING · v2026.12" badge · `StyleSwitch` · "Enter the system ▸" (= tour).
2. **Hero:** "WELCOME TO THE NARCISYSTEM". The subline is in the spirit of: "Your entire life, piped through a data warehouse. Finally, hard evidence you're not as productive as you think." CTAs: **Take the tour ▸** (`/week`) and **★ GitHub** (repo URL, opens in a new tab).
3. **Spec strip:** three or four true numbers, e.g. data sources, pipelines in the nightly sync, users (1), "chill: 0".
4. **Features** (one card each; joke + real benefit): Morning paper (an AI-written daily brief, printed at 5am), Habits & check-ins, Goals on pace, Fitness (Strava + CrossFit), Reading/Music/Shows/Film, Degenerates Corner (the CFB model with honest grading).
5. **How it works:** a pipeline diagram adapted from the README: `Your life → DLT → DuckDB → dbt → FastAPI → Next.js → you, disappointed but informed`.
6. **FAQ / changelog:** about four sarcastic Q&As ("Can I use it?" → honest answer: fork it, but it's built for one person), plus a few changelog lines.
7. **Footer:** GitHub, "Take the tour", built-by line.

The same markup serves all three styles. Arcade and Brutalist each get their own hero treatment: Arcade has a gradient pixel headline plus scanlines, and Brutalist has oversized uppercase type plus a terminal block. These are selected with `[data-style]` CSS.

The Welcome page is static: no API calls, so it renders even when the API is down. Claims (numbers, features) are written from the repo as of build time.

### Docs to update

- **`DESIGN.md`:** add a "Styles" section (Arcade default, Brutalist, Logbook) and the new shape/type tokens, and restate the Two Themes rule as "every token is defined for every style/theme pair".
- **`CLAUDE.md` → Design work:** Logbook is no longer "the brief". The owner chose Arcade as the default on 2026-12-02, with three switchable styles.
- **`PRODUCT.md`:** visitors now have a designed first visit (the Welcome page).

## Verification

- Middleware: `/` with and without the cookie (unit or Playwright).
- Playwright screenshots at 1440×900 and 390×844 of `/welcome`, `/week`, `/habits`, `/goals`, `/cfb` in every style/theme pair:
  - Arcade dark;
  - Brutalist light and dark;
  - Logbook light and dark (should match today's screenshots).
- Contrast check on all tokens in all five pairs.
- No flash: hard reload in each style, confirming that the first paint is correct.
- Dev servers only (`scripts/dev.sh`, :3001/.next-dev). Never build into `web/.next`. Deploy only after the owner merges.

## Calls the builder made, for the owner to check

- Arcade health bars and scanlines are applied site-wide via shared primitives; the scanlines can be turned off.
- The Welcome page is static, with no live data.
- The owner can still visit `/welcome`, which shows a "Go to This Week" link for them.
- New visitors default to Arcade. The light/dark choice is remembered separately and comes back when switching to a two-mode style.
- Nav "Home" links now go to `/week`.

## Left to the builder

Exact copy (within the voice and the truth rule); the exact neon and flat colour values per life area (within the contrast rules); the Press Start 2P sizing scale; Brutalist dark-mode tuning.
