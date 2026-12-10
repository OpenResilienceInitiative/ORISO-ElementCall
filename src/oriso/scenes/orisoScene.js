/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/*
 * <oriso-scene>: the backdrop behind a group call, drawn in the browser from
 * code. No images. Two places, each by day and by night:
 *
 *   wald    a clearing in sunlight   |  a campfire seen from above, forest, lake
 *   himmel  drifting clouds          |  stars and the Milky Way
 *
 * What keeps them cheap (measured without a GPU, behind four live video
 * tiles, where the browser composes the screen 30 times a second):
 *   1. PAINT ONCE, PIXEL-EXACT. The still parts are painted once per size at
 *      the device's pixel ratio, each layer at its own box size on whole
 *      pixels, so the compositor copies them instead of resampling them.
 *   2. ONE CLOCK. Whatever moves is moved by one clock, 15, 6 or 2 times a
 *      second (level 3, 2, 1), and the live canvas is drawn in the same tick.
 *   3. ONE OPAQUE PICTURE BELOW LEVEL 3. Big layers are painted into one
 *      still, repainted at most twice a second when they have moved by a
 *      whole pixel; only small things stay separate. A big transparent layer
 *      of its own is blended again on every video frame, moving or not, and
 *      one that is scaled, turned or moved by part of a pixel is resampled
 *      too (+12 to +58 points of CPU).
 *   4. NOTHING LINGERS. A finished intro that still held a filter kept an
 *      off-screen pass alive for the whole call (+37 points); it is removed.
 *
 * Inputs (attributes): scene (wald | himmel), tone (light | dark), people,
 * layout (kreis | hain | felder | kacheln | spotlight), device (desktop |
 * phone), intensity (a carrier's ceiling, 0-3), lod (auto | 0-3, forced: the
 * perf rig's `backdrop-still` and the comparison pages), overloaded (the call
 * reports CPU pressure). Plus the person's
 * prefers-reduced-motion, the tab's visibility and whether the browser draws
 * without a GPU. `reduced-motion` and `no-gpu` stand in for the last two in
 * demos and tests.
 *
 * Level of detail: 3 full, 2 sparing (fewer particles, 6 ticks a second),
 * 1 small things only (big layers and the live canvas folded into the still,
 * small ones move twice a second), 0 still (one picture; nothing runs). Auto
 * chooses from the inputs and steps down, never up again in that call, when
 * ticks overrun or long tasks pile up after the first 20 seconds. In the
 * circle and grove views on a desktop the free space is at the edges, so that
 * is where living things are placed.
 *
 * Dependency-free plain JS, loaded by `Atmosphere.tsx` with a dynamic import
 * where there is a DOM. `globalThis.__orisoScene` carries the current level,
 * the reasons and tick costs for the perf rig (issue #223).
 */

const TAU = Math.PI * 2;

function rng(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function radial(ctx, x, y, r, stops) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  for (const [o, c] of stops) g.addColorStop(o, c);
  return g;
}

function blob(ctx, x, y, r, stops) {
  ctx.fillStyle = radial(ctx, x, y, r, stops);
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

// Fire-like unevenness: three sines, out of tune with each other.
function flick(t, k) {
  return (
    0.5 +
    0.5 *
      (0.5 * Math.sin(t * 7.3 + k) +
        0.3 * Math.sin(t * 13.1 + k * 2.1) +
        0.2 * Math.sin(t * 3.7 + k * 4.3))
  );
}

// An elliptical glow, like a CSS radial-gradient: centre (cx, cy) and radii
// (rx, ry) as fractions of the box; one colour fading out at 70 % of the
// radius, or a list of stops.
function glow(ctx, w, h, cx, cy, rx, ry, colour) {
  ctx.save();
  ctx.translate(w * cx, h * cy);
  ctx.scale(w * rx, h * ry);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  const stops = Array.isArray(colour)
    ? colour
    : [
        [0, colour],
        [0.7, "rgba(0,0,0,0)"],
      ];
  for (const [at, c] of stops) g.addColorStop(at, c);
  ctx.fillStyle = g;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
}

function vgrad(ctx, w, h, stops) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  for (const [o, c] of stops) g.addColorStop(o, c);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

// Away from the middle: in the circle the people sit there.
function edgePoint(R, edges) {
  for (let i = 0; i < 12; i++) {
    const x = R(),
      y = R();
    if (!edges) return [x, y];
    const dx = (x - 0.5) / 0.36,
      dy = (y - 0.52) / 0.36;
    if (dx * dx + dy * dy > 1) return [x, y];
  }
  return [R() < 0.5 ? R() * 0.12 : 0.88 + R() * 0.12, R()];
}
// ---------------------------------------------------------------- places

const WALD_NIGHT = {
  paint(ctx, w, h, R) {
    const cx = w * 0.5,
      cy = h * 0.52,
      d = Math.hypot(w, h);
    ctx.fillStyle = radial(ctx, cx, cy, d * 0.62, [
      [0, "#3b2615"],
      [0.18, "#2a2216"],
      [0.42, "#141c14"],
      [1, "#070d09"],
    ]);
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) {
      const a = R() * TAU,
        r = Math.sqrt(R()) * d * 0.3;
      ctx.globalAlpha = 0.05 + R() * 0.12;
      ctx.fillStyle = R() < 0.5 ? "#6b5236" : "#3f4a38";
      ctx.fillRect(
        cx + Math.cos(a) * r * 1.25,
        cy + Math.sin(a) * r * 0.9,
        1 + R() * 2,
        1 + R() * 1.2,
      );
    }
    ctx.globalAlpha = 1;
    const ly = h * 0.58;
    ctx.save();
    ctx.translate(-w * 0.04, ly);
    ctx.scale(1, 1.55);
    blob(ctx, 0, 0, w * 0.27, [
      [0, "#1d3d4c"],
      [0.7, "#11293a"],
      [0.93, "#0d2030"],
      [1, "rgba(13,32,48,0)"],
    ]);
    ctx.restore();
    for (let i = 0; i < 14; i++) {
      ctx.globalAlpha = 0.05 + R() * 0.08;
      ctx.fillStyle = "#a9c4cf";
      ctx.beginPath();
      ctx.ellipse(
        w * 0.11 + R() * w * 0.04,
        ly - h * 0.18 + i * h * 0.026,
        w * (0.05 + R() * 0.08),
        1.2,
        0,
        0,
        TAU,
      );
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    const trees = [];
    for (let i = 0; i < 260; i++) {
      const a = R() * TAU,
        r = d * (0.36 + R() * 0.3);
      const x = cx + Math.cos(a) * r * 1.2,
        y = cy + Math.sin(a) * r * 0.85;
      if (x < w * 0.2 && Math.abs(y - ly) < h * 0.36) continue;
      trees.push([x, y, d * (0.025 + R() * 0.035)]);
    }
    trees.sort((p, q) => p[2] - q[2]);
    for (const [x, y, s] of trees) {
      for (let k = 0; k < 7; k++) {
        const a = R() * TAU,
          o = s * 0.55 * R();
        const shade = ["#0d1a12", "#11231a", "#163020", "#0a140e"][
          (R() * 4) | 0
        ];
        blob(
          ctx,
          x + Math.cos(a) * o,
          y + Math.sin(a) * o,
          s * (0.55 + R() * 0.45),
          [
            [0, shade],
            [0.82, shade],
            [1, "rgba(8,14,10,0)"],
          ],
        );
      }
      ctx.globalAlpha = 0.18;
      blob(ctx, x - s * 0.3, y - s * 0.3, s * 0.5, [
        [0, "#3d5a45"],
        [1, "rgba(61,90,69,0)"],
      ]);
      ctx.globalAlpha = 1;
    }
    ctx.globalCompositeOperation = "soft-light";
    ctx.fillStyle = radial(ctx, cx, cy, d * 0.45, [
      [0, "rgba(255,170,90,0.55)"],
      [1, "rgba(255,170,90,0)"],
    ]);
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = "source-over";
    const sr = d * 0.032;
    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * TAU + R() * 0.2;
      ctx.fillStyle = ["#4a4640", "#5a544b", "#3c3a36"][i % 3];
      ctx.beginPath();
      ctx.ellipse(
        cx + Math.cos(a) * sr,
        cy + Math.sin(a) * sr * 0.9,
        sr * 0.28,
        sr * 0.2,
        a,
        0,
        TAU,
      );
      ctx.fill();
    }
    blob(ctx, cx, cy, sr * 0.8, [
      [0, "#5a2a12"],
      [1, "#2a1a12"],
    ]);
  },
  layers: [
    // The glow of the fire, in a box round it: a small area may flicker.
    {
      css: "inset:auto;left:22%;top:8%;width:56%;height:88%;",
      paint: (ctx, w, h) =>
        glow(ctx, w, h, 0.5, 0.5, 0.5, 0.5, [
          [0, "rgba(255,170,80,.42)"],
          [0.4, "rgba(255,140,60,.12)"],
          [1, "rgba(255,140,60,0)"],
        ]),
      move: (t) => ({ o: 0.82 + 0.18 * flick(t, 1) }),
    },
    {
      css: "inset:auto;left:42%;top:40%;width:16%;height:24%;",
      paint: (ctx, w, h) =>
        glow(ctx, w, h, 0.5, 0.5, 0.5, 0.5, [
          [0, "rgba(255,226,168,.6)"],
          [0.45, "rgba(255,190,110,.18)"],
          [1, "rgba(255,190,110,0)"],
        ]),
      move: (t) => ({
        o: 0.75 + 0.25 * flick(t, 2),
        s: 1 + 0.04 * flick(t, 3),
      }),
    },
    {
      css: "inset:auto;left:0;top:35%;width:30%;height:45%;",
      paint(ctx, w, h) {
        const g = ctx.createLinearGradient(0, 0, w, 0);
        g.addColorStop(0.13, "rgba(169,196,207,0)");
        g.addColorStop(0.3, "rgba(169,196,207,.10)");
        g.addColorStop(0.5, "rgba(169,196,207,0)");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      },
      move: (t) => ({
        x: 2.5 * Math.sin((t / 18) * TAU),
        o: 0.8 + 0.2 * Math.sin((t / 13) * TAU),
      }),
    },
  ],
  live: {
    region: (w, h) => {
      const s = Math.min(w, h) * 0.42;
      return { x: w * 0.5 - s / 2, y: h * 0.52 - s / 2, w: s, h: s };
    },
    init(R, lod) {
      const p = [];
      for (let i = 0, n = lod >= 3 ? 70 : 28; i < n; i++)
        p.push(this.spawn(R, R() * 3));
      return { R, p };
    },
    spawn(R, age = 0) {
      return {
        a: R() * TAU,
        r: R() * 6,
        v: 6 + R() * 16,
        life: 1.5 + R() * 2.5,
        age,
        curl: (R() - 0.5) * 0.9,
        s: 0.6 + R() * 1.4,
      };
    },
    step(ctx, st, t, dt, w, h) {
      ctx.clearRect(0, 0, w, h);
      const cx = w / 2,
        cy = h / 2;
      ctx.globalCompositeOperation = "lighter";
      for (let i = 0; i < 6; i++) {
        const a = i * 1.05 + t * 0.7;
        const r =
          w *
          (0.03 +
            0.012 * Math.sin(t * 5.1 + i * 2.3) +
            0.008 * Math.sin(t * 8.7 + i));
        blob(
          ctx,
          cx + Math.cos(a) * w * 0.012,
          cy + Math.sin(a) * w * 0.01,
          r * 1.8,
          [
            [0, "rgba(255,214,140,0.55)"],
            [0.45, "rgba(255,140,50,0.28)"],
            [1, "rgba(200,60,20,0)"],
          ],
        );
      }
      for (const e of st.p) {
        e.age += dt;
        if (e.age > e.life) Object.assign(e, this.spawn(st.R));
        e.r += e.v * dt;
        e.a += e.curl * dt;
        const k = e.age / e.life;
        ctx.globalAlpha = (1 - k) * 0.9;
        ctx.fillStyle = k < 0.4 ? "#ffd9a0" : "#ff8a3c";
        ctx.beginPath();
        ctx.arc(
          cx + Math.cos(e.a) * e.r,
          cy + Math.sin(e.a) * e.r - e.age * 6,
          e.s * (1 - k * 0.5),
          0,
          TAU,
        );
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
    },
  },
};

const WALD_DAY = {
  // Morning in a clearing, seen from above: a warm, bright floor, the shade
  // of the trees round the edges, and sun coming through their leaves.
  paint(ctx, w, h, R) {
    const d = Math.hypot(w, h);
    ctx.fillStyle = radial(ctx, w * 0.5, h * 0.5, d * 0.6, [
      [0, "#faf5e9"],
      [0.45, "#f3ecdb"],
      [0.75, "#e5e3c9"],
      [1, "#c9d2ad"],
    ]);
    ctx.fillRect(0, 0, w, h);
    // the canopy's shade, thick at the edges and gone towards the middle
    for (let i = 0; i < 220; i++) {
      const a = R() * TAU,
        r = d * (0.42 + R() * 0.25);
      const x = w * 0.5 + Math.cos(a) * r * 1.1,
        y = h * 0.5 + Math.sin(a) * r * 0.75;
      blob(ctx, x, y, d * (0.04 + R() * 0.06), [
        [
          0,
          `rgba(${(88 + R() * 30) | 0},${(110 + R() * 20) | 0},${(70 + R() * 20) | 0},0.16)`,
        ],
        [1, "rgba(100,120,80,0)"],
      ]);
    }
    // fallen leaves and needles, sparse
    for (let i = 0; i < 260; i++) {
      const x = R() * w,
        y = R() * h;
      ctx.globalAlpha = 0.06 + R() * 0.08;
      ctx.fillStyle = ["#b49a6a", "#9aa275", "#c7b48a"][(R() * 3) | 0];
      ctx.beginPath();
      ctx.ellipse(x, y, 2 + R() * 4, 1 + R() * 1.5, R() * TAU, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  },
  layers: [
    {
      // leaf shadows at the edges, moving a little in the breeze
      paint(ctx, w, h, R) {
        const d = Math.hypot(w, h);
        for (let i = 0; i < 90; i++) {
          const [ex, ey] = edgePoint(R, true);
          ctx.save();
          ctx.translate(ex * w, ey * h);
          ctx.rotate(R() * TAU);
          ctx.scale(1, 0.4 + R() * 0.3);
          blob(ctx, 0, 0, d * (0.015 + R() * 0.03), [
            [0, "rgba(90,100,70,0.12)"],
            [1, "rgba(90,100,70,0)"],
          ]);
          ctx.restore();
        }
      },
      css: "inset:-4%;",
      move: (t) => ({
        x: Math.sin((t / 22) * TAU),
        y: 0.6 * Math.cos((t / 22) * TAU),
        r: 0.4 * Math.sin((t / 22) * TAU),
      }),
    },
    {
      // patches of sun between them
      paint(ctx, w, h, R) {
        const d = Math.hypot(w, h);
        for (let i = 0; i < 40; i++) {
          const [ex, ey] = edgePoint(R, true);
          blob(ctx, ex * w, ey * h, d * (0.012 + R() * 0.025), [
            [0, "rgba(255,247,210,0.6)"],
            [1, "rgba(255,247,210,0)"],
          ]);
        }
      },
      css: "inset:-4%;",
      move: (t) => ({
        x: -Math.sin((t / 14) * TAU),
        y: -0.6 * Math.cos((t / 14) * TAU),
        o: 0.75 + 0.25 * Math.sin((t / 10) * TAU),
      }),
    },
  ],
};

function paintSkyStars(ctx, w, h, R) {
  for (let i = 0; i < 260; i++) {
    const x = R() * w,
      y = R() * h * 0.92,
      m = R();
    const s = m < 0.93 ? 0.5 + R() * 0.7 : 1.2 + R() * 1.3;
    const c = ["#ffffff", "#ffe9d6", "#dfe6ff"][(R() * 3) | 0];
    if (s > 1.2) {
      ctx.globalAlpha = 0.35;
      blob(ctx, x, y, s * 4, [
        [0, c],
        [1, "rgba(255,255,255,0)"],
      ]);
    }
    ctx.globalAlpha = 0.55 + R() * 0.45;
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.arc(x, y, s, 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

const HIMMEL_NIGHT = {
  paint(ctx, w, h, R) {
    vgrad(ctx, w, h, [
      [0, "#05070f"],
      [0.55, "#0d1029"],
      [0.88, "#211736"],
      [1, "#2c1b33"],
    ]);
    const band = (u) => [w * (-0.1 + u * 1.2), h * (0.95 - u * 0.85)];
    ctx.globalCompositeOperation = "screen";
    for (let i = 0; i < 70; i++) {
      const [x, y] = band(R()),
        r = Math.min(w, h) * (0.08 + R() * 0.16);
      blob(ctx, x + (R() - 0.5) * r, y + (R() - 0.5) * r, r, [
        [
          0,
          `rgba(${(170 + R() * 40) | 0},${(160 + R() * 30) | 0},${(200 + R() * 40) | 0},0.07)`,
        ],
        [1, "rgba(150,140,200,0)"],
      ]);
    }
    for (let i = 0; i < 2600; i++) {
      const [x, y] = band(R()),
        off = (R() + R() + R() - 1.5) * Math.min(w, h) * 0.16;
      ctx.globalAlpha = 0.25 + R() * 0.5;
      ctx.fillStyle = "#d8d4f0";
      ctx.fillRect(x + off * 0.7, y + off, 0.7, 0.7);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "multiply";
    for (let i = 0; i < 16; i++) {
      const [x, y] = band(0.15 + R() * 0.7);
      blob(
        ctx,
        x + (R() - 0.5) * 60,
        y + (R() - 0.5) * 60,
        Math.min(w, h) * (0.03 + R() * 0.05),
        [
          [0, "rgba(40,30,60,0.5)"],
          [1, "rgba(255,255,255,0)"],
        ],
      );
    }
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "#04050a";
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = 0; x <= w; x += 6)
      ctx.lineTo(
        x,
        h * 0.93 -
          Math.sin((x / w) * 5.3) * h * 0.018 -
          Math.sin((x / w) * 13.1 + 1) * h * 0.008 -
          (R() < 0.08 ? R() * h * 0.02 : 0),
      );
    ctx.lineTo(w, h);
    ctx.fill();
  },
  layers: [
    { paint: paintSkyStars },
    // Twinkling: a handful of bright stars, each its own small element.
    ...Array.from({ length: 16 }, (_, k) => {
      const R = rng(500 + k);
      const s = 3 + R() * 3;
      return {
        css: `inset:auto;left:${(R() * 96).toFixed(1)}%;top:${(R() * 80).toFixed(1)}%;width:${s * 6}px;height:${s * 6}px;background:radial-gradient(circle,#fff 0,rgba(255,255,255,.9) ${100 / 6 / 2}%,rgba(220,225,255,.25) 30%,transparent 70%);`,
        move: ((per, ph) => (t) => ({
          o: 0.55 + 0.45 * Math.abs(Math.sin((t / per) * Math.PI + ph)),
        }))(5 + R() * 8, R() * 6),
      };
    }),
    // Sometimes something bigger: a slow, faint shooting star near the top
    // edge, once in two minutes.
    {
      css: "inset:auto;left:58%;top:9%;width:22%;height:2px;border-radius:2px;background:linear-gradient(90deg,transparent,rgba(255,255,255,.75));transform-origin:100% 50%;opacity:0;",
      event: {
        every: 127,
        at: 23,
        dur: 2.2,
        move: (p) => ({
          x: -45 * p,
          y: 20 * p,
          r: -24,
          sx: 0.2 + 0.8 * p,
          o: p < 0.3 ? p / 0.3 : 1 - (p - 0.3) / 0.7,
        }),
      },
      min: 2,
      edge: true,
    },
  ],
};

function paintClouds(ctx, w, h, R, alpha) {
  for (let c = 0; c < 7; c++) {
    const cx = R() * w * 1.2 - w * 0.1,
      cy = h * (0.08 + R() * 0.55),
      s = Math.min(w, h) * (0.06 + R() * 0.07);
    for (let k = 0; k < 14; k++)
      blob(
        ctx,
        cx + (R() - 0.5) * s * 4,
        cy + (R() - 0.5) * s * 0.9,
        s * (0.6 + R() * 0.9),
        [
          [0, `rgba(255,255,255,${alpha})`],
          [1, "rgba(255,255,255,0)"],
        ],
      );
  }
}

const HIMMEL_DAY = {
  paint(ctx, w, h, R) {
    vgrad(ctx, w, h, [
      [0, "#bcd7ec"],
      [0.55, "#dbe8f1"],
      [0.9, "#f4ebe1"],
      [1, "#f6e6d6"],
    ]);
    blob(ctx, w * 0.82, h * 0.12, Math.min(w, h) * 0.6, [
      [0, "rgba(255,246,222,0.85)"],
      [0.3, "rgba(255,240,210,0.35)"],
      [1, "rgba(255,240,210,0)"],
    ]);
  },
  layers: [
    {
      paint: (ctx, w, h, R) => paintClouds(ctx, w, h, R, 0.34),
      css: "inset:0 -12%;",
      move: (t) => ({ x: 5 * Math.sin((t / 280) * TAU) }),
    },
    {
      paint: (ctx, w, h, R) => paintClouds(ctx, w, h, R, 0.22),
      css: "inset:0 -12%;",
      move: (t) => ({ x: -5 * Math.sin((t / 190) * TAU + 1) }),
    },
    // Sometimes something bigger: two birds gliding across, high up.
    {
      css: "inset:auto;left:-6%;top:14%;width:44px;height:14px;background:radial-gradient(ellipse 50% 40% at 25% 60%,transparent 55%,rgba(70,80,95,.55) 60%,transparent 66%),radial-gradient(ellipse 50% 40% at 75% 60%,transparent 55%,rgba(70,80,95,.55) 60%,transparent 66%);opacity:0;",
      event: {
        every: 113,
        at: 31,
        dur: 12,
        move: (p) => ({
          x: 115 * p,
          y: -4 * p,
          o: Math.min(1, p * 8, (1 - p) * 8) * 0.8,
        }),
      },
      min: 2,
      edge: true,
    },
  ],
};

const PLACES = {
  wald: { day: WALD_DAY, night: WALD_NIGHT },
  himmel: { day: HIMMEL_DAY, night: HIMMEL_NIGHT },
};

const STYLE = `
:host{display:block;position:relative;overflow:hidden;contain:strict}
.root{position:absolute;inset:0}
.root>*{position:absolute;inset:0}
.root>canvas{width:100%;height:100%}
.root>canvas.live{inset:auto}
.intro{animation:settle 2.2s cubic-bezier(.2,0,0,1) backwards}
.fade{transition:opacity .9s ease;z-index:9}
@keyframes settle{from{opacity:0;transform:scale(1.035);filter:brightness(.6)}to{opacity:1;transform:none;filter:none}}
.root[data-phone] [data-edge]{display:none}
@media (prefers-reduced-motion:reduce){.root *,.root{animation:none!important;transition:none!important}}
`;

const REDUCED =
  typeof matchMedia === "function"
    ? matchMedia("(prefers-reduced-motion: reduce)")
    : null;

// Does this browser draw without a GPU (a software rasteriser such as
// SwiftShader or llvmpipe, or no WebGL at all)? Asked once per page.
let softwareGpu = null;
function drawsWithoutGpu() {
  if (softwareGpu !== null) return softwareGpu;
  try {
    const gl = document.createElement("canvas").getContext("webgl");
    const info = gl && gl.getExtension("WEBGL_debug_renderer_info");
    const name = info
      ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))
      : "";
    softwareGpu = !gl || /swiftshader|llvmpipe|softpipe|software/i.test(name);
    gl && gl.getExtension("WEBGL_lose_context")?.loseContext();
  } catch (e) {
    softwareGpu = false;
  }
  return softwareGpu;
}
const stats = (globalThis.__orisoScene = globalThis.__orisoScene || {});

/*
 * The rule, in one place (the comparison page shows it with sliders). Many
 * people already make the stage busy, so the backdrop does less; two may get
 * more. Views where tiles cover the backdrop, and phones, get the least.
 */
function chooseLevel(i) {
  const reasons = [];
  let l = 3;
  const cap = (v, why) => {
    if (v < l) ((l = v), reasons.push(why));
  };
  if (i.forced !== null)
    return { level: i.forced, reasons: ["fest eingestellt"] };
  if (i.people >= 5) cap(1, "5+ Personen");
  else if (i.people === 4) cap(2, "4 Personen");
  if (i.layout === "kacheln" || i.layout === "spotlight")
    cap(1, `Ansicht ${i.layout}`);
  else if (i.layout === "felder") cap(2, "Ansicht felder");
  if (i.device === "phone") cap(1, "Telefon");
  if (i.cores <= 2) cap(1, "2 Kerne");
  if (i.softwareGpu) cap(2, "ohne Grafikkarte");
  if (i.intensity < 3) cap(i.intensity, "Obergrenze Träger");
  if (i.stepCap < 3) cap(i.stepCap, "heruntergeschaltet");
  if (i.overloaded) cap(0, "CPU-Last");
  if (i.reduced) cap(0, "weniger Bewegung");
  return { level: l, reasons };
}

class OrisoScene extends HTMLElement {
  static get observedAttributes() {
    return [
      "scene",
      "tone",
      "people",
      "layout",
      "device",
      "intensity",
      "lod",
      "overloaded",
      "reduced-motion",
      "no-gpu",
    ];
  }

  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.shadowRoot.innerHTML = `<style>${STYLE}</style><div class="root intro"></div>`;
    this.root = this.shadowRoot.querySelector(".root");
    // A finished animation that still holds its end state keeps a filter
    // layer alive: behind live video that cost a third of a core for as
    // long as the call ran. So the intro holds nothing and is then removed.
    this.root.addEventListener("animationend", (e) => {
      if (e.target === this.root) this.root.classList.remove("intro");
    });
    this.stepCap = 3;
    this.longTasks = [];
    // Set once connectedCallback has built the scene. Until then attribute
    // changes are not acted on: the build reads them all anyway, and an
    // element upgraded with its attributes in place would otherwise build
    // once per attribute.
    this.ready = false;
  }

  // The size the scene is painted for.
  size() {
    const r = this.getBoundingClientRect();
    return {
      w: Math.max(1, Math.round(r.width)),
      h: Math.max(1, Math.round(r.height)),
      dpr: Math.min(2, devicePixelRatio || 1),
    };
  }

  connectedCallback() {
    if (typeof ResizeObserver === "function") {
      // A ResizeObserver reports once as soon as it observes, and again for
      // changes that leave the painted size as it is: no repaint for those.
      this.ro = new ResizeObserver(() => {
        const { w, h, dpr } = this.size();
        if (w === this.w && h === this.h && dpr === this.dpr) return;
        clearTimeout(this.resizeTimer);
        this.resizeTimer = setTimeout(() => this.build(), 150);
      });
      this.ro.observe(this);
    }
    this.onVis = () => this.applyLevel();
    document.addEventListener("visibilitychange", this.onVis);
    // Under reduced motion the intro never runs (CSS), so it never ends:
    // without this it would play the moment motion is allowed again.
    if (REDUCED && REDUCED.matches) this.root.classList.remove("intro");
    this.onMotion = () => {
      this.root.classList.remove("intro");
      this.applyLevel();
    };
    REDUCED && REDUCED.addEventListener("change", this.onMotion);
    try {
      // Joining a call blocks the page for a while whatever the backdrop
      // does; long tasks count only after that (20 s).
      this.graceUntil = performance.now() + 20000;
      this.po = new PerformanceObserver((list) => {
        const now = performance.now();
        if (now < this.graceUntil) return;
        for (const e of list.getEntries()) this.longTasks.push(now);
        this.longTasks = this.longTasks.filter((x) => now - x < 10000);
        // Long tasks piling up, whatever causes them: the backdrop gives way.
        if (this.longTasks.length >= 3 && this.lod > 1)
          this.stepDown("lange Aufgaben");
      });
      this.po.observe({ type: "longtask" });
    } catch (e) {}
    this.build();
    this.ready = true;
  }

  disconnectedCallback() {
    this.ready = false;
    this.ro && this.ro.disconnect();
    this.po && this.po.disconnect();
    document.removeEventListener("visibilitychange", this.onVis);
    REDUCED && REDUCED.removeEventListener("change", this.onMotion);
    clearTimeout(this.resizeTimer);
    this.stopClock();
  }

  attributeChangedCallback(name, prev, next) {
    if (!this.ready || prev === next) return;
    if (name === "scene" || name === "tone") this.morph();
    else if (name === "layout" || name === "device") this.build();
    else this.applyLevel();
  }

  get night() {
    return this.getAttribute("tone") === "dark";
  }

  get place() {
    return PLACES[this.getAttribute("scene")] || PLACES.wald;
  }

  get look() {
    return this.night ? this.place.night : this.place.day;
  }

  get edges() {
    const layout = this.getAttribute("layout");
    return (
      this.getAttribute("device") !== "phone" &&
      (layout === "kreis" || layout === "hain")
    );
  }

  inputs() {
    // 0-3, or null for anything else (absent, "auto", not a number).
    const level = (name) => {
      const v = this.getAttribute(name);
      const n = v === null || v === "" ? NaN : Number(v);
      return Number.isFinite(n)
        ? Math.max(0, Math.min(3, Math.round(n)))
        : null;
    };
    const forced = level("lod");
    const int = level("intensity");
    return {
      forced,
      people: Number(this.getAttribute("people") || 0),
      layout: this.getAttribute("layout") || "kreis",
      device: this.getAttribute("device") || "desktop",
      intensity: int === null ? 3 : int,
      cores: navigator.hardwareConcurrency || 8,
      softwareGpu: drawsWithoutGpu() || this.hasAttribute("no-gpu"),
      stepCap: this.stepCap,
      overloaded: this.hasAttribute("overloaded"),
      // The attribute lets a demo page show what the media query does.
      reduced:
        !!(REDUCED && REDUCED.matches) || this.hasAttribute("reduced-motion"),
    };
  }

  stepDown(why) {
    if (this.lod <= 0) return;
    this.stepCap = this.lod - 1;
    stats.stepDowns = (stats.stepDowns || []).concat(
      `${this.lod}->${this.stepCap}: ${why}`,
    );
    this.applyLevel();
  }

  // Paint the still parts once for this size.
  build() {
    // A resize that lands just before the stage goes away must not start a
    // clock on a detached element.
    if (!this.isConnected) return;
    const t0 = performance.now();
    const { w, h, dpr } = this.size();
    stats.builds = (stats.builds || 0) + 1;
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.stopClock();
    const look = this.look;
    const keep = this.root.querySelector(".fade");
    this.flatEl = null;
    this.liveDrawn = false;
    this.root.replaceChildren(...(keep ? [keep] : []));
    const canvas = (cw, ch, scale) => {
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(cw * scale));
      c.height = Math.max(1, Math.round(ch * scale));
      const ctx = c.getContext("2d");
      ctx?.setTransform(scale, 0, 0, scale, 0, 0);
      return [c, ctx];
    };
    const [base, bctx] = canvas(w, h, dpr);
    this.layerEls = [];
    this.liveEl = null;
    if (!bctx) {
      // No 2D canvas here (a test DOM): the level is still decided.
      this.applyLevel();
      return;
    }
    look.paint(bctx, w, h, rng(7));
    this.root.prepend(base);
    this.layerEls = [];
    (look.layers || []).forEach((L, i) => {
      // A layer that never moves is part of the base: as a layer of its
      // own it would be blended over it again on every video frame.
      if (L.paint && !L.move && !L.event && !L.css) {
        bctx.save();
        L.paint(bctx, w, h, rng(11 + i));
        bctx.restore();
        return;
      }
      // Every layer is a box (its css may let it bleed past the edges).
      const el = document.createElement("div");
      el.style.cssText += L.css || "";
      el.dataset.min = L.min ?? 1;
      el._move = L.move || null;
      el._event = L.event || null;
      if (el._move || el._event) el.style.willChange = "transform, opacity";
      if (L.edge) el.dataset.edge = "";
      this.root.append(el);
      // The box on whole pixels too: a bleed of 6 % puts its corner at
      // a fraction of a pixel, and that alone is resampled every frame.
      const bx = el.offsetLeft,
        by = el.offsetTop,
        bw = el.offsetWidth,
        bh = el.offsetHeight;
      el.style.inset = "auto";
      el.style.left = `${bx}px`;
      el.style.top = `${by}px`;
      el.style.width = `${bw}px`;
      el.style.height = `${bh}px`;
      el._box = { x: bx, y: by, w: bw, h: bh }; // hidden boxes measure 0
      // A big layer must stay pixel-exact on screen: without a GPU the
      // browser resamples anything scaled, turned or moved by part of a
      // pixel on every video frame, still or not.
      el._big = bw * bh > 0.1 * w * h;
      if (L.paint) {
        // Painted at its box's own size, so it is shown 1:1.
        const [c, ctx] = canvas(bw, bh, L.scale ?? dpr);
        L.paint(ctx, bw, bh, rng(11 + i));
        c.style.cssText = `position:absolute;left:0;top:0;width:${bw}px;height:${bh}px`;
        el.append(c);
      }
      this.layerEls.push(el);
    });
    if (this.getAttribute("device") === "phone") this.root.dataset.phone = "";
    else delete this.root.dataset.phone;
    if (look.live) {
      const rect = look.live.region(w, h);
      const c = document.createElement("canvas");
      c.className = "live";
      c.style.cssText = `left:${rect.x}px;top:${rect.y}px;width:${rect.w}px;height:${rect.h}px`;
      this.root.append(c);
      this.liveEl = c;
      this.liveRect = rect;
    } else this.liveEl = null;
    stats.scene = `${this.getAttribute("scene")}/${this.night ? "night" : "day"}`;
    stats.paintMs = Math.round(performance.now() - t0);
    this.applyLevel();
  }

  // Switching scene or time of day: the new one is painted underneath, the
  // old one fades away over it.
  morph() {
    const old = this.flatEl || this.root.querySelector("canvas");
    if (old) {
      const snap = document.createElement("canvas");
      snap.width = old.width;
      snap.height = old.height;
      snap.getContext("2d").drawImage(old, 0, 0);
      snap.className = "fade";
      this.root.append(snap);
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          snap.style.opacity = "0";
          setTimeout(() => snap.remove(), 1000);
        }),
      );
    }
    this.build();
  }

  applyLevel() {
    const { level, reasons } = chooseLevel(this.inputs());
    this.lod = level;
    stats.lod = level;
    stats.reasons = reasons;
    this.root.dataset.lod = String(level);
    if (document.hidden) this.root.dataset.hidden = "";
    else delete this.root.dataset.hidden;
    this.unflatten();
    for (const el of this.layerEls || [])
      el.style.display =
        level === 0 || level >= Number(el.dataset.min) ? "" : "none";
    if (level >= 1 && !document.hidden) this.startClock(level);
    else this.stopClock();
    if (level <= 2) this.flatten(level);
    this.dispatchEvent(
      new CustomEvent("lodchange", { detail: { level, reasons } }),
    );
  }

  /*
   * Below level 3 the scene is one opaque picture: the base with the big
   * layers painted into it in their current pose. As layers of their own,
   * with transparency over the base, they would be blended again on every
   * video frame, moving or not (+8 to +17 points without a GPU). At level 2
   * the clock repaints the picture, at most twice a second, when a big
   * layer has moved by a whole pixel or changed its light; small things and the live canvas stay separate. At level 1
   * the live canvas's last frame goes into the picture too and only small
   * things move; at level 0 everything is in it.
   */
  flatten(level) {
    if (this.flatEl) return;
    const base = this.root.querySelector(":scope>canvas:not(.fade):not(.live)");
    if (!base) return;
    const f = document.createElement("canvas");
    f.width = base.width;
    f.height = base.height;
    const hidden = [base],
      baked = [];
    for (const el of this.layerEls) {
      if (el.style.display === "none") continue;
      if (el._event) {
        // A rare moment is not part of the still.
        if (level === 0) hidden.push(el);
        continue;
      }
      const c = el.firstElementChild;
      if (!(c instanceof HTMLCanvasElement)) continue; // small CSS glows stay as they are
      if (level >= 1 && !el._big) continue;
      baked.push(el);
      hidden.push(el);
      el._baked = true;
    }
    let frame = null;
    if (this.liveEl && level <= 1) {
      frame = this.liveEl;
      if (!this.liveDrawn) {
        // Still from the start: let the fire, the fireflies or the seeds
        // run for two seconds off screen, once, so the still has them.
        const live = this.look.live,
          r = this.liveRect;
        frame = document.createElement("canvas");
        frame.width = Math.max(1, Math.round(r.w * this.dpr));
        frame.height = Math.max(1, Math.round(r.h * this.dpr));
        const lc = frame.getContext("2d");
        lc.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        const st = live.init.call(live, rng(3), 2, this.edges);
        for (let k = 1; k <= 20; k++)
          live.step.call(live, lc, st, k / 10, 0.1, r.w, r.h);
      }
      hidden.push(this.liveEl);
    }
    f.className = "flat";
    f.style.cssText = "width:100%;height:100%";
    base.after(f);
    for (const el of hidden)
      ((el._display = el.style.display), (el.style.display = "none"));
    this.flatEl = f;
    this.flatHidden = hidden;
    this.flat = {
      ctx: f.getContext("2d", { alpha: false }),
      base,
      baked,
      frame,
      key: null,
    };
    this.paintFlat((performance.now() - (this.t0 ?? performance.now())) / 1000);
  }

  // Each big layer's pose at time t, on whole device pixels and in steps of
  // 1/64 of light; the picture is repainted only when one of them changes.
  paintFlat(t) {
    const F = this.flat,
      dpr = this.dpr;
    const poses = F.baked.map((el) => {
      const m = el._move ? el._move(t) : {};
      return {
        el,
        x: Math.round(((m.x || 0) * this.w * dpr) / 100) / dpr,
        y: Math.round(((m.y || 0) * this.h * dpr) / 100) / dpr,
        o: m.o === undefined ? 1 : Math.round(m.o * 64) / 64,
        r: el._big ? 0 : m.r || 0,
        s: el._big ? 1 : m.s || 1,
        sx: el._big ? 1 : m.sx || 1,
      };
    });
    const key = poses
      .map((p) => `${p.x},${p.y},${p.o},${p.r},${p.s},${p.sx}`)
      .join(";");
    if (key === F.key) return false;
    F.key = key;
    const t0 = performance.now();
    const ctx = F.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.drawImage(F.base, 0, 0, this.w, this.h);
    for (const p of poses) {
      const el = p.el,
        { x: bx, y: by, w: bw, h: bh } = el._box;
      ctx.save();
      ctx.globalAlpha = p.o;
      ctx.translate(bx + p.x + bw / 2, by + p.y + bh / 2);
      ctx.rotate((p.r * Math.PI) / 180);
      ctx.scale(p.s * p.sx, p.s);
      ctx.drawImage(el.firstElementChild, -bw / 2, -bh / 2, bw, bh);
      ctx.restore();
    }
    if (F.frame) {
      const r = this.liveRect;
      ctx.drawImage(F.frame, r.x, r.y, r.w, r.h);
    }
    const ms = performance.now() - t0;
    stats.flatPaints = (stats.flatPaints || 0) + 1;
    stats.flatMs =
      Math.round(
        (stats.flatMs === undefined ? ms : stats.flatMs * 0.9 + ms * 0.1) * 100,
      ) / 100;
    return true;
  }

  unflatten() {
    if (!this.flatEl) return;
    for (const el of this.flatHidden)
      ((el.style.display = el._display || ""), (el._baked = false));
    this.flatEl.remove();
    this.flatEl = null;
    this.flat = null;
  }

  /*
   * One clock for the whole scene: each tick moves every layer that is not
   * folded into the still and draws the live canvas, in the same frame.
   * Level 3 ticks 15 times a second, 2 six times, 1 twice; 0 not at all.
   */
  startClock(l) {
    if (this.clockLevel === l && this.running) return;
    this.stopClock();
    const look = this.look,
      live = look.live,
      rect = this.liveRect;
    const rate = [0, 2, 6, 15][l];
    const budget = l >= 3 ? 6 : 4; // ms of script per tick before stepping down
    let ctx = null,
      st = null;
    if (live && l >= 2) {
      // One canvas pixel per device pixel (sparing: per CSS pixel), so
      // the compositor copies it instead of resampling it every frame.
      const scale = l >= 3 ? this.dpr : Math.min(1, this.dpr);
      const c = this.liveEl;
      c.width = Math.max(1, Math.round(rect.w * scale));
      c.height = Math.max(1, Math.round(rect.h * scale));
      ctx = c.getContext("2d");
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      st = live.init.call(live, rng(3), l, this.edges);
    }
    this.running = true;
    this.clockLevel = l;
    this.t0 = this.t0 ?? performance.now();
    let last = performance.now(),
      avg = 0,
      n = 0;
    const w = this.w,
      h = this.h,
      dpr = this.dpr;
    const tick = () => {
      if (!this.running) return;
      const now = performance.now();
      const dt = Math.min(0.5, (now - last) / 1000);
      last = now;
      const t = (now - this.t0) / 1000;
      for (const el of this.layerEls) {
        if (el._baked) continue;
        let m = null;
        if (el._move) m = el._move(t);
        else if (el._event && l >= 2) {
          const ev = el._event;
          const p = (((t - ev.at) % ev.every) + ev.every) % ev.every;
          m = p < ev.dur ? ev.move(p / ev.dur) : { o: 0 };
        }
        if (!m) continue;
        // Whole device pixels; a big layer turns or scales only at level 3.
        const px = (v) => Math.round(v * dpr) / dpr;
        const shape =
          el._big && l < 3
            ? ""
            : ` rotate(${m.r || 0}deg) scale(${(m.s || 1) * (m.sx || 1)},${m.s || 1})`;
        el.style.transform = `translate(${px(((m.x || 0) * w) / 100)}px,${px(((m.y || 0) * h) / 100)}px)${shape}`;
        if (m.o !== undefined) el.style.opacity = m.o.toFixed(3);
      }
      // Big layers drift slowly: the still is repainted twice a second at
      // most (behind video: +5 instead of +7 points, page half as busy).
      if (this.flat && l >= 1 && now - (this.flatAt || 0) >= 480) {
        if (this.paintFlat(t)) this.flatAt = now;
      }
      if (ctx)
        (live.step.call(live, ctx, st, t, dt, rect.w, rect.h),
          (this.liveDrawn = true));
      const cost = performance.now() - now;
      avg = n++ ? avg * 0.9 + cost * 0.1 : cost;
      stats.tickMs = Math.round(avg * 100) / 100;
      stats.ticks = (stats.ticks || 0) + 1;
      stats.rate = rate;
      // Over budget for a while: give way, keep the last frame.
      if (n > 20 && avg > budget)
        return this.stepDown(`Takt ${avg.toFixed(1)} ms`);
      this.timer = setTimeout(
        () => {
          this.raf = requestAnimationFrame(tick);
        },
        Math.max(0, 1000 / rate - 8),
      );
    };
    this.raf = requestAnimationFrame(tick);
  }

  stopClock() {
    this.running = false;
    this.clockLevel = -1;
    clearTimeout(this.timer);
    cancelAnimationFrame(this.raf);
  }
}

if (!customElements.get("oriso-scene"))
  customElements.define("oriso-scene", OrisoScene);
