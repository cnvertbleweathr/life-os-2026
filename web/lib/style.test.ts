// Run: node --test web/lib/style.test.ts   (Node 24 strips the types)
import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveStyle, resolveTheme, landingFor, hasLightMode } from "./style.ts";

test("unknown or missing saved style falls back to arcade", () => {
  assert.equal(resolveStyle(null), "arcade");
  assert.equal(resolveStyle("bogus"), "arcade");
  assert.equal(resolveStyle("logbook"), "logbook");
  assert.equal(resolveStyle("brutalist"), "brutalist");
});

test("arcade is dark only, even with a saved light choice", () => {
  assert.equal(hasLightMode("arcade"), false);
  assert.equal(resolveTheme("arcade", "light", false), "dark");
});

test("a saved light choice comes back when leaving arcade", () => {
  assert.equal(resolveTheme("logbook", "light", true), "light");
});

test("with nothing saved, two-mode styles follow the OS", () => {
  assert.equal(resolveTheme("brutalist", null, false), "light");
  assert.equal(resolveTheme("brutalist", null, true), "dark");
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
  for (const s of [null, "bogus", "arcade", "brutalist", "logbook"])
    for (const t of [null, "light", "dark"])
      for (const os of [false, true]) {
        const store: Record<string, string | null> = { "ons-style": s, "ons-theme": t };
        const ds: Record<string, string> = {};
        runInNewContext(STYLE_INIT, {
          document: { documentElement: { dataset: ds } },
          localStorage: { getItem: (k: string) => store[k] ?? null },
          matchMedia: () => ({ matches: os }),
        });
        const style = resolveStyle(s);
        assert.deepEqual([ds.style, ds.theme], [style, resolveTheme(style, t, os)], `${s}/${t}/${os}`);
      }
});
