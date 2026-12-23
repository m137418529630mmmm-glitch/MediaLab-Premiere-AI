/*
 * MediaLab Creative Transitions
 * 30 original overlay transitions. Each draws one frame for progress p in [0,1]:
 * transparent at p=0 and p=1, and covering (or flashing over) the frame at p=0.5 - that is where
 * the cut sits, so the picture underneath switches while it is hidden.
 * Canvas 2D only; written for CEP's Chromium 88.
 */
(function (root) {
  "use strict";
  var TWO_PI = Math.PI * 2;
  function c01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function eo(t) { return 1 - Math.pow(1 - t, 3); }
  function ei(t) { return t * t * t; }
  function eio(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function hash(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  function hash2(i, j, k) { return hash(i * 91.7 + j * 17.3 + (k || 0) * 5.1); }
  function two(p) { return [eio(c01(p * 2)), eio(c01(p * 2 - 1))]; }
  // staggered in/out phases; item delay k in [0,1]; both finish by 0.5 / 1.0
  function ph(p, k, span) { var free = 0.5 - span; return [c01((p - free * k) / span), c01((p - 0.5 - free * k) / span)]; }
  function bump(p) { return 1 - Math.pow(Math.abs(1 - 2 * p), 1.4); }
  function rgba(hex, a) {
    var h = String(hex || "#000000").replace("#", "");
    if (h.length === 3) h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
    var n = parseInt(h, 16) || 0;
    return "rgba(" + ((n >> 16) & 255) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + c01(a) + ")";
  }

  var PAL = {
    gold:    { c1: "#F5B700", c2: "#0B1220", c3: "#FFFFFF" },
    crimson: { c1: "#E63946", c2: "#14141A", c3: "#FFFFFF" },
    ocean:   { c1: "#00B4D8", c2: "#03233A", c3: "#FFFFFF" },
    mint:    { c1: "#2EF2A0", c2: "#0A0F14", c3: "#FFFFFF" },
    violet:  { c1: "#8B5CF6", c2: "#120B2A", c3: "#FFFFFF" },
    sunset:  { c1: "#FF7A18", c2: "#2A0A14", c3: "#FFFFFF" },
    coral:   { c1: "#FF5A5F", c2: "#1B1B25", c3: "#FFFFFF" },
    royal:   { c1: "#2563EB", c2: "#0B1437", c3: "#FFFFFF" },
    pink:    { c1: "#EC4899", c2: "#1F0B1A", c3: "#FFFFFF" },
    lime:    { c1: "#B6F500", c2: "#0D1117", c3: "#FFFFFF" },
    mono:    { c1: "#FFFFFF", c2: "#000000", c3: "#9CA3AF" }
  };

  function poly(c, pts, col) {
    c.fillStyle = col; c.beginPath();
    for (var i = 0; i < pts.length; i++) { if (i === 0) c.moveTo(pts[i][0], pts[i][1]); else c.lineTo(pts[i][0], pts[i][1]); }
    c.closePath(); c.fill();
  }
  function holeRect(c, W, H, cx, cy, r, col) {          // everything except a circular hole
    c.fillStyle = col; c.beginPath(); c.rect(0, 0, W, H); c.arc(cx, cy, Math.max(0, r), 0, TWO_PI, true); c.fill("evenodd");
  }

  var S = [];
  function add(name, pal, draw) { S.push({ name: name, pal: pal, draw: draw }); }

  // 1 -------------------------------------------------------------
  add("Color Wipe", "coral", function (c, W, H, p, C, u) {
    var t = two(p); if (t[0] - t[1] <= 0.0005) return;
    c.fillStyle = C.c1; c.fillRect(W * t[1], 0, W * (t[0] - t[1]) + 1, H);
    if (t[0] < 1) { c.fillStyle = C.c3; c.fillRect(W * t[0] - 6 * u, 0, 6 * u, H); }
  });
  // 2
  add("Double Wipe", "royal", function (c, W, H, p, C, u) {
    var q = c01((p - 0.07) / 0.86), a = two(p), b = two(q);
    if (b[0] - b[1] > 0.0005) { c.fillStyle = C.c2; c.fillRect(W * b[1], 0, W * (b[0] - b[1]) + 1, H); }
    if (a[0] - a[1] > 0.0005) { c.fillStyle = C.c1; c.fillRect(W * a[1], 0, W * (a[0] - a[1]) + 1, H); }
  });
  // 3
  add("Triple Stripes", "sunset", function (c, W, H, p, C) {
    var cols = [C.c1, C.c2, C.c3], i;
    for (i = 0; i < 3; i++) {
      var q = ph(p, i / 2, 0.4), a = eo(q[0]), b = ei(q[1]);
      if (a - b > 0.0005) { c.fillStyle = cols[i]; c.fillRect(W * b, i * H / 3, W * (a - b) + 1, H / 3 + 1); }
    }
  });
  // 4
  add("Diagonal Slash", "pink", function (c, W, H, p, C, u) {
    var t = two(p), s = H * 0.5; if (t[0] - t[1] <= 0.0005) return;
    var xl = -s + (W + 2 * s) * t[0], xt = -s + (W + 2 * s) * t[1];
    poly(c, [[xt + s, 0], [xl + s, 0], [xl, H], [xt, H]], C.c1);
    if (t[0] < 1) poly(c, [[xl + s - 14 * u, 0], [xl + s, 0], [xl, H], [xl - 14 * u, H]], C.c3);
  });
  // 5 / 6
  function blinds(vertical) {
    return function (c, W, H, p, C) {
      var n = 10, i, len = vertical ? W : H, cell = len / n;
      for (i = 0; i < n; i++) {
        var q = ph(p, i / (n - 1), 0.34), a = eo(q[0]), b = ei(q[1]);
        if (a - b <= 0.0005) continue;
        c.fillStyle = i % 2 ? C.c2 : C.c1;
        if (vertical) c.fillRect(i * cell + cell * b - 0.5, 0, cell * (a - b) + 1, H); else c.fillRect(0, i * cell + cell * b - 0.5, W, cell * (a - b) + 1);
      }
    };
  }
  add("Vertical Blinds", "ocean", blinds(true));
  add("Horizontal Blinds", "violet", blinds(false));
  // 7
  add("Circle Burst", "mint", function (c, W, H, p, C, u) {
    var R = Math.sqrt(W * W + H * H) / 2 + 6, t = two(p), cx = W / 2, cy = H / 2;
    if (t[1] > 0.0005) { if (t[1] < 0.999) { holeRect(c, W, H, cx, cy, R * t[1], C.c1); c.strokeStyle = C.c3; c.lineWidth = 8 * u; c.beginPath(); c.arc(cx, cy, R * t[1], 0, TWO_PI); c.stroke(); } return; }
    if (t[0] > 0.0005) { c.fillStyle = C.c1; c.beginPath(); c.arc(cx, cy, R * t[0], 0, TWO_PI); c.fill(); c.strokeStyle = C.c3; c.lineWidth = 8 * u; c.stroke(); }
  });
  // 8
  add("Corner Circle", "gold", function (c, W, H, p, C, u) {
    var R = Math.sqrt(W * W + H * H) + 8, t = two(p), cx = 0, cy = H;
    if (t[1] > 0.0005) { if (t[1] < 0.999) holeRect(c, W, H, cx, cy, R * t[1], C.c1); return; }
    if (t[0] > 0.0005) { c.fillStyle = C.c1; c.beginPath(); c.arc(cx, cy, R * t[0], 0, TWO_PI); c.fill(); c.strokeStyle = C.c2; c.lineWidth = 10 * u; c.stroke(); }
  });
  // 9
  add("Iris Close", "mono", function (c, W, H, p, C, u) {
    var R = Math.sqrt(W * W + H * H) / 2 + 6, h = eio(Math.abs(1 - 2 * p)); if (h > 0.996) return;
    holeRect(c, W, H, W / 2, H / 2, R * h, C.c2);
    c.strokeStyle = C.c1; c.lineWidth = 4 * u; c.beginPath(); c.arc(W / 2, H / 2, R * h, 0, TWO_PI); c.stroke();
  });
  // 10
  add("Squares Grid", "royal", function (c, W, H, p, C) {
    var cell = H / 9, cols = Math.ceil(W / cell), rows = 9, i, j;
    for (j = 0; j < rows; j++) for (i = 0; i < cols; i++) {
      var d = (i + j) / (cols + rows - 2), a = eo(c01((p - d * 0.18) / 0.32)), b = ei(c01((p - 0.5 - (1 - d) * 0.18) / 0.32)), s = (cell + 1.5) * (a - b);
      if (s < 0.4) continue;
      c.fillStyle = (i + j) % 2 ? C.c2 : C.c1; c.fillRect(i * cell + cell / 2 - s / 2, j * cell + cell / 2 - s / 2, s, s);
    }
  });
  // 11
  add("Triangles", "crimson", function (c, W, H, p, C) {
    var cell = H / 7, cols = Math.ceil(W / cell), rows = 7, i, j;
    for (j = 0; j < rows; j++) for (i = 0; i < cols; i++) {
      var d = (i + (rows - j)) / (cols + rows - 2), a = eo(c01((p - d * 0.18) / 0.32)), b = ei(c01((p - 0.5 - (1 - d) * 0.18) / 0.32)), s = 1.06 * (a - b);
      if (s < 0.01) continue;
      var x = i * cell, y = j * cell, w = cell, h = cell;
      var t1 = [[x, y], [x + w, y], [x, y + h]], t2 = [[x + w, y], [x + w, y + h], [x, y + h]];
      [t1, t2].forEach(function (t, k) {
        var mx = (t[0][0] + t[1][0] + t[2][0]) / 3, my = (t[0][1] + t[1][1] + t[2][1]) / 3;
        poly(c, t.map(function (q) { return [mx + (q[0] - mx) * s, my + (q[1] - my) * s]; }), k ? C.c2 : C.c1);
      });
    }
  });
  // 12
  add("Halftone Dots", "pink", function (c, W, H, p, C) {
    var gap = H / 12, cols = Math.ceil(W / gap) + 1, rows = 13, i, j;
    c.fillStyle = C.c1;
    for (j = 0; j < rows; j++) for (i = 0; i < cols; i++) {
      var d = (i / cols + j / rows) / 2, a = eo(c01((p - d * 0.2) / 0.3)), b = ei(c01((p - 0.5 - (1 - d) * 0.2) / 0.3)), r = gap * 0.76 * (a - b);
      if (r < 0.4) continue;
      c.beginPath(); c.arc(i * gap, j * gap, r, 0, TWO_PI); c.fill();
    }
  });
  // 13
  add("Zoom Flash", "mono", function (c, W, H, p, C, u) {
    var a = bump(p); if (a <= 0.003) return;
    var cx = W / 2, cy = H / 2, R = Math.sqrt(W * W + H * H) / 2, g = c.createRadialGradient(cx, cy, 0, cx, cy, R);
    g.addColorStop(0, rgba("#FFFFFF", a)); g.addColorStop(0.55, rgba("#FFFFFF", a)); g.addColorStop(1, rgba(C.c3 === "#9CA3AF" ? "#E5E7EB" : C.c3, a));
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    c.strokeStyle = rgba("#FFFFFF", a * 0.8); c.lineWidth = 3 * u;
    for (var i = 0; i < 40; i++) { var ang = hash(i) * TWO_PI, r0 = R * (0.15 + 0.5 * (1 - a) + hash(i + 9) * 0.2), r1 = r0 + R * 0.5 * a; c.beginPath(); c.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0); c.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1); c.stroke(); }
  });
  // 14
  add("Color Flash", "lime", function (c, W, H, p, C) {
    function bp(x, w) { return Math.max(0, 1 - Math.abs(p - x) / w); }
    var a = Math.max(c01(bp(0.5, 0.2) * 1.6), 0.6 * bp(0.3, 0.07), 0.6 * bp(0.7, 0.07));
    if (a <= 0.003) return;
    c.fillStyle = rgba(C.c1, a); c.fillRect(0, 0, W, H);
    c.fillStyle = rgba(C.c3, a * 0.35); c.fillRect(0, 0, W, H * 0.5);
  });
  // 15
  add("Light Leak", "sunset", function (c, W, H, p, C) {
    var a = bump(p); if (a <= 0.003) return;
    c.fillStyle = rgba("#FF7A2A", a * 0.92); c.fillRect(0, 0, W, H);
    c.save(); c.globalCompositeOperation = "lighter";
    var blobs = [[0.15, 0.2, "255,200,80", 0.55], [0.85, 0.7, "255,90,120", 0.5], [0.5, 0.5, "255,255,235", 0.7], [0.2, 0.9, "255,150,40", 0.5], [0.9, 0.1, "255,220,120", 0.5]], R = Math.sqrt(W * W + H * H);
    blobs.forEach(function (b, i) {
      var x = W * (b[0] + (p - 0.5) * (i % 2 ? -0.3 : 0.3)), y = H * b[1], g = c.createRadialGradient(x, y, 0, x, y, R * b[3] * (0.5 + a * 0.5));
      g.addColorStop(0, "rgba(" + b[2] + "," + (a * 0.95) + ")"); g.addColorStop(1, "rgba(" + b[2] + ",0)"); c.fillStyle = g; c.fillRect(0, 0, W, H);
    });
    c.restore();
  });
  // 16
  add("Glitch Bars", "ocean", function (c, W, H, p, C, u) {
    var inten = bump(p); if (inten <= 0.003) return;
    var fr = Math.floor(p * 40), n = 24, y = 0, cols = [C.c1, C.c2, "#FF2E63", "#00E5FF", "#FFFFFF"], i;
    var hs = [], tot = 0; for (i = 0; i < n; i++) { var h = 0.3 + hash2(i, fr, 1); hs.push(h); tot += h; }
    for (i = 0; i < n; i++) {
      var bh = hs[i] / tot * H;
      if (hash2(i, fr, 2) < inten) { var off = (hash2(i, fr, 3) - 0.5) * W * 0.35 * (1 - inten * 0.7); c.fillStyle = cols[Math.floor(hash2(i, fr, 4) * cols.length)]; c.fillRect(-W * 0.2 + off, y, W * 1.4, bh + 1); }
      y += bh;
    }
  });
  // 17
  add("TV Static", "mono", function (c, W, H, p, C, u) {
    var inten = bump(p); if (inten <= 0.003) return;
    var cell = Math.max(2, 14 * u), cols = Math.ceil(W / cell), rows = Math.ceil(H / cell), fr = Math.floor(p * 36), i, j;
    for (j = 0; j < rows; j++) for (i = 0; i < cols; i++) {
      if (hash2(i, j, fr) < inten) { var g = Math.floor(hash2(j, i, fr + 7) * 255); c.fillStyle = "rgb(" + g + "," + g + "," + g + ")"; c.fillRect(i * cell, j * cell, cell + 0.6, cell + 0.6); }
    }
  });
  // 18
  add("Film Burn", "sunset", function (c, W, H, p, C, u) {
    var a = bump(p); if (a <= 0.003) return;
    var g = c.createLinearGradient(0, H, 0, 0);
    g.addColorStop(0, rgba("#FF3D00", a)); g.addColorStop(0.45, rgba("#FF9E00", a)); g.addColorStop(0.8, rgba("#FFE29A", a)); g.addColorStop(1, rgba("#FFFFFF", a));
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    c.fillStyle = rgba("#7A1500", a * 0.2);
    for (var i = 0; i < 60; i++) { var x = hash(i + Math.floor(p * 18)) * W; c.fillRect(x, 0, (1 + hash(i + 5) * 5) * u, H); }
  });
  // 19
  add("Sunburst Wipe", "gold", function (c, W, H, p, C) {
    var R = Math.sqrt(W * W + H * H) / 2 + 6, t = two(p), cx = W / 2, cy = H / 2, n = 18, i;
    if (t[0] - t[1] <= 0.0005) return;
    c.save(); c.beginPath(); c.arc(cx, cy, R * t[0], 0, TWO_PI); if (t[1] > 0.0005) c.arc(cx, cy, R * t[1], 0, TWO_PI, true); c.clip("evenodd");
    c.translate(cx, cy); c.rotate(p * Math.PI);
    for (i = 0; i < n; i++) { c.fillStyle = i % 2 ? C.c2 : C.c1; c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, R + 4, (i / n) * TWO_PI - 0.001, ((i + 1) / n) * TWO_PI + 0.001); c.closePath(); c.fill(); }
    c.restore();
  });
  // 20
  add("Spin Square", "violet", function (c, W, H, p, C) {
    var t = two(p), k = t[0] * (1 - t[1]); if (k <= 0.002) return;
    var D = Math.sqrt(W * W + H * H) * 1.08, rot = p * Math.PI * 1.5;
    [[1, C.c1], [0.78, C.c2], [0.5, C.c3]].forEach(function (L, i) {
      var kk = i === 0 ? k : Math.max(0, k * 1.2 - 0.2) * (i === 1 ? 1 : 0.85), s = D * L[0] * kk;
      if (s < 1) return;
      c.save(); c.translate(W / 2, H / 2); c.rotate(rot * (i % 2 ? -1 : 1)); c.fillStyle = L[1]; c.fillRect(-s / 2, -s / 2, s, s); c.restore();
    });
  });
  // 21
  add("Shutter Close", "royal", function (c, W, H, p, C, u) {
    var t = two(p), top = -(H / 2) * (1 - t[0]) - (H / 2) * t[1], hh = H / 2 + 1;
    if (t[0] - t[1] <= 0.0005) return;
    c.fillStyle = C.c1; c.fillRect(0, top, W, hh); c.fillRect(0, H - top - hh, W, hh);
    c.fillStyle = C.c3; c.fillRect(0, top + hh - 6 * u, W, 6 * u); c.fillRect(0, H - top - hh, W, 6 * u);
  });
  // 22
  add("Liquid Blobs", "teal", function (c, W, H, p, C) {
    var cols = 4, rows = 3, Rm = Math.sqrt(W * W + H * H) * 0.2, i, j;
    for (j = 0; j < rows; j++) for (i = 0; i < cols; i++) {
      var q = ph(p, hash2(i, j, 3), 0.32), r = Rm * (eo(q[0]) - ei(q[1])); if (r < 0.5) continue;
      c.fillStyle = (i + j) % 2 ? C.c2 : C.c1; c.beginPath(); c.arc(W * (i + 0.5) / cols, H * (j + 0.5) / rows, r, 0, TWO_PI); c.fill();
    }
  });
  // 23
  add("Strip Slide", "coral", function (c, W, H, p, C) {
    var n = 6, i, w = W / n;
    for (i = 0; i < n; i++) {
      var q = ph(p, i / (n - 1), 0.38), a = eo(q[0]), b = ei(q[1]), dir = i % 2 ? -1 : 1, y = dir * H * (1 - a) - dir * H * b;
      if (a <= 0.0005 || b >= 0.9995) continue;
      c.fillStyle = i % 2 ? C.c2 : C.c1; c.fillRect(i * w - 0.5, y, w + 1, H);
    }
  });
  // 24
  add("Barn Doors", "mono", function (c, W, H, p, C, u) {
    var t = two(p); if (t[0] - t[1] <= 0.0005) return;
    var lx = -(W / 2) * (1 - t[0]) - (W / 2) * t[1], hw = W / 2 + 1;
    c.fillStyle = C.c2; c.fillRect(lx, 0, hw, H); c.fillRect(W - lx - hw, 0, hw, H);
    c.fillStyle = C.c1; c.fillRect(lx + hw - 8 * u, 0, 8 * u, H); c.fillRect(W - lx - hw, 0, 8 * u, H);
  });
  // 25
  add("Clock Wipe", "gold", function (c, W, H, p, C, u) {
    var t = two(p), a0 = -Math.PI / 2 + TWO_PI * t[1], a1 = -Math.PI / 2 + TWO_PI * t[0], R = Math.sqrt(W * W + H * H) / 2 + 8, cx = W / 2, cy = H / 2;
    if (t[0] - t[1] <= 0.0005) return;
    c.fillStyle = C.c1; c.beginPath(); c.moveTo(cx, cy); c.arc(cx, cy, R, a0, a1); c.closePath(); c.fill();
    if (t[0] < 0.999) { c.strokeStyle = C.c2; c.lineWidth = 6 * u; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(a1) * R, cy + Math.sin(a1) * R); c.stroke(); }
  });
  // 26
  add("Concentric Rings", "pink", function (c, W, H, p, C) {
    var n = 8, R = Math.sqrt(W * W + H * H) / 2 + 8, w = R / n, i, cx = W / 2, cy = H / 2;
    for (i = 0; i < n; i++) {
      var q = ph(p, i / (n - 1), 0.36), a = eo(q[0]), b = ei(q[1]);
      if (a - b < 0.002) continue;
      var ro = i * w + w * a + (a > 0.999 ? 0.8 : 0), ri = i * w + w * b;
      c.fillStyle = i % 2 ? C.c2 : C.c1; c.beginPath(); c.arc(cx, cy, ro, 0, TWO_PI); if (ri > 0.5) c.arc(cx, cy, ri, 0, TWO_PI, true); c.fill("evenodd");
    }
  });
  // 27
  add("Chevron Wipe", "ocean", function (c, W, H, p, C, u) {
    var t = two(p), k = H * 0.35; if (t[0] - t[1] <= 0.0005) return;
    var xl = -k + (W + 2 * k) * t[0], xt = -k + (W + 2 * k) * t[1];
    poly(c, [[xt, 0], [xl, 0], [xl + k, H / 2], [xl, H], [xt, H], [xt + k, H / 2]], C.c1);
    if (t[0] < 1) poly(c, [[xl - 18 * u, 0], [xl, 0], [xl + k, H / 2], [xl, H], [xl - 18 * u, H], [xl + k - 18 * u, H / 2]], C.c3);
  });
  // 28
  add("Diagonal Bands", "violet", function (c, W, H, p, C) {
    var n = 9, s = H * 0.6, bw = (W + s) / n, i;
    for (i = 0; i < n; i++) {
      var q = ph(p, i / (n - 1), 0.36), a = eo(q[0]), b = ei(q[1]), dir = i % 2 ? -1 : 1, dy = dir * H * (1 - a) - dir * H * b;
      if (a <= 0.0005 || b >= 0.9995) continue;
      var x = i * bw - s;
      poly(c, [[x + s, dy], [x + s + bw + 1, dy], [x + bw + 1, dy + H], [x, dy + H]], i % 2 ? C.c2 : C.c1);
    }
  });
  // 29
  add("Pixel Dissolve", "mint", function (c, W, H, p, C, u) {
    var cell = Math.max(3, 40 * u), cols = Math.ceil(W / cell), rows = Math.ceil(H / cell), i, j, pal = [C.c1, C.c2, C.c3];
    for (j = 0; j < rows; j++) for (i = 0; i < cols; i++) {
      var tin = 0.02 + hash2(i, j, 1) * 0.46, tout = 0.52 + hash2(i, j, 2) * 0.46;
      if (p >= tin && p < tout) { c.fillStyle = pal[Math.floor(hash2(i, j, 3) * 3)]; c.fillRect(i * cell, j * cell, cell + 0.6, cell + 0.6); }
    }
  });
  // 30
  add("Wave Wipe", "royal", function (c, W, H, p, C, u) {
    function wave(q, col, ph0) {
      var t = two(q); if (t[0] - t[1] <= 0.0005) return;
      var amp = H * 0.09, xl = -amp + (W + 2 * amp) * t[0], xt = -amp + (W + 2 * amp) * t[1], pts = [], pts2 = [], y;
      for (y = 0; y <= H + 6; y += 6) { var f = Math.sin(y / H * Math.PI * 4 + ph0 + p * 9); pts.push([xl + amp * f, y]); pts2.push([xt + amp * f, y]); }
      pts2.reverse(); poly(c, pts.concat(pts2), col);
    }
    wave(c01((p - 0.06) / 0.88), C.c2, 1.7); wave(p, C.c1, 0);
  });


  // 31 - Calm Documentary: Cinematic Shutter Wipe (crisp clean cut, zero dim box)
  add("Soft Black Dip", "crimson", function (c, W, H, p, C, u) {
    var t = two(p);
    var span = t[0] - t[1];
    if (span <= 0.001) return;
    var x0 = W * t[1], w = W * span + 2;
    var g = c.createLinearGradient(x0, 0, x0 + w, 0);
    g.addColorStop(0, "rgba(11,15,25,0.92)");
    g.addColorStop(0.5, "rgba(17,24,39,1)");
    g.addColorStop(1, "rgba(11,15,25,0.92)");
    c.fillStyle = g;
    c.fillRect(x0, 0, w, H);
    c.fillStyle = C.c1;
    c.fillRect(x0 + w - 7 * u, 0, 7 * u, H);
    c.fillStyle = "rgba(255,255,255,0.65)";
    c.fillRect(x0, 0, 3 * u, H);
  });
  // 32 - Calm Documentary: Soft White Flash
  add("Soft White Flash", "mono", function (c, W, H, p, C) {
    var a = Math.pow(Math.sin(c01(p) * Math.PI), 1.4);
    c.fillStyle = "rgba(255,255,255," + c01(a * 0.92) + ")";
    c.fillRect(0, 0, W, H);
  });
  // 33 - Calm Documentary: Warm Film Leak
  add("Warm Film Leak", "sunset", function (c, W, H, p, C) {
    var a = Math.sin(c01(p) * Math.PI);
    var g = c.createRadialGradient(W * (0.2 + 0.6 * p), H * 0.5, 0, W * 0.5, H * 0.5, Math.max(W, H) * 0.85);
    g.addColorStop(0, rgba("#FF9A3C", a * 0.92));
    g.addColorStop(0.55, rgba("#DE3831", a * 0.65));
    g.addColorStop(1, rgba("#0B0B10", a * 0.85));
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
  });
  // 34 - Calm Documentary: Smooth Clean Wipe
  add("Smooth Clean Wipe", "crimson", function (c, W, H, p, C, u) {
    var t = two(p);
    if (t[0] - t[1] <= 0.0005) return;
    c.fillStyle = rgba("#11131A", 0.95);
    c.fillRect(W * t[1], 0, W * (t[0] - t[1]) + 2, H);
    c.fillStyle = C.c1;
    c.fillRect(W * t[0] - 8 * u, 0, 8 * u, H);
  });

  var STYLES = S.map(function (s, i) { return { index: i + 1, id: "trans-" + (i + 1), name: s.name, pal: s.pal, draw: s.draw }; });

  var HIDDEN = [5,6,8,10,11,14,17,19,20,21,22,23,26,28,29];
  STYLES = STYLES.filter(function (s) { return HIDDEN.indexOf(s.index) < 0; });

  function render(canvas, style, p, colors) {
    var c = canvas.getContext("2d"), pal = PAL[style.pal] || PAL.gold, W = canvas.width, H = canvas.height;
    c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = "source-over"; c.shadowBlur = 0; c.clearRect(0, 0, W, H);
    var C = { c1: (colors && colors.c1) || pal.c1, c2: (colors && colors.c2) || pal.c2, c3: (colors && colors.c3) || pal.c3 };
    style.draw(c, W, H, c01(p), C, Math.min(W, H) / 1080 * (W >= H ? 1 : 1));
  }
  // preview: shot A -> shot B with the overlay on top
  function preview(ctx, W, H, style, p, colors, layer) {
    var a = p < 0.5;
    var g = ctx.createLinearGradient(0, 0, W, H);
    if (a) { g.addColorStop(0, "#1D4ED8"); g.addColorStop(1, "#0F172A"); } else { g.addColorStop(0, "#F97316"); g.addColorStop(1, "#7C2D12"); }
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "rgba(255,255,255,0.14)"; ctx.beginPath(); ctx.arc(W * (a ? 0.3 : 0.7), H * 0.45, H * 0.28, 0, TWO_PI); ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.85)"; ctx.font = "800 " + Math.round(H * 0.3) + "px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(a ? "A" : "B", W / 2, H * 0.52);
    render(layer, style, p, colors); ctx.drawImage(layer, 0, 0, W, H);
  }

  root.MLTransitions = {
    styles: STYLES, palettes: PAL, render: render, preview: preview,
    byId: function (id) { for (var i = 0; i < STYLES.length; i++) if (STYLES[i].id === id) return STYLES[i]; return null; }
  };
})(typeof window !== "undefined" ? window : this);
