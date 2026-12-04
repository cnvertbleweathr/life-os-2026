// Text-cell castle scenes, one per site style (after a0s/ascii-reef: every frame is simulated and drawn into a grid
// of character cells, so no two loops are the same). Used by components/ui/HeroCastle.tsx on /welcome, and by the
// standalone screensaver page. Engine only: no DOM outside the canvas it's given.
//   createCastle(canvas, { hero, cx }) → { setStyle, setMode, setCx, resize, render(tSeconds) }  (cx: castle centre, 0–1 of width)
//   mountCastle(el)  — hero wiring: follows <html data-style/data-theme> and the element's --castle-cx, stops offscreen / hidden tab,
//                       click pauses (remembered, shared with PixelScene), reduced motion = still frame.
// Hero mode draws on a transparent canvas (the page shows through) and leaves out text labels.

const h2 = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const sm = (t) => t * t * (3 - 2 * t);
const n2 = (x, y) => {
  const xi = Math.floor(x), yi = Math.floor(y), xf = sm(x - xi), yf = sm(y - yi);
  const a = h2(xi, yi), b = h2(xi + 1, yi), c = h2(xi, yi + 1), d = h2(xi + 1, yi + 1);
  return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
};
const rng = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (a, f) => a[Math.max(0, Math.min(a.length - 1, Math.floor(f * a.length)))];

export const CASTLE_STYLES = ["arcade", "brutalist", "logbook", "jelly", "gnar"];

export function createCastle(canvas, opts = {}) {
  const ctx = canvas.getContext("2d");
  const hero = !!opts.hero;
  let style = "gnar", mode = "dark";
  let dpr = 1, cw = 8, chh = 16, cols = 1, rows = 1, CH = [], FG = [], BG = [], M, U, V, P, TOP = [];
  const g = { cx: 0, gy: 0, s: 1, k: 0.5 };
  const mem = {}; // per-style caches (stars, bubbles, lightning)

  // ── grid ──
  function resize() {
    const r = canvas.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(r.width * dpr)); canvas.height = Math.max(1, Math.round(r.height * dpr));
    const css = hero ? Math.max(8, Math.min(12, Math.round(r.width / 64))) : Math.max(9, Math.min(18, Math.round(r.width / 110)));
    const fs = css * dpr;
    ctx.font = `${fs}px "IBM Plex Mono", ui-monospace, monospace`; ctx.textBaseline = "top";
    cw = ctx.measureText("M").width; chh = Math.round(fs * 1.2);
    cols = Math.ceil(canvas.width / cw); rows = Math.ceil(canvas.height / chh);
    const n = cols * rows;
    CH = new Array(n); FG = new Array(n); BG = new Array(n);
    M = new Uint8Array(n); U = new Float32Array(n); V = new Float32Array(n); P = new Int8Array(n);
    layout();
  }
  function layout() {
    const th = T[style];
    g.k = cw / chh; g.cx = cols * (opts.cx ?? 0.5); g.gy = Math.round(rows * (hero ? th.hgy ?? th.gy : th.gy));
    g.s = Math.min(cols * (hero ? 0.0098 : 0.0085), (rows * (hero ? 0.66 : 0.6)) / (80 * g.k));
  }
  const put = (x, y, c, fg, bg) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= cols || y >= rows) return; const i = y * cols + x; CH[i] = c; FG[i] = fg; BG[i] = bg; };
  const txt = (x, y, s, fg) => { for (let j = 0; j < s.length; j++) if (s[j] !== " ") put(x + j, y, s[j], fg); };
  const spr = (x, y, lines, fg) => lines.forEach((l, r) => txt(x, y + r, l, fg));
  const disc = (cx, cy, r, fn) => { for (let y = Math.floor(cy - (r + 1) * g.k); y <= cy + (r + 1) * g.k; y++) { const dy = (y - cy) / g.k; for (let x = Math.round(cx - r - 1); x <= cx + r + 1; x++) { const d = Math.hypot(x - cx, dy); if (d <= r + 0.3) fn(x, y, d / r); } } };
  function draw(bg) {
    if (hero) ctx.clearRect(0, 0, canvas.width, canvas.height); else { ctx.fillStyle = bg; ctx.fillRect(0, 0, canvas.width, canvas.height); }
    let last;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const i = y * cols + x, c = CH[i]; if (!c) continue; const px = x * cw, py = y * chh;
      if (BG[i]) { ctx.fillStyle = BG[i]; last = BG[i]; ctx.fillRect(px, py, cw + 0.6, chh + 0.6); }
      const k = FG[i]; if (k !== last) { ctx.fillStyle = k; last = k; }
      if (c === "█") ctx.fillRect(px, py, cw + 0.6, chh + 0.6);
      else if (c === "▀") ctx.fillRect(px, py, cw + 0.6, chh / 2);
      else if (c === "▄") ctx.fillRect(px, py + chh / 2, cw + 0.6, chh / 2 + 0.6);
      else if (c === "▌") ctx.fillRect(px, py, cw / 2, chh + 0.6);
      else if (c === "▐") ctx.fillRect(px + cw / 2, py, cw / 2 + 0.6, chh + 0.6);
      else if (c !== " ") ctx.fillText(c, px, py + chh * 0.08);
    }
  }

  // ── castle rasterizer: 1 body · 2 roof · 3 window · 4 gate · 5 merlon/cap · 6 finial ──
  const X = (a) => g.cx + a * g.s, Wd = (a) => a * g.s, Ht = (a) => a * g.s * g.k;
  function setc(x, y, m, u, v, p) { x = Math.round(x); if (x < 0 || y < 0 || x >= cols || y >= rows) return; const i = y * cols + x; M[i] = m; U[i] = u; V[i] = v; P[i] = p; }
  function build(spec, wob) {
    M.fill(0); TOP = [];
    spec.forEach((p, pid) => {
      const wall = p.k === "wall";
      const x0 = Math.round(X(wall ? p.x0 : p.x - p.w / 2)), x1 = Math.round(X(wall ? p.x1 : p.x + p.w / 2));
      const top = Math.round(g.gy - Ht(p.h)), H = g.gy - top, cxr = (x0 + x1) / 2;
      const sh = (y) => (wob ? Math.round((wob(pid) * (g.gy - y)) / Math.max(H, 1)) : 0);
      TOP[pid] = { x0, x1, top, cx: cxr, apex: top, sh };
      for (let y = top; y < g.gy; y++) for (let x = x0; x <= x1; x++) setc(x + sh(y), y, 1, (x - x0) / (x1 - x0 || 1), (y - top) / (H || 1), pid);
      if (!wall && spec.win !== false) {
        for (let y = top + 3; y < g.gy - 4; y += 5) {
          const xs = x1 - x0 >= 12 ? [cxr - 2, cxr + 2] : [cxr];
          for (const wx of xs) { setc(wx + sh(y), y, 3, 0.5, 0, pid); setc(wx + sh(y + 1), y + 1, 3, 0.5, 1, pid); }
        }
      }
      if (p.gate) {
        const gw = Math.round(Wd(p.gw)), gh = Math.round(Ht(p.gh)), ar = Math.max(1, Math.round((gw / 2) * g.k));
        for (let y = g.gy - gh; y < g.gy; y++) {
          const r = y - (g.gy - gh), hw = r < ar ? (gw / 2) * Math.sqrt(1 - ((ar - r) / ar) ** 2) : gw / 2;
          for (let x = Math.round(cxr - hw); x <= Math.round(cxr + hw); x++) setc(x, y, 4, (x - cxr + gw / 2) / gw, r / gh, pid);
        }
        TOP[pid].gate = { x0: Math.round(cxr - gw / 2), x1: Math.round(cxr + gw / 2), top: g.gy - gh };
      }
      const hw0 = (x1 - x0) / 2 + 1; let apex = top;
      if (p.roof === "crenel") {
        const y = top - 1;
        for (let x = x0 - 1; x <= x1 + 1; x++) { setc(x + sh(top), top, 1, (x - x0) / (x1 - x0 || 1), 0, pid); if ((x - x0 + 1) % 3 !== 2) setc(x + sh(y), y, 5, (x - x0) / (x1 - x0 || 1), 0, pid); }
        apex = y;
      } else if (p.roof === "flat") {
        for (let y = top - 2; y < top; y++) for (let x = x0 - 2; x <= x1 + 2; x++) setc(x, y, 5, (x - x0) / (x1 - x0 || 1), 0, pid);
        apex = top - 2;
      } else if (p.roof === "cone" || p.roof === "spire") {
        const R = Math.max(3, Math.round(Ht(p.rh))), w0 = hw0 + (p.eave ?? (p.roof === "cone" ? 1 : 0));
        for (let r = 0; r < R; r++) { const y = top - 1 - r, hw = w0 * (1 - r / R) ** (p.curve ?? 1); for (let x = Math.round(cxr - hw); x <= Math.round(cxr + hw); x++) setc(x + sh(y), y, 2, (x - (cxr - hw)) / (2 * hw || 1), r / R, pid); }
        if (p.roof === "spire") { const r2 = Math.round(R / 3); for (const sx of [x0, x1]) for (let r = 0; r < r2; r++) setc(sx + sh(top - 1 - r), top - 1 - r, 2, sx === x0 ? 0 : 1, r / r2, pid); }
        apex = top - 1 - R; setc(cxr + sh(apex), apex, 6, 0.5, 0, pid);
      } else if (p.roof === "step") {
        const th = Math.max(1, Math.round(Ht(4))), st = Math.max(1, Math.round(Wd(2))); let y = top - 1, hw = hw0;
        for (let tier = 0; tier < 3; tier++) { for (let r = 0; r < th; r++, y--) for (let x = Math.round(cxr - hw); x <= Math.round(cxr + hw); x++) setc(x, y, 2, (x - (cxr - hw)) / (2 * hw || 1), tier / 3, pid); hw -= st; if (hw < 1) break; }
        apex = y; setc(cxr, apex, 6, 0.5, 0, pid);
      }
      TOP[pid].apex = apex;
    });
  }
  function each(fn) {
    for (let y = 0; y < rows; y++) { const r = y * cols; for (let x = 0; x < cols; x++) { const i = r + x, m = M[i]; if (!m) continue;
      fn(x, y, m, U[i], V[i], P[i], x === 0 || M[i - 1] === 0, x === cols - 1 || M[i + 1] === 0, y === 0 || M[i - cols] === 0, i); } }
  }
  const drift = (fx, sp, t, span) => ((fx * cols + t * sp) % (cols + span)) - span / 2;

  // ── the five styles ──
  const T = {
    arcade: { gy: 0.64, hgy: 0.7,
      spec: [{ k: "wall", x0: -40, x1: 40, h: 16, roof: "crenel", gate: 1, gw: 12, gh: 13 }, { k: "tower", x: -44, w: 12, h: 30, roof: "step" }, { k: "tower", x: 44, w: 12, h: 30, roof: "step" },
        { k: "tower", x: -23, w: 9, h: 24, roof: "crenel" }, { k: "tower", x: 23, w: 9, h: 24, roof: "crenel" }, { k: "tower", x: 0, w: 20, h: 40, roof: "step" }],
      frame(t) {
        const C = { cy: "#05d9e8", mg: "#ff2a6d", yl: "#f9f871" }, R = rng(7);
        const S = mem.stars || (mem.stars = Array.from({ length: 140 }, () => [R(), R(), R() * 6, 1 + R() * 2, R() < 0.3]));
        for (const [sx, sy, ph, sp, c] of S) { const tw = Math.sin(t * sp + ph); if (tw < -0.2) continue; put(sx * cols, sy * (g.gy - 2), tw > 0.85 ? "*" : tw > 0.4 ? "+" : ".", c ? C.cy : "#8f87c9"); }
        const sr = Wd(32), scy = g.gy - Ht(30);
        for (let y = Math.floor(scy - sr * g.k); y < g.gy; y++) {
          const dy = (y - scy) / g.k; if (Math.abs(dy) > sr) continue; const hw = Math.sqrt(sr * sr - dy * dy), rel = (dy / sr + 1) / 2;
          if (dy > 0 && (y + Math.floor(t * 2)) % (rel > 0.8 ? 2 : 3) === 0) continue;
          const col = pick(["#f9f871", "#ffd25e", "#ffa45c", "#ff6f61", "#ff2a6d"], rel);
          for (let x = Math.round(g.cx - hw); x <= Math.round(g.cx + hw); x++) put(x, y, "=", col);
        }
        const depth = rows - g.gy;
        for (let n = 0; n < 26; n++) { const z = n + 1 - ((t * 1.1) % 1), y = Math.round(g.gy + (depth * 1.3) / z); if (y >= rows || y <= g.gy) continue; const col = z < 5 ? C.mg : "#7a1d52"; for (let x = 0; x < cols; x++) put(x, y, "-", col); }
        for (let kx = -14; kx <= 14; kx++) { let px = Math.round(g.cx); for (let y = g.gy + 1; y < rows; y++) {
          const x = Math.round(g.cx + ((kx * (y - g.gy)) / depth) * cols * 0.085), gl = kx === 0 ? "|" : kx < 0 ? "/" : "\\", col = (y - g.gy) / depth > 0.35 ? C.cy : "#0b6a76";
          const a = Math.min(px, x), b = Math.max(px, x); for (let xx = a; xx <= b; xx++) put(xx, y, b - a > 1 ? "_" : gl, col); px = x; } }
        for (let x = 0; x < cols; x++) put(x, g.gy, "=", C.mg);
        build(this.spec);
        each((x, y, m, u, v, p, eL, eR, eT) => {
          if (m === 1) { if (eL || eR) put(x, y, "|", C.cy); else if (eT) put(x, y, "=", C.cy); else { const b = y % 2 === 0 ? ((x + (y % 4 ? 3 : 0)) % 6 === 0 ? "|" : ".") : "_"; put(x, y, b, pick(["#6a4fd0", "#4a3a9a", "#33276e"], u), "#140f30"); } }
          else if (m === 5) put(x, y, "▄", C.cy);
          else if (m === 2) { if (eL || eR) put(x, y, "|", C.mg); else if (eT) put(x, y, "=", C.yl); else put(x, y, "▓", pick(["#ff5c8a", "#d61f5c", "#9e1747"], u), "#140f30"); }
          else if (m === 3) put(x, y, "█", Math.sin(t * 0.4 + h2(x, p) * 20) > -0.4 ? C.yl : "#2a2160");
          else if (m === 4) put(x, y, x % 2 === 0 ? "|" : y % 2 ? "-" : " ", C.mg, "#0b0716");
          else if (m === 6) { put(x, y, "^", C.yl); put(x, y - 1, "|", C.yl); txt(x + 1, y - 1, [">", "=>", "->"][Math.floor(t * 4 + x) % 3], C.yl); }
        });
        const ph = (t % 24) / 24;
        if (ph < 0.55) { const x = -14 + (cols + 28) * (ph / 0.55), y = Math.round(g.gy * 0.26 + Math.sin(t * 1.6) * 2);
          if (Math.floor(t * 5) % 2) spr(x, y - 2, ["  \\\\   //  ", "   \\\\_//   ", "~~=<(@)>=> "], C.mg); else spr(x, y, ["~~=<(@)>=> ", "   //\\\\    ", "  //  \\\\   "], C.mg);
          put(x + 6, y, "@", C.yl); }
        return "#0b0b1a";
      } },

    brutalist: { gy: 0.72, hgy: 0.76,
      // A brutalist civic fortress in oblique projection: each volume has a lit top face, a board-marked front and a
      // shadowed side. Facades: recessed window grids, precast fins, ribbon windows, slot windows, a blank stair core.
      // The keep is an inverted ziggurat on pilotis. Plaza with planters and people; crane, skybridge, antenna.
      frame(t) {
        const dk = mode === "dark";
        const C = dk
          ? { bg: "#000000", ink: "#8f8b82", acc: "#b6ff3b", front: "#2b2b29", top: "#4a4943", side: "#121211", tex: "#3b3b38", joint: "#1c1c1b", glass: "#070707", lit: "#cfc7ae", far: "#111111", farw: "#1c1c1b", pave: "#1c1c1b", mut: "#3a3935", tree: "#3d4a33" }
          : { bg: "#f1efe9", ink: "#0a0a0a", acc: "#ff3b00", front: "#3d3c39", top: "#7a776f", side: "#1c1b1a", tex: "#4f4e4a", joint: "#2a2927", glass: "#151515", lit: "#ece2c6", far: "#e2ded4", farw: "#d3cec2", pave: "#d6d2c6", mut: "#a8a295", tree: "#5c6150" };
        const XU = (u) => Math.round(X(u)), YU = (h) => Math.round(g.gy - Ht(h));
        // distant city, faint
        const R = rng(31), sky = mem.bsky || (mem.bsky = (() => { const a = []; let x = 0; while (x < 1) { const w = 0.02 + R() * 0.05; a.push([x, w, 0.12 + R() * 0.5, R()]); x += w + R() * 0.012; } return a; })());
        for (const [fx, fw, fh, seed] of sky) { const x0 = Math.round(fx * cols), x1 = Math.round((fx + fw) * cols), top = Math.round(g.gy - fh * g.gy * 0.62);
          for (let y = top; y < g.gy; y++) for (let x = x0; x < x1; x++) put(x, y, (x % 3 === 1 && (y - top) % 3 === 1 && h2(x, y + seed) > 0.4) ? "▪" : "█", (x % 3 === 1 && (y - top) % 3 === 1) ? C.farw : C.far, C.far); }
        [[0.05, 0.1, 26, 0.6], [0.45, 0.17, 14, 0.9], [0.72, 0.06, 34, 0.4], [0.25, 0.24, 10, 1.2]].forEach(([fx, fy, len, sp]) => {
          const x = drift(fx, sp, t, len + 20); for (let j = 0; j < Wd(len); j++) put(x + j, Math.round(fy * g.gy), "━", dk ? "#2a2a28" : "#b9b4a8"); });
        for (let b = 0; b < 4; b++) { const bx = ((b * 37 + t * (2 + b * 0.4)) % (cols + 10)) - 5, by = Math.round(g.gy * 0.3 + Math.sin(t * 0.7 + b) * 3 + b * 2); put(bx, by, Math.floor(t * 3 + b) % 2 ? "v" : "-", C.ink); }
        // tower crane behind the east block
        const mx = XU(60), mtop = YU(70), jl = Math.round(Wd(40)), cr = dk ? "#5a574f" : "#2a2927";
        for (let y = mtop; y < g.gy; y++) { put(mx - 1, y, "|", cr); put(mx + 1, y, "|", cr); put(mx, y, (y - mtop) % 2 ? "X" : "-", cr); }
        for (let x = mx - jl; x <= mx + Math.round(Wd(9)); x++) { put(x, mtop - 1, (x - mx) % 3 === 0 ? "+" : "=", cr); put(x, mtop, (x - mx) % 2 ? "\\" : "/", cr); }
        txt(mx - 1, mtop - 3, "/^\\", cr); for (let x = mx + 2; x <= mx + Math.round(Wd(9)); x++) put(x, mtop + 1, "█", cr);
        const hx = Math.round(mx - jl * (0.55 + 0.3 * Math.sin(t * 0.12))), hl = Math.round(Ht(30) + Math.sin(t * 0.35) * 3);
        for (let y = mtop + 1; y < mtop + hl; y++) put(hx, y, "|", cr); for (let j = -2; j <= 2; j++) put(hx + j, mtop + hl, "▄", cr);

        const D = 2; // oblique depth, in columns
        const winLit = (x, y) => { const k = h2(Math.floor(x / 5), y * 3.1); return k > 0.8 && Math.sin(t * 0.25 + k * 40) > -0.2 ? (k > 0.965 ? C.acc : C.lit) : null; };
        const base = (rx, ry, x, y) => { if (rx % 12 === 0 && rx) return ["│", C.joint, C.front]; return [(rx % 6 === 3 && ry % 4 === 2) ? "·" : ry % 4 === 1 ? "_" : " ", C.tex, C.front]; };
        const faces = {
          grid: (rx, ry, w, h, x, y) => { if (rx > 0 && rx < w - 1 && ry > 0 && ry < h - 1 && ry % 3 === 1) { if (rx % 5 === 1) return ["█", winLit(x, y) || C.glass]; if (rx % 5 === 2) return ["▌", winLit(x - 1, y) || C.glass, C.side]; } return base(rx, ry, x, y); },
          fins: (rx, ry, w, h, x, y) => { if (rx % 3 === 0) return ["▐", C.side, C.front]; if (ry % 2 === 0 && ry > 0) return ["█", winLit(x, y) || C.glass]; return ["_", C.tex, C.front]; },
          band: (rx, ry, w, h, x, y) => { const m = Math.floor(h / 2); if (ry === 0) return ["▀", C.top, C.front]; if (ry === m || ry === m - 1) return rx % 4 === 0 ? ["|", C.front, C.glass] : ["█", winLit(x, y) || C.glass]; if (ry === m + 1) return ["▀", C.side, C.front]; return base(rx, ry, x, y); },
          slots: (rx, ry, w, h, x, y) => { if (ry % 4 === 0 && ry > 0 && (rx % 7) < 4 && rx > 1 && rx < w - 2) return ["█", winLit(x, y) || C.glass]; if (ry % 4 === 1 && (rx % 7) < 4 && rx > 1 && rx < w - 2) return ["▀", C.side, C.front]; return base(rx, ry, x, y); },
          core: (rx, ry, w, h, x, y) => { if (rx === Math.floor(w / 2) && ry % 3 !== 0) return ["█", C.glass]; return base(rx, ry + 2, x, y); },
        };
        const vol = (x0u, x1u, h0, h1, kind) => {
          const x0 = XU(x0u), x1 = XU(x1u) - 1, yT = YU(h1), yB = YU(h0) - 1, w = x1 - x0 + 1, h = yB - yT + 1;
          for (let x = x0 + 1; x <= x1 + 1; x++) put(x, yT - 1, (x + yT) % 4 === 0 ? "-" : " ", C.side, C.top);
          for (let y = yT; y <= yB; y++) put(x1 + 1, y, y % 4 === 1 ? "_" : " ", C.front, C.side);
          for (let y = yT - 1; y <= yB - 1; y++) put(x1 + 2, y, " ", C.side, C.side);
          if (kind === "pilotis") {
            for (let y = yT; y <= yB; y++) for (let x = x0; x <= x1; x++) { const rx = x - x0, ry = y - yT;
              if (ry === 0) put(x, y, "▀", C.side, C.front);
              else if (rx % 7 === 0 || rx % 7 === 1) put(x, y, rx % 7 ? "▌" : "█", C.front, C.side);
              else if (ry < 2) put(x, y, " ", C.side, C.side);
              else put(x, y, rx % 7 === 4 ? "|" : " ", C.joint, dk ? "#0d0d0d" : "#262524"); }
            const dc = Math.round((x0 + x1) / 2); for (let y = yB - 2; y <= yB; y++) for (let x = dc - 2; x <= dc + 2; x++) put(x, y, "█", C.acc);
          } else for (let y = yT; y <= yB; y++) for (let x = x0; x <= x1; x++) { const r = faces[kind](x - x0, y - yT, w, h, x, y); put(x, y, r[0], r[1], r[2]); }
          return { x0, x1, yT, yB, cx: Math.round((x0 + x1) / 2) };
        };
        // massing, back to front, west to east
        const west = vol(-54, -36, 0, 26, "grid");
        const core = vol(-36, -30, 0, 40, "core");
        const pil = vol(-26, 10, 0, 8, "pilotis");
        const k1 = vol(-25, 9, 8, 17, "grid");
        const k2 = vol(-28, 12, 17, 25, "fins");
        const k3 = vol(-31, 15, 25, 32, "band");
        const plant = vol(-12, 2, 32, 36, "slots");
        const tall = vol(18, 28, 0, 56, "slots");
        const e1 = vol(32, 50, 0, 14, "grid"), e2 = vol(36, 50, 14, 20, "grid"), e3 = vol(41, 50, 20, 25, "fins");
        // rooftop: louvres on the plant room, water tank on the west block, antenna on the tall tower
        for (let x = plant.x0 + 1; x < plant.x1; x += 2) put(x, plant.yT + 1, "=", C.side, C.front);
        { const wx = west.cx - 3, wy = west.yT - 2; for (let j = 0; j < 6; j++) { put(wx + j, wy - 2, "█", C.top); put(wx + j, wy - 1, "█", C.front); } put(wx + 6, wy - 1, "█", C.side); put(wx, wy, "/", C.ink); put(wx + 5, wy, "\\", C.ink); }
        { const ax = tall.cx + 2, ah = Math.round(Ht(14)); for (let j = 1; j <= ah; j++) put(ax, tall.yT - 1 - j, j % 3 ? "|" : "+", C.ink); if (Math.floor(t * 1.2) % 2) put(ax, tall.yT - 2 - ah, "•", C.acc); }
        // skybridge from the keep to the tall tower
        { const by = Math.round((k2.yT + k2.yB) / 2) - 1; for (let x = k2.x1 + 3; x < tall.x0; x++) { put(x, by - 1, " ", C.side, C.top); put(x, by, (x % 3) ? "█" : "|", (x % 3) ? (winLit(x, by) || C.glass) : C.front, C.front); put(x, by + 1, "▀", C.side, C.front); } }
        // exterior stair down the west block, terraces with planting on the east block
        for (let y = west.yT + 2; y <= west.yB; y++) { const ph = (y - west.yT) % 6, sx = west.x0 - 1 - (ph < 3 ? ph : 5 - ph); put(sx, y, ph < 3 ? "\\" : "/", C.ink); put(west.x0 - 1, y, "|", C.ink); }
        for (const v of [e1, e2]) for (let x = v.x0; x < (v === e1 ? e2.x0 : e3.x0); x++) put(x, v.yT - 2, x % 3 ? "@" : "♣", C.tree);
        // plinth and plaza
        for (let y = g.gy; y < g.gy + 2; y++) for (let x = 0; x < cols; x++) put(x, y, "█", dk ? "#3a3935" : C.ink);
        for (let y = g.gy + 2; y < rows; y++) { const d = y - g.gy; for (let x = 0; x < cols; x++) { const k = Math.round((x - g.cx) / (4 + d * 0.9)); const onV = Math.abs(x - (g.cx + k * (4 + d * 0.9))) < 0.5;
          if (d % 2 === 0) put(x, y, "─", C.pave); else if (onV) put(x, y, "│", C.pave); } }
        for (const pu of [-46, -16, 24, 44]) { const px = XU(pu), py = g.gy + 3; if (py + 1 >= rows) continue; txt(px - 1, py - 1, "@@@", C.tree); put(px, py, "|", C.ink); txt(px - 2, py + 1, "[███]".replace(/█/g, "_"), C.ink); }
        const P = mem.bppl || (mem.bppl = Array.from({ length: 9 }, (_, i) => { const r = rng(i + 70); return [r(), 1.5 + r() * 3, r() < 0.5 ? 1 : -1, Math.floor(r() * 3)]; }));
        for (const [ph, sp, dir, lane] of P) { const span = cols + 10, x = dir > 0 ? ((ph * span + t * sp) % span) - 5 : span - 5 - ((ph * span + t * sp) % span), y = g.gy + 2 + lane * 2;
          if (y < rows) put(x, y, Math.floor(t * 4 + ph * 9) % 2 ? "i" : "ı", C.ink); }
        if (!hero) txt(2, rows - 1, "CIVIC CENTRE · RELEASE 26.12 · PLAN 1:500 · BÉTON BRUT", dk ? "#8f8b82" : C.ink);
        return C.bg;
      } },

    logbook: { gy: 0.56, hgy: 0.62,
      spec: [{ k: "wall", x0: -36, x1: 36, h: 12, roof: "crenel", gate: 1, gw: 9, gh: 10 }, { k: "tower", x: -39, w: 11, h: 26, roof: "cone", rh: 14 }, { k: "tower", x: 39, w: 11, h: 26, roof: "cone", rh: 14 },
        { k: "tower", x: -18, w: 8, h: 19, roof: "crenel" }, { k: "tower", x: 18, w: 8, h: 19, roof: "crenel" }, { k: "tower", x: 0, w: 16, h: 34, roof: "crenel" }, { k: "tower", x: 5, w: 6, h: 46, roof: "cone", rh: 12 }],
      frame(t) {
        const dk = mode === "dark";
        const C = dk ? { bg: "#0f1210", ink: "#edf1ee", gr: "#7fd1a3", gr2: "#3f7a5a", mut: "#9ea7a0", fa: "#26302a", st: "#3a443d" }
          : { bg: "#f8faf8", ink: "#141714", gr: "#1f6b46", gr2: "#7fae93", mut: "#7a817a", fa: "#dbe3dd", st: "#bcc7bf" };
        if (!hero) for (let y = 0; y < rows; y += 4) for (let x = 0; x < cols; x += 8) put(x, y, "+", C.fa);
        [[0.1, 0.1, 0.5], [0.55, 0.18, 0.35], [0.8, 0.06, 0.6]].forEach(([fx, fy, sp], j) => spr(drift(fx, sp, t, 24), Math.round(fy * g.gy), j % 2 ? ["  .--.   ", " (    )-. ", "(_______)"] : ["   .-.  ", ".-(   ). ", "(______)"], C.mut));
        // moat in front of the walls, then the hill below it
        const mw = Wd(54), my = g.gy + 1;
        const hw = Wd(100), yc = (x) => my + 2 + ((x - g.cx) / hw) ** 2 * (rows - g.gy) * 0.8;
        for (let n = 0; n < 9; n++) { const col = n === 0 ? C.gr : n % 4 === 0 ? C.mut : C.fa; let lab = false;
          for (let x = 0; x < cols; x++) { const a = yc(x) + n * 3.4, b = yc(x + 1) + n * 3.4; if (a >= rows) continue; const d = b - a, gl = Math.abs(d) < 0.5 ? "_" : d > 0 ? "\\" : "/";
            if (n === 0 && Math.abs(x - g.cx) < mw) continue; put(x, a, gl, col);
            if (Math.abs(d) > 1) for (let yy = Math.round(Math.min(a, b)) + 1; yy < Math.round(Math.max(a, b)); yy++) put(x, yy, "|", col);
            if (!hero && n % 4 === 0 && n && !lab && x > g.cx + Wd(48) && a < rows - 1) { txt(x + 1, Math.round(a) - 1, String(2140 - n * 10), C.mut); lab = true; } } }
        for (let x = Math.round(g.cx - mw); x <= g.cx + mw; x++) for (let r = 0; r < 2; r++) put(x, my + r, (Math.floor(x * 0.5 + t * 1.5 + r * 2) % 4) ? "~" : "-", r ? C.gr2 : C.gr);
        for (let y = my + 2; y < rows; y++) put(g.cx + Math.sin((y - my) * 0.45) * Wd(5), y, y % 2 ? "." : ":", C.mut);
        // trees: pines on the slopes, round oaks in front
        const tr = mem.tr || (mem.tr = [[-92, 0], [-84, 1], [-76, 0], [-67, 0], [-58, 1], [-100, 0], [60, 0], [69, 1], [78, 0], [86, 0], [95, 1], [104, 0], [-48, 1], [50, 1]]);
        for (const [tu, oak] of tr) { const x = Math.round(X(tu)), base = Math.round(yc(x)) - 1, sw = Math.round(Math.sin(t * 0.9 + tu) * 0.6);
          if (oak) { spr(x - 3 + sw, base - 5, [" .@@@. "], C.gr); spr(x - 3, base - 4, ["@@&@@@@", " '@&@' "], C.gr); put(x, base - 2, "|", C.ink); put(x, base - 1, "|", C.ink); }
          else { put(x + sw, base - 4, "^", C.gr); spr(x - 2, base - 3, [" /^\\ ", "//|\\\\"], C.gr); put(x, base - 1, "|", C.ink); } }
        build(this.spec);
        each((x, y, m, u, v, p, eL, eR, eT) => {
          if (m === 1) {
            if (eL || eR) put(x, y, "|", C.ink); else if (eT) put(x, y, "_", C.ink);
            else if (u > 0.62 && (x + y) % 2 === 0) put(x, y, "/", C.mut);
            else if (y % 2 === 0) put(x, y, "_", C.st); else if ((x + ((y >> 1) % 2) * 3) % 6 === 0) put(x, y, "|", C.st);
          } else if (m === 5) put(x, y, eL || eR ? "|" : "_", C.ink);
          else if (m === 2) { if (eL) put(x, y, "/", C.ink); else if (eR) put(x, y, "\\", C.ink); else if (u > 0.55 && (x + y) % 2 === 0) put(x, y, "/", C.mut); else if ((y + x) % 4 === 0) put(x, y, "-", C.st); }
          else if (m === 3) put(x, y, v < 0.5 ? "n" : "|", C.ink);
          else if (m === 4) put(x, y, x % 2 === 0 ? "|" : y % 2 === 0 ? "-" : " ", C.ink);
          else if (m === 6) { put(x, y, "|", C.ink); put(x, y - 1, "|", C.ink); txt(x + 1, y - 1, Math.floor(t * 2 + x) % 2 ? ">" : "=>", C.gr); }
        });
        // drawbridge and chains
        const gt = TOP[0] && TOP[0].gate; if (gt) { for (let x = gt.x0; x <= gt.x1; x++) { put(x, my, "=", C.ink); put(x, my + 1, "=", C.ink); } }
        // banners on the keep
        const kp = TOP[5]; if (kp) for (const bx of [kp.x0 + 2, kp.x1 - 3]) { const len = Math.max(3, Math.round(Ht(10))); for (let r = 0; r < len; r++) { put(bx, kp.top + 2 + r, "▒", C.gr); put(bx + 1, kp.top + 2 + r, "▒", C.gr); } txt(bx, kp.top + 2 + len, "V", C.gr); }
        // dimension line up the keep
        if (kp) { const dx = kp.x0 - 3; put(dx, kp.top - 1, "^", C.mut); for (let y = kp.top; y < g.gy - 1; y++) put(dx, y, "|", C.mut); put(dx, g.gy - 1, "v", C.mut); }
        const ann = (px, py, dir, label) => { px = Math.round(px); py = Math.round(py); put(px, py, "·", C.gr); const L = Wd(8) | 0; for (let j = 1; j <= L; j++) put(px + dir * j, py, "-", C.mut); txt(dir > 0 ? px + L + 2 : px - L - 2 - label.length, py, label, C.ink); };
        if (TOP[6]) ann(TOP[6].cx + 1, TOP[6].apex + 1, 1, "turret · 41 m");
        if (!hero) { if (TOP[1]) ann(TOP[1].x0 - 1, TOP[1].top + 2, -1, "W. tower"); if (TOP[2]) ann(g.cx + mw + 1, my, 1, "moat"); if (gt) ann(gt.x1 + 2, gt.top - 1, 1, "gatehouse");
          spr(cols - Wd(12) - 6, 2, ["  N  ", "  |  ", "W-+-E", "  |  ", "  S  "], C.gr);
          const d = new Date(); txt(2, 1, "FIELD LOG · CASTLE SURVEY · " + d.toLocaleDateString("en-US", { day: "2-digit", month: "short", year: "numeric" }).toUpperCase(), C.mut);
          txt(cols - 26, rows - 2, "|----|----|", C.ink); txt(cols - 26, rows - 1, "0    10   20 m", C.mut); }
        for (let i = 0; i < 5; i++) { const bx = ((t * 3.2) % (cols + 30)) - 20 + i * 3, by = Math.round(rows * 0.2) + Math.abs(i - 2); put(bx, by, Math.floor(t * 4 + i) % 2 ? "v" : "-", C.ink); }
        return C.bg;
      } },

    jelly: { gy: 0.74, hgy: 0.8,
      spec: [{ k: "wall", x0: -46, x1: 46, h: 13, roof: "crenel", gate: 1, gw: 12, gh: 10 },
        { k: "tower", x: -42, w: 15, h: 22, roof: "cone", rh: 12, eave: 3, curve: 1.3 }, { k: "tower", x: -23, w: 12, h: 30, roof: "crenel" },
        { k: "tower", x: 0, w: 24, h: 28, roof: "crenel" }, { k: "tower", x: 0, w: 11, h: 42, roof: "cone", rh: 15, eave: 3, curve: 1.3 },
        { k: "tower", x: 23, w: 12, h: 34, roof: "cone", rh: 13, eave: 3, curve: 1.3 }, { k: "tower", x: 42, w: 15, h: 20, roof: "crenel" }],
      frame(t) {
        const dk = mode === "dark";
        const C = dk ? { bg: "#101010", ink: "#f5f2ea", sheet: "#2a2a2a", icing: "#f5f2ea", gnd: "#11331f" } : { bg: "#f4f0e8", ink: "#111111", sheet: "#fffdf8", icing: "#fffdf8", gnd: "#bfeed3" };
        const candy = ["#21b56e", "#4d6fff", "#e8579f", "#14a9bd", "#7a62f0", "#f08a1c", "#ff5a4a"], Y = "#ffd84d";
        const tint = dk ? ["#11331f", "#1e2440", "#3a1a2b", "#0f3338", "#26203f", "#3a2a14", "#3a1612"] : ["#d4f7e4", "#dde4ff", "#ffe0ef", "#d3f5f8", "#ebe6ff", "#ffe9cf", "#ffe1dd"];
        disc(hero ? X(-38) : X(-64), g.gy - Ht(hero ? 66 : 72), Wd(hero ? 8 : 10), (x, y, d) => put(x, y, "█", d > 0.86 ? C.ink : Y));
        [[0.15, 0.16, 0.5], [0.62, 0.08, 0.3], [0.84, 0.26, 0.45]].forEach(([fx, fy, sp]) => { const cx = drift(fx, sp, t, 30), cy = Math.round(fy * g.gy), rw = Wd(9);
          for (const [ox, oy, col] of [[2, 1, C.ink], [0, 0, C.sheet]]) for (let y = -2; y <= 2; y++) { const hw = rw * Math.sqrt(1 - (y / 2.6) ** 2); for (let x = Math.round(cx - hw); x <= Math.round(cx + hw); x++) put(x + ox, cy + y + oy, "█", col); } });
        const B = mem.bb || (mem.bb = Array.from({ length: 22 }, (_, i) => { const r = rng(i + 3); return [r(), 0.6 + r() * 1.6, r(), r() < 0.35]; }));
        B.forEach(([fx, sp, ph, big], i) => put(fx * cols + Math.sin(t + ph * 9) * 2, rows - ((t * sp * 2 + ph * rows * 1.5) % (rows + 6)), big ? "O" : "o", candy[i % 7]));
        const tw = mem.tw || (mem.tw = { pid: 3, at: -9 }); if (t - tw.at > 9 || t < tw.at) { tw.pid = 1 + Math.floor(Math.random() * 6); tw.at = t; }
        const wob = (pid) => { let a = (pid === 4 ? 0.3 : 0.5) * Math.sin(t * 2.4 + pid * 1.7); const d = t - tw.at; if (pid === tw.pid && d < 3) a += 2.6 * Math.exp(-d * 1.8) * Math.sin(d * 11); return a; };
        build(this.spec, wob);
        each((x, y) => put(x + 2, y + 1, "█", C.ink));
        each((x, y, m, u, v, p, eL, eR, eT, i) => {
          const c = candy[p % 7], tn = tint[p % 7], tp = TOP[p];
          if (m === 1) {
            const drip = Math.floor(h2(x - tp.sh(y), p) * 3.2), icing = y - tp.top <= drip && y >= tp.top;
            const f = icing ? C.icing : Math.floor((y + p) / 2) % 2 ? c : tn;
            if (eL) put(x, y, "▌", C.ink, f); else if (eR) put(x, y, "▐", C.ink, f); else if (eT) put(x, y, "▀", C.ink, f); else put(x, y, "█", f);
          } else if (m === 5) put(x, y, "▄", candy[(x + p) % 7]);
          else if (m === 2) { const f = (Math.floor((u * 8)) % 2) ? c : tn; if (eL) put(x, y, "▌", C.ink, f); else if (eR) put(x, y, "▐", C.ink, f); else if (eT) put(x, y, "▀", C.ink, f); else put(x, y, "█", f); }
          else if (m === 3) put(x, y, v < 0.5 ? "▄" : "█", Y);
          else if (m === 4) { if (M[i - 1] !== 4) put(x, y, "▌", C.ink, Y); else if (M[i + 1] !== 4) put(x, y, "▐", C.ink, Y); else if (M[i - cols] !== 4) put(x, y, "▀", C.ink, Y); else put(x, y, "█", Y); }
          else if (m === 6) { put(x, y, "|", C.ink); put(x, y - 1, "|", C.ink); txt(x + 1, y - 1, Math.floor(t * 3 + x) % 2 ? "▶" : "▷", candy[(p + 2) % 7]); }
        });
        for (let x = 0; x < cols; x++) { put(x, g.gy, "▀", C.ink, candy[0]); for (let y = g.gy + 1; y < rows; y++) { const h = h2(x, y); put(x, y, h > 0.96 ? "*" : "█", h > 0.96 ? candy[(x + y) % 7] : C.gnd, h > 0.96 ? C.gnd : undefined); } }
        for (const lu of [-70, -60, 58, 68, 80, -82]) { const lx = Math.round(X(lu)), c = candy[Math.abs(lu) % 7]; for (let j = 1; j <= 3; j++) put(lx, g.gy - j, "|", C.ink); put(lx - 1, g.gy - 5, "▄", C.ink); put(lx, g.gy - 5, "▄", C.ink); put(lx + 1, g.gy - 5, "▄", C.ink);
          put(lx - 1, g.gy - 4, "█", c); put(lx, g.gy - 4, "@", Y, c); put(lx + 1, g.gy - 4, "█", c); }
        return C.bg;
      } },

    gnar: { gy: 0.62, hgy: 0.68,
      spec: [{ k: "wall", x0: -42, x1: 42, h: 16, roof: "crenel", gate: 1, gw: 9, gh: 13 }, { k: "tower", x: -38, w: 10, h: 32, roof: "spire", rh: 22 }, { k: "tower", x: -20, w: 8, h: 44, roof: "spire", rh: 26 },
        { k: "tower", x: 0, w: 16, h: 40, roof: "spire", rh: 34 }, { k: "tower", x: 19, w: 8, h: 50, roof: "spire", rh: 26 }, { k: "tower", x: 36, w: 10, h: 30, roof: "spire", rh: 20 }],
      frame(t) {
        const st = mem.ls || (mem.ls = { next: 6, at: -9, path: [] });
        if (t > st.next || t < st.at) { st.at = t; st.next = t + 7 + Math.random() * 12; const p = []; let x = g.cx + (Math.random() - 0.5) * Wd(90), y = 0; const end = g.gy - Ht(30);
          while (y < end) { const dx = Math.floor(Math.random() * 3) - 1; p.push([x, y, dx]); if (Math.random() < 0.08) { let bx = x, by = y; for (let k = 0; k < 8; k++) { const d = Math.random() < 0.5 ? -1 : 1; p.push([bx, by, d]); bx += d; by++; } } x += dx; y++; } st.path = p; }
        const fl = t - st.at, flash = fl < 0.12 || (fl > 0.2 && fl < 0.27), bolt = fl < 0.45;
        for (let i = 0; i < 60; i++) put(h2(i, 1) * cols, h2(i, 2) * g.gy * 0.8, ".", "#3d2a2a");
        const mr = Wd(13), mx = X(30), my = g.gy - Ht(70);
        for (let y = Math.floor(my - (mr + 3) * g.k); y <= my + (mr + 3) * g.k; y++) { const dy = (y - my) / g.k; for (let x = Math.round(mx - mr - 3); x <= mx + mr + 3; x++) { const d = Math.hypot(x - mx, dy);
          if (d < mr) { const l = 1 - (d / mr) * 0.7 - (n2(x * 0.35, y * 0.7) > 0.6 ? 0.35 : 0); put(x, y, pick(".:-=+*%@", l), pick(["#5a0202", "#8a0303", "#a4161a", "#e5383b"], l)); }
          else if (d < mr + 3 && h2(x, y) > 0.6) put(x, y, ".", "#3a0d0d"); } }
        for (let y = g.gy; y < rows; y++) { const f = (y - g.gy) / (rows - g.gy), hw = Wd(56) * (1 - f * 0.6) + n2(y * 0.3, 4) * Wd(8);
          for (let x = Math.round(g.cx - hw); x <= g.cx + hw; x++) { const h = h2(x, y); put(x, y, y === g.gy ? "^" : h < 0.3 ? "/" : h < 0.6 ? "\\" : h < 0.8 ? "." : ":", h < 0.5 ? "#3d2a2a" : "#2a1f1f"); } }
        build(this.spec);
        each((x, y, m, u, v, p, eL, eR) => {
          const l = Math.min(1, 0.12 + 0.55 * u + (flash ? 0.5 : 0) + (h2(x, y) - 0.5) * 0.15);
          if (m === 1) { if (eR) put(x, y, "|", flash ? "#f2e6e6" : "#c98a8f"); else if (eL) put(x, y, "|", "#3d2a2a"); else put(x, y, pick(".:;=+*#%", l), pick(["#2a1f1f", "#3d2a2a", "#5a3a3a", "#8a6a6a", "#c98a8f"], l), hero ? "#0d0b0b" : undefined); }
          else if (m === 2) { if (eL) put(x, y, "/", "#5a3a3a"); else if (eR) put(x, y, "\\", "#c98a8f"); else put(x, y, pick(":;^*#%", l), pick(["#2a1f1f", "#3d2a2a", "#5a3a3a", "#8a6a6a"], l), hero ? "#0d0b0b" : undefined); }
          else if (m === 5) put(x, y, "^", "#8a0303");
          else if (m === 3) put(x, y, "█", Math.sin(t * 3 + h2(x, p) * 30) > -0.6 ? "#ff4d4f" : "#8a0303");
          else if (m === 4) put(x, y, x % 2 ? "|" : " ", "#3d2a2a", "#000");
          else if (m === 6) put(x, y, "†", "#c98a8f");
        });
        const D = mem.dr || (mem.dr = Array.from({ length: 14 }, (_, i) => { const r = rng(i + 40); return [-41 + r() * 82, 3 + r() * 7, 0.6 + r() * 1.4, r() * 20]; }));
        for (const [xu, L, sp, ph] of D) { const x = Math.round(X(xu)); let yt = 0; while (yt < g.gy && M[yt * cols + x] === 0) yt++; if (yt >= g.gy) continue;
          const l = Math.floor((t * sp + ph) % (L + 8)), n = Math.min(l, L);
          for (let j = 0; j < n; j++) put(x, yt + 1 + j, j === n - 1 ? "•" : "|", j === n - 1 ? "#a4161a" : "#8a0303"); if (l > L) put(x, yt + 1 + l, ".", "#8a0303"); }
        for (let y = g.gy + 1; y < rows; y++) for (let x = 0; x < cols; x++) { const f = n2(x * 0.06 + t * 0.25, y * 0.35 - t * 0.05); if (f > 0.58) put(x, y, f > 0.7 ? "≈" : "~", f > 0.7 ? "#5a4a4a" : "#3d2a2a"); }
        for (let b = 0; b < 7; b++) { const x = g.cx + Math.sin(t * (0.3 + b * 0.07) + b * 2) * Wd(70), y = g.gy * 0.45 + Math.sin(t * (0.5 + b * 0.05) + b) * g.gy * 0.25; txt(x - 1, y, Math.floor(t * 6 + b) % 2 ? "^v^" : "-v-", "#a39494"); }
        if (bolt) for (const [x, y, dx] of st.path) put(x, y, dx > 0 ? "\\" : dx < 0 ? "/" : "|", fl < 0.3 ? "#f2e6e6" : "#8a6a6a");
        return flash ? "#2a1414" : "#0a0a0a";
      } },
  };

  function render(t) { CH.fill(undefined); BG.fill(undefined); draw(T[style].frame(t)); }
  return {
    resize,
    render,
    setStyle(s) { if (T[s] && s !== style) { style = s; layout(); } },
    setMode(m) { mode = m === "light" ? "light" : "dark"; },
    setCx(v) { if (v > 0 && v < 1 && v !== opts.cx) { opts.cx = v; layout(); } },
  };
}

/** Hero wiring for /welcome. Returns a cleanup function. */
export function mountCastle(el) {
  const canvas = el.querySelector("canvas"); if (!canvas) return () => {};
  const root = document.documentElement, KEY = "ons-px-paused";
  const c = createCastle(canvas, { hero: true });
  const sync = () => { c.setStyle(root.dataset.style || "brutalist"); c.setMode(root.dataset.theme || "light"); c.setCx(parseFloat(getComputedStyle(el).getPropertyValue("--castle-cx")) || 0.5); };
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  let paused = false; try { paused = localStorage.getItem(KEY) === "1"; } catch {}
  let visible = true, raf = 0, last = 0, t0 = performance.now();
  const still = () => reduce.matches || paused;
  const frame = (now) => { raf = 0; if (!visible || document.hidden) return; if (now - last >= 50) { last = now; c.render(still() ? 12 : (now - t0) / 1000); } if (!still()) raf = requestAnimationFrame(frame); };
  const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };
  const redraw = () => { last = 0; kick(); };
  sync(); c.resize(); redraw();
  const mo = new MutationObserver(() => { sync(); redraw(); }); mo.observe(root, { attributes: true, attributeFilter: ["data-style", "data-theme"] });
  const ro = new ResizeObserver(() => { c.resize(); redraw(); }); ro.observe(canvas);
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) redraw(); }); io.observe(el);
  const onVis = () => { if (!document.hidden) redraw(); };
  const onClick = () => { paused = !paused; try { localStorage.setItem(KEY, paused ? "1" : "0"); } catch {} el.setAttribute("aria-pressed", String(paused)); redraw(); };
  el.setAttribute("aria-pressed", String(paused));
  el.addEventListener("click", onClick); document.addEventListener("visibilitychange", onVis); reduce.addEventListener?.("change", redraw);
  document.fonts?.ready.then(() => { c.resize(); redraw(); });
  return () => { cancelAnimationFrame(raf); mo.disconnect(); ro.disconnect(); io.disconnect(); el.removeEventListener("click", onClick); document.removeEventListener("visibilitychange", onVis); reduce.removeEventListener?.("change", redraw); };
}
