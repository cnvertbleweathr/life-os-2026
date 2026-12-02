# Welcome page + switchable styles Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Visitors land on a product-style Welcome page; the owner goes straight to This Week; the whole app switches between Arcade (default), Brutalist and Logbook styles.

**Architecture:** Next.js middleware routes `/` by an `ons-owner` cookie. A `data-style` attribute on `<html>`, set before paint, selects token blocks in `globals.css`. Pure decision logic lives in `web/lib/style.ts` and is unit-tested with Node's built-in test runner (Node 24 strips TypeScript types).

**Tech Stack:** Next.js 14 app router, Tailwind 3 over CSS variables, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-02-narcisystem-styles-and-welcome-design.md`

## Global Constraints

- Never hard-code a hex in a component. Colours live as tokens in `globals.css`.
- Every token is defined for every style/theme pair: arcade/dark, brutalist/light, brutalist/dark, logbook/light, logbook/dark.
- Logbook must look exactly as it does today.
- Pixel font (Press Start 2P) only for headings, labels and chips, never body text or tables.
- No new looping motion in the app. The Welcome hero's blink stops under `prefers-reduced-motion`.
- Dev server only via `scripts/dev.sh` (:3001, `.next-dev`). Never build into `web/.next`.
- Storage keys:
  - `ons-style` (localStorage) = `arcade|brutalist|logbook`, default `arcade`;
  - `ons-theme` (existing);
  - `ons-scanlines` = `on|off`, default `on`;
  - cookie `ons-owner=1`.
- GitHub URL: `https://github.com/cnvertbleweathr/life-os-2026`.

## Review Focus

- Garbage in `localStorage['ons-style']` (old value, typo) → treated as `arcade`, never a blank unstyled page. Owned by Task 1 (`resolveStyle`).
- An owner on a device with a key but no cookie yet → first visit to `/` shows Welcome; the cookie is back-filled on the first app page. Acceptable; Task 3 makes the Welcome page show the owner link once the cookie exists.
- Saved `ons-theme=light`, then switching to Arcade and back to Logbook → Logbook comes back light. Owned by Task 1 (`resolveTheme`).
- The `T` key in Arcade → no-op, with no dark/light flip on a dark-only style. Owned by Task 2.
- Deep links (`/cfb`, `/habits`) are unaffected by the middleware. Owned by Task 3 (the matcher is `/` only).

---

### Task 1: Style decision logic

**Files:**
- Create: `web/lib/style.ts`
- Test: `web/lib/style.test.ts`

**Interfaces:**
- Produces:
  - `type Style = "arcade" | "brutalist" | "logbook"`;
  - `STYLES: readonly Style[]`;
  - `resolveStyle(saved: string | null): Style`;
  - `hasLightMode(s: Style): boolean`;
  - `resolveTheme(style: Style, saved: string | null, osDark: boolean): "light" | "dark"`;
  - `landingFor(cookieHeader: string | null): "/week" | "/welcome"`.

- [ ] Step 1: tests, all with `node:test` and `assert`:
  - `resolveStyle(null)==="arcade"`, `resolveStyle("bogus")==="arcade"`, `resolveStyle("logbook")==="logbook"`;
  - `resolveTheme("arcade","light",false)==="dark"`;
  - `resolveTheme("logbook","light",true)==="light"`;
  - `resolveTheme("brutalist",null,false)==="light"`;
  - `resolveTheme("brutalist",null,true)==="dark"`;
  - `landingFor("a=1; ons-owner=1")==="/week"`, `landingFor(null)==="/welcome"`, `landingFor("ons-owner=0")==="/welcome"`.
- [ ] Step 2: `node --test web/lib/style.test.ts` → FAIL (module missing).
- [ ] Step 3: implement.
- [ ] Step 4: re-run → PASS.
- [ ] Step 5: commit.

### Task 2: Style tokens, pre-paint script, StyleSwitch

**Files:**
- Modify:
  - `web/app/globals.css` (font import; shape/type tokens; radii → tokens; arcade and brutalist blocks; arcade health bar + scanlines);
  - `web/app/layout.tsx` (init script sets `data-style` + theme via the same rules as Task 1);
  - `web/components/nav/ThemeToggle.tsx` (hidden and T-key no-op when `!hasLightMode`);
  - `web/components/nav/TopBar.tsx` (mount StyleSwitch).
- Create: `web/components/nav/StyleSwitch.tsx`: `export function StyleSwitch({ compact }: { compact?: boolean })`, a `role="radiogroup"` with three `role="radio"` buttons (ARCADE | BRUTAL | LOGBOOK) and arrow-key movement. It writes `ons-style`, sets `document.documentElement.dataset.style` and `.dataset.theme`, and dispatches `window` event `"ons-style"`. It also has a scanlines checkbox shown only in Arcade.
- Tokens:
  - `--r-sm`, `--r-md`, `--r-lg`, `--r-pill`;
  - `--bw`;
  - `--shadow-hard`;
  - `--font-display`, `--font-body`, `--font-mono`.

  Logbook values equal today's literals.
- Verify:
  - `npx tsc --noEmit` is clean;
  - dev server screenshots of `/habits` in all 5 pairs;
  - the Logbook screenshots match main's.
- Commit.

### Task 3: Routing, owner cookie, Welcome page

**Files:**
- Move: `web/app/<every route dir>` → `web/app/(app)/`, and `web/app/page.tsx` → `web/app/(app)/week/page.tsx`.
- Create:
  - `web/app/(app)/layout.tsx`: the shell from the root layout, plus `<OwnerCookie/>`;
  - `web/components/OwnerCookie.tsx`: back-fills the cookie when the key exists;
  - `web/middleware.ts`: `matcher: ["/"]`; redirects `/week` or rewrites `/welcome` via `landingFor`;
  - `web/app/welcome/page.tsx` + `web/app/welcome/welcome.css`.
- Modify:
  - `web/app/layout.tsx`: html/body only;
  - `web/lib/api.ts`: `askForToken` sets the cookie (via an exported `setOwnerCookie()` in `lib/style.ts`);
  - Sidebar, MobileNav and TopBar links `/` → `/week`.
- Welcome page sections, per the spec: nav with StyleSwitch, hero, spec strip, features, how it works, FAQ/changelog, footer. Numbers come from the repo. Per-style hero treatments go under `[data-style]` selectors.
- Verify:
  - `curl -sI localhost:3001/` → 200 with no cookie; `curl -sI -H 'Cookie: ons-owner=1' localhost:3001/` → 307 to `/week`;
  - `/cfb` → 200;
  - screenshots of `/welcome` in all 5 pairs, desktop + phone.
- Commit.

### Task 4: Docs + final check

- Update `DESIGN.md` (Styles section, new tokens), `CLAUDE.md` (Design work), `PRODUCT.md` (visitors).
- Run the Task 1 tests and `tsc`.
- Open a PR.
