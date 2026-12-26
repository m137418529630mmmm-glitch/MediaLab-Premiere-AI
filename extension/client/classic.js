/*
 * MediaLab Graphics Engine v2
 * 50 lower thirds + 30 titles, each a genuinely different design (shape, layout, typography, motion).
 * Original code, Canvas 2D only. Targets CEP's Chromium 88: no roundRect, no letterSpacing,
 * no Array.prototype.at, no replaceAll.
 * render(canvas, style, params, tSeconds, timing) draws one transparent frame.
 */
(function (root) {
  "use strict";

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function c01(v) { return clamp(v, 0, 1); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  var TWO_PI = Math.PI * 2;
  var E = {
    lin: function (t) { return t; },
    outCubic: function (t) { return 1 - Math.pow(1 - t, 3); },
    inCubic: function (t) { return t * t * t; },
    inOutCubic: function (t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; },
    outExpo: function (t) { return t >= 1 ? 1 : 1 - Math.pow(2, -10 * t); },
    outBack: function (t) { var c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); },
    outBounce: function (t) {
      var n = 7.5625, d = 2.75;
      if (t < 1 / d) return n * t * t;
      if (t < 2 / d) { t -= 1.5 / d; return n * t * t + 0.75; }
      if (t < 2.5 / d) { t -= 2.25 / d; return n * t * t + 0.9375; }
      t -= 2.625 / d; return n * t * t + 0.984375;
    }
  };

  // presence of element idx (of n): staggered in, reverse-staggered out
  function pres(T, idx, n, ease) {
    n = n || 1; idx = idx || 0; ease = ease || E.outCubic;
    var st = n > 1 ? Math.min(0.09, (T.I * 0.5) / (n - 1)) : 0;
    var stO = n > 1 ? Math.min(0.09, (T.O * 0.5) / (n - 1)) : 0;
    var inLen = Math.max(0.12, T.I - (n - 1) * st);
    var outLen = Math.max(0.12, T.O - (n - 1) * stO);
    var a = c01((T.t - idx * st) / inLen);
    var b = c01((T.t - (T.D - T.O) - (n - 1 - idx) * stO) / outLen);
    return ease(a) * (1 - E.inCubic(b));
  }
  function hash(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }

  var PAL = {
    gold:    { n: "Gold",    c1: "#F5B700", c2: "#0B1220", c3: "#FFFFFF" },
    crimson: { n: "Crimson", c1: "#E63946", c2: "#14141A", c3: "#FFFFFF" },
    ocean:   { n: "Ocean",   c1: "#00B4D8", c2: "#03233A", c3: "#FFFFFF" },
    snow:    { n: "Snow",    c1: "#E11D48", c2: "#FFFFFF", c3: "#0F172A" },
    mint:    { n: "Mint",    c1: "#2EF2A0", c2: "#0A0F14", c3: "#FFFFFF" },
    violet:  { n: "Violet",  c1: "#8B5CF6", c2: "#120B2A", c3: "#FFFFFF" },
    sunset:  { n: "Sunset",  c1: "#FF7A18", c2: "#2A0A14", c3: "#FFFFFF" },
    steel:   { n: "Steel",   c1: "#94A3B8", c2: "#0F172A", c3: "#FFFFFF" },
    coral:   { n: "Coral",   c1: "#FF5A5F", c2: "#1B1B25", c3: "#FFFFFF" },
    lime:    { n: "Lime",    c1: "#B6F500", c2: "#0D1117", c3: "#FFFFFF" },
    royal:   { n: "Royal",   c1: "#2563EB", c2: "#0B1437", c3: "#FFFFFF" },
    pink:    { n: "Pink",    c1: "#EC4899", c2: "#1F0B1A", c3: "#FFFFFF" },
    teal:    { n: "Teal",    c1: "#14B8A6", c2: "#06201F", c3: "#FFFFFF" },
    mono:    { n: "Mono",    c1: "#FFFFFF", c2: "#000000", c3: "#FFFFFF" },
    paper:   { n: "Paper",   c1: "#111827", c2: "#F8FAFC", c3: "#111827" }
  };
  var RTL_RE = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
  var MONO = '"Consolas", "Courier New", monospace';

  function lum(hex) {
    var h = String(hex || "#000000").replace("#", "");
    if (h.length === 3) h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
    var n = parseInt(h, 16) || 0;
    return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  }
  function rgba(hex, a) {
    var h = String(hex || "#000000").replace("#", "");
    if (h.length === 3) h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
    var n = parseInt(h, 16) || 0;
    return "rgba(" + ((n >> 16) & 255) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + c01(a) + ")";
  }

  // ------------------------------------------------------------------ renderer helper
  function G(canvas, params, T) {
    this.cv = canvas; this.c = canvas.getContext("2d");
    this.W = canvas.width; this.H = canvas.height;
    this.u = this.W >= this.H ? Math.min(this.W / 1920, this.H / 1080) : (this.W / 1920) * 1.6;
    this.mx = this.W * 0.07;
    this.T = T; this.P = params.colors;
    this.rtl = params.rtl;
    this.flip = !!params.rtl !== (params.side === "end");
    this.fam = params.font; this.name = params.text || ""; this.sub = params.noSide ? "" : (params.sub || ""); this.noSide = !!params.noSide;
    this._off = null;
  }
  var GP = G.prototype;
  GP.X = function (x, w) { return this.flip ? this.W - x - w : x; };
  GP.MX = function (x) { return this.flip ? this.W - x : x; };
  GP.str = function (s, caps) { s = s || ""; return (caps && !RTL_RE.test(s)) ? s.toUpperCase() : s; };
  GP.light = function () { return lum(this.P.c2) > lum(this.P.c3) ? this.P.c2 : this.P.c3; };
  GP.onColor = function (hex) { return lum(hex) > 0.6 ? "#0B1220" : "#FFFFFF"; };
  GP.subColor = function () { return lum(this.P.c1) > 0.55 ? this.P.c1 : "#FFFFFF"; };
  GP.initial = function () { var s = (this.name || "?").replace(/^\s+/, ""); return s ? s.charAt(0).toUpperCase() : "?"; };

  GP.rect = function (x, y, w, h, color, a) {
    if (w <= 0.3 || h <= 0.3) return;
    var c = this.c; c.globalAlpha = c01(a == null ? 1 : a); c.fillStyle = color;
    c.fillRect(this.X(x, w), y, w, h); c.globalAlpha = 1;
  };
  GP.rectC = function (cx, y, w, h, color, a) {
    if (w <= 0.3 || h <= 0.3) return;
    var c = this.c; c.globalAlpha = c01(a == null ? 1 : a); c.fillStyle = color;
    c.fillRect(cx - w / 2, y, w, h); c.globalAlpha = 1;
  };
  GP.wipe = function (x, y, w, h, color, p, dir, a) {
    p = c01(p); if (p <= 0.002) return;
    if (dir === "r") this.rect(x, y, w * p, h, color, a);
    else if (dir === "l") this.rect(x + w * (1 - p), y, w * p, h, color, a);
    else if (dir === "d") this.rect(x, y, w, h * p, color, a);
    else if (dir === "u") this.rect(x, y + h * (1 - p), w, h * p, color, a);
    else if (dir === "c") this.rect(x + w * (1 - p) / 2, y, w * p, h, color, a);
    else this.rect(x, y + h * (1 - p) / 2, w, h * p, color, a);
  };
  GP.rrect = function (x, y, w, h, r, color, a, stroke, lw) {
    if (w <= 0.3 || h <= 0.3) return;
    var c = this.c, L = this.X(x, w); r = Math.min(r, w / 2, h / 2);
    c.globalAlpha = c01(a == null ? 1 : a);
    c.beginPath(); c.moveTo(L + r, y);
    c.arcTo(L + w, y, L + w, y + h, r); c.arcTo(L + w, y + h, L, y + h, r);
    c.arcTo(L, y + h, L, y, r); c.arcTo(L, y, L + w, y, r); c.closePath();
    if (color) { c.fillStyle = color; c.fill(); }
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw || 2; c.stroke(); }
    c.globalAlpha = 1;
  };
  GP.cir = function (x, y, r, color, a, stroke, lw) {
    if (r <= 0.3) return;
    var c = this.c; c.globalAlpha = c01(a == null ? 1 : a);
    c.beginPath(); c.arc(this.MX(x), y, r, 0, TWO_PI);
    if (color) { c.fillStyle = color; c.fill(); }
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw || 2; c.stroke(); }
    c.globalAlpha = 1;
  };
  GP.line = function (x1, y1, x2, y2, w, color, a, cap) {
    if (Math.abs(x2 - x1) + Math.abs(y2 - y1) < 0.6) return;
    var c = this.c; c.globalAlpha = c01(a == null ? 1 : a);
    c.strokeStyle = color; c.lineWidth = w; c.lineCap = cap || "butt";
    c.beginPath(); c.moveTo(this.MX(x1), y1); c.lineTo(this.MX(x2), y2); c.stroke(); c.globalAlpha = 1;
  };
  GP.path = function (pts) {
    var c = this.c, self = this; c.beginPath();
    pts.forEach(function (p, i) { var px = self.MX(p[0]); if (i === 0) c.moveTo(px, p[1]); else c.lineTo(px, p[1]); });
    c.closePath();
  };
  GP.poly = function (pts, color, a) {
    var c = this.c; c.globalAlpha = c01(a == null ? 1 : a); c.fillStyle = color; this.path(pts); c.fill(); c.globalAlpha = 1;
  };
  GP.polyS = function (pts, stroke, lw, a, prog) {
    var c = this.c, per = 0, i, n = pts.length;
    for (i = 0; i < n; i++) { var q = pts[(i + 1) % n]; per += Math.sqrt(Math.pow(q[0] - pts[i][0], 2) + Math.pow(q[1] - pts[i][1], 2)); }
    c.save(); c.globalAlpha = c01(a == null ? 1 : a); c.strokeStyle = stroke; c.lineWidth = lw; c.lineJoin = "miter";
    this.path(pts);
    if (prog != null && prog < 1) { if (prog <= 0.002) { c.restore(); return; } c.setLineDash([per * prog, per]); }
    c.stroke(); c.restore();
  };
  GP.grad = function (x, y, w, h, stops, dir, a) {
    if (w <= 0.3 || h <= 0.3) return;
    var c = this.c, L = this.X(x, w);
    var g = dir === "v" ? c.createLinearGradient(0, y, 0, y + h) : (this.flip ? c.createLinearGradient(L + w, 0, L, 0) : c.createLinearGradient(L, 0, L + w, 0));
    stops.forEach(function (s) { g.addColorStop(s[0], s[1]); });
    c.globalAlpha = c01(a == null ? 1 : a); c.fillStyle = g; c.fillRect(L, y, w, h); c.globalAlpha = 1;
  };
  GP.clip = function (x, y, w, h, fn) {
    if (w <= 0.5 || h <= 0.5) return;
    var c = this.c; c.save(); c.beginPath(); c.rect(this.X(x, w), y, w, h); c.clip(); fn(); c.restore();
  };
  GP.clipRaw = function (x, y, w, h, fn) {
    if (w <= 0.5 || h <= 0.5) return;
    var c = this.c; c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip(); fn(); c.restore();
  };
  GP.clipPoly = function (pts, fn) { var c = this.c; c.save(); this.path(pts); c.clip(); fn(); c.restore(); };
  GP.withScale = function (cx, cy, s, fn) {
    var c = this.c; c.save(); c.translate(cx, cy); c.scale(s, s); c.translate(-cx, -cy); fn(); c.restore();
  };
  GP.rot = function (x, y, ang, fn) {
    var c = this.c; c.save(); c.translate(this.MX(x), y); c.rotate(this.flip ? -ang : ang); c.translate(-this.MX(x), -y); fn(); c.restore();
  };
  GP.stripes = function (x, y, w, h, color, gap, th, a) {
    if (w <= 0.5 || h <= 0.5) return;
    var self = this, c = this.c;
    this.clip(x, y, w, h, function () {
      c.globalAlpha = c01(a == null ? 1 : a); c.strokeStyle = color; c.lineWidth = th;
      var L = self.X(x, w);
      for (var k = -h; k < w + h; k += gap) { c.beginPath(); c.moveTo(L + k, y + h); c.lineTo(L + k + h, y); c.stroke(); }
      c.globalAlpha = 1;
    });
  };
  GP.dots = function (x, y, w, h, color, gap, rmax, a, fade) {
    var cols = Math.floor(w / gap), rows = Math.floor(h / gap), i, j;
    for (j = 0; j < rows; j++) for (i = 0; i < cols; i++) {
      var r = rmax * (fade ? (1 - i / cols) : 1);
      this.cir(x + gap / 2 + i * gap, y + gap / 2 + j * gap, r, color, a);
    }
  };

  // fonts / text
  GP.font = function (size, weight, fam, it) { return (it ? "italic " : "") + (weight || "700") + " " + Math.max(1, Math.round(size)) + "px " + (fam || this.fam); };
  GP.fit = function (str, size, weight, maxW, ex) {
    var c = this.c; ex = ex || {}; str = str || "";
    c.font = this.font(size, weight, ex.fam, ex.it);
    var w = c.measureText(str).width;
    if (maxW && w > maxW) { size = size * maxW / w; c.font = this.font(size, weight, ex.fam, ex.it); w = c.measureText(str).width; }
    return { s: str, size: size, weight: weight || "700", w: w, fam: ex.fam, it: ex.it };
  };
  GP.textAt = function (t, L, y, o) {
    if (!t.s) return; o = o || {};
    var c = this.c; c.save();
    c.font = this.font(t.size, t.weight, t.fam, t.it); c.textBaseline = "middle"; c.direction = this.rtl ? "rtl" : "ltr";
    if (this.rtl) { c.textAlign = "right"; L += t.w; } else { c.textAlign = "left"; }
    if (o.glow) { c.shadowColor = o.glow; c.shadowBlur = (o.glowBlur || 20) * this.u; }
    else if (o.shadow) { c.shadowColor = "rgba(0,0,0,0.6)"; c.shadowBlur = 16 * this.u; c.shadowOffsetY = 3 * this.u; }
    if (o.sa > 0) { c.globalAlpha = c01(o.sa); c.strokeStyle = o.sc || "#fff"; c.lineWidth = o.sw || 3; c.lineJoin = "round"; c.strokeText(t.s, L, y); }
    var a = o.a == null ? 1 : o.a;
    if (a > 0) { c.globalAlpha = c01(a); c.fillStyle = o.color || this.P.c3; c.fillText(t.s, L, y); }
    c.restore();
  };
  GP.text = function (t, x, y, o) { this.textAt(t, this.X(x, t.w), y, o); };
  GP.textC = function (t, y, o) { this.textAt(t, this.W / 2 - t.w / 2, y, o); };
  // text that slides inside its own mask: dir "up" rises, "dn" drops, "l" from the left
  GP.tmask = function (t, x, y, p, dir, o) {
    if (p <= 0.003) return;
    var pad = t.size * 0.18, off = (1 - p);
    var dx = 0, dy = 0;
    if (dir === "up") dy = off * t.size * 1.15; else if (dir === "dn") dy = -off * t.size * 1.15; else dx = -off * t.size * 1.2;
    o = o || {}; o.a = o.a == null ? p : o.a;
    var self = this;
    this.clip(x - pad, y - t.size * 0.75, t.w + pad * 2, t.size * 1.5, function () { self.text(t, x + dx, y + dy, o); });
  };
  GP.offscreen = function () {
    if (!this._off) this._off = document.createElement("canvas");
    if (this._off.width !== this.W || this._off.height !== this.H) { this._off.width = this.W; this._off.height = this.H; }
    var oc = this._off.getContext("2d");
    oc.setTransform(1, 0, 0, 1, 0, 0); oc.globalCompositeOperation = "source-over"; oc.globalAlpha = 1; oc.clearRect(0, 0, this.W, this.H);
    return this._off;
  };

  var REG = [];                           // all styles
  function reg(kind, name, pal, fn, v) { REG.push({ kind: kind, name: name, pal: pal, fn: fn, v: v || {} }); }
  var lowY = function (g) { return g.H * 0.80; };
  // name + subtitle pair with caps/size options
  function pair(g, o) {
    o = o || {};
    var u = g.u, mw = (o.maxW || 0.5) * g.W;
    return {
      nm: g.fit(g.str(g.name, o.capsN), (o.sn || 54) * u, o.wn || "700", mw, o.exN),
      sb: g.fit(g.str(g.sub, o.capsS), (o.ss || 28) * u, o.ws || "500", mw, o.exS)
    };
  }

  // ======================================================================= LOWER THIRDS 1-25

  // ── MediaLab SRT Signature Templates (Zero Overlap, Balanced Arabic Typography) ──
  reg("lower", "ML SRT — Glass Pill", "ocean", function (g) {
    var u = g.u, P = g.P, T = g.T, q = pair(g, { sn: 52, wn: "800", ss: 22, ws: "700", maxW: 0.68 }), nm = q.nm, sb = q.sb;
    var p1 = pres(T, 0, 3, E.outBack), p2 = pres(T, 1, 3), p3 = pres(T, 2, 3);
    var iconSz = g.noSide ? 0 : 44 * u, gap = g.noSide ? 0 : 22 * u, padX = 32 * u;
    var textW = Math.max(nm.w, sb.w);
    var boxW = padX * 2 + iconSz + gap + textW;
    var boxH = (sb.s ? 106 : 84) * u;
    var cx = g.W / 2, cy = g.H * 0.855;
    var bx = cx - boxW / 2, by = cy - boxH / 2;
    var c = g.c;
    c.save();
    c.globalAlpha = c01(p1);
    c.shadowColor = rgba(P.c1, 0.45);
    c.shadowBlur = 26 * u;
    g.rrect(bx, by, boxW, boxH, 22 * u, "rgba(10,12,18,0.92)", 1, rgba(P.c1, 0.72), 2.5 * u);
    c.restore();
    var ix = bx + padX;
    if (!g.noSide && iconSz > 0) {
      g.rrect(ix, cy - iconSz / 2, iconSz, iconSz, 11 * u, P.c1, c01(p1));
      var dr = 10 * u * c01(p1);
      if (dr > 1) g.poly([[ix + iconSz / 2, cy - dr], [ix + iconSz / 2 + dr, cy], [ix + iconSz / 2, cy + dr], [ix + iconSz / 2 - dr, cy]], "#0B1220", c01(p1));
    }
    var tx = ix + iconSz + gap;
    g.text(nm, tx, cy - (sb.s ? 15 : 0) * u, { a: p2, color: P.c1, shadow: true });
    if (sb.s) g.text(sb, tx, cy + 25 * u, { a: p3, color: "#E2E8F0" });
  });

  reg("lower", "ML SRT — Corner Tag", "gold", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 44, wn: "800", ss: 20, ws: "700", maxW: 0.48 }), nm = q.nm, sb = q.sb;
    var p1 = pres(T, 0, 3, E.outExpo), p2 = pres(T, 1, 3), p3 = pres(T, 2, 3);
    var iconSz = g.noSide ? 0 : 36 * u, gap = g.noSide ? 0 : 18 * u, padX = 24 * u;
    var boxW = padX * 2 + iconSz + gap + Math.max(nm.w, sb.w);
    var boxH = (sb.s ? 92 : 70) * u;
    var y = g.H * 0.14 - boxH / 2;
    g.rrect(x - (1 - p1) * 40 * u, y, boxW, boxH, 14 * u, "rgba(15,23,42,0.90)", p1, rgba(P.c1, 0.65), 2 * u);
    var ix = x + padX - (1 - p1) * 40 * u;
    if (!g.noSide && iconSz > 0) {
      g.rrect(ix, y + (boxH - iconSz) / 2, iconSz, iconSz, 9 * u, P.c1, p1);
      g.cir(ix + iconSz / 2, y + boxH / 2, 7 * u * p1, "#0F172A", p1);
    }
    var tx = ix + iconSz + gap;
    g.text(nm, tx, y + boxH * (sb.s ? 0.36 : 0.5), { a: p2, color: P.c1, shadow: true });
    if (sb.s) g.text(sb, tx, y + boxH * 0.74, { a: p3, color: "#CBD5E1" });
  });

  reg("lower", "ML SRT — Stat Card", "crimson", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 56, wn: "900", ss: 22, ws: "700", maxW: 0.50 }), nm = q.nm, sb = q.sb;
    var p1 = pres(T, 0, 3, E.outExpo), p2 = pres(T, 1, 3), p3 = pres(T, 2, 3);
    var padX = 30 * u, accentW = 10 * u, gap = 22 * u;
    var boxW = accentW + gap + Math.max(nm.w, sb.w) + padX * 1.4;
    var boxH = (sb.s ? 118 : 88) * u;
    var y = lowY(g) - boxH / 2;
    g.wipe(x, y, boxW, boxH, "rgba(11,15,24,0.93)", p1, "r", 1);
    g.rect(x, y, accentW, boxH * p1, P.c1, 1);
    var tx = x + accentW + gap;
    if (sb.s) {
      g.rrect(tx, y + 14 * u, sb.w + 24 * u, 30 * u, 6 * u, rgba(P.c1, 0.20), p2);
      g.text(sb, tx + 12 * u, y + 29 * u, { a: p2, color: P.c1 });
      g.text(nm, tx, y + 78 * u, { a: p3, color: "#FFFFFF", shadow: true });
    } else {
      g.text(nm, tx, y + boxH / 2, { a: p2, color: "#FFFFFF", shadow: true });
    }
  });

  reg("lower", "ML SRT — Editorial Strip", "mint", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 48, wn: "800", ss: 22, ws: "600", maxW: 0.56 }), nm = q.nm, sb = q.sb;
    var p1 = pres(T, 0, 3, E.inOutCubic), p2 = pres(T, 1, 3), p3 = pres(T, 2, 3);
    var padX = 32 * u, boxW = Math.max(nm.w, sb.w) + padX * 2, boxH = (sb.s ? 104 : 78) * u;
    var y = lowY(g) - boxH / 2;
    g.wipe(x, y, boxW, boxH, "rgba(12,16,26,0.92)", p1, "r", 1);
    g.wipe(x, y, boxW, 5 * u, P.c1, p1, "r", 1);
    g.text(nm, x + padX, y + boxH * (sb.s ? 0.38 : 0.52), { a: p2, color: "#FFFFFF", shadow: true });
    if (sb.s) g.text(sb, x + padX, y + boxH * 0.76, { a: p3, color: P.c1 });
  });

  reg("lower", "Classic Bar", "gold", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 54, ss: 28 }), nm = q.nm, sb = q.sb;
    var bw = 12 * u, px = 30 * u, h = (sb.s ? 118 : 86) * u, tw = Math.max(nm.w, sb.w) + px * 2, y = lowY(g) - h / 2;
    var pb = pres(T, 0, 3), pp = pres(T, 1, 3), pt = pres(T, 2, 3);
    g.rect(x, y + h * (1 - pb) / 2, bw, h * pb, P.c1);
    if (pp > 0.003) g.clip(x + bw, y, tw, h, function () { g.rect(x + bw - tw * (1 - pp), y, tw, h, P.c2, 0.94); });
    g.clip(x + bw, y, tw, h, function () {
      var off = (1 - pt) * 46 * u;
      g.text(nm, x + bw + px - off, y + h * (sb.s ? 0.37 : 0.5), { a: pt });
      if (sb.s) g.text(sb, x + bw + px - off * 1.25, y + h * 0.75, { a: pt, color: P.c1 });
    });
  });

  reg("lower", "Double Bar", "coral", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 50, wn: "800", ss: 24, capsN: true, capsS: true }), nm = q.nm, sb = q.sb;
    var h1 = 66 * u, h2 = sb.s ? 42 * u : 0, w1 = nm.w + 64 * u, w2 = sb.w + 60 * u, y0 = lowY(g) - (h1 + h2 + 6 * u) / 2;
    var p1 = pres(T, 0, 4), p2 = pres(T, 1, 4), p3 = pres(T, 2, 4), p4 = pres(T, 3, 4);
    g.wipe(x, y0, w1, h1, P.c1, p1, "r");
    if (h2) { g.wipe(x + 40 * u, y0 + h1 + 6 * u, w2, h2, P.c2, p2, "r", 0.95); g.rect(x + 40 * u + w2, y0 + h1 + 6 * u, 10 * u * p2, h2, P.c1); }
    g.clip(x, y0, w1, h1, function () { g.text(nm, x + 32 * u - (1 - p3) * 50 * u, y0 + h1 / 2, { a: p3, color: g.onColor(P.c1) }); });
    if (h2) g.clip(x + 40 * u, y0 + h1 + 6 * u, w2, h2, function () { g.text(sb, x + 70 * u - (1 - p4) * 40 * u, y0 + h1 + 6 * u + h2 / 2, { a: p4, color: "#FFFFFF" }); });
  });

  reg("lower", "Arrow Tag", "ocean", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 52, wn: "800", ss: 22, capsS: true, ws: "700" }), nm = q.nm, sb = q.sb;
    var h = 86 * u, w = nm.w + 70 * u, ar = 38 * u, ch = 34 * u, y = lowY(g) - h / 2 + 10 * u;
    var p1 = pres(T, 0, 3), p2 = pres(T, 1, 3), p3 = pres(T, 2, 3);
    g.clip(x, y - 80 * u, (w + ar + 4) * p1, h + 160 * u, function () {
      g.poly([[x, y], [x + w, y], [x + w + ar, y + h / 2], [x + w, y + h], [x, y + h]], P.c2, 0.95);
      g.rect(x, y, 8 * u, h, P.c1);
    });
    if (sb.s) {
      g.wipe(x, y - ch, sb.w + 36 * u, ch, P.c1, p2, "r");
      g.clip(x, y - ch, sb.w + 36 * u, ch, function () { g.text(sb, x + 18 * u - (1 - p3) * 30 * u, y - ch / 2, { a: p3, color: g.onColor(P.c1) }); });
    }
    g.clip(x, y, w, h, function () { g.text(nm, x + 36 * u - (1 - p3) * 40 * u, y + h / 2, { a: p3 }); });
  });

  reg("lower", "Notched Corner", "violet", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 50, ss: 26 }), nm = q.nm, sb = q.sb;
    var h = (sb.s ? 120 : 90) * u, w = Math.max(nm.w, sb.w) + 84 * u, c = 24 * u, y = lowY(g) - h / 2, o = 12 * u;
    var p1 = pres(T, 0, 3), p2 = pres(T, 1, 3), p3 = pres(T, 2, 3);
    var pts = function (dx, dy) { return [[x + c + dx, y + dy], [x + w + dx, y + dy], [x + w + dx, y + h - c + dy], [x + w - c + dx, y + h + dy], [x + dx, y + h + dy], [x + dx, y + c + dy]]; };
    g.polyS(pts(o, o), P.c1, 3 * u, 1, p1);
    g.clip(x, y - 20 * u, (w + o + 4) * p2, h + 60 * u, function () { g.poly(pts(0, 0), P.c2, 0.96); });
    g.text(nm, x + 40 * u - (1 - p3) * 30 * u, y + h * (sb.s ? 0.38 : 0.5), { a: p3 });
    if (sb.s) g.text(sb, x + 40 * u - (1 - p3) * 40 * u, y + h * 0.74, { a: p3, color: P.c1 });
  });

  reg("lower", "Icon Split", "mint", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 48, ss: 24 }), nm = q.nm, sb = q.sb;
    var h = 92 * u, w = Math.max(nm.w, sb.w) + 70 * u, y = lowY(g) - h / 2;
    var p1 = pres(T, 0, 3, E.outBack), p2 = pres(T, 1, 3), p3 = pres(T, 2, 3);
    var s = c01(p1);
    var sideW = g.noSide ? 0 : h;
    if (!g.noSide) {
      g.rect(x + h * (1 - s) / 2, y + h * (1 - s) / 2, h * s, h * s, P.c1);
      var icx = x + h / 2, icy = y + h / 2, ir = 18 * u * s;
      if (ir > 1) g.poly([[icx, icy - ir], [icx + ir, icy], [icx, icy + ir], [icx - ir, icy]], g.onColor(P.c1), s);
    } else {
      g.rect(x, y, 8 * u, h * s, P.c1);
      sideW = 8 * u;
    }
    if (p2 > 0.003) g.clip(x + sideW, y, w, h, function () { g.rect(x + sideW - w * (1 - p2), y, w, h, P.c2, 0.95); });
    g.clip(x + sideW, y, w, h, function () {
      g.text(nm, x + sideW + 32 * u - (1 - p3) * 40 * u, y + h * (sb.s ? 0.37 : 0.5), { a: p3 });
      if (sb.s) g.text(sb, x + sideW + 32 * u - (1 - p3) * 50 * u, y + h * 0.74, { a: p3, color: P.c1 });
    });
  });

  reg("lower", "News Ticker", "royal", function (g) {
    var u = g.u, P = g.P, T = g.T, q = pair(g, { sn: 46, ss: 24, capsS: true, ws: "800", maxW: 0.5 }), nm = q.nm, sb = q.sb;
    var h = 92 * u, y = g.H * 0.86 - h / 2, x = g.mx, tab = sb.s ? sb.w + 64 * u : 0;
    var p1 = pres(T, 0, 4, E.inOutCubic), p2 = pres(T, 1, 4), p3 = pres(T, 2, 4), p4 = pres(T, 3, 4);
    g.wipe(0, y, g.W, h, P.c2, p1, "r", 0.96);
    g.wipe(0, y, g.W, 5 * u, P.c1, p1, "r");
    if (tab) {
      g.wipe(x, y, tab, h, P.c1, p2, "u");
      g.clip(x, y, tab, h, function () { g.text(sb, x + 32 * u, y + h / 2 + (1 - p3) * 40 * u, { a: p3, color: g.onColor(P.c1) }); });
    }
    g.clip(x + tab, y, g.W * 0.6, h, function () { g.text(nm, x + tab + 36 * u - (1 - p4) * 60 * u, y + h / 2, { a: p4 }); });
  });

  reg("lower", "Underline Draw", "violet", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, light = g.light(), q = pair(g, { sn: 62, wn: "800", maxW: 0.55 }), nm = q.nm, sb = q.sb;
    var yN = lowY(g) - 30 * u, p0 = pres(T, 0, 3), p1 = pres(T, 1, 3), p2 = pres(T, 2, 3);
    g.clip(x - 12 * u, yN - 56 * u, nm.w + 24 * u, 112 * u, function () { g.text(nm, x, yN + (1 - p0) * 70 * u, { a: p0, color: light, shadow: true }); });
    g.rect(x, yN + 46 * u, Math.max(nm.w, sb.w) * 1.04 * p1, 5 * u, P.c1);
    if (sb.s) g.text(sb, x + (1 - p2) * 36 * u, yN + 84 * u, { a: p2, color: light, shadow: true });
  });

  reg("lower", "Marker Highlight", "lime", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 58, wn: "900", ss: 28, maxW: 0.52 }), nm = q.nm, sb = q.sb;
    var h = nm.size * 1.25, yN = lowY(g) - 22 * u, p1 = pres(T, 0, 3, E.inOutCubic), p2 = pres(T, 1, 3), p3 = pres(T, 2, 3);
    g.wipe(x - 18 * u, yN - h / 2, nm.w + 36 * u, h, P.c1, p1, "r");
    g.clip(x - 18 * u, yN - h / 2, nm.w + 36 * u, h, function () { g.text(nm, x, yN + (1 - p2) * h, { a: p2, color: g.onColor(P.c1) }); });
    if (sb.s) g.tmask(sb, x, yN + h / 2 + 30 * u, p3, "up", { color: g.light(), shadow: true });
  });

  reg("lower", "Outline Box", "gold", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 50, ss: 26 }), nm = q.nm, sb = q.sb;
    var h = (sb.s ? 124 : 92) * u, w = Math.max(nm.w, sb.w) + 84 * u, y = lowY(g) - h / 2;
    var p1 = pres(T, 0, 3, E.inOutCubic), p2 = pres(T, 1, 3), p3 = pres(T, 2, 3);
    g.rect(x, y, w * p2, h, P.c2, 0.55);
    g.polyS([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], P.c1, 4 * u, 1, p1);
    g.rect(x - 7 * u, y - 7 * u, 16 * u * p1, 16 * u * p1, P.c1);
    g.text(nm, x + 42 * u, y + h * (sb.s ? 0.38 : 0.5), { a: p2, color: "#FFFFFF", shadow: true });
    if (sb.s) g.text(sb, x + 42 * u - (1 - p3) * 30 * u, y + h * 0.75, { a: p3, color: P.c1 });
  });

  reg("lower", "Gradient Fade", "sunset", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 54, wn: "800", ss: 26 }), nm = q.nm, sb = q.sb;
    var h = (sb.s ? 112 : 84) * u, w = Math.max(nm.w, sb.w) + 380 * u, y = lowY(g) - h / 2;
    var p1 = pres(T, 0, 3, E.inOutCubic), p2 = pres(T, 1, 3);
    g.clip(x, y, w * p1, h, function () { g.grad(x, y, w, h, [[0, rgba(P.c1, 0.97)], [0.5, rgba(P.c1, 0.7)], [1, rgba(P.c1, 0)]], "h"); });
    var tc = g.onColor(P.c1);
    g.text(nm, x + 36 * u - (1 - p2) * 40 * u, y + h * (sb.s ? 0.37 : 0.5), { a: p2, color: tc });
    if (sb.s) g.text(sb, x + 36 * u - (1 - p2) * 50 * u, y + h * 0.75, { a: p2 * 0.85, color: tc });
  });

  reg("lower", "Circle Badge", "pink", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, light = g.light(), q = pair(g, { sn: 52, wn: "800", ss: 26, maxW: 0.45 }), nm = q.nm, sb = q.sb;
    var r = g.noSide ? 0 : 50 * u, cy = lowY(g), p1 = pres(T, 0, 4, E.outBack), p2 = pres(T, 1, 4), p3 = pres(T, 2, 4), p4 = pres(T, 3, 4);
    if (!g.noSide) {
      g.cir(x + r, cy, r * c01(p1), P.c1, 1);
      var ir2 = 16 * u * c01(p1);
      if (ir2 > 1) {
        g.cir(x + r, cy, ir2 * 1.55, null, c01(p1) * 0.85, g.onColor(P.c1), 3 * u);
        g.poly([[x + r, cy - ir2], [x + r + ir2, cy], [x + r, cy + ir2], [x + r - ir2, cy]], g.onColor(P.c1), c01(p1));
      }
      g.cir(x + r, cy, (r + 13 * u) * p2, null, 0.9 * (1 - p2 * 0.2), P.c1, 3 * u);
    }
    var lx = g.noSide ? x : (x + 2 * r + 24 * u), lw = Math.max(nm.w, sb.w) + 20 * u;
    g.rect(lx, cy + 3 * u, lw * p2, 3 * u, P.c1);
    g.tmask(nm, lx, cy - 26 * u, p3, "up", { color: light, shadow: true });
    if (sb.s) g.tmask(sb, lx, cy + 36 * u, p4, "dn", { color: P.c1, shadow: true });
  });

  reg("lower", "Pill Capsule", "mint", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 46, ss: 24, maxW: 0.42 }), nm = q.nm, sb = q.sb;
    var hP = 92 * u, y = lowY(g) - hP / 2, wF = hP + Math.max(nm.w, sb.w) + 54 * u;
    var p0 = pres(T, 0, 3, E.outBack), p1 = pres(T, 1, 3, E.outExpo), p2 = pres(T, 2, 3);
    var d = hP * c01(p0), padSide = g.noSide ? 36 * u : hP, wClean = g.noSide ? (nm.w + 72 * u) : wF, pw = lerp(padSide, wClean, p1);
    if (p1 > 0.01) g.rrect(x, y, pw, hP, hP / 2, P.c2, 0.94);
    if (!g.noSide) {
      g.rrect(x + (hP - d) / 2, y + (hP - d) / 2, Math.max(d, 0.1), Math.max(d, 0.1), d / 2, P.c1, 1);
      g.rrect(x + hP / 2 - 9 * u * c01(p0), y + hP / 2 - 9 * u * c01(p0), 18 * u * c01(p0), 18 * u * c01(p0), 9 * u, g.onColor(P.c1), 1);
    }
    g.clip(x + (g.noSide ? 20 * u : hP - 6 * u), y, wClean - (g.noSide ? 40 * u : hP), hP, function () {
      g.text(nm, x + (g.noSide ? 36 * u : hP + 4 * u) - (1 - p2) * 30 * u, y + hP * (sb.s ? 0.36 : 0.5), { a: p2 });
      if (sb.s) g.text(sb, x + (g.noSide ? 36 * u : hP + 4 * u) - (1 - p2) * 40 * u, y + hP * 0.72, { a: p2, color: P.c1 });
    });
  });

  reg("lower", "Slanted Ribbon", "sunset", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 50, wn: "800", ss: 26, maxW: 0.45 }), nm = q.nm, sb = q.sb;
    var h = (sb.s ? 108 : 80) * u, s = 30 * u, y = lowY(g) - h / 2, w = Math.max(nm.w, sb.w) + 96 * u;
    var p0 = pres(T, 0, 3), p1 = pres(T, 1, 3), p2 = pres(T, 2, 3);
    g.clip(x - 4 * u, y - 14 * u, w + 80 * u, h + 28 * u, function () {
      var o1 = -(w + s + 30 * u) * (1 - p0), o2 = -(w + s + 30 * u) * (1 - p1);
      g.poly([[x + s + o1 + 16 * u, y - 10 * u], [x + w + s + o1 + 16 * u, y - 10 * u], [x + w + o1 + 16 * u, y + h + 10 * u], [x + o1 + 16 * u, y + h + 10 * u]], P.c1, 1);
      g.poly([[x + s + o2, y], [x + w + s + o2, y], [x + w + o2, y + h], [x + o2, y + h]], P.c2, 0.95);
    });
    g.clip(x + 10 * u, y, w + s, h, function () {
      g.text(nm, x + 44 * u - (1 - p2) * 50 * u, y + h * (sb.s ? 0.36 : 0.5), { a: p2 });
      if (sb.s) g.text(sb, x + 44 * u - (1 - p2) * 60 * u, y + h * 0.74, { a: p2, color: P.c1 });
    });
  });

  reg("lower", "Skew Stack", "crimson", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 48, wn: "800", ss: 24, capsS: true, ws: "700" }), nm = q.nm, sb = q.sb;
    var s = 26 * u, h1 = 66 * u, h2 = sb.s ? 44 * u : 0, w1 = nm.w + 80 * u, w2 = sb.w + 70 * u, y0 = lowY(g) - (h1 + h2 + 6 * u) / 2;
    var p1 = pres(T, 0, 4), p2 = pres(T, 1, 4), p3 = pres(T, 2, 4), p4 = pres(T, 3, 4);
    g.clip(x, y0 - 4 * u, (w1 + s) * p1, h1 + 8 * u, function () { g.poly([[x + s, y0], [x + w1 + s, y0], [x + w1, y0 + h1], [x, y0 + h1]], P.c1); });
    if (h2) {
      var x2 = x + 44 * u, y2 = y0 + h1 + 6 * u;
      g.clip(x2, y2 - 2 * u, (w2 + s) * p2, h2 + 4 * u, function () { g.poly([[x2 + s, y2], [x2 + w2 + s, y2], [x2 + w2, y2 + h2], [x2, y2 + h2]], P.c2, 0.95); });
      g.text(sb, x2 + 38 * u - (1 - p4) * 30 * u, y2 + h2 / 2, { a: p4 });
    }
    g.text(nm, x + 46 * u - (1 - p3) * 40 * u, y0 + h1 / 2, { a: p3, color: g.onColor(P.c1) });
  });

  reg("lower", "Triangle Corner", "teal", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 50, ss: 26 }), nm = q.nm, sb = q.sb;
    var h = (sb.s ? 118 : 88) * u, w = Math.max(nm.w, sb.w) + 100 * u, y = lowY(g) - h / 2;
    var p1 = pres(T, 0, 4), p2 = pres(T, 1, 4, E.outBack), p3 = pres(T, 2, 4), p4 = pres(T, 3, 4);
    g.wipe(x, y, w, h, P.c2, p1, "r", 0.95);
    g.wipe(x, y + h - 5 * u, w, 5 * u, P.c1, p3, "r");
    var tz = 58 * u * c01(p2);
    if (tz > 1) g.poly([[x, y], [x + tz, y], [x, y + tz]], P.c1);
    g.clip(x, y, w, h, function () {
      g.text(nm, x + 52 * u - (1 - p4) * 40 * u, y + h * (sb.s ? 0.42 : 0.5), { a: p4 });
      if (sb.s) g.text(sb, x + 52 * u - (1 - p4) * 50 * u, y + h * 0.76, { a: p4, color: P.c1 });
    });
  });

  reg("lower", "Corner Brackets", "ocean", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, light = g.light(), q = pair(g, { sn: 52, ss: 26, maxW: 0.42 }), nm = q.nm, sb = q.sb;
    var w = Math.max(nm.w, sb.w) + 90 * u, h = (sb.s ? 124 : 96) * u, y = lowY(g) - h / 2, t = 5 * u, L = 34 * u;
    var p0 = pres(T, 0, 2), p1 = pres(T, 1, 2), l = L * p0 * 1.6;
    g.rect(x, y, l, t, P.c1); g.rect(x, y, t, l, P.c1); g.rect(x + w - l, y, l, t, P.c1); g.rect(x + w - t, y, t, l, P.c1);
    g.rect(x, y + h - t, l, t, P.c1); g.rect(x, y + h - l, t, l, P.c1); g.rect(x + w - l, y + h - t, l, t, P.c1); g.rect(x + w - t, y + h - l, t, l, P.c1);
    g.rect(x + 14 * u, y + 14 * u, w - 28 * u, h - 28 * u, P.c2, 0.55 * p1);
    g.text(nm, x + 45 * u, y + h * (sb.s ? 0.38 : 0.5), { a: p1, color: light, shadow: true });
    if (sb.s) g.text(sb, x + 45 * u, y + h * 0.74, { a: p1, color: P.c1, shadow: true });
  });

  reg("lower", "Diamond Ornament", "gold", function (g) {
    var u = g.u, P = g.P, T = g.T, cx = g.W / 2, light = g.light(), q = pair(g, { sn: 56, wn: "700", ss: 24, capsS: true, ws: "600", maxW: 0.6 }), nm = q.nm, sb = q.sb;
    var yN = lowY(g) - 14 * u, p1 = pres(T, 0, 4, E.outBack), p2 = pres(T, 1, 4), p3 = pres(T, 2, 4), p4 = pres(T, 3, 4);
    var d = 13 * u * c01(p1), dx = nm.w / 2 + 46 * u;
    [-1, 1].forEach(function (sg) { if (d > 0.5) g.poly([[cx + sg * dx, yN - d], [cx + sg * dx + d, yN], [cx + sg * dx, yN + d], [cx + sg * dx - d, yN]], P.c1); });
    g.tmask(nm, cx - nm.w / 2, yN, p2, "up", { color: light, shadow: true });
    if (sb.s) {
      var ly = yN + 52 * u, ll = 130 * u * p3;
      g.rect(cx - sb.w / 2 - 22 * u - ll, ly - 1 * u, ll, 2.5 * u, P.c1);
      g.rect(cx + sb.w / 2 + 22 * u, ly - 1 * u, ll, 2.5 * u, P.c1);
      g.text(sb, cx - sb.w / 2, ly, { a: p4, color: P.c1, shadow: true });
    }
  });

  reg("lower", "Dot Matrix", "lime", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, light = g.light(), q = pair(g, { sn: 56, wn: "800", ss: 26, maxW: 0.5 }), nm = q.nm, sb = q.sb;
    var h = 104 * u, y = lowY(g) - h / 2, fw = 170 * u, p1 = pres(T, 0, 3), p2 = pres(T, 1, 3), p3 = pres(T, 2, 3);
    g.dots(x, y, fw, h, P.c1, 15 * u, 5.2 * u * p1, 1, true);
    g.tmask(nm, x + fw + 14 * u, y + h * (sb.s ? 0.34 : 0.5), p2, "up", { color: light, shadow: true });
    if (sb.s) g.tmask(sb, x + fw + 14 * u, y + h * 0.78, p3, "up", { color: P.c1, shadow: true });
  });

  reg("lower", "Stripe Tab", "royal", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 50, ss: 24 }), nm = q.nm, sb = q.sb;
    var h = 96 * u, tw = 70 * u, w = Math.max(nm.w, sb.w) + 70 * u, y = lowY(g) - h / 2;
    var p1 = pres(T, 0, 3), p2 = pres(T, 1, 3), p3 = pres(T, 2, 3);
    g.wipe(x, y, tw, h, P.c1, p1, "u");
    g.stripes(x, y, tw * (p1 > 0.99 ? 1 : 0), h, rgba(P.c2, 0.45), 15 * u, 6 * u, 1);
    if (p2 > 0.003) g.clip(x + tw, y, w, h, function () { g.rect(x + tw - w * (1 - p2), y, w, h, P.c2, 0.95); });
    g.clip(x + tw, y, w, h, function () {
      g.text(nm, x + tw + 30 * u - (1 - p3) * 40 * u, y + h * (sb.s ? 0.38 : 0.5), { a: p3 });
      if (sb.s) g.text(sb, x + tw + 30 * u - (1 - p3) * 50 * u, y + h * 0.74, { a: p3, color: P.c1 });
    });
  });

  reg("lower", "Swallowtail Banner", "coral", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 50, wn: "800", ss: 24, capsS: true, ws: "700" }), nm = q.nm, sb = q.sb;
    var h1 = 72 * u, h2 = sb.s ? 42 * u : 0, w1 = nm.w + 100 * u, w2 = sb.w + 80 * u, n1 = 28 * u, y0 = lowY(g) - (h1 + h2 + 8 * u) / 2;
    var p1 = pres(T, 0, 3), p2 = pres(T, 1, 3), p3 = pres(T, 2, 3);
    g.clip(x, y0 - 4 * u, (w1 + 4) * p1, h1 + 8 * u, function () { g.poly([[x, y0], [x + w1, y0], [x + w1 - n1, y0 + h1 / 2], [x + w1, y0 + h1], [x, y0 + h1]], P.c1); });
    if (h2) {
      var x2 = x + 48 * u, y2 = y0 + h1 + 8 * u;
      g.clip(x2, y2 - 2 * u, (w2 + 4) * p2, h2 + 4 * u, function () { g.poly([[x2, y2], [x2 + w2, y2], [x2 + w2 - 20 * u, y2 + h2 / 2], [x2 + w2, y2 + h2], [x2, y2 + h2]], P.c2, 0.96); });
      g.text(sb, x2 + 30 * u - (1 - p3) * 30 * u, y2 + h2 / 2, { a: p3 });
    }
    g.text(nm, x + 36 * u - (1 - p3) * 40 * u, y0 + h1 / 2, { a: p3, color: g.onColor(P.c1) });
  });

  reg("lower", "Tape Label", "pink", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 48, wn: "800", ss: 24, capsS: true, ws: "700" }), nm = q.nm, sb = q.sb;
    var h1 = 64 * u, h2 = 42 * u, w1 = nm.w + 60 * u, w2 = sb.w + 52 * u, y = lowY(g);
    var p1 = pres(T, 0, 3, E.outBack), p2 = pres(T, 1, 3, E.outBack), p3 = pres(T, 2, 3);
    var o1 = -(x + w1 + 100 * u) * (1 - c01(p1)), o2 = -(x + 30 * u + w2 + 100 * u) * (1 - c01(p2));
    g.rot(x, y, -0.035, function () {
      g.rect(x + o1, y - h1, w1, h1, P.c1);
      g.text(nm, x + o1 + 30 * u, y - h1 / 2, { a: p3, color: g.onColor(P.c1) });
    });
    if (sb.s) g.rot(x + 30 * u, y + h2, 0.026, function () {
      g.rect(x + 30 * u + o2, y + 4 * u, w2, h2, "#FFFFFF");
      g.text(sb, x + 30 * u + o2 + 26 * u, y + 4 * u + h2 / 2, { a: p3, color: "#111827" });
    });
  });

  reg("lower", "Speech Tag", "snow", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 48, ss: 24, maxW: 0.45 }), nm = q.nm, sb = q.sb;
    var h = (sb.s ? 108 : 82) * u, w = Math.max(nm.w, sb.w) + 100 * u, y = lowY(g) - h / 2 - 12 * u;
    var p1 = pres(T, 0, 3, E.outBack), p2 = pres(T, 1, 3);
    var s = lerp(0.6, 1, c01(p1));
    g.withScale(g.MX(x + 30 * u), y + h + 26 * u, s, function () {
      g.rrect(x, y, w, h, 22 * u, P.c2, c01(p1), P.c1, 3 * u);
      g.poly([[x + 28 * u, y + h - 1], [x + 70 * u, y + h - 1], [x + 28 * u, y + h + 28 * u]], P.c2, c01(p1));
      g.cir(x + 36 * u, y + h / 2, 11 * u, P.c1, c01(p1));
      g.text(nm, x + 64 * u, y + h * (sb.s ? 0.38 : 0.5), { a: p2, color: P.c3 });
      if (sb.s) g.text(sb, x + 64 * u, y + h * 0.74, { a: p2, color: P.c1 });
    });
  });

  reg("lower", "Stamp Box", "crimson", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 48, wn: "900", ss: 22, capsN: true, capsS: true, ws: "700" }), nm = q.nm, sb = q.sb;
    var w = Math.max(nm.w, sb.w) + 100 * u, h = (sb.s ? 122 : 92) * u, y = lowY(g) - h / 2, p = pres(T, 0, 2, E.outCubic), p2 = pres(T, 1, 2);
    var s = lerp(1.35, 1, p);
    g.rot(x + w / 2, y + h / 2, -0.03, function () {
      g.withScale(g.MX(x + w / 2), y + h / 2, s, function () {
        g.rect(x, y, w, h, P.c2, 0.7 * p);
        g.polyS([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], P.c1, 5 * u, p);
        g.polyS([[x + 10 * u, y + 10 * u], [x + w - 10 * u, y + 10 * u], [x + w - 10 * u, y + h - 10 * u], [x + 10 * u, y + h - 10 * u]], P.c1, 2 * u, p);
        g.text(nm, x + (w - nm.w) / 2, y + h * (sb.s ? 0.4 : 0.5), { a: p2, color: P.c3 });
        if (sb.s) g.text(sb, x + (w - sb.w) / 2, y + h * 0.75, { a: p2, color: P.c1 });
      });
    });
  });

  reg("lower", "Shutter Bars", "steel", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, light = g.light(), q = pair(g, { sn: 54, wn: "800", ss: 26, maxW: 0.45 }), nm = q.nm, sb = q.sb;
    var n = 6, bh = 15 * u, gap = 5 * u, bw = 130 * u, y0 = lowY(g) - (n * (bh + gap)) / 2;
    for (var i = 0; i < n; i++) {
      var p = pres(T, i, n + 1, E.outExpo), fromL = i % 2 === 0, bx = x + (fromL ? -1 : 1) * (1 - p) * bw;
      if (p > 0.003) (function (bxx, yy, col) { g.clip(x, yy, bw, bh, function () { g.rect(bxx, yy, bw, bh, col); }); })(bx, y0 + i * (bh + gap), i % 2 === 0 ? P.c1 : rgba(P.c1, 0.5));
    }
    var pt = pres(T, n, n + 1);
    g.tmask(nm, x + bw + 30 * u, lowY(g) - (sb.s ? 22 : 0) * u, pt, "l", { color: light, shadow: true });
    if (sb.s) g.tmask(sb, x + bw + 30 * u, lowY(g) + 30 * u, pt, "l", { color: P.c1, shadow: true });
  });

  // ======================================================================= LOWER THIRDS 25-50
  reg("lower", "Corner Label", "teal", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, light = g.light(), q = pair(g, { sn: 48, wn: "800", ss: 24, capsS: true, ws: "700", maxW: 0.45 }), nm = q.nm, sb = q.sb;
    var y = g.H * 0.13, sq = 26 * u, p1 = pres(T, 0, 4, E.outBack), p2 = pres(T, 1, 4), p3 = pres(T, 2, 4), p4 = pres(T, 3, 4);
    g.rect(x, y - sq / 2, sq * c01(p1), sq * c01(p1), P.c1);
    g.tmask(nm, x + sq + 20 * u, y, p3, "dn", { color: light, shadow: true });
    g.rect(x + sq + 20 * u, y + nm.size * 0.66, (nm.w) * p2, 4 * u, P.c1);
    if (sb.s) g.tmask(sb, x + sq + 20 * u, y + nm.size * 0.66 + 32 * u, p4, "dn", { color: P.c1, shadow: true });
  });

  reg("lower", "Mask Rise", "snow", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, light = g.light(), q = pair(g, { sn: 64, wn: "800", ss: 30, maxW: 0.55 }), nm = q.nm, sb = q.sb;
    var y = lowY(g) - 14 * u, sq = 18 * u, p0 = pres(T, 0, 3, E.outBack), p1 = pres(T, 1, 3), p2 = pres(T, 2, 3);
    g.rect(x, y - sq / 2, sq * c01(p0), sq * c01(p0), P.c1);
    g.clip(x + sq + 18 * u, y - 52 * u, nm.w + 20 * u, 104 * u, function () { g.text(nm, x + sq + 18 * u, y + (1 - p1) * 84 * u, { a: p1, color: light, shadow: true }); });
    if (sb.s) g.text(sb, x + sq + 18 * u, y + 62 * u + (1 - p2) * 18 * u, { a: p2, color: P.c1, shadow: true });
  });

  reg("lower", "Center Line", "teal", function (g) {
    var u = g.u, P = g.P, T = g.T, cx = g.W / 2, light = g.light(), q = pair(g, { sn: 58, wn: "800", ss: 28, maxW: 0.6 }), nm = q.nm, sb = q.sb;
    var yL = lowY(g), len = Math.max(nm.w, sb.w) + 70 * u, p0 = pres(T, 0, 3, E.outExpo), p1 = pres(T, 1, 3), p2 = pres(T, 2, 3);
    g.rectC(cx, yL - 2 * u, len * p0, 4 * u, P.c1);
    g.tmask(nm, cx - nm.w / 2, yL - 42 * u, p1, "up", { color: light, shadow: true });
    if (sb.s) g.tmask(sb, cx - sb.w / 2, yL + 34 * u, p2, "dn", { color: P.c1, shadow: true });
  });

  reg("lower", "Side Tag", "royal", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, light = g.light(), q = pair(g, { sn: 56, wn: "800", ss: 28, maxW: 0.5 }), nm = q.nm, sb = q.sb;
    var h = (sb.s ? 112 : 70) * u, y = lowY(g) - h / 2, p0 = pres(T, 0, 3), p1 = pres(T, 1, 3), p2 = pres(T, 2, 3);
    g.rect(x, y + h * (1 - p0), 9 * u, h * p0, P.c1);
    g.clip(x + 26 * u, y, Math.max(nm.w, sb.w) + 8 * u, h, function () {
      g.text(nm, x + 26 * u, y + h * (sb.s ? 0.30 : 0.5) + (1 - p1) * h, { a: p1, color: light, shadow: true });
      if (sb.s) g.text(sb, x + 26 * u, y + h * 0.78 + (1 - p2) * h, { a: p2, color: P.c1, shadow: true });
    });
  });

  reg("lower", "Vertical Role", "sunset", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, light = g.light(), q = pair(g, { sn: 54, wn: "800", ss: 20, capsS: true, ws: "800", maxW: 0.5 }), nm = q.nm, sb = q.sb;
    var h = 112 * u, yM = lowY(g), p0 = pres(T, 0, 3), p1 = pres(T, 1, 3), p2 = pres(T, 2, 3);
    if (sb.s) g.rot(x + 16 * u, yM, -Math.PI / 2, function () { g.text(sb, x + 16 * u - sb.w / 2, yM, { a: p1, color: P.c1 }); });
    g.rect(x + 44 * u, yM - h / 2 + h * (1 - p0) / 2, 5 * u, h * p0, P.c1);
    g.tmask(nm, x + 70 * u, yM, p2, "l", { color: light, shadow: true });
  });

  reg("lower", "Docu Accent Bar", "violet", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, light = g.light(), q = pair(g, { sn: 54, wn: "800", ss: 26, maxW: 0.52 }), nm = q.nm, sb = q.sb;
    var yM = lowY(g), barH = (sb.s ? 104 : 68) * u, p1 = pres(T, 0, 3), p2 = pres(T, 1, 3), p3 = pres(T, 2, 3);
    g.rrect(x, yM - barH / 2 + barH * (1 - p1) / 2, 10 * u, Math.max(2, barH * p1), 5 * u, P.c1, 1);
    g.rrect(x + 18 * u, yM - barH / 2 + barH * (1 - p1) / 2, 4 * u, Math.max(2, barH * p1), 2 * u, P.c1, 0.45);
    g.tmask(nm, x + 38 * u, yM - (sb.s ? 18 : 0) * u, p2, "up", { color: light, shadow: true });
    if (sb.s) g.tmask(sb, x + 38 * u, yM + 32 * u, p3, "dn", { color: P.c1, shadow: true });
  });

  reg("lower", "Typewriter", "mint", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 46, wn: "700", ss: 22, ws: "500", exN: { fam: MONO }, exS: { fam: MONO }, maxW: 0.5 }), nm = q.nm, sb = q.sb;
    var h = (sb.s ? 112 : 80) * u, w = Math.max(nm.w, sb.w) + 90 * u, y = lowY(g) - h / 2;
    var p1 = pres(T, 0, 3), pt = pres(T, 1, 3, E.lin), p3 = pres(T, 2, 3);
    g.wipe(x, y, w, h, P.c2, p1, "r", 0.93);
    g.rect(x, y, 6 * u, h * p1, P.c1);
    var n = Math.round(nm.s.length * c01(pt * 1.15)), tt = nm.s.substr(0, n);
    var typed = g.fit(tt, nm.size, nm.weight, 0, { fam: MONO });
    var ty = y + h * (sb.s ? 0.4 : 0.5);
    g.text(typed, x + 36 * u, ty, { a: p1, color: P.c3 });
    if (pt > 0.01 && Math.floor(T.t * 3.2) % 2 === 0) g.rect(x + 36 * u + typed.w + 4 * u, ty - nm.size * 0.55, nm.size * 0.5, nm.size * 1.1, P.c1, p1);
    if (sb.s) g.text(sb, x + 36 * u, y + h * 0.78, { a: p3, color: P.c1 });
  });

  reg("lower", "Glitch Name", "coral", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, light = g.light(), q = pair(g, { sn: 62, wn: "900", ss: 26, capsS: true, ws: "700", maxW: 0.52 }), nm = q.nm, sb = q.sb;
    var yM = lowY(g) - 10 * u, p = pres(T, 0, 2, E.lin), p2 = pres(T, 1, 2);
    var fr = Math.floor(T.t * 24), burst = (T.t > T.I + 0.6 && T.t < T.I + 0.8) || (T.t > T.D - T.O - 0.8 && T.t < T.D - T.O - 0.62);
    var j = (1 - c01(p * 1.3)) * 22 * u + (burst ? 9 * u : 0), jx = (hash(fr) - 0.5) * 2 * j;
    if (p > 0.01) {
      g.text(nm, x + jx, yM, { a: p * 0.9, color: "#FF2E63" });
      g.text(nm, x - jx, yM, { a: p * 0.9, color: "#00E5FF" });
      var bands = (j > 1) ? 4 : 0, bh = nm.size * 1.3 / 4;
      g.clip(x - 30 * u, yM - nm.size * 0.65, nm.w + 60 * u, nm.size * 1.3, function () { g.text(nm, x, yM, { a: p, color: light }); });
      for (var b = 0; b < bands; b++) {
        (function (b) {
          var off = (hash(fr * 7 + b) - 0.5) * 2 * j * 1.6;
          g.clip(x - 40 * u, yM - nm.size * 0.65 + b * bh, nm.w + 80 * u, bh, function () { g.text(nm, x + off, yM, { a: p, color: light }); });
        })(b);
      }
    }
    g.rect(x, yM + nm.size * 0.62, 90 * u * p2, 5 * u, P.c1);
    if (sb.s) g.text(sb, x, yM + nm.size * 0.62 + 34 * u, { a: p2, color: light, shadow: true });
  });

  reg("lower", "Light Sweep Glass", "ocean", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 50, ss: 26, maxW: 0.45 }), nm = q.nm, sb = q.sb;
    var h = (sb.s ? 108 : 80) * u, w = Math.max(nm.w, sb.w) + 100 * u, y = lowY(g) - h / 2, p1 = pres(T, 0, 2, E.outExpo), p2 = pres(T, 1, 2);
    var pw = w * p1;
    g.rrect(x, y, pw, h, 20 * u, "rgba(255,255,255,0.13)", 1, "rgba(255,255,255,0.4)", 2 * u);
    var s = c01((T.t - T.I * 0.8) / 1.3);
    if (s > 0 && s < 1 && p1 > 0.9) {
      var bx = x - 90 * u + (w + 180 * u) * E.inOutCubic(s);
      g.clip(x, y, w, h, function () { g.poly([[bx + 40 * u, y], [bx + 110 * u, y], [bx + 70 * u, y + h], [bx, y + h]], "#FFFFFF", 0.26); });
    }
    g.cir(x + 34 * u, y + h / 2, 10 * u * p2, P.c1, 1);
    g.text(nm, x + 62 * u - (1 - p2) * 30 * u, y + h * (sb.s ? 0.37 : 0.5), { a: p2, color: "#FFFFFF" });
    if (sb.s) g.text(sb, x + 62 * u - (1 - p2) * 40 * u, y + h * 0.75, { a: p2, color: P.c1 });
  });

  reg("lower", "Neon Outline", "pink", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 50, wn: "800", ss: 24, capsS: true, ws: "700", maxW: 0.45 }), nm = q.nm, sb = q.sb;
    var h = (sb.s ? 116 : 88) * u, w = Math.max(nm.w, sb.w) + 90 * u, y = lowY(g) - h / 2, p1 = pres(T, 0, 2, E.inOutCubic), p2 = pres(T, 1, 2);
    var c = g.c, flick = (T.t > T.I && T.t < T.I + 0.35) ? (hash(Math.floor(T.t * 30)) > 0.4 ? 1 : 0.35) : 1;
    if (p1 > 0.01) {
      c.save(); c.shadowColor = P.c1; c.shadowBlur = 22 * u;
      g.polyS([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], P.c1, 4 * u, flick, p1);
      g.polyS([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], "#FFFFFF", 1.5 * u, 0.7 * flick, p1);
      c.restore();
    }
    g.text(nm, x + 44 * u, y + h * (sb.s ? 0.38 : 0.5), { a: p2 * flick, color: "#FFFFFF", glow: P.c1, glowBlur: 20 });
    if (sb.s) g.text(sb, x + 44 * u, y + h * 0.76, { a: p2 * flick, color: P.c1, glow: P.c1, glowBlur: 12 });
  });

  reg("lower", "Social Handle", "royal", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 44, ss: 22, capsS: true, ws: "800", maxW: 0.26 }), nm = q.nm, sb = q.sb;
    var h = 88 * u, w = h + nm.w + (sb.s ? sb.w + 70 * u : 0) + 50 * u, y = lowY(g) - h / 2;
    var p1 = pres(T, 0, 3, E.outExpo), p2 = pres(T, 1, 3, E.outBack), p3 = pres(T, 2, 3), p4 = pres(T, 3, 3);
    var pw = Math.max(h * c01(p1 * 2), w * p1);
    if (p1 > 0.003) g.rrect(x, y, pw, h, h / 2, P.c2, 0.95, rgba(P.c1, 0.6), 2 * u);
    var r = (h / 2 - 8 * u) * c01(p2);
    g.cir(x + h / 2, y + h / 2, r, P.c1, 1);
    var at = g.fit("@", 40 * u * c01(p2) + 1, "800");
    g.text(at, x + h / 2 - at.w / 2, y + h / 2, { a: c01(p2), color: g.onColor(P.c1) });
    g.clip(x + h, y, w, h, function () { g.text(nm, x + h + 8 * u - (1 - p3) * 40 * u, y + h / 2, { a: p3, color: P.c3 }); });
    if (sb.s) {
      var cw = sb.w + 40 * u, cxp = x + h + nm.w + 34 * u;
      g.wipe(cxp, y + h / 2 - 20 * u, cw, 40 * u, P.c1, p4, "r");
      g.clip(cxp, y, cw, h, function () { g.text(sb, cxp + 20 * u, y + h / 2, { a: p4, color: g.onColor(P.c1) }); });
    }
  });

  reg("lower", "Subscribe Button", "crimson", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, light = g.light(), q = pair(g, { sn: 40, wn: "900", ss: 24, capsN: true, maxW: 0.4 }), nm = q.nm, sb = q.sb;
    var h = 82 * u, w = nm.w + h + 60 * u, y = lowY(g) - h / 2, p1 = pres(T, 0, 3, E.outBack), p2 = pres(T, 1, 3), p3 = pres(T, 2, 3);
    var press = 1 - 0.07 * Math.max(0, Math.sin(c01((T.t - (T.I + 0.6)) / 0.35) * Math.PI));
    g.withScale(g.MX(x + w / 2), y + h / 2, lerp(0.5, 1, c01(p1)) * press, function () {
      g.rrect(x, y, w, h, 18 * u, P.c1, c01(p1 * 1.5));
      g.cir(x + h / 2 + 4 * u, y + h / 2, 26 * u, "#FFFFFF", c01(p1));
      g.poly([[x + h / 2 - 6 * u, y + h / 2 - 12 * u], [x + h / 2 - 6 * u, y + h / 2 + 12 * u], [x + h / 2 + 14 * u, y + h / 2]], P.c1, c01(p1));
      g.text(nm, x + h + 22 * u, y + h / 2, { a: p2, color: g.onColor(P.c1) });
    });
    if (sb.s) g.text(sb, x + 8 * u, y + h + 30 * u + (1 - p3) * 14 * u, { a: p3, color: light, shadow: true });
  });

  reg("lower", "Location Pin", "teal", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, light = g.light(), q = pair(g, { sn: 50, wn: "800", ss: 24, ws: "600", maxW: 0.45 }), nm = q.nm, sb = q.sb;
    var yM = lowY(g), p1 = pres(T, 0, 3, E.outBounce), p2 = pres(T, 1, 3), p3 = pres(T, 2, 3);
    var drop = (1 - c01(p1)) * -120 * u, r = 22 * u, px = x + r, py = yM - 6 * u + drop;
    if (p1 > 0.003) {
      g.poly([[px - r * 0.82, py + r * 0.55], [px + r * 0.82, py + r * 0.55], [px, py + r * 2.1]], P.c1, c01(p1 * 3));
      g.cir(px, py, r, P.c1, c01(p1 * 3)); g.cir(px, py, r * 0.42, "#FFFFFF", c01(p1 * 3));
      g.cir(px, yM + r * 2.15, 14 * u * c01(p2) , null, 0.6, P.c1, 2 * u);
    }
    g.tmask(nm, x + 2 * r + 22 * u, yM - 14 * u, p2, "l", { color: light, shadow: true });
    g.rect(x + 2 * r + 22 * u, yM + 18 * u, nm.w * p2, 3 * u, P.c1);
    if (sb.s) g.tmask(sb, x + 2 * r + 22 * u, yM + 46 * u, p3, "dn", { color: P.c1, shadow: true });
  });

  reg("lower", "Quote Bar", "gold", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 44, wn: "600", ss: 22, ws: "700", maxW: 0.5, exN: { it: true } }), nm = q.nm, sb = q.sb;
    var h = (sb.s ? 124 : 92) * u, w = Math.max(nm.w, sb.w) + 170 * u, y = lowY(g) - h / 2, p1 = pres(T, 0, 3), p2 = pres(T, 1, 3, E.outBack), p3 = pres(T, 2, 3);
    g.wipe(x, y, w, h, P.c2, p1, "r", 0.93);
    g.rect(x, y, 7 * u, h * p1, P.c1);
    var qm = g.fit("\u201C", 110 * u * c01(p2) + 1, "900");
    g.text(qm, x + 24 * u, y + h * 0.6, { a: c01(p2), color: P.c1 });
    g.clip(x + 112 * u, y, w, h, function () {
      g.text(nm, x + 112 * u - (1 - p3) * 40 * u, y + h * (sb.s ? 0.38 : 0.5), { a: p3, color: P.c3 });
      if (sb.s) g.text(sb, x + 112 * u - (1 - p3) * 50 * u, y + h * 0.76, { a: p3, color: P.c1 });
    });
  });

  reg("lower", "Hexagon Badge", "lime", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 48, ss: 24, maxW: 0.45 }), nm = q.nm, sb = q.sb;
    var r = 56 * u, yM = lowY(g), w = Math.max(nm.w, sb.w) + 140 * u, p1 = pres(T, 0, 3, E.outBack), p2 = pres(T, 1, 3), p3 = pres(T, 2, 3);
    var rr = r * c01(p1), hex = [];
    for (var i = 0; i < 6; i++) hex.push([x + r + rr * Math.cos(Math.PI / 6 + i * Math.PI / 3), yM + rr * Math.sin(Math.PI / 6 + i * Math.PI / 3)]);
    g.clip(x + r, yM - 44 * u, w * p2, 88 * u, function () { g.rect(x + r, yM - 44 * u, w, 88 * u, P.c2, 0.94); });
    if (rr > 1) g.poly(hex, P.c1, 1);
    var ri = r * 0.42 * c01(p1), ihex = [];
    for (var ih = 0; ih < 6; ih++) ihex.push([x + r + ri * Math.cos(Math.PI / 6 + ih * Math.PI / 3), yM + ri * Math.sin(Math.PI / 6 + ih * Math.PI / 3)]);
    if (ri > 1) g.poly(ihex, g.onColor(P.c1), c01(p1));
    g.clip(x + 2 * r + 8 * u, yM - 50 * u, w, 100 * u, function () {
      g.text(nm, x + 2 * r + 28 * u - (1 - p3) * 40 * u, yM - (sb.s ? 15 : 0) * u, { a: p3 });
      if (sb.s) g.text(sb, x + 2 * r + 28 * u - (1 - p3) * 50 * u, yM + 24 * u, { a: p3, color: P.c1 });
    });
  });

  reg("lower", "Progress Line", "mint", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, light = g.light(), q = pair(g, { sn: 54, wn: "800", ss: 22, capsS: true, ws: "800", maxW: 0.45 }), nm = q.nm, sb = q.sb;
    var yM = lowY(g), tw = Math.max(nm.w, sb.w + 80 * u) + 40 * u, p1 = pres(T, 0, 3), p2 = pres(T, 1, 3), p3 = pres(T, 2, 3);
    var prog = c01((T.t - T.I * 0.6) / Math.max(0.5, T.D - T.O - T.I * 0.6)) * p2;
    g.tmask(nm, x, yM - 12 * u, p1, "up", { color: light, shadow: true });
    g.wipe(x, yM + 26 * u, tw, 7 * u, rgba("#FFFFFF", 0.28), p2, "r");
    g.rect(x, yM + 26 * u, tw * prog, 7 * u, P.c1);
    if (sb.s) g.text(sb, x + tw - sb.w, yM + 60 * u, { a: p3, color: P.c1, shadow: true });
  });

  reg("lower", "Stacked Chips", "pink", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 46, wn: "800", ss: 24, ws: "700", maxW: 0.45 }), nm = q.nm, sb = q.sb;
    var h1 = 68 * u, h2 = 46 * u, w1 = nm.w + 56 * u, w2 = sb.w + 48 * u, y0 = lowY(g) - (h1 + h2 + 8 * u) / 2;
    var p1 = pres(T, 0, 2, E.outBack), p2 = pres(T, 1, 2, E.outBack), s1 = c01(p1), s2 = c01(p2);
    g.withScale(g.MX(x), y0 + h1 / 2, lerp(0.6, 1, s1), function () {
      g.rrect(x, y0, w1, h1, 16 * u, "#FFFFFF", s1);
      g.text(nm, x + 28 * u, y0 + h1 / 2, { a: s1, color: "#111827" });
    });
    if (sb.s) g.withScale(g.MX(x + 46 * u), y0 + h1 + 8 * u + h2 / 2, lerp(0.6, 1, s2), function () {
      g.rrect(x + 46 * u, y0 + h1 + 8 * u, w2, h2, 14 * u, P.c1, s2);
      g.text(sb, x + 46 * u + 24 * u, y0 + h1 + 8 * u + h2 / 2, { a: s2, color: g.onColor(P.c1) });
    });
  });

  reg("lower", "Frosted Card", "violet", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 50, wn: "800", ss: 26, maxW: 0.45 }), nm = q.nm, sb = q.sb;
    var h = (sb.s ? 116 : 88) * u, w = Math.max(nm.w, sb.w) + 100 * u, y = lowY(g) - h / 2, p1 = pres(T, 0, 2, E.outExpo), p2 = pres(T, 1, 2);
    var c = g.c, Lx = g.X(x, w), gr = c.createLinearGradient(Lx, y, Lx + w, y + h);
    gr.addColorStop(0, P.c1); gr.addColorStop(1, P.c2);
    var s = lerp(0.85, 1, p1);
    g.withScale(g.MX(x + w / 2), y + h / 2, s, function () {
      g.rrect(x, y, w, h, 28 * u, gr, p1);
      g.clip(x, y, w, h, function () { g.cir(x + w - 20 * u, y + 10 * u, 90 * u, "#FFFFFF", 0.1 * p1); });
      g.text(nm, x + 44 * u, y + h * (sb.s ? 0.38 : 0.5), { a: p2, color: "#FFFFFF" });
      if (sb.s) g.text(sb, x + 44 * u, y + h * 0.74, { a: p2 * 0.78, color: "#FFFFFF" });
    });
  });

  reg("lower", "Curtain Box", "ocean", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 50, ss: 24, capsS: true, ws: "700", maxW: 0.45 }), nm = q.nm, sb = q.sb;
    var h = (sb.s ? 114 : 88) * u, w = Math.max(nm.w, sb.w) + 110 * u, y = lowY(g) - h / 2, p1 = pres(T, 0, 2), p2 = pres(T, 1, 2, E.inOutCubic);
    g.rect(x, y, w, h, P.c2, 0.94 * p1);
    g.text(nm, x + (w - nm.w) / 2, y + h * (sb.s ? 0.38 : 0.5), { a: p2 });
    if (sb.s) g.text(sb, x + (w - sb.w) / 2, y + h * 0.76, { a: p2, color: P.c1 });
    var open = (w / 2 - 14 * u) * p2, dw = Math.max(14 * u, w / 2 - open);
    if (p1 > 0.003) { g.rect(x, y, dw, h, P.c1, c01(p1 * 2)); g.rect(x + w - dw, y, dw, h, P.c1, c01(p1 * 2)); }
  });

  reg("lower", "Elastic Dots", "coral", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, light = g.light(), q = pair(g, { sn: 54, wn: "800", ss: 26, maxW: 0.5 }), nm = q.nm, sb = q.sb;
    var yM = lowY(g), p = [pres(T, 0, 6, E.outBack), pres(T, 1, 6, E.outBack), pres(T, 2, 6, E.outBack)], pl = pres(T, 3, 6, E.outExpo), pn = pres(T, 4, 6), ps = pres(T, 5, 6);
    for (var i = 0; i < 3; i++) g.cir(x + 10 * u + i * 30 * u, yM, 10 * u * c01(p[i]), P.c1, 1);
    var lx = x + 100 * u, lw = Math.max(nm.w, sb.w) + 30 * u;
    g.rect(lx, yM - 1.5 * u, lw * pl, 3 * u, P.c1);
    g.tmask(nm, lx, yM - 34 * u, pn, "up", { color: light, shadow: true });
    if (sb.s) g.tmask(sb, lx, yM + 34 * u, ps, "dn", { color: P.c1, shadow: true });
  });

  reg("lower", "Chevron Trio", "sunset", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, light = g.light(), q = pair(g, { sn: 54, wn: "900", ss: 26, capsS: true, ws: "700", maxW: 0.5 }), nm = q.nm, sb = q.sb;
    var h = 70 * u, yM = lowY(g), y = yM - h / 2;
    for (var i = 0; i < 3; i++) {
      var p = pres(T, i, 5, E.outCubic), ox = x + i * 36 * u - (1 - p) * 120 * u;
      (function (ox, a) { g.clip(x, y - 4 * u, 150 * u, h + 8 * u, function () {
        g.poly([[ox, y], [ox + 24 * u, y + h / 2], [ox, y + h], [ox + 14 * u, y + h], [ox + 38 * u, y + h / 2], [ox + 14 * u, y]], P.c1, a);
      }); })(ox, c01(p) * (1 - i * 0.22));
    }
    g.tmask(nm, x + 140 * u, yM - (sb.s ? 12 : 0) * u, pres(T, 3, 5), "l", { color: light, shadow: true });
    if (sb.s) g.tmask(sb, x + 140 * u, yM + 34 * u, pres(T, 4, 5), "l", { color: P.c1, shadow: true });
  });

  reg("lower", "HUD Tech", "teal", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 40, wn: "700", ss: 20, capsN: true, capsS: true, ws: "500", exN: { fam: MONO }, exS: { fam: MONO }, maxW: 0.45 }), nm = q.nm, sb = q.sb;
    var h = (sb.s ? 108 : 80) * u, w = Math.max(nm.w, sb.w + 40 * u) + 100 * u, y = lowY(g) - h / 2;
    var p1 = pres(T, 0, 4, E.inOutCubic), p2 = pres(T, 1, 4), p3 = pres(T, 2, 4), p4 = pres(T, 3, 4);
    g.rect(x, y, w * p2, h, P.c2, 0.45);
    g.rect(x, y, w * p1, 2 * u, P.c1); g.rect(x, y + h - 2 * u, w * p1, 2 * u, P.c1);
    g.rect(x - 4 * u, y - 4 * u, 10 * u * p1, 10 * u * p1, P.c1); g.rect(x + w - 6 * u, y + h - 6 * u, 10 * u * p1, 10 * u * p1, P.c1);
    for (var i = 1; i < 6; i++) g.rect(x + (w * i) / 6, y + 2 * u, 2 * u, 9 * u * p1, P.c1, 0.8);
    g.text(nm, x + 34 * u - (1 - p3) * 30 * u, y + h * (sb.s ? 0.4 : 0.52), { a: p3, color: "#FFFFFF" });
    if (sb.s) g.text(g.fit("[ " + sb.s + " ]", sb.size, sb.weight, 0, { fam: MONO }), x + 34 * u, y + h * 0.78, { a: p4, color: P.c1 });
    if (Math.floor(T.t * 2.5) % 2 === 0) g.rect(x + w - 30 * u, y + h * 0.42, 12 * u, 12 * u, P.c1, p4);
  });

  reg("lower", "Retro Stripes", "sunset", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, light = g.light(), q = pair(g, { sn: 66, wn: "900", ss: 26, capsS: true, ws: "800", maxW: 0.5, exN: { it: true } }), nm = q.nm, sb = q.sb;
    var yM = lowY(g), sw = 150 * u, cols = [P.c1, rgba(P.c1, 0.7), rgba(P.c1, 0.4)];
    for (var i = 0; i < 3; i++) g.wipe(x, yM - 30 * u + i * 21 * u, sw, 14 * u, cols[i], pres(T, i, 5, E.outExpo), "r");
    var pn = pres(T, 3, 5), ps = pres(T, 4, 5), tx = x + sw + 26 * u;
    g.clip(tx - 10 * u, yM - 60 * u, nm.w + 40 * u, 100 * u, function () {
      g.text(nm, tx + 5 * u, yM - 8 * u + 5 * u + (1 - pn) * 80 * u, { a: pn, color: P.c1 });
      g.text(nm, tx, yM - 8 * u + (1 - pn) * 80 * u, { a: pn, color: light });
    });
    if (sb.s) g.text(sb, tx, yM + 52 * u, { a: ps, color: light, shadow: true });
  });

  reg("lower", "Bold Block Caps", "gold", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 68, wn: "900", ss: 24, capsN: true, capsS: true, ws: "800", maxW: 0.55 }), nm = q.nm, sb = q.sb;
    var h1 = 96 * u, h2 = sb.s ? 44 * u : 0, w1 = nm.w + 60 * u, w2 = sb.w + 50 * u, y0 = lowY(g) - (h1 + h2) / 2;
    var p1 = pres(T, 0, 3, E.inOutCubic), p2 = pres(T, 1, 3), p3 = pres(T, 2, 3);
    g.wipe(x, y0, w1, h1, P.c1, p1, "r");
    g.clip(x, y0, w1, h1, function () { g.text(nm, x + 30 * u, y0 + h1 / 2 + (1 - p2) * h1, { a: p2, color: g.onColor(P.c1) }); });
    if (h2) { g.wipe(x, y0 + h1, w2, h2, P.c2, p3, "r", 0.96); g.clip(x, y0 + h1, w2, h2, function () { g.text(sb, x + 25 * u - (1 - p3) * 30 * u, y0 + h1 + h2 / 2, { a: p3, color: "#FFFFFF" }); }); }
  });

  reg("lower", "Brush Underline", "crimson", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, light = g.light(), q = pair(g, { sn: 62, wn: "800", ss: 26, maxW: 0.52 }), nm = q.nm, sb = q.sb;
    var yM = lowY(g) - 12 * u, p1 = pres(T, 0, 3), p2 = pres(T, 1, 3, E.inOutCubic), p3 = pres(T, 2, 3);
    g.tmask(nm, x, yM, p1, "up", { color: light, shadow: true });
    var by = yM + nm.size * 0.62, bw = nm.w + 40 * u, c = g.c;
    if (p2 > 0.01) {
      c.save(); c.globalAlpha = 0.92; c.strokeStyle = P.c1; c.lineWidth = 15 * u; c.lineCap = "round"; c.lineJoin = "round";
      c.beginPath();
      var steps = 24;
      for (var i = 0; i <= steps; i++) { var px = g.MX(x - 10 * u + (bw * i) / steps), py = by + Math.sin(i * 0.9) * 4 * u; if (i === 0) c.moveTo(px, py); else c.lineTo(px, py); }
      c.setLineDash([bw * 1.1 * p2, bw * 2]); c.stroke(); c.restore();
    }
    if (sb.s) g.text(sb, x + bw - sb.w, by + 44 * u, { a: p3, color: light, shadow: true });
  });

  reg("lower", "Two-Tone Name", "ocean", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, words = g.str(g.name, false).split(/\s+/).filter(function (w) { return w.length; });
    var a = words.length > 1 ? words[0] : g.str(g.name, false), b = words.length > 1 ? words.slice(1).join(" ") : g.sub;
    var f1 = g.fit(a, 54 * u, "900", g.W * 0.3), f2 = g.fit(b, 54 * u, "300", g.W * 0.35), h = 84 * u, y = lowY(g) - h / 2;
    var w1 = f1.w + 50 * u, w2 = f2.w + 54 * u, p1 = pres(T, 0, 3, E.inOutCubic), p2 = pres(T, 1, 3, E.inOutCubic), p3 = pres(T, 2, 3);
    g.wipe(x, y, w1, h, P.c1, p1, "r");
    if (f2.s) g.wipe(x + w1, y, w2, h, P.c2, p2, "r", 0.95);
    g.clip(x, y, w1, h, function () { g.text(f1, x + 25 * u, y + h / 2 + (1 - p3) * h, { a: p3, color: g.onColor(P.c1) }); });
    if (f2.s) g.clip(x + w1, y, w2, h, function () { g.text(f2, x + w1 + 27 * u - (1 - p3) * 40 * u, y + h / 2, { a: p3, color: P.c3 }); });
  });

  // ======================================================================= TITLES 1-30
  function tcy(g, has) { return g.H * (has ? 0.46 : 0.5); }
  function tpair(g, o) {
    o = o || {}; var u = g.u;
    return {
      nm: g.fit(g.str(g.name, o.capsN), (o.sn || 128) * u, o.wn || "800", g.W * (o.mw || 0.84), o.exN),
      sb: g.fit(g.str(g.sub, o.capsS), (o.ss || 38) * u, o.ws || "500", g.W * 0.7, o.exS)
    };
  }
  function words(s) { return String(s || "").split(/\s+/).filter(function (w) { return w.length; }); }
  // units to animate separately: characters for Latin text, words for Arabic (keeps shaping intact)
  function units(g, str) { return (RTL_RE.test(str) || str.indexOf(" ") < 0 && false) ? words(str) : str.split(""); }

  reg("title", "Curtain Rise Title", "gold", function (g) {   // editorial: left aligned with a heavy bar
    var u = g.u, P = g.P, T = g.T, x = g.W * 0.08, q = tpair(g, { sn: 150, wn: "900", mw: 0.72 }), nm = q.nm, sb = q.sb, cy = g.H * 0.58;
    var p0 = pres(T, 0, 3), p1 = pres(T, 1, 3), p2 = pres(T, 2, 3);
    g.rect(x, cy - nm.size * 0.95, 150 * u * p1, 14 * u, P.c1);
    g.clip(x - 10 * u, cy - nm.size * 0.62, nm.w + 40 * u, nm.size * 1.3, function () { g.text(nm, x, cy + (1 - p0) * nm.size * 1.2, { a: p0, color: "#FFFFFF", shadow: true }); });
    if (sb.s) g.tmask(sb, x, cy + nm.size * 0.78, p2, "up", { color: g.subColor(), shadow: true });
  });

  reg("title", "Word Stagger", "crimson", function (g) {   // each word on its own line
    var u = g.u, P = g.P, T = g.T, ws = words(g.name).slice(0, 4);
    if (!ws.length) return;
    var size = (ws.length > 2 ? 100 : 130) * u, ts = ws.map(function (w) { return g.fit(w, size, "900", g.W * 0.8); }), lh = size * 1.05, n = ws.length;
    var sb = g.fit(g.str(g.sub), 34 * u, "500", g.W * 0.7), total = lh * n + (sb.s ? 70 * u : 0), y0 = g.H / 2 - total / 2 + lh / 2;
    ts.forEach(function (t, i) {
      var p = pres(T, i, n + 1), dx = (i % 2 ? 1 : -1) * (1 - p) * 220 * u;
      g.textAt(t, g.W / 2 - t.w / 2 + dx, y0 + i * lh, { a: p, color: i === 0 ? P.c1 : "#FFFFFF", shadow: true });
    });
    if (sb.s) g.textC(sb, y0 + n * lh - lh / 2 + 52 * u, { a: pres(T, n, n + 1), color: g.subColor(), shadow: true });
  });

  reg("title", "Line Frame", "ocean", function (g) {
    var u = g.u, P = g.P, T = g.T, q = tpair(g, { sn: 112 }), nm = q.nm, sb = q.sb, cx = g.W / 2, cy = tcy(g, sb.s), lw = nm.w + 150 * u;
    var p0 = pres(T, 0, 3, E.outExpo), p1 = pres(T, 1, 3), p2 = pres(T, 2, 3);
    g.rectC(cx, cy - nm.size * 0.82, lw * p0, 6 * u, P.c1); g.rectC(cx, cy + nm.size * 0.82, lw * p0, 6 * u, P.c1);
    g.withScale(cx, cy, 0.92 + 0.08 * p1, function () { g.textC(nm, cy, { a: p1, color: "#FFFFFF", shadow: true }); });
    if (sb.s) g.textC(sb, cy + nm.size * 0.82 + 46 * u + (1 - p2) * 16 * u, { a: p2, color: g.subColor(), shadow: true });
  });

  reg("title", "Outline Fill", "mint", function (g) {   // top of frame, huge outline
    var u = g.u, P = g.P, T = g.T, q = tpair(g, { sn: 190, wn: "900", mw: 0.9 }), nm = q.nm, sb = q.sb, cy = tcy(g, sb.s), p = pres(T, 0, 1, E.lin), ps = pres(T, 0, 2, E.lin);
    var st = c01(p * 2), fi = c01(p * 2 - 1);
    g.textC(nm, cy, { a: fi, color: "#FFFFFF", sa: st, sc: P.c1, sw: 5 * u, shadow: fi > 0.5 });
    if (sb.s) g.textC(sb, cy + nm.size * 0.72, { a: fi * ps, color: "#FFFFFF", shadow: true });
  });

  reg("title", "Box Frame", "violet", function (g) {
    var u = g.u, P = g.P, T = g.T, c = g.c, q = tpair(g, { sn: 100, mw: 0.7 }), nm = q.nm, sb = q.sb, cx = g.W / 2, cy = tcy(g, sb.s);
    var bw = nm.w + 130 * u, bh = nm.size * 1.6, bx = cx - bw / 2, by = cy - bh / 2, p0 = pres(T, 0, 3, E.inOutCubic), p1 = pres(T, 1, 3), p2 = pres(T, 2, 3), per = 2 * (bw + bh);
    if (p0 > 0.002) { c.save(); c.strokeStyle = P.c1; c.lineWidth = 6 * u; c.beginPath(); c.rect(bx, by, bw, bh); c.setLineDash([per * p0, per]); c.stroke(); c.restore(); }
    g.rectC(cx, by, bw * p1, bh, P.c2, 0.55);
    g.textC(nm, cy, { a: p1, color: "#FFFFFF", shadow: true });
    if (sb.s) g.textC(sb, by + bh + 44 * u + (1 - p2) * 16 * u, { a: p2, color: g.subColor(), shadow: true });
  });

  reg("title", "Split Reveal", "sunset", function (g) {
    var u = g.u, P = g.P, T = g.T, q = tpair(g, { sn: 132 }), nm = q.nm, sb = q.sb, cy = tcy(g, sb.s), p = pres(T, 0, 2), p1 = pres(T, 1, 2), off = (1 - p) * 260 * u, L = g.W / 2 - nm.w / 2;
    g.clipRaw(0, cy - nm.size, g.W, nm.size, function () { g.textAt(nm, L - off, cy, { a: p, color: "#FFFFFF", shadow: true }); });
    g.clipRaw(0, cy, g.W, nm.size, function () { g.textAt(nm, L + off, cy, { a: p, color: P.c1, shadow: true }); });
    g.rectC(g.W / 2, cy - 2 * u, (nm.w + 80 * u) * Math.sin(Math.PI * c01(p)), 4 * u, "#FFFFFF");
    g.rectC(g.W / 2, cy + nm.size * 0.6, nm.w * 0.4 * p1, 6 * u, P.c1);
    if (sb.s) g.textC(sb, cy + nm.size * 0.9 + (1 - p1) * 16 * u, { a: p1, color: g.subColor(), shadow: true });
  });

  reg("title", "Cinematic Wide", "steel", function (g) {
    var u = g.u, P = g.P, T = g.T, latin = !RTL_RE.test(g.name), str = g.str(g.name, true), un = latin ? str.split("") : words(str);
    var size = 84 * u, sp = latin ? size * 0.42 : size * 0.3, tries = 0, ws, total;
    do { ws = un.map(function (ch) { return g.fit(ch, size, "600"); }); total = ws.reduce(function (s, t) { return s + t.w; }, 0) + sp * (un.length - 1); if (total > g.W * 0.6) { size *= (g.W * 0.6) / total; sp = latin ? size * 0.42 : size * 0.3; } } while (total > g.W * 0.605 && ++tries < 4);
    var sb = g.fit(g.str(g.sub, true), 28 * u, "500", g.W * 0.6), cy = tcy(g, sb.s), x0 = g.W / 2 - total / 2, acc = 0, n = un.length, pl = pres(T, 0, 2, E.outExpo);
    var ll = Math.max(0, Math.min(220 * u, x0 - 70 * u)) * pl;
    g.rectC(x0 - 50 * u - ll / 2, cy, ll, 3 * u, P.c1); g.rectC(x0 + total + 50 * u + ll / 2, cy, ll, 3 * u, P.c1);
    ws.forEach(function (t, i) { var p = pres(T, i, n, E.lin), L = g.rtl ? (x0 + total - acc - t.w) : (x0 + acc); g.textAt(t, L, cy + (1 - p) * 14 * u, { a: p, color: "#FFFFFF", shadow: true }); acc += t.w + sp; });
    if (sb.s) g.textC(sb, cy + size * 1.0, { a: pres(T, 1, 2), color: g.subColor(), shadow: true });
  });

  reg("title", "Shine Sweep", "gold", function (g) {   // lower-centre gold foil
    var u = g.u, P = g.P, T = g.T, q = tpair(g, { sn: 150, wn: "900" }), nm = q.nm, sb = q.sb, cx = g.W / 2, cy = g.H * 0.64, p0 = pres(T, 0, 2), p1 = pres(T, 1, 2);
    var off = g.offscreen(), oc = off.getContext("2d"), fill = oc.createLinearGradient(0, cy - nm.size * 0.6, 0, cy + nm.size * 0.6);
    fill.addColorStop(0, "#FFF3C4"); fill.addColorStop(0.5, P.c1); fill.addColorStop(1, "#B7791F");
    oc.save(); oc.font = g.font(nm.size, nm.weight); oc.textBaseline = "middle"; oc.direction = g.rtl ? "rtl" : "ltr"; oc.textAlign = "center"; oc.fillStyle = fill; oc.fillText(nm.s, cx, cy);
    var s = c01((T.t - T.I * 0.55) / 1.15), sx = lerp(cx - nm.w / 2 - 240 * u, cx + nm.w / 2 + 240 * u, E.inOutCubic(s));
    var gr = oc.createLinearGradient(sx - 150 * u, cy - nm.size, sx + 150 * u, cy + nm.size);
    gr.addColorStop(0, "rgba(255,255,255,0)"); gr.addColorStop(0.5, "rgba(255,255,255,0.98)"); gr.addColorStop(1, "rgba(255,255,255,0)");
    oc.globalCompositeOperation = "source-atop"; oc.fillStyle = gr; oc.fillRect(0, 0, g.W, g.H); oc.restore();
    var c = g.c; c.save(); c.globalAlpha = c01(p0); c.shadowColor = "rgba(0,0,0,0.55)"; c.shadowBlur = 20 * u; c.shadowOffsetY = 4 * u; c.drawImage(off, 0, (1 - p0) * 20 * u); c.restore();
    g.rectC(cx, cy + nm.size * 0.62, nm.w * 0.3 * p1, 5 * u, P.c1);
    if (sb.s) g.textC(sb, cy + nm.size * 0.62 + 44 * u, { a: p1, color: "#FFFFFF", shadow: true });
  });

  reg("title", "Stripe Banner", "royal", function (g) {
    var u = g.u, P = g.P, T = g.T, q = tpair(g, { sn: 96, mw: 0.78, ss: 32 }), nm = q.nm, sb = q.sb, h = (sb.s ? 214 : 170) * u, y = g.H / 2 - h / 2, th = 14 * u;
    var p0 = pres(T, 0, 4, E.inOutCubic), p1 = pres(T, 1, 4, E.inOutCubic), p2 = pres(T, 2, 4, E.inOutCubic), p3 = pres(T, 3, 4);
    g.rect(0, y - th - 6 * u, g.W * p0, th, P.c1); g.rect(0, y, g.W * p1, h, P.c2, 0.93); g.rect(0, y + h + 6 * u, g.W * p2, th, P.c1);
    g.textC(nm, y + h * (sb.s ? 0.38 : 0.5), { a: p3, color: "#FFFFFF" });
    if (sb.s) g.textC(sb, y + h * 0.75 + (1 - p3) * 12 * u, { a: p3, color: g.subColor() });
  });

  reg("title", "Pop Bounce", "coral", function (g) {   // tilted sticker block
    var u = g.u, P = g.P, T = g.T, q = tpair(g, { sn: 130, wn: "900", mw: 0.7, capsN: true }), nm = q.nm, sb = q.sb, cx = g.W / 2, cy = tcy(g, sb.s);
    var p = pres(T, 0, 3, E.outBack), ps = pres(T, 2, 3), bw = nm.w + 120 * u, bh = nm.size * 1.55, c = g.c;
    c.save(); c.translate(cx, cy); c.rotate(-0.05 * c01(p)); c.scale(lerp(0.5, 1, p), lerp(0.5, 1, p)); c.translate(-cx, -cy);
    g.rrect(cx - bw / 2, cy - bh / 2, bw, bh, 18 * u, P.c1, c01(p * 1.5));
    g.rrect(cx - bw / 2 + 12 * u, cy - bh / 2 + 12 * u, bw, bh, 18 * u, null, c01(p), "#FFFFFF", 4 * u);
    g.textC(nm, cy, { a: c01(p * 1.5), color: g.onColor(P.c1) });
    c.restore();
    if (sb.s) g.textC(sb, cy + bh / 2 + 78 * u + (1 - ps) * 14 * u, { a: ps, color: "#FFFFFF", shadow: true });
  });

  reg("title", "Glitch Title", "pink", function (g) {
    var u = g.u, P = g.P, T = g.T, q = tpair(g, { sn: 136, wn: "900", capsN: true }), nm = q.nm, sb = q.sb, cx = g.W / 2, cy = tcy(g, sb.s), p = pres(T, 0, 2, E.lin), p1 = pres(T, 1, 2);
    var fr = Math.floor(T.t * 24), burst = (T.t > T.I + 0.7 && T.t < T.I + 0.9) || (T.t > T.D - T.O - 0.9 && T.t < T.D - T.O - 0.7);
    var j = (1 - c01(p * 1.3)) * 40 * u + (burst ? 14 * u : 0), jx = (hash(fr) - 0.5) * 2 * j, L = cx - nm.w / 2;
    if (p > 0.01) {
      g.textAt(nm, L + jx, cy, { a: p * 0.85, color: "#FF2E63" }); g.textAt(nm, L - jx, cy, { a: p * 0.85, color: "#00E5FF" });
      var bands = j > 1 ? 6 : 0, bh = nm.size * 1.4 / 6;
      g.clipRaw(0, cy - nm.size * 0.7, g.W, nm.size * 1.4, function () { g.textAt(nm, L, cy, { a: p, color: "#FFFFFF" }); });
      for (var b = 0; b < bands; b++) (function (b) { var off = (hash(fr * 5 + b) - 0.5) * 2 * j * 2; g.clipRaw(0, cy - nm.size * 0.7 + b * bh, g.W, bh, function () { g.textAt(nm, L + off, cy, { a: p, color: "#FFFFFF" }); }); })(b);
    }
    if (sb.s) g.textC(sb, cy + nm.size * 0.78, { a: p1, color: "#FFFFFF", shadow: true });
  });

  reg("title", "Neon Sign", "teal", function (g) {
    var u = g.u, P = g.P, T = g.T, q = tpair(g, { sn: 140, wn: "800", mw: 0.8 }), nm = q.nm, sb = q.sb, cy = tcy(g, sb.s), p = pres(T, 0, 2, E.lin), p1 = pres(T, 1, 2);
    var flick = (T.t < T.I + 0.4) ? (hash(Math.floor(T.t * 28)) > 0.45 ? 1 : 0.25) : 1, a = p * flick;
    g.textC(nm, cy, { a: a * 0.9, color: "#FFFFFF", glow: P.c1, glowBlur: 46, sa: a, sc: P.c1, sw: 3 * u });
    g.textC(nm, cy, { a: a, color: "#FFFFFF", glow: P.c1, glowBlur: 16 });
    var c = g.c; c.save(); c.shadowColor = P.c1; c.shadowBlur = 20 * u; g.rectC(g.W / 2, cy + nm.size * 0.7, nm.w * 0.5 * p1, 6 * u, P.c1, flick); c.restore();
    if (sb.s) g.textC(sb, cy + nm.size * 0.7 + 52 * u, { a: p1 * flick, color: "#FFFFFF", glow: P.c1, glowBlur: 14 });
  });

  reg("title", "Terminal Reveal Title", "lime", function (g) {
    var u = g.u, P = g.P, T = g.T, q = tpair(g, { sn: 100, wn: "700", mw: 0.8, exN: { fam: MONO }, exS: { fam: MONO } }), nm = q.nm, sb = q.sb, cy = tcy(g, sb.s), pt = pres(T, 0, 2, E.lin), p1 = pres(T, 1, 2);
    var n = Math.round(nm.s.length * c01(pt * 1.1)), typed = g.fit(nm.s.substr(0, n), nm.size, "700", 0, { fam: MONO });
    var full = nm.w, left = g.W / 2 - full / 2;
    g.textAt(typed, left, cy, { a: 1, color: "#FFFFFF", shadow: true });
    if (pt > 0.01 && Math.floor(T.t * 3) % 2 === 0) g.rectC(g.rtl ? left + full - typed.w - nm.size * 0.3 : left + typed.w + nm.size * 0.3, cy - nm.size * 0.55, nm.size * 0.5, nm.size * 1.1, P.c1, pt);
    if (sb.s) g.textC(sb, cy + nm.size * 0.85, { a: p1, color: P.c1, shadow: true });
  });

  reg("title", "Zoom Through", "violet", function (g) {
    var u = g.u, P = g.P, T = g.T, q = tpair(g, { sn: 130, wn: "900", mw: 0.8 }), nm = q.nm, sb = q.sb, cx = g.W / 2, cy = tcy(g, sb.s), p = pres(T, 0, 2, E.outExpo), p1 = pres(T, 1, 2);
    var s = lerp(3.4, 1, p);
    for (var k = 4; k >= 1; k--) { var sk = s * (1 + k * 0.12 * (1 - p)); g.withScale(cx, cy, sk, function () { g.textC(nm, cy, { a: 0.16 * (1 - p) * p, color: P.c1 }); }); }
    g.withScale(cx, cy, s, function () { g.textC(nm, cy, { a: c01(p * 1.3), color: "#FFFFFF", shadow: true }); });
    if (sb.s) g.textC(sb, cy + nm.size * 0.8, { a: p1, color: g.subColor(), shadow: true });
  });

  reg("title", "Tracking Out", "steel", function (g) {
    var u = g.u, P = g.P, T = g.T, latin = !RTL_RE.test(g.name), un = latin ? g.str(g.name, true).split("") : words(g.name), p = pres(T, 0, 1, E.outExpo), p1 = pres(T, 1, 2);
    var size = 96 * u, tries = 0, ws, total, sp;
    do { ws = un.map(function (ch) { return g.fit(ch, size, "700"); }); var base = ws.reduce(function (s, t) { return s + t.w; }, 0); sp = lerp(size * 0.9, size * (latin ? 0.12 : 0.3), p); total = base + sp * (un.length - 1); if (total > g.W * 0.9) size *= (g.W * 0.9) / total; } while (total > g.W * 0.905 && ++tries < 4);
    var sb = g.fit(g.str(g.sub, true), 28 * u, "500", g.W * 0.6), cy = tcy(g, sb.s), x0 = g.W / 2 - total / 2, acc = 0;
    ws.forEach(function (t) { var L = g.rtl ? (x0 + total - acc - t.w) : (x0 + acc); g.textAt(t, L, cy, { a: c01(p * 1.2), color: "#FFFFFF", shadow: true }); acc += t.w + sp; });
    if (sb.s) g.textC(sb, cy + size * 0.95, { a: p1, color: g.subColor(), shadow: true });
  });

  reg("title", "Card Flip Words", "ocean", function (g) {
    var u = g.u, P = g.P, T = g.T, ws = words(g.name); if (!ws.length) return;
    var size = 116 * u, ts, total, tries = 0, gap;
    do { ts = ws.map(function (w) { return g.fit(w, size, "800"); }); gap = size * 0.3; total = ts.reduce(function (s, t) { return s + t.w; }, 0) + gap * (ws.length - 1); if (total > g.W * 0.86) size *= (g.W * 0.86) / total; } while (total > g.W * 0.865 && ++tries < 4);
    var sb = g.fit(g.str(g.sub), 34 * u, "500", g.W * 0.7), cy = tcy(g, sb.s), x0 = g.W / 2 - total / 2, acc = 0, n = ws.length, c = g.c;
    ts.forEach(function (t, i) {
      var p = pres(T, i, n + 1, E.outCubic), L = g.rtl ? (x0 + total - acc - t.w) : (x0 + acc), sy = Math.abs(Math.cos((1 - p) * Math.PI / 2 * 2.0)) * c01(p * 3) * c01(1);
      sy = c01(p); c.save(); c.translate(L + t.w / 2, cy); c.scale(1, Math.max(0.001, sy)); c.translate(-(L + t.w / 2), -cy);
      g.rect(0, 0, 0, 0, "#000"); g.textAt(t, L, cy, { a: c01(p * 2), color: i === 0 ? P.c1 : "#FFFFFF", shadow: true }); c.restore();
      acc += t.w + gap;
    });
    g.rectC(g.W / 2, cy + size * 0.66, total * 0.5 * pres(T, n, n + 1), 6 * u, P.c1);
    if (sb.s) g.textC(sb, cy + size * 0.66 + 44 * u, { a: pres(T, n, n + 1), color: g.subColor(), shadow: true });
  });

  reg("title", "Block Reveal", "crimson", function (g) {
    var u = g.u, P = g.P, T = g.T, q = tpair(g, { sn: 124, wn: "900", capsN: true, mw: 0.8 }), nm = q.nm, sb = q.sb, cx = g.W / 2, cy = tcy(g, sb.s), p = pres(T, 0, 2, E.lin), p1 = pres(T, 1, 2);
    var bw = nm.w + 120 * u, bh = nm.size * 1.45, x0 = cx - bw / 2, cin = E.inOutCubic(c01(p * 2)), cout = E.inOutCubic(c01(p * 2 - 1));
    var lead = x0 + bw * cin, trail = x0 + bw * cout;
    g.clipRaw(x0, cy - bh / 2, Math.max(0, trail - x0), bh, function () { g.textC(nm, cy, { a: 1, color: "#FFFFFF", shadow: true }); });
    if (lead - trail > 0.5) g.clipRaw(trail, cy - bh / 2, lead - trail, bh, function () { g.rectC(cx, cy - bh / 2, bw, bh, P.c1); });
    if (sb.s) g.textC(sb, cy + bh / 2 + 36 * u, { a: p1, color: g.subColor(), shadow: true });
  });

  reg("title", "Circle Reveal", "mint", function (g) {
    var u = g.u, P = g.P, T = g.T, q = tpair(g, { sn: 120, wn: "900", mw: 0.46 }), nm = q.nm, sb = q.sb, cx = g.W / 2, cy = tcy(g, sb.s), p = pres(T, 0, 2, E.inOutCubic), p1 = pres(T, 1, 2), c = g.c;
    var R = Math.min(nm.w / 2 + 90 * u, g.W * 0.26) * p * 1.1;
    if (R > 1) {
      c.save(); c.beginPath(); c.arc(cx, cy, R, 0, TWO_PI); c.clip();
      c.restore();
      c.save(); c.beginPath(); c.arc(cx, cy, R, 0, TWO_PI); c.clip(); g.textC(nm, cy, { a: 1, color: "#FFFFFF", shadow: false }); c.restore();
      c.save(); c.globalAlpha = p; c.strokeStyle = P.c1; c.lineWidth = 6 * u; c.beginPath(); c.arc(cx, cy, R, 0, TWO_PI); c.stroke(); c.restore();
    }
    if (sb.s) g.textC(sb, cy + nm.size * 0.62 + 120 * u * p, { a: p1, color: g.subColor(), shadow: true });
  });

  reg("title", "Cinema Highlight Title", "gold", function (g) {
    var u = g.u, P = g.P, T = g.T, q = tpair(g, { sn: 120, wn: "900", mw: 0.8 }), nm = q.nm, sb = q.sb, cx = g.W / 2, cy = tcy(g, sb.s), p0 = pres(T, 0, 3, E.inOutCubic), p1 = pres(T, 1, 3), p2 = pres(T, 2, 3);
    var mh = nm.size * 1.35, mx = cx - nm.w / 2 - 22 * u;
    g.rectC(mx + (nm.w + 44 * u) * p0 / 2, cy - mh / 2, (nm.w + 44 * u) * p0, mh, P.c1, 0.92);
    g.textC(nm, cy + (1 - p1) * 40 * u, { a: p1, color: "#FFFFFF", shadow: true });
    if (sb.s) g.textC(sb, cy + nm.size * 0.78 + (1 - p2) * 16 * u, { a: p2, color: "#FFFFFF", shadow: true });
  });

  reg("title", "Letter Drop", "coral", function (g) {
    var u = g.u, P = g.P, T = g.T, latin = !RTL_RE.test(g.name), un = latin ? g.name.split("") : words(g.name), size = 124 * u, ws, total, tries = 0, sp = latin ? 0 : size * 0.3;
    do { ws = un.map(function (ch) { return g.fit(ch, size, "900"); }); total = ws.reduce(function (s, t) { return s + t.w; }, 0) + sp * (un.length - 1); if (total > g.W * 0.84) size *= (g.W * 0.84) / total; } while (total > g.W * 0.845 && ++tries < 4);
    var sb = g.fit(g.str(g.sub), 36 * u, "500", g.W * 0.7), cy = tcy(g, sb.s), x0 = g.W / 2 - total / 2, acc = 0, n = un.length;
    ws.forEach(function (t, i) { var p = pres(T, i, n + 1, E.outBounce), L = g.rtl ? (x0 + total - acc - t.w) : (x0 + acc); g.textAt(t, L, cy - (1 - p) * 420 * u, { a: c01(p * 4), color: (i % 2) ? "#FFFFFF" : P.c1, shadow: true }); acc += t.w + sp; });
    if (sb.s) g.textC(sb, cy + size * 0.85, { a: pres(T, n, n + 1), color: "#FFFFFF", shadow: true });
  });

  reg("title", "Ghost Echo", "royal", function (g) {
    var u = g.u, P = g.P, T = g.T, q = tpair(g, { sn: 120, wn: "900", mw: 0.7 }), nm = q.nm, sb = q.sb, cx = g.W / 2, cy = tcy(g, sb.s), p = pres(T, 0, 3), p1 = pres(T, 1, 3), p2 = pres(T, 2, 3);
    var big = g.fit(nm.s, nm.size * 2.1, "900", g.W * 0.96);
    g.withScale(cx, cy, lerp(0.92, 1.04, c01(T.t / T.D)), function () { g.textC(big, cy, { a: 0, sa: p * 0.3, sc: P.c1, sw: 3 * u }); });
    g.textC(nm, cy + (1 - p1) * 40 * u, { a: p1, color: "#FFFFFF", shadow: true });
    g.rectC(cx, cy + nm.size * 0.66, nm.w * 0.3 * p2, 6 * u, P.c1);
    if (sb.s) g.textC(sb, cy + nm.size * 0.66 + 40 * u, { a: p2, color: g.subColor(), shadow: true });
  });

  reg("title", "Diagonal Slash", "sunset", function (g) {
    var u = g.u, P = g.P, T = g.T, q = tpair(g, { sn: 104, wn: "900", mw: 0.62 }), nm = q.nm, sb = q.sb, cx = g.W / 2, cy = tcy(g, sb.s), p0 = pres(T, 0, 3, E.inOutCubic), p1 = pres(T, 1, 3), p2 = pres(T, 2, 3);
    var bw = nm.w + 200 * u, h = nm.size * (sb.s ? 2.2 : 1.7), y = cy - h / 2, s = 70 * u, x0 = cx - bw / 2, ox = (1 - p0) * (g.W);
    g.clipRaw(0, 0, g.W, g.H, function () {
      g.poly([[x0 + s - ox + 26 * u, y - 14 * u], [x0 + bw + s - ox + 26 * u, y - 14 * u], [x0 + bw - ox + 26 * u, y + h + 14 * u], [x0 - ox + 26 * u, y + h + 14 * u]], P.c1, 1);
      g.poly([[x0 + s - ox, y], [x0 + bw + s - ox, y], [x0 + bw - ox, y + h], [x0 - ox, y + h]], P.c2, 0.97);
    });
    g.textC(nm, cy - (sb.s ? nm.size * 0.22 : 0), { a: p1, color: "#FFFFFF" });
    if (sb.s) g.textC(sb, cy + nm.size * 0.7, { a: p2, color: P.c1 });
  });

  reg("title", "Echo Stack", "pink", function (g) {
    var u = g.u, P = g.P, T = g.T, q = tpair(g, { sn: 100, wn: "900", mw: 0.8, capsN: true }), nm = q.nm, sb = q.sb, cy = tcy(g, sb.s), pc = pres(T, 0, 4);
    [2, 1].forEach(function (k, i) {
      var pe = pres(T, i + 1, 4), dy = nm.size * 0.95 * k;
      g.textC(nm, cy - dy, { a: 0, sa: pe * (0.55 - k * 0.15), sc: P.c1, sw: 3 * u }); g.textC(nm, cy + dy, { a: 0, sa: pe * (0.55 - k * 0.15), sc: P.c1, sw: 3 * u });
    });
    g.textC(nm, cy, { a: pc, color: "#FFFFFF", shadow: true });
    if (sb.s) g.textC(sb, cy + nm.size * 2.5, { a: pres(T, 3, 4), color: g.subColor(), shadow: true });
  });

  reg("title", "Spotlight", "steel", function (g) {
    var u = g.u, P = g.P, T = g.T, q = tpair(g, { sn: 126, wn: "800", mw: 0.8 }), nm = q.nm, sb = q.sb, cx = g.W / 2, cy = tcy(g, sb.s), p = pres(T, 0, 3, E.lin), p1 = pres(T, 1, 3), p2 = pres(T, 2, 3), c = g.c;
    if (p > 0.01) { var R = g.W * 0.42, gr = c.createRadialGradient(cx, cy, 0, cx, cy, R); gr.addColorStop(0, "rgba(255,255,255," + (0.3 * p) + ")"); gr.addColorStop(1, "rgba(255,255,255,0)"); c.fillStyle = gr; c.fillRect(0, 0, g.W, g.H); }
    g.textC(nm, cy + (1 - p1) * 30 * u, { a: p1, color: "#FFFFFF", shadow: true });
    g.cir(cx - 0, cy + nm.size * 0.75, 5 * u * p2, P.c1, 1);
    if (sb.s) g.textC(sb, cy + nm.size * 0.75 + 44 * u, { a: p2, color: g.subColor(), shadow: true });
  });

  reg("title", "Curtain Open", "violet", function (g) {
    var u = g.u, P = g.P, T = g.T, q = tpair(g, { sn: 112, wn: "800", mw: 0.7 }), nm = q.nm, sb = q.sb, cx = g.W / 2, cy = tcy(g, sb.s), p = pres(T, 0, 2, E.inOutCubic), p1 = pres(T, 1, 2);
    var bw = nm.w + 240 * u, h = nm.size * 1.8, y = cy - h / 2, half = bw / 2, open = (half - 12 * u) * p, dw = Math.max(12 * u, half - open), bar = 12 * u;
    g.rectC(cx, y, bw * p1, h, P.c2, 0.5);
    g.textC(nm, cy, { a: c01(p * 2.2), color: "#FFFFFF", shadow: true });
    if (p > 0.003) {
      g.rectC(cx - bw / 2 + dw / 2, y, dw, h, P.c2, 0.97); g.rectC(cx + bw / 2 - dw / 2, y, dw, h, P.c2, 0.97);
      g.rectC(cx - bw / 2 + bar / 2, y, bar, h, P.c1, 1); g.rectC(cx + bw / 2 - bar / 2, y, bar, h, P.c1, 1);
      g.rectC(cx - bw / 2 + dw, y, 4 * u, h, P.c1, p < 0.995 ? 1 : 0);
      g.rectC(cx + bw / 2 - dw, y, 4 * u, h, P.c1, p < 0.995 ? 1 : 0);
    }
    if (sb.s) g.textC(sb, y + h + 44 * u, { a: p1, color: g.subColor(), shadow: true });
  });

  reg("title", "Pixel Reveal", "mint", function (g) {
    var u = g.u, P = g.P, T = g.T, q = tpair(g, { sn: 128, wn: "900", mw: 0.8 }), nm = q.nm, sb = q.sb, cx = g.W / 2, cy = tcy(g, sb.s), p = pres(T, 0, 2, E.lin), p1 = pres(T, 1, 2);
    var cell = 46 * u, bw = nm.w + 140 * u, bh = nm.size * 1.5, cols = Math.ceil(bw / cell), rows = Math.ceil(bh / cell), x0 = cx - cols * cell / 2, y0 = cy - rows * cell / 2;
    g.textC(nm, cy, { a: c01(p * 2 - 0.6), color: "#FFFFFF", shadow: true });
    for (var j = 0; j < rows; j++) for (var i = 0; i < cols; i++) {
      var r = hash(i * 13 + j * 7 + 1), a = Math.sin(Math.PI * c01(p * 1.7 - r * 0.7));
      if (a > 0.02) g.rectC(x0 + i * cell + cell / 2, y0 + j * cell, cell - 2 * u, cell - 2 * u, (i + j) % 3 === 0 ? "#FFFFFF" : P.c1, a * 0.95);
    }
    [[0, 0, 18], [26, 0, 12], [0, 26, 12]].forEach(function (d) { g.rectC(cx + nm.w / 2 + 40 * u + d[0] * u, cy + nm.size * 0.55 + d[1] * u, d[2] * u * p1, d[2] * u * p1, P.c1, 1); });
    if (sb.s) g.textC(sb, y0 + rows * cell + 34 * u, { a: p1, color: g.subColor(), shadow: true });
  });

  reg("title", "Wave Text", "ocean", function (g) {
    var u = g.u, P = g.P, T = g.T, latin = !RTL_RE.test(g.name), un = latin ? g.name.split("") : words(g.name), size = 120 * u, ws, total, tries = 0, sp = latin ? 0 : size * 0.3;
    do { ws = un.map(function (ch) { return g.fit(ch, size, "900"); }); total = ws.reduce(function (s, t) { return s + t.w; }, 0) + sp * (un.length - 1); if (total > g.W * 0.84) size *= (g.W * 0.84) / total; } while (total > g.W * 0.845 && ++tries < 4);
    var sb = g.fit(g.str(g.sub), 36 * u, "500", g.W * 0.7), cy = tcy(g, sb.s), x0 = g.W / 2 - total / 2, acc = 0, n = un.length, p = pres(T, 0, 1, E.lin);
    ws.forEach(function (t, i) { var pi = pres(T, i, n + 1, E.lin), amp = 46 * u * (1 - c01(pi)) + 6 * u * Math.sin(T.t * 2.4 + i * 0.5) * c01(pi), L = g.rtl ? (x0 + total - acc - t.w) : (x0 + acc); g.textAt(t, L, cy + Math.sin(i * 0.7 + T.t * 6) * amp, { a: pi, color: i % 2 ? "#FFFFFF" : P.c1, shadow: true }); acc += t.w + sp; });
    if (sb.s) g.textC(sb, cy + size * 0.9, { a: pres(T, n, n + 1), color: "#FFFFFF", shadow: true });
  });

  reg("title", "Slide Pair", "royal", function (g) {
    var u = g.u, P = g.P, T = g.T, nm = g.fit(g.str(g.name, true), 90 * u, "900", g.W * 0.4), sb = g.fit(g.str(g.sub, true), 54 * u, "300", g.W * 0.36), cx = g.W / 2, cy = g.H * 0.5;
    var p1 = pres(T, 0, 3), p2 = pres(T, 1, 3), p3 = pres(T, 2, 3, E.outExpo);
    g.clipRaw(0, cy - 90 * u, cx - 16 * u, 180 * u, function () { g.textAt(nm, cx - 30 * u - nm.w - (1 - p1) * 300 * u, cy, { a: p1, color: "#FFFFFF", shadow: true }); });
    g.clipRaw(cx + 16 * u, cy - 90 * u, cx, 180 * u, function () { g.textAt(sb, cx + 30 * u + (1 - p2) * 300 * u, cy, { a: p2, color: g.subColor(), shadow: true }); });
    g.rectC(cx, cy - 60 * u * p3, 5 * u, 120 * u * p3, P.c1);
  });

  reg("title", "Viewfinder", "mono", function (g) {
    var u = g.u, P = g.P, T = g.T, q = tpair(g, { sn: 104, wn: "800", mw: 0.7 }), nm = q.nm, sb = q.sb, cx = g.W / 2, cy = tcy(g, sb.s), p0 = pres(T, 0, 3, E.outExpo), p1 = pres(T, 1, 3), p2 = pres(T, 2, 3);
    var m = 0.1, L = 90 * u * p0, t = 6 * u, x0 = g.W * m, x1 = g.W * (1 - m), y0 = g.H * 0.14, y1 = g.H * 0.86;
    [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]].forEach(function (c) { g.rectC(c[0] + c[2] * L / 2, c[1] - t / 2, L, t, "#FFFFFF"); g.rectC(c[0], c[3] > 0 ? c[1] : c[1] - L, t, L, "#FFFFFF"); });
    g.textC(nm, cy, { a: p1, color: "#FFFFFF", shadow: true });
    if (Math.floor(T.t * 1.6) % 2 === 0) g.cir(x0 + 26 * u, y0 + 52 * u, 10 * u * p2, "#FF3B30", 1);
    var rec = g.fit("REC", 26 * u, "800"); g.textAt(rec, x0 + 48 * u, y0 + 52 * u, { a: p2, color: "#FFFFFF" });
    if (sb.s) g.textC(sb, cy + nm.size * 0.82, { a: p2, color: "#FFFFFF", shadow: true });
  });

  reg("title", "Sunburst", "gold", function (g) {
    var u = g.u, P = g.P, T = g.T, q = tpair(g, { sn: 120, wn: "900", mw: 0.76 }), nm = q.nm, sb = q.sb, cx = g.W / 2, cy = tcy(g, sb.s), p = pres(T, 0, 3, E.outExpo), p1 = pres(T, 1, 3), p2 = pres(T, 2, 3), c = g.c;
    if (p > 0.003) {
      c.save(); c.translate(cx, cy); c.rotate(T.t * 0.12); c.fillStyle = P.c1; c.globalAlpha = 0.2 * p;
      var n = 24, R = g.W * 0.7 * p;
      for (var i = 0; i < n; i += 2) { var a0 = (i / n) * TWO_PI, a1 = ((i + 1) / n) * TWO_PI; c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(a0) * R, Math.sin(a0) * R); c.lineTo(Math.cos(a1) * R, Math.sin(a1) * R); c.closePath(); c.fill(); }
      c.restore();
    }
    g.withScale(cx, cy, lerp(0.8, 1, p1), function () { g.textC(nm, cy, { a: p1, color: "#FFFFFF", shadow: true }); });
    g.rectC(cx, cy + nm.size * 0.66, nm.w * 0.36 * p2, 6 * u, P.c1);
    if (sb.s) g.textC(sb, cy + nm.size * 0.66 + 40 * u, { a: p2, color: "#FFFFFF", shadow: true });
  });

  // ======================================================================= public API

  // ── v47 Unique Documentary & Cultural Templates (Zero Overlap, Generous Padding) ──
  reg("lower", "Arabic Arch Frame", "gold", function (g) {
    var u = g.u, P = g.P, T = g.T, q = pair(g, { sn: 48, wn: "800", ss: 22, maxW: 0.56 }), nm = q.nm, sb = q.sb;
    var p1 = pres(T, 0, 3, E.outExpo), p2 = pres(T, 1, 3), p3 = pres(T, 2, 3);
    var padX = 48 * u, w = Math.max(nm.w, sb.w) + padX * 2, h = (sb.s ? 112 : 84) * u;
    var cx = g.W / 2, y = lowY(g) - h / 2, bx = cx - w / 2;
    g.rrect(bx, y, w, h, 18 * u, "rgba(12,16,28,0.92)", p1, P.c1, 2.5 * u);
    // Decorative pointed arch crest strictly ABOVE box border (never touches text)
    var cw = 52 * u * p1, cyTop = y;
    if (cw > 4) g.poly([[cx - cw, cyTop], [cx, cyTop - 16 * u * p1], [cx + cw, cyTop]], P.c1, p1);
    g.textC(nm, y + h * (sb.s ? 0.37 : 0.52), { a: p2, color: "#FFFFFF", shadow: true });
    if (sb.s) g.textC(sb, y + h * 0.74, { a: p3, color: P.c1 });
  });

  reg("lower", "Vox Explainer Card", "snow", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 48, wn: "900", ss: 22, ws: "700", maxW: 0.52 }), nm = q.nm, sb = q.sb;
    var p1 = pres(T, 0, 3, E.outBack), p2 = pres(T, 1, 3), p3 = pres(T, 2, 3);
    var padX = 34 * u, w = Math.max(nm.w, sb.w) + padX * 2, h = (sb.s ? 110 : 82) * u, y = lowY(g) - h / 2;
    g.rect(x + 8 * u, y + 8 * u, w, h, "#0F172A", 0.35 * p1);
    g.rect(x, y, w, h, "#FFFDF5", p1, "#0F172A", 3 * u);
    g.rect(x, y, w, 10 * u, "#FACC15", p1);
    g.text(nm, x + padX, y + h * (sb.s ? 0.42 : 0.55), { a: p2, color: "#0F172A" });
    if (sb.s) g.text(sb, x + padX, y + h * 0.78, { a: p3, color: "#B91C1C" });
  });

  reg("lower", "Archive Folder Tab", "gold", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 46, wn: "800", ss: 20, ws: "700", maxW: 0.50 }), nm = q.nm, sb = q.sb;
    var p1 = pres(T, 0, 3, E.outExpo), p2 = pres(T, 1, 3), p3 = pres(T, 2, 3);
    var padX = 30 * u, w = Math.max(nm.w, sb.w) + padX * 2, h = 84 * u, y = lowY(g) - h / 2;
    if (sb.s) {
      var tw = sb.w + 40 * u;
      g.rrect(x, y - 34 * u, tw, 36 * u, 8 * u, P.c1, p1);
      g.text(sb, x + 20 * u, y - 16 * u, { a: p2, color: "#0B1220" });
    }
    g.rrect(x, y, w, h, 8 * u, "rgba(24,24,27,0.94)", p1, P.c1, 2 * u);
    g.text(nm, x + padX, y + h / 2, { a: p3, color: "#FFFFFF", shadow: true });
  });

  reg("lower", "NatGeo Portal Frame", "gold", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 50, wn: "800", ss: 22, ws: "700", maxW: 0.52 }), nm = q.nm, sb = q.sb;
    var p1 = pres(T, 0, 3, E.outCubic), p2 = pres(T, 1, 3), p3 = pres(T, 2, 3);
    var padL = 42 * u, padR = 32 * u, w = Math.max(nm.w, sb.w) + padL + padR, h = (sb.s ? 108 : 80) * u, y = lowY(g) - h / 2;
    g.rect(x, y, w, h, "rgba(10,10,12,0.88)", p1);
    g.rect(x, y, 14 * u, h * p1, "#FACC15", 1);
    g.rect(x, y, 42 * u * p1, 6 * u, "#FACC15", 1);
    g.rect(x, y + h - 6 * u, 42 * u * p1, 6 * u, "#FACC15", 1);
    g.text(nm, x + padL, y + h * (sb.s ? 0.37 : 0.5), { a: p2, color: "#FFFFFF", shadow: true });
    if (sb.s) g.text(sb, x + padL, y + h * 0.74, { a: p3, color: "#FACC15" });
  });

  reg("lower", "Newspaper Clip", "steel", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 46, wn: "900", ss: 20, ws: "700", maxW: 0.50 }), nm = q.nm, sb = q.sb;
    var p1 = pres(T, 0, 3, E.outCubic), p2 = pres(T, 1, 3), p3 = pres(T, 2, 3);
    var padX = 32 * u, w = Math.max(nm.w, sb.w) + padX * 2, h = (sb.s ? 112 : 84) * u, y = lowY(g) - h / 2;
    g.rect(x, y, w, h, "#F3F4F6", p1, "#111827", 2 * u);
    g.rect(x + 12 * u, y + 10 * u, (w - 24 * u) * p1, 3 * u, "#111827", 0.85);
    g.rect(x + 12 * u, y + h - 13 * u, (w - 24 * u) * p1, 3 * u, "#111827", 0.85);
    g.text(nm, x + padX, y + h * (sb.s ? 0.39 : 0.5), { a: p2, color: "#111827" });
    if (sb.s) g.text(sb, x + padX, y + h * 0.73, { a: p3, color: "#B91C1C" });
  });

  reg("lower", "Cinema Ticket 35mm", "sunset", function (g) {
    var u = g.u, P = g.P, T = g.T, q = pair(g, { sn: 46, wn: "800", ss: 20, ws: "700", maxW: 0.54 }), nm = q.nm, sb = q.sb;
    var p1 = pres(T, 0, 3, E.outBack), p2 = pres(T, 1, 3), p3 = pres(T, 2, 3);
    var padX = 40 * u, w = Math.max(nm.w, sb.w) + padX * 2, h = (sb.s ? 106 : 80) * u;
    var cx = g.W / 2, y = lowY(g) - h / 2, bx = cx - w / 2;
    g.rrect(bx, y, w, h, 10 * u, "#1F1412", p1, P.c1, 3 * u);
    g.rect(bx + 14 * u, y + 12 * u, 4 * u, h - 24 * u, P.c1, p1 * 0.7);
    g.rect(bx + w - 18 * u, y + 12 * u, 4 * u, h - 24 * u, P.c1, p1 * 0.7);
    g.textC(nm, y + h * (sb.s ? 0.38 : 0.5), { a: p2, color: "#FFF7ED", shadow: true });
    if (sb.s) g.textC(sb, y + h * 0.74, { a: p3, color: P.c1 });
  });

  reg("lower", "Gold Cartouche", "gold", function (g) {
    var u = g.u, P = g.P, T = g.T, q = pair(g, { sn: 48, wn: "800", ss: 22, maxW: 0.55 }), nm = q.nm, sb = q.sb;
    var p1 = pres(T, 0, 3, E.inOutCubic), p2 = pres(T, 1, 3), p3 = pres(T, 2, 3);
    var padX = 52 * u, w = Math.max(nm.w, sb.w) + padX * 2, h = (sb.s ? 108 : 82) * u;
    var cx = g.W / 2, y = lowY(g) - h / 2, bx = cx - w / 2;
    g.rrect(bx, y, w, h, h / 2, "rgba(15,12,8,0.92)", p1, P.c1, 3 * u);
    g.rrect(bx + 10 * u, y + 8 * u, w - 20 * u, h - 16 * u, (h - 16 * u) / 2, null, p1 * 0.6, P.c1, 1.5 * u);
    g.textC(nm, y + h * (sb.s ? 0.38 : 0.5), { a: p2, color: "#FFFFFF", shadow: true });
    if (sb.s) g.textC(sb, y + h * 0.74, { a: p3, color: P.c1 });
  });

  reg("lower", "Magazine Quote", "crimson", function (g) {
    var u = g.u, P = g.P, T = g.T, q = pair(g, { sn: 50, wn: "800", ss: 22, maxW: 0.58 }), nm = q.nm, sb = q.sb;
    var p1 = pres(T, 0, 3, E.outExpo), p2 = pres(T, 1, 3), p3 = pres(T, 2, 3);
    var padX = 58 * u, w = Math.max(nm.w, sb.w) + padX * 2, h = (sb.s ? 112 : 84) * u;
    var cx = g.W / 2, y = lowY(g) - h / 2, bx = cx - w / 2;
    g.rrect(bx, y, w, h, 12 * u, "rgba(12,15,24,0.86)", p1);
    var qt = g.fit("«", 52 * u, "900"), qt2 = g.fit("»", 52 * u, "900");
    g.text(qt, bx + 18 * u, y + h * 0.48, { a: p1, color: P.c1 });
    g.text(qt2, bx + w - 18 * u - qt2.w, y + h * 0.48, { a: p1, color: P.c1 });
    g.textC(nm, y + h * (sb.s ? 0.38 : 0.5), { a: p2, color: "#FFFFFF", shadow: true });
    if (sb.s) g.textC(sb, y + h * 0.75, { a: p3, color: "#CBD5E1" });
  });

  reg("lower", "Blueprint Grid Plate", "ocean", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 46, wn: "800", ss: 20, maxW: 0.50 }), nm = q.nm, sb = q.sb;
    var p1 = pres(T, 0, 3, E.outExpo), p2 = pres(T, 1, 3), p3 = pres(T, 2, 3);
    var padX = 32 * u, w = Math.max(nm.w, sb.w) + padX * 2, h = (sb.s ? 106 : 80) * u, y = lowY(g) - h / 2;
    g.rect(x, y, w, h, "rgba(12,38,76,0.92)", p1, "#38BDF8", 2 * u);
    g.rect(x, y, w, 4 * u, "#38BDF8", p1);
    g.rect(x, y + h - 4 * u, w, 4 * u, "#38BDF8", p1);
    g.text(nm, x + padX, y + h * (sb.s ? 0.38 : 0.5), { a: p2, color: "#FFFFFF", shadow: true });
    if (sb.s) g.text(sb, x + padX, y + h * 0.74, { a: p3, color: "#7DD3FC" });
  });

  reg("lower", "Podcast Waveform", "mint", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 46, wn: "800", ss: 20, maxW: 0.48 }), nm = q.nm, sb = q.sb;
    var p1 = pres(T, 0, 3, E.outCubic), p2 = pres(T, 1, 3), p3 = pres(T, 2, 3);
    var waveW = 54 * u, gap = 22 * u, padX = 26 * u;
    var w = padX * 2 + waveW + gap + Math.max(nm.w, sb.w), h = (sb.s ? 104 : 78) * u, y = lowY(g) - h / 2;
    g.rrect(x, y, w, h, 16 * u, "rgba(10,15,24,0.92)", p1, rgba(P.c1, 0.7), 2 * u);
    for (var b = 0; b < 5; b++) {
      var bh = (18 + Math.abs(Math.sin(T.t * 6 + b * 1.1)) * 30) * u * p1;
      g.rrect(x + padX + b * 11 * u, y + h / 2 - bh / 2, 6 * u, Math.max(4, bh), 3 * u, P.c1, 1);
    }
    var tx = x + padX + waveW + gap;
    g.text(nm, tx, y + h * (sb.s ? 0.37 : 0.5), { a: p2, color: "#FFFFFF", shadow: true });
    if (sb.s) g.text(sb, tx, y + h * 0.74, { a: p3, color: P.c1 });
  });

  reg("lower", "Editorial Doc Plate", "crimson", function (g) {
    var u = g.u, P = g.P, T = g.T, x = g.mx, q = pair(g, { sn: 48, wn: "800", ss: 22, maxW: 0.52 }), nm = q.nm, sb = q.sb;
    var p1 = pres(T, 0, 3, E.outExpo), p2 = pres(T, 1, 3), p3 = pres(T, 2, 3);
    var padX = 34 * u, w = Math.max(nm.w, sb.w) + padX * 2, h = (sb.s ? 110 : 82) * u, y = lowY(g) - h / 2;
    g.rrect(x, y, w, h, 10 * u, "rgba(15,23,42,0.93)", p1);
    g.rrect(x, y + h - 8 * u, w * p1, 8 * u, 4 * u, "#DE3831", 1);
    g.text(nm, x + padX, y + h * (sb.s ? 0.36 : 0.48), { a: p2, color: "#FFFFFF", shadow: true });
    if (sb.s) g.text(sb, x + padX, y + h * 0.72, { a: p3, color: "#FCA5A5" });
  });

  reg("title", "Documentary Slate Title", "crimson", function (g) {
    var u = g.u, P = g.P, T = g.T, q = tpair(g, { sn: 92, wn: "900", mw: 0.76 }), nm = q.nm, sb = q.sb;
    var cx = g.W / 2, cy = tcy(g, sb.s), p1 = pres(T, 0, 3, E.outExpo), p2 = pres(T, 1, 3), p3 = pres(T, 2, 3);
    var lw = Math.max(nm.w, sb.w || 0) * 0.6 + 80 * u;
    g.rectC(cx, cy - nm.size * 0.85, lw * p1, 5 * u, P.c1, p1);
    g.textC(nm, cy, { a: p2, color: "#FFFFFF", shadow: true });
    g.rectC(cx, cy + nm.size * 0.65, lw * p1, 5 * u, P.c1, p1);
    if (sb.s) g.textC(sb, cy + nm.size * 1.15, { a: p3, color: P.c1, shadow: true });
  });

  var STYLES = [], counts = { lower: 0, title: 0 };
  REG.forEach(function (r) {
    var idx = ++counts[r.kind];
    STYLES.push({ kind: r.kind, index: idx, id: (r.kind === "title" ? "title-" : "lower-") + idx, name: r.name, pal: r.pal, fn: r.fn, v: { pal: r.pal } });
  });
  var HIDDEN = {};
  [2,6,15,18,19,22,23,27,28,29,32,33,34,35,36,43,44,48,50,51,63].forEach(function (n) { HIDDEN["lower-" + n] = 1; });
  [2,11,13,15,17,18,21,23,30].forEach(function (n) { HIDDEN["title-" + n] = 1; });
  STYLES = STYLES.filter(function (s) { return !HIDDEN[s.id]; });
  // keep titles first in the list (UI shows them in their own tab anyway)
  var FONTS = ["Segoe UI", "Tahoma", "Arial", "Bahnschrift", "Impact", "Arial Black", "Georgia", "Times New Roman", "Cairo", "Tajawal", "Montserrat"];
  function fontStack(name) { var n = String(name || "Segoe UI").replace(/["']/g, ""); return '"' + n + '", "Segoe UI", Tahoma, Arial, sans-serif'; }
  function defaultTiming(kind, dur) {
    var D = dur || (kind === "title" ? 4.5 : 5);
    return { D: D, I: Math.min(kind === "title" ? 1.0 : 0.9, D * 0.35), O: Math.min(kind === "title" ? 0.7 : 0.6, D * 0.25) };
  }
  function holdTime(tm) { return tm.I + 0.35 * Math.max(0, tm.D - tm.I - tm.O); }
  var _alignScratch = null;
  function getAlignScratch(w, h) {
    if (typeof document === "undefined") return null;
    if (!_alignScratch) _alignScratch = document.createElement("canvas");
    if (_alignScratch.width !== w || _alignScratch.height !== h) {
      _alignScratch.width = w; _alignScratch.height = h;
    }
    return _alignScratch;
  }

  function findAlphaBoundsX(ctx, w, h) {
    try {
      var data = ctx.getImageData(0, 0, w, h).data;
      var minX = w, maxX = -1;
      var stepY = Math.max(1, Math.floor(h / 180));
      var stepX = Math.max(1, Math.floor(w / 320));
      for (var y = 0; y < h; y += stepY) {
        var rowOff = y * w * 4;
        for (var x = 0; x < w; x += stepX) {
          if (data[rowOff + x * 4 + 3] > 18) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
          }
        }
      }
      if (maxX < minX) return null;
      return { minX: minX, maxX: maxX };
    } catch (_) { return null; }
  }

  function render(canvas, style, raw, t, timing) {
    raw = raw ? Object.assign({}, raw) : {};
    var pos = raw.position ? String(raw.position) : "";
    var pal = PAL[style.pal] || PAL.gold;
    var noSide = raw.noSide !== undefined ? !!raw.noSide : false;
    var effectiveSub = noSide ? "" : (raw.sub || "");
    var naturalRtl = RTL_RE.test((raw.text || "") + effectiveSub);
    var effectiveRtl = naturalRtl;
    if (style && style.kind === "lower") {
      if (pos === "left") effectiveRtl = false;
      else if (pos === "right") effectiveRtl = true;
    }
    var params = {
      text: raw.text || "", sub: effectiveSub, noSide: noSide,
      colors: { c1: raw.c1 || pal.c1, c2: raw.c2 || pal.c2, c3: raw.c3 || pal.c3 },
      font: fontStack(raw.font), rtl: effectiveRtl, side: "start"
    };
    var tm = timing || defaultTiming(style.kind);

    var needsReposition = (style && style.kind === "lower" && pos === "center") ||
                          (style && style.kind === "title" && (pos === "left" || pos === "right"));

    var targetCanvas = canvas;
    if (needsReposition) {
      var sc = getAlignScratch(canvas.width, canvas.height);
      if (sc) targetCanvas = sc;
    }

    var ctx = targetCanvas.getContext("2d");
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
    ctx.shadowColor = "rgba(0,0,0,0)"; ctx.shadowBlur = 0; ctx.setLineDash([]);
    ctx.clearRect(0, 0, targetCanvas.width, targetCanvas.height);

    var g = new G(targetCanvas, params, { t: t, D: tm.D, I: tm.I, O: tm.O });
    if (style.kind === "lower") g.u *= 1.25;
    var _uScale = Math.max(0.4, Math.min(1.5, (Number(params && params.scale) || 100) / 100));
    if (_uScale !== 1) {
      var _pos = String((params && params.position) || "right");
      var _ax = style.kind === "lower"
        ? targetCanvas.width * (_pos === "left" ? 0.15 : _pos === "center" ? 0.5 : 0.85)
        : targetCanvas.width * 0.5;
      var _ay = style.kind === "lower" ? targetCanvas.height * 0.84 : targetCanvas.height * 0.5;
      ctx.save();
      ctx.translate(_ax, _ay);
      ctx.scale(_uScale, _uScale);
      ctx.translate(-_ax, -_ay);
      style.fn(g, style.v);
      ctx.restore();
    } else {
      style.fn(g, style.v);
    }

    if (needsReposition && targetCanvas !== canvas) {
      var outCtx = canvas.getContext("2d");
      outCtx.setTransform(1, 0, 0, 1, 0, 0); outCtx.globalAlpha = 1; outCtx.globalCompositeOperation = "source-over";
      outCtx.clearRect(0, 0, canvas.width, canvas.height);
      var b = findAlphaBoundsX(ctx, targetCanvas.width, targetCanvas.height);
      var dx = 0;
      if (b) {
        var bw = b.maxX - b.minX;
        var margin = Math.round(canvas.width * 0.06);
        if (pos === "center") dx = Math.round((canvas.width - bw) / 2 - b.minX);
        else if (pos === "left") dx = Math.round(margin - b.minX);
        else if (pos === "right") dx = Math.round((canvas.width - margin - bw) - b.minX);
      }
      outCtx.drawImage(targetCanvas, dx, 0);
    }
  }
  function drawPreviewBg(ctx, W, H) {
    var gr = ctx.createLinearGradient(0, 0, W, H); gr.addColorStop(0, "#334155"); gr.addColorStop(1, "#0F172A");
    ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "rgba(255,255,255,0.05)"; ctx.beginPath(); ctx.arc(W * 0.78, H * 0.28, H * 0.34, 0, TWO_PI); ctx.fill();
  }
  root.MLClassic = {
    styles: STYLES, palettes: PAL, fonts: FONTS, render: render, defaultTiming: defaultTiming, holdTime: holdTime, drawPreviewBg: drawPreviewBg,
    isRtl: function (s) { return RTL_RE.test(s || ""); },
    byId: function (id) { for (var i = 0; i < STYLES.length; i++) if (STYLES[i].id === id) return STYLES[i]; return null; }
  };
})(typeof window !== "undefined" ? window : this);

(function(){
    function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }
    function easeOutBack(t) {
      t = clamp01(t);
      const c1 = 1.70158, c3 = c1 + 1;
      return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
    }
    function easeOutCubic(t) { t = clamp01(t); return 1 - Math.pow(1 - t, 3); }
    function rrect(c, x, y, w, h, r) {
      r = Math.min(r, w / 2, h / 2);
      c.beginPath();
      c.moveTo(x + r, y);
      c.arcTo(x + w, y, x + w, y + h, r);
      c.arcTo(x + w, y + h, x, y + h, r);
      c.arcTo(x, y + h, x, y, r);
      c.arcTo(x, y, x + w, y, r);
      c.closePath();
    }
    function drawThumbIcon(c, cx, cy, s, active, colorOn, colorOff) {
      c.save();
      c.translate(cx, cy);
      const sc = active ? (1 + 0.18 * Math.sin(active * Math.PI)) : 1;
      c.scale(sc, sc);
      c.fillStyle = active ? colorOn : colorOff;
      // Clean stylized thumbs-up vector
      rrect(c, -s * 0.55, -s * 0.05, s * 0.32, s * 0.62, s * 0.08);
      c.fill();
      c.beginPath();
      c.moveTo(-s * 0.16, -s * 0.02);
      c.lineTo(s * 0.05, -s * 0.55);
      c.quadraticCurveTo(s * 0.26, -s * 0.56, s * 0.22, -s * 0.22);
      c.lineTo(s * 0.18, -s * 0.06);
      c.lineTo(s * 0.52, -s * 0.06);
      c.quadraticCurveTo(s * 0.65, -s * 0.06, s * 0.62, s * 0.10);
      c.lineTo(s * 0.54, s * 0.48);
      c.quadraticCurveTo(s * 0.50, s * 0.58, s * 0.36, s * 0.58);
      c.lineTo(-s * 0.16, s * 0.58);
      c.closePath();
      c.fill();
      c.restore();
    }
    function drawBellIcon(c, cx, cy, s, ringT, color) {
      c.save();
      c.translate(cx, cy);
      const angle = ringT > 0 ? Math.sin(ringT * Math.PI * 5) * 0.34 * (1 - ringT * 0.4) : 0;
      c.rotate(angle);
      c.fillStyle = color;
      c.beginPath();
      c.arc(0, -s * 0.12, s * 0.36, Math.PI, 0, false);
      c.lineTo(s * 0.48, s * 0.34);
      c.lineTo(-s * 0.48, s * 0.34);
      c.closePath();
      c.fill();
      c.beginPath();
      c.arc(0, s * 0.44, s * 0.15, 0, Math.PI * 2);
      c.fill();
      if (ringT > 0.05 && ringT < 0.95) {
        c.strokeStyle = color;
        c.lineWidth = Math.max(1.5, s * 0.1);
        c.beginPath(); c.arc(0, -s * 0.06, s * 0.62, -0.55, 0.25); c.stroke();
        c.beginPath(); c.arc(0, -s * 0.06, s * 0.62, Math.PI - 0.25, Math.PI + 0.55); c.stroke();
      }
      c.restore();
    }
    function drawHeartIcon(c, cx, cy, s, color) {
      c.save();
      c.translate(cx, cy);
      c.fillStyle = color;
      c.beginPath();
      c.moveTo(0, s * 0.48);
      c.bezierCurveTo(-s * 0.72, s * 0.02, -s * 0.66, -s * 0.58, 0, -s * 0.16);
      c.bezierCurveTo(s * 0.66, -s * 0.58, s * 0.72, s * 0.02, 0, s * 0.48);
      c.fill();
      c.restore();
    }
    function drawCursor(c, x, y, s, clicking) {
      c.save();
      c.translate(x, y);
      const sc = clicking ? 0.85 : 1;
      c.scale(sc, sc);
      c.fillStyle = "#FFFFFF";
      c.strokeStyle = "#0F172A";
      c.lineWidth = Math.max(1.5, s * 0.1);
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(0, s * 0.95);
      c.lineTo(s * 0.26, s * 0.70);
      c.lineTo(s * 0.46, s * 1.05);
      c.lineTo(s * 0.62, s * 0.96);
      c.lineTo(s * 0.42, s * 0.62);
      c.lineTo(s * 0.72, s * 0.60);
      c.closePath();
      c.fill();
      c.stroke();
      c.restore();
    }
    function drawSparks(c, cx, cy, u, burstT, colors) {
      if (burstT <= 0 || burstT >= 1) return;
      c.save();
      c.globalAlpha = 1 - burstT;
      for (let i = 0; i < 10; i++) {
        const ang = (i / 10) * Math.PI * 2 + 0.2;
        const dist = (22 + burstT * 78) * u;
        c.fillStyle = colors[i % colors.length];
        c.beginPath();
        c.arc(cx + Math.cos(ang) * dist, cy + Math.sin(ang) * dist, Math.max(2, (6 - burstT * 4) * u), 0, Math.PI * 2);
        c.fill();
      }
      c.restore();
    }

    function getAnchor(W, H, pos, bw, bh) {
      const m = W * 0.05;
      if (pos === "bottom-right") return { x: W - bw - m, y: H - bh - H * 0.07 };
      if (pos === "bottom-left") return { x: m, y: H - bh - H * 0.07 };
      if (pos === "top-right") return { x: W - bw - m, y: H * 0.07 };
      return { x: (W - bw) / 2, y: H - bh - H * 0.07 };
    }

    function getLabels(lang) {
      return lang === "en"
        ? { like: "LIKE", sub: "SUBSCRIBE", subbed: "SUBSCRIBED ✓", hint: "Don't forget to Like & Subscribe" }
        : { like: "أعجبني", sub: "اشترك", subbed: "تم الاشتراك ✓", hint: "لا تنسَ الإعجاب والاشتراك في القناة" };
    }

    // Universal envelope: smooth entrance (0..0.18), hold/interactions (0.18..0.84), smooth exit (0.84..1.0)
    function envAlpha(t) {
      if (t < 0.14) return easeOutCubic(t / 0.14);
      if (t > 0.86) return easeOutCubic((1 - t) / 0.14);
      return 1;
    }

    function drawYouTubeBadge(c, cx, cy, w, h, bgCol, playCol) {
      c.save();
      rrect(c, cx - w / 2, cy - h / 2, w, h, h * 0.28);
      c.fillStyle = bgCol || "#FF0000";
      c.fill();
      const pw = w * 0.26, ph = h * 0.34;
      c.beginPath();
      c.moveTo(cx - pw * 0.45, cy - ph);
      c.lineTo(cx + pw * 0.85, cy);
      c.lineTo(cx - pw * 0.45, cy + ph);
      c.closePath();
      c.fillStyle = playCol || "#FFFFFF";
      c.fill();
      c.restore();
    }

    const LIKE_SUB_TEMPLATES = [
      {
        id: 1, name: "يوتيوب أبيض كلاسيك (White Bar)", tag: "أبيض وأحمر",
        draw(c, W, H, t, opt) {
          const u = W / 1920, L = getLabels(opt.lang);
          const pIn = easeOutBack(t / 0.16), a = envAlpha(t);
          const liked = t >= 0.30, subbed = t >= 0.54, bellT = t >= 0.68 ? clamp01((t - 0.68) / 0.22) : 0;
          const bw = 880 * u, bh = 122 * u;
          const { x, y } = getAnchor(W, H, opt.pos, bw, bh);
          c.save(); c.globalAlpha = a;
          c.translate(x + bw / 2, y + bh / 2 + (1 - pIn) * 48 * u);
          c.scale(0.92 + 0.08 * pIn, 0.92 + 0.08 * pIn);
          c.translate(-bw / 2, -bh / 2);

          c.shadowColor = "rgba(0,0,0,0.34)"; c.shadowBlur = 28 * u; c.shadowOffsetY = 8 * u;
          rrect(c, 0, 0, bw, bh, bh / 2);
          c.fillStyle = "#FFFFFF"; c.fill();
          c.shadowBlur = 0; c.shadowOffsetY = 0;
          c.lineWidth = 2 * u; c.strokeStyle = "rgba(220,38,38,0.18)"; c.stroke();

          // YouTube Play Object + Channel Name
          drawYouTubeBadge(c, 68 * u, bh / 2, 76 * u, 54 * u, "#FF0000", "#FFFFFF");
          c.fillStyle = "#0F172A";
          c.font = `800 ${Math.round(28 * u)}px Cairo, "Segoe UI", sans-serif`;
          c.textAlign = "left"; c.textBaseline = "middle";
          c.fillText((opt.name || "MediaLab").slice(0, 18), 124 * u, bh / 2 + 1 * u);

          // Like Pill
          const lx = bw - 436 * u;
          rrect(c, lx, 24 * u, 80 * u, 74 * u, 37 * u);
          c.fillStyle = liked ? "#FEE2E2" : "#F1F5F9"; c.fill();
          drawThumbIcon(c, lx + 40 * u, bh / 2, 28 * u, liked ? clamp01((t - 0.30) / 0.14) : 0, "#DC2626", "#334155");

          // Subscribe Pill
          const sx = bw - 342 * u, sw = 232 * u;
          const scSub = subbed ? 1 + 0.07 * Math.sin(clamp01((t - 0.54) / 0.14) * Math.PI) : 1;
          c.save(); c.translate(sx + sw / 2, bh / 2); c.scale(scSub, scSub);
          rrect(c, -sw / 2, -37 * u, sw, 74 * u, 37 * u);
          c.fillStyle = subbed ? "#1E293B" : "#FF0000"; c.fill();
          c.fillStyle = "#FFFFFF"; c.textAlign = "center";
          c.font = `800 ${Math.round(25 * u)}px Cairo, "Segoe UI", sans-serif`;
          c.fillText(subbed ? L.subbed : L.sub, 0, 2 * u);
          c.restore();

          // Bell
          const bx = bw - 62 * u;
          c.beginPath(); c.arc(bx, bh / 2, 36 * u, 0, Math.PI * 2);
          c.fillStyle = bellT > 0 ? "#FF0000" : "#F1F5F9"; c.fill();
          drawBellIcon(c, bx, bh / 2, 30 * u, bellT, bellT > 0 ? "#FFFFFF" : "#334155");

          if (subbed) drawSparks(c, sx + sw / 2, bh / 2, u, clamp01((t - 0.54) / 0.22), ["#FF0000", "#FFFFFF", "#FCA5A5"]);
          c.restore();
        }
      },
      {
        id: 2, name: "يوتيوب زجاجي شفاف (Frosted Glass)", tag: "شفاف",
        draw(c, W, H, t, opt) {
          const u = W / 1920, L = getLabels(opt.lang);
          const pIn = easeOutCubic(t / 0.18), a = envAlpha(t);
          const liked = t >= 0.32, subbed = t >= 0.54, bellT = t >= 0.66 ? clamp01((t - 0.66) / 0.22) : 0;
          const bw = 880 * u, bh = 120 * u;
          const { x, y } = getAnchor(W, H, opt.pos, bw, bh);
          c.save(); c.globalAlpha = a;
          c.translate(x, y + (1 - pIn) * 42 * u);

          rrect(c, 0, 0, bw, bh, 26 * u);
          c.fillStyle = "rgba(255, 255, 255, 0.15)"; c.fill();
          c.lineWidth = 2.5 * u; c.strokeStyle = "rgba(255, 255, 255, 0.48)"; c.stroke();

          drawYouTubeBadge(c, 68 * u, bh / 2, 76 * u, 54 * u, "#FF0000", "#FFFFFF");
          c.fillStyle = "#FFFFFF";
          c.shadowColor = "rgba(0,0,0,0.45)"; c.shadowBlur = 10 * u;
          c.font = `800 ${Math.round(28 * u)}px Cairo, "Segoe UI", sans-serif`;
          c.textAlign = "left"; c.textBaseline = "middle";
          c.fillText((opt.name || "MediaLab").slice(0, 18), 124 * u, bh / 2 + 1 * u);
          c.shadowBlur = 0;

          const lx = bw - 434 * u;
          rrect(c, lx, 24 * u, 78 * u, 72 * u, 18 * u);
          c.fillStyle = liked ? "#FFFFFF" : "rgba(255,255,255,0.16)"; c.fill();
          c.lineWidth = 1.5 * u; c.strokeStyle = "rgba(255,255,255,0.35)"; c.stroke();
          drawThumbIcon(c, lx + 39 * u, bh / 2, 28 * u, liked ? clamp01((t - 0.32) / 0.14) : 0, "#FF0000", "#FFFFFF");

          const sx = bw - 342 * u, sw = 230 * u;
          rrect(c, sx, 24 * u, sw, 72 * u, 18 * u);
          c.fillStyle = subbed ? "rgba(255,255,255,0.92)" : "#FF0000"; c.fill();
          c.fillStyle = subbed ? "#0F172A" : "#FFFFFF"; c.textAlign = "center";
          c.font = `800 ${Math.round(25 * u)}px Cairo, "Segoe UI", sans-serif`;
          c.fillText(subbed ? L.subbed : L.sub, sx + sw / 2, bh / 2 + 2 * u);

          const bx = bw - 62 * u;
          rrect(c, bx - 35 * u, 24 * u, 70 * u, 72 * u, 18 * u);
          c.fillStyle = bellT > 0 ? "#FFFFFF" : "rgba(255,255,255,0.16)"; c.fill();
          c.strokeStyle = "rgba(255,255,255,0.35)"; c.stroke();
          drawBellIcon(c, bx, bh / 2, 28 * u, bellT, bellT > 0 ? "#FF0000" : "#FFFFFF");
          c.restore();
        }
      },
      {
        id: 3, name: "أحمر سينمائي (YouTube Red)", tag: "أحمر",
        draw(c, W, H, t, opt) {
          const u = W / 1920, L = getLabels(opt.lang);
          const pIn = easeOutBack(t / 0.17), a = envAlpha(t);
          const liked = t >= 0.30, subbed = t >= 0.54, bellT = t >= 0.68 ? clamp01((t - 0.68) / 0.22) : 0;
          const bw = 880 * u, bh = 122 * u;
          const { x, y } = getAnchor(W, H, opt.pos, bw, bh);
          c.save(); c.globalAlpha = a;
          c.translate(x, y + (1 - pIn) * 46 * u);

          const gr = c.createLinearGradient(0, 0, bw, bh);
          gr.addColorStop(0, "#E11D48"); gr.addColorStop(0.5, "#DE3831"); gr.addColorStop(1, "#B91C1C");
          c.shadowColor = "rgba(222,56,49,0.45)"; c.shadowBlur = 26 * u;
          rrect(c, 0, 0, bw, bh, bh / 2);
          c.fillStyle = gr; c.fill();
          c.shadowBlur = 0;

          drawYouTubeBadge(c, 68 * u, bh / 2, 76 * u, 54 * u, "#FFFFFF", "#FF0000");
          c.fillStyle = "#FFFFFF";
          c.font = `800 ${Math.round(28 * u)}px Cairo, "Segoe UI", sans-serif`;
          c.textAlign = "left"; c.textBaseline = "middle";
          c.fillText((opt.name || "MediaLab").slice(0, 18), 124 * u, bh / 2 + 1 * u);

          const lx = bw - 436 * u;
          rrect(c, lx, 24 * u, 80 * u, 74 * u, 37 * u);
          c.fillStyle = liked ? "#FFFFFF" : "rgba(255,255,255,0.20)"; c.fill();
          drawThumbIcon(c, lx + 40 * u, bh / 2, 28 * u, liked ? clamp01((t - 0.30) / 0.14) : 0, "#DE3831", "#FFFFFF");

          const sx = bw - 342 * u, sw = 232 * u;
          rrect(c, sx, 24 * u, sw, 74 * u, 37 * u);
          c.fillStyle = subbed ? "#0F172A" : "#FFFFFF"; c.fill();
          c.fillStyle = subbed ? "#FFFFFF" : "#DC2626"; c.textAlign = "center";
          c.font = `800 ${Math.round(25 * u)}px Cairo, "Segoe UI", sans-serif`;
          c.fillText(subbed ? L.subbed : L.sub, sx + sw / 2, bh / 2 + 2 * u);

          const bx = bw - 62 * u;
          c.beginPath(); c.arc(bx, bh / 2, 36 * u, 0, Math.PI * 2);
          c.fillStyle = bellT > 0 ? "#FFFFFF" : "rgba(255,255,255,0.20)"; c.fill();
          drawBellIcon(c, bx, bh / 2, 30 * u, bellT, bellT > 0 ? "#DE3831" : "#FFFFFF");
          c.restore();
        }
      },
      {
        id: 4, name: "نقرة الماوس الاحترافية (White Cursor)", tag: "تفاعلي",
        draw(c, W, H, t, opt) {
          const u = W / 1920, L = getLabels(opt.lang);
          const pIn = easeOutBack(t / 0.16), a = envAlpha(t);
          const liked = t >= 0.34, subbed = t >= 0.58, bellT = t >= 0.72 ? clamp01((t - 0.72) / 0.20) : 0;
          const bw = 900 * u, bh = 122 * u;
          const { x, y } = getAnchor(W, H, opt.pos, bw, bh);
          c.save(); c.globalAlpha = a;
          c.translate(x, y + (1 - pIn) * 46 * u);

          c.shadowColor = "rgba(0,0,0,0.32)"; c.shadowBlur = 24 * u;
          rrect(c, 0, 0, bw, bh, 24 * u);
          c.fillStyle = "#FFFFFF"; c.fill();
          c.shadowBlur = 0;
          c.strokeStyle = "#E2E8F0"; c.lineWidth = 2 * u; c.stroke();

          drawYouTubeBadge(c, 64 * u, bh / 2, 74 * u, 52 * u, "#FF0000", "#FFFFFF");
          c.fillStyle = "#0F172A";
          c.font = `800 ${Math.round(27 * u)}px Cairo, "Segoe UI", sans-serif`;
          c.textAlign = "left"; c.textBaseline = "middle";
          c.fillText((opt.name || "MediaLab").slice(0, 17), 116 * u, bh / 2 + 1 * u);

          const lx = bw - 446 * u, lw = 90 * u;
          rrect(c, lx, 24 * u, lw, 74 * u, 37 * u);
          c.fillStyle = liked ? "#FF0000" : "#F1F5F9"; c.fill();
          drawThumbIcon(c, lx + lw / 2, bh / 2, 28 * u, liked ? clamp01((t - 0.34) / 0.14) : 0, "#FFFFFF", "#334155");

          const sx = bw - 344 * u, sw = 236 * u;
          rrect(c, sx, 24 * u, sw, 74 * u, 37 * u);
          c.fillStyle = subbed ? "#1E293B" : "#FF0000"; c.fill();
          c.fillStyle = "#FFFFFF"; c.textAlign = "center";
          c.font = `800 ${Math.round(25 * u)}px Cairo, "Segoe UI", sans-serif`;
          c.fillText(subbed ? L.subbed : L.sub, sx + sw / 2, bh / 2 + 2 * u);

          const bx = bw - 60 * u;
          c.beginPath(); c.arc(bx, bh / 2, 36 * u, 0, Math.PI * 2);
          c.fillStyle = bellT > 0 ? "#FF0000" : "#F1F5F9"; c.fill();
          drawBellIcon(c, bx, bh / 2, 29 * u, bellT, bellT > 0 ? "#FFFFFF" : "#334155");

          let cx = lx + 45 * u, cy = bh + 70 * u, click = false;
          if (t < 0.36) {
            const p = easeOutCubic(clamp01((t - 0.15) / 0.18));
            cy = bh + 70 * u - p * (bh * 0.5 + 70 * u);
            click = t >= 0.32 && t <= 0.36;
          } else if (t < 0.62) {
            const p = easeOutCubic(clamp01((t - 0.38) / 0.18));
            cx = (lx + 45 * u) + p * ((sx + sw * 0.5) - (lx + 45 * u));
            cy = bh * 0.55;
            click = t >= 0.56 && t <= 0.60;
          } else {
            const p = easeOutCubic(clamp01((t - 0.62) / 0.12));
            cx = (sx + sw * 0.5) + p * (bx - (sx + sw * 0.5));
            cy = bh * 0.55;
            click = t >= 0.71 && t <= 0.75;
          }
          if (t >= 0.15 && t <= 0.85) drawCursor(c, cx, cy, 44 * u, click);
          c.restore();
        }
      },
      {
        id: 5, name: "شفاف بإطار أبيض (Transparent Outline)", tag: "شفاف",
        draw(c, W, H, t, opt) {
          const u = W / 1920, L = getLabels(opt.lang);
          const pIn = easeOutCubic(t / 0.18), a = envAlpha(t);
          const liked = t >= 0.32, subbed = t >= 0.54, bellT = t >= 0.66 ? clamp01((t - 0.66) / 0.22) : 0;
          const bw = 880 * u, bh = 114 * u;
          const { x, y } = getAnchor(W, H, opt.pos, bw, bh);
          c.save(); c.globalAlpha = a;
          c.translate(x, y + (1 - pIn) * 36 * u);

          rrect(c, 0, 0, bw, bh, bh / 2);
          c.fillStyle = "rgba(0, 0, 0, 0.22)"; c.fill();
          c.lineWidth = 3 * u; c.strokeStyle = "#FFFFFF"; c.stroke();

          drawYouTubeBadge(c, 66 * u, bh / 2, 74 * u, 52 * u, "#FF0000", "#FFFFFF");
          c.fillStyle = "#FFFFFF";
          c.shadowColor = "rgba(0,0,0,0.55)"; c.shadowBlur = 10 * u;
          c.font = `800 ${Math.round(28 * u)}px Cairo, "Segoe UI", sans-serif`;
          c.textAlign = "left"; c.textBaseline = "middle";
          c.fillText((opt.name || "MediaLab").slice(0, 18), 120 * u, bh / 2 + 1 * u);
          c.shadowBlur = 0;

          const lx = bw - 426 * u;
          rrect(c, lx, 22 * u, 76 * u, 70 * u, 35 * u);
          c.fillStyle = liked ? "#FF0000" : "transparent"; c.fill();
          c.lineWidth = 2.5 * u; c.strokeStyle = liked ? "#FF0000" : "#FFFFFF"; c.stroke();
          drawThumbIcon(c, lx + 38 * u, bh / 2, 26 * u, liked ? clamp01((t - 0.32) / 0.14) : 0, "#FFFFFF", "#FFFFFF");

          const sx = bw - 336 * u, sw = 228 * u;
          rrect(c, sx, 22 * u, sw, 70 * u, 35 * u);
          c.fillStyle = subbed ? "#FFFFFF" : "#FF0000"; c.fill();
          c.fillStyle = subbed ? "#0F172A" : "#FFFFFF"; c.textAlign = "center";
          c.font = `800 ${Math.round(25 * u)}px Cairo, "Segoe UI", sans-serif`;
          c.fillText(subbed ? L.subbed : L.sub, sx + sw / 2, bh / 2 + 2 * u);

          const bx = bw - 60 * u;
          c.beginPath(); c.arc(bx, bh / 2, 34 * u, 0, Math.PI * 2);
          c.fillStyle = bellT > 0 ? "#FF0000" : "transparent"; c.fill();
          c.lineWidth = 2.5 * u; c.strokeStyle = bellT > 0 ? "#FF0000" : "#FFFFFF"; c.stroke();
          drawBellIcon(c, bx, bh / 2, 27 * u, bellT, "#FFFFFF");
          c.restore();
        }
      },
      {
        id: 6, name: "بطاقة القناة البيضاء (Channel Card)", tag: "أبيض وأحمر",
        draw(c, W, H, t, opt) {
          const u = W / 1920, L = getLabels(opt.lang);
          const pIn = easeOutBack(t / 0.17), a = envAlpha(t);
          const liked = t >= 0.32, subbed = t >= 0.54, bellT = t >= 0.68 ? clamp01((t - 0.68) / 0.22) : 0;
          const bw = 640 * u, bh = 178 * u;
          const { x, y } = getAnchor(W, H, opt.pos, bw, bh);
          c.save(); c.globalAlpha = a;
          c.translate(x, y + (1 - pIn) * 52 * u);

          c.shadowColor = "rgba(0,0,0,0.34)"; c.shadowBlur = 28 * u;
          rrect(c, 0, 0, bw, bh, 24 * u);
          c.fillStyle = "#FFFFFF"; c.fill();
          c.shadowBlur = 0;

          // Red top accent bar
          rrect(c, 0, 0, bw, 10 * u, 5 * u);
          c.fillStyle = "#FF0000"; c.fill();

          // Row 1: YouTube Badge + Channel Name
          drawYouTubeBadge(c, 64 * u, 58 * u, 68 * u, 48 * u, "#FF0000", "#FFFFFF");
          c.fillStyle = "#0F172A";
          c.font = `800 ${Math.round(28 * u)}px Cairo, "Segoe UI", sans-serif`;
          c.textAlign = "left"; c.textBaseline = "middle";
          c.fillText((opt.name || "MediaLab").slice(0, 22), 114 * u, 58 * u);

          // Row 2: Like + Subscribe + Bell
          const ry = 102 * u;
          rrect(c, 26 * u, ry, 140 * u, 56 * u, 28 * u);
          c.fillStyle = liked ? "#FEE2E2" : "#F1F5F9"; c.fill();
          drawThumbIcon(c, 64 * u, ry + 28 * u, 24 * u, liked ? clamp01((t - 0.32) / 0.14) : 0, "#DC2626", "#334155");
          c.fillStyle = liked ? "#DC2626" : "#334155";
          c.font = `800 ${Math.round(21 * u)}px Cairo, "Segoe UI", sans-serif`;
          c.textAlign = "center";
          c.fillText(L.like, 118 * u, ry + 30 * u);

          rrect(c, 180 * u, ry, 340 * u, 56 * u, 28 * u);
          c.fillStyle = subbed ? "#1E293B" : "#FF0000"; c.fill();
          c.fillStyle = "#FFFFFF";
          c.font = `800 ${Math.round(24 * u)}px Cairo, "Segoe UI", sans-serif`;
          c.fillText(subbed ? L.subbed : L.sub, 350 * u, ry + 30 * u);

          c.beginPath(); c.arc(bw - 56 * u, ry + 28 * u, 28 * u, 0, Math.PI * 2);
          c.fillStyle = bellT > 0 ? "#FF0000" : "#F1F5F9"; c.fill();
          drawBellIcon(c, bw - 56 * u, ry + 28 * u, 24 * u, bellT, bellT > 0 ? "#FFFFFF" : "#334155");
          c.restore();
        }
      },
      {
        id: 7, name: "كبسولة مدمجة (Compact Red & White)", tag: "مدمج",
        draw(c, W, H, t, opt) {
          const u = W / 1920, L = getLabels(opt.lang);
          const pIn = easeOutBack(t / 0.16), a = envAlpha(t);
          const liked = t >= 0.32, subbed = t >= 0.54, bellT = t >= 0.68 ? clamp01((t - 0.68) / 0.22) : 0;
          const bw = 680 * u, bh = 98 * u;
          const { x, y } = getAnchor(W, H, opt.pos, bw, bh);
          c.save(); c.globalAlpha = a;
          c.translate(x + bw / 2, y + bh / 2);
          c.scale(pIn, pIn);
          c.translate(-bw / 2, -bh / 2);

          rrect(c, 0, 0, bw, bh, bh / 2);
          c.fillStyle = "#FFFFFF"; c.fill();
          c.lineWidth = 3 * u; c.strokeStyle = "#FF0000"; c.stroke();

          drawYouTubeBadge(c, 54 * u, bh / 2, 62 * u, 44 * u, "#FF0000", "#FFFFFF");
          c.fillStyle = "#0F172A";
          c.font = `800 ${Math.round(24 * u)}px Cairo, "Segoe UI", sans-serif`;
          c.textAlign = "left"; c.textBaseline = "middle";
          c.fillText((opt.name || "MediaLab").slice(0, 14), 98 * u, bh / 2 + 1 * u);

          const lx = bw - 344 * u;
          c.beginPath(); c.arc(lx + 32 * u, bh / 2, 30 * u, 0, Math.PI * 2);
          c.fillStyle = liked ? "#FEE2E2" : "#F1F5F9"; c.fill();
          drawThumbIcon(c, lx + 32 * u, bh / 2, 23 * u, liked ? clamp01((t - 0.32) / 0.14) : 0, "#FF0000", "#334155");

          const sx = bw - 270 * u, sw = 186 * u;
          rrect(c, sx, 19 * u, sw, 60 * u, 30 * u);
          c.fillStyle = subbed ? "#1E293B" : "#FF0000"; c.fill();
          c.fillStyle = "#FFFFFF"; c.textAlign = "center";
          c.font = `800 ${Math.round(22 * u)}px Cairo, "Segoe UI", sans-serif`;
          c.fillText(subbed ? L.subbed : L.sub, sx + sw / 2, bh / 2 + 2 * u);

          const bx = bw - 48 * u;
          c.beginPath(); c.arc(bx, bh / 2, 30 * u, 0, Math.PI * 2);
          c.fillStyle = bellT > 0 ? "#FF0000" : "#F1F5F9"; c.fill();
          drawBellIcon(c, bx, bh / 2, 24 * u, bellT, bellT > 0 ? "#FFFFFF" : "#334155");
          c.restore();
        }
      },
      {
        id: 8, name: "شريط برودكاست شفاف (Broadcast Glass)", tag: "شفاف",
        draw(c, W, H, t, opt) {
          const u = W / 1920, L = getLabels(opt.lang);
          const pIn = easeOutCubic(t / 0.18), a = envAlpha(t);
          const liked = t >= 0.30, subbed = t >= 0.54, bellT = t >= 0.68 ? clamp01((t - 0.68) / 0.22) : 0;
          const bw = 920 * u, bh = 116 * u;
          const { x, y } = getAnchor(W, H, opt.pos, bw, bh);
          c.save(); c.globalAlpha = a;
          c.translate(x - (1 - pIn) * 60 * u, y);

          rrect(c, 0, 0, bw, bh, 18 * u);
          c.fillStyle = "rgba(15, 23, 42, 0.55)"; c.fill();
          c.lineWidth = 2 * u; c.strokeStyle = "rgba(255, 255, 255, 0.30)"; c.stroke();

          // Red left vertical bar + YouTube Badge
          rrect(c, 0, 0, 12 * u, bh, 6 * u);
          c.fillStyle = "#FF0000"; c.fill();
          drawYouTubeBadge(c, 74 * u, bh / 2, 74 * u, 52 * u, "#FF0000", "#FFFFFF");

          c.fillStyle = "#FFFFFF";
          c.font = `800 ${Math.round(29 * u)}px Cairo, "Segoe UI", sans-serif`;
          c.textAlign = "left"; c.textBaseline = "middle";
          c.fillText((opt.name || "MediaLab").slice(0, 19), 128 * u, bh / 2 + 1 * u);

          const lx = bw - 434 * u;
          rrect(c, lx, 22 * u, 78 * u, 72 * u, 16 * u);
          c.fillStyle = liked ? "#FF0000" : "rgba(255,255,255,0.14)"; c.fill();
          drawThumbIcon(c, lx + 39 * u, bh / 2, 27 * u, liked ? clamp01((t - 0.30) / 0.14) : 0, "#FFFFFF", "#FFFFFF");

          const sx = bw - 342 * u, sw = 232 * u;
          rrect(c, sx, 22 * u, sw, 72 * u, 16 * u);
          c.fillStyle = subbed ? "#FFFFFF" : "#FF0000"; c.fill();
          c.fillStyle = subbed ? "#0F172A" : "#FFFFFF"; c.textAlign = "center";
          c.font = `800 ${Math.round(25 * u)}px Cairo, "Segoe UI", sans-serif`;
          c.fillText(subbed ? L.subbed : L.sub, sx + sw / 2, bh / 2 + 2 * u);

          const bx = bw - 60 * u;
          rrect(c, bx - 35 * u, 22 * u, 70 * u, 72 * u, 16 * u);
          c.fillStyle = bellT > 0 ? "#FF0000" : "rgba(255,255,255,0.14)"; c.fill();
          drawBellIcon(c, bx, bh / 2, 28 * u, bellT, "#FFFFFF");
          c.restore();
        }
      }
    ];


window.MLClassic.likes=LIKE_SUB_TEMPLATES;})();
