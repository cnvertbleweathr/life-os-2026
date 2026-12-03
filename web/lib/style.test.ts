// Run: node --test web/lib/style.test.ts   (Node 24 strips the types)
import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveStyle, resolveTheme, landingFor, hasLightMode, themeColorFor } from "./style.ts";

test("unknown or missing saved style falls back to brutalist (the default since 2026-12-02)", () => {
  assert.equal(resolveStyle(null), "brutalist");
  assert.equal(resolveStyle("bogus"), "brutalist");
  assert.equal(resolveStyle("arcade"), "arcade");
  assert.equal(resolveStyle("logbook"), "logbook");
  assert.equal(resolveStyle("brutalist"), "brutalist");
  assert.equal(resolveStyle("jelly"), "jelly");
  assert.equal(resolveStyle("gnar"), "gnar");
});

test("arcade is dark only, even with a saved light choice", () => {
  assert.equal(hasLightMode("arcade"), false);
  assert.equal(resolveTheme("arcade", "light", false), "dark");
});

test("gnarcisystem is dark only, even with a saved light choice", () => {
  assert.equal(hasLightMode("gnar"), false);
  assert.equal(resolveTheme("gnar", "light", false), "dark");
  assert.equal(resolveTheme("gnar", null, false), "dark");
});

test("a saved light choice comes back when leaving arcade", () => {
  assert.equal(resolveTheme("logbook", "light", true), "light");
});

test("with nothing saved, Brutalist starts on light paper and Logbook and Jelly follow the OS", () => {
  assert.equal(resolveTheme("brutalist", null, false), "light");
  assert.equal(resolveTheme("brutalist", null, true), "light");
  assert.equal(resolveTheme("brutalist", "dark", false), "dark");
  assert.equal(resolveTheme("logbook", null, true), "dark");
  assert.equal(resolveTheme("logbook", null, false), "light");
  assert.equal(resolveTheme("jelly", null, true), "dark");
  assert.equal(resolveTheme("jelly", null, false), "light");
  assert.equal(hasLightMode("jelly"), true);
});

test("the owner cookie sends / to /week, anything else to /welcome", () => {
  assert.equal(landingFor("a=1; ons-owner=1"), "/week");
  assert.equal(landingFor("ons-owner=1"), "/week");
  assert.equal(landingFor(null), "/welcome");
  assert.equal(landingFor("ons-owner=0"), "/welcome");
  assert.equal(landingFor("not-ons-owner=1"), "/welcome");
});

test("the pre-paint script makes the same choices as resolveStyle/resolveTheme", async () => {
  const { runInNewContext } = await import("node:vm");
  const { STYLE_INIT } = await import("./style.ts");
  for (const s of [null, "bogus", "arcade", "brutalist", "logbook", "jelly", "gnar"])
    for (const t of [null, "light", "dark"])
      for (const os of [false, true]) {
        const store: Record<string, string | null> = { "ons-style": s, "ons-theme": t };
        const ds: Record<string, string> = {};
        const meta = { content: "" };
        runInNewContext(STYLE_INIT, {
          document: { documentElement: { dataset: ds }, querySelector: () => meta },
          localStorage: { getItem: (k: string) => store[k] ?? null },
          matchMedia: () => ({ matches: os }),
        });
        const style = resolveStyle(s);
        const theme = resolveTheme(style, t, os);
        assert.deepEqual([ds.style, ds.theme, meta.content], [style, theme, themeColorFor(style, theme)], `${s}/${t}/${os}`);
      }
});

test("the phone browser bar takes each style's frame colour", () => {
  assert.equal(themeColorFor("arcade", "dark"), "#0b0b1a");
  assert.equal(themeColorFor("brutalist", "light"), "#f1efe9");
  assert.equal(themeColorFor("brutalist", "dark"), "#000000");
  assert.equal(themeColorFor("logbook", "light"), "#edf1ee");
  assert.equal(themeColorFor("logbook", "dark"), "#0f1210");
  assert.equal(themeColorFor("jelly", "light"), "#f4f0e8");
  assert.equal(themeColorFor("jelly", "dark"), "#101010");
  assert.equal(themeColorFor("gnar", "dark"), "#0a0a0a");
});
