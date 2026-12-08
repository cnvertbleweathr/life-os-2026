// Run: node --test web/lib/navMerge.test.ts   (Node strips the types)
import { test } from "node:test";
import assert from "node:assert/strict";
import { CORE_NAV, mergeNav, type NavItem, type PlugNav } from "./navMerge.ts";

const labels = (nav: NavItem[]) => nav.map((i) => (i.kind === "section" ? `#${i.label}` : i.href));

test("empty plugs leave core unchanged", () => {
  assert.deepEqual(mergeNav(CORE_NAV, []), CORE_NAV);
});

test("entry joins an existing section at its end", () => {
  const hello: PlugNav = { href: "/hello", label: "Hello", icon: "hello", section: "Play" };
  const out = labels(mergeNav(CORE_NAV, [hello]));
  assert.equal(out[out.indexOf("/sports") + 1], "/hello");
  assert.equal(out.at(-1), "/hello");
});

test("new section before a named one", () => {
  const e: PlugNav = { href: "/x", label: "X", icon: "x", section: "Degenerates Corner II", sectionBefore: "Play" };
  const out = labels(mergeNav(CORE_NAV, [e]));
  const i = out.indexOf("#Degenerates Corner II");
  assert.ok(i > 0);
  assert.equal(out[i + 1], "/x");
  assert.equal(out[i + 2], "#Play");
});

test("unknown icon and new section", () => {
  const e: PlugNav = { href: "/z", label: "Z", icon: "zzz", section: "Extra" };
  const nav = mergeNav(CORE_NAV, [e]);
  const out = labels(nav);
  assert.deepEqual(out.slice(-2), ["#Extra", "/z"]);
  const item = nav.at(-1)!;
  assert.ok(item.kind === "link" && item.icon === "zzz");
});

test("core nav is today's menu, in order", () => {
  assert.deepEqual(labels(CORE_NAV), [
    "#Today", "/week", "/habits", "/checkin", "/capture", "/secretary",
    "#Track", "/goals", "/fitness", "/reading", "/film", "/progeny",
    "#Degenerates Corner", "/cfb", "/nba", "/nhl",
    "#Play", "/music", "/kglw", "/sports",
  ]);
});
