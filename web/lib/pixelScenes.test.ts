// Run: node --test web/lib/pixelScenes.test.ts   (no canvas needed: scenes draw only once mounted in a browser)
import { test } from "node:test";
import assert from "node:assert/strict";
import { hasScene, mountScene, registerScene } from "./pixelScenes.js";

const noop = { ms: 100, still: 0, draw() {} };

test("register adds a scene", () => {
  assert.equal(hasScene("x-test"), false);
  registerScene("x-test", noop);
  assert.equal(hasScene("x-test"), true);
});

test("core names can't be replaced", () => {
  assert.throws(() => registerScene("week", noop), /week/);
});

test("unknown scene is a no-op", () => {
  const canvas = { getContext: () => ({}) };
  const el = { dataset: { scene: "nope" }, querySelector: () => canvas };
  const cleanup = mountScene(el);
  assert.equal(typeof cleanup, "function");
  cleanup();
});
