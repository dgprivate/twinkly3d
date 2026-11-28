// Twinkly 3D render engine.
//
// One engine for everything: the editor preview, the live stream to the tree
// and the movie uploaded to it are all rendered here, so what you see in the
// card is what the tree plays.  No DOM, no dependencies -- node can run it.
//
// Coordinates come from the device's own 3D mapping (led/layout/full):
// y is height 0..1 (measured: the cone narrows from r~0.77 low to ~0.45 high),
// x and z are horizontal -1..1.  prepareLayout() centres x/z on the centroid.

export const VERSION = "1.0.0";

// ------------------------------------------------------------------ helpers
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const frac = (v) => v - Math.floor(v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);

const colorCache = new Map();
export function parseColor(hex) {
  let c = colorCache.get(hex);
  if (c) return c;
  const s = String(hex || "#000000").replace("#", "");
  const full = s.length === 3 ? s.split("").map((ch) => ch + ch).join("") : s.padEnd(6, "0");
  c = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255).map((v) => (Number.isFinite(v) ? v : 0));
  colorCache.set(hex, c);
  return c;
}
export function toHex([r, g, b]) {
  return "#" + [r, g, b].map((v) => Math.round(clamp01(v) * 255).toString(16).padStart(2, "0")).join("");
}

// Deterministic hash -> [0,1).  Preview and upload must agree bit for bit.
export function hash(a, b = 0) {
  let h = (Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul((b | 0) + 0x9e3779b9, 0x165667b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function valueNoise2(x, y, seed) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = smooth(x - xi), yf = smooth(y - yi);
  const h = (i, j) => hash(i * 7919 + seed, j * 104729 + seed);
  return lerp(lerp(h(xi, yi), h(xi + 1, yi), xf), lerp(h(xi, yi + 1), h(xi + 1, yi + 1), xf), yf);
}

function hsv(h, s, v) {
  h = frac(h) * 6;
  const i = Math.floor(h), f = h - i;
  const p = v * (1 - s), q = v * (1 - s * f), t = v * (1 - s * (1 - f));
  return [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6];
}

// Sample a palette.  cyclic: the last colour blends back into the first, so a
// scrolling gradient has no seam.  hard: nearest colour, no blending.
function palette(colors, v, cyclic = true, hard = false) {
  const cs = colors && colors.length ? colors : ["#ffffff"];
  const n = cs.length;
  if (n === 1) return parseColor(cs[0]);
  if (cyclic) {
    const p = frac(v) * n;
    const i = Math.floor(p) % n;
    if (hard) return parseColor(cs[i]);
    const a = parseColor(cs[i]), b = parseColor(cs[(i + 1) % n]), t = p - Math.floor(p);
    return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  }
  const p = clamp01(v) * (n - 1);
  const i = Math.min(n - 2, Math.floor(p));
  if (hard) return parseColor(cs[Math.round(p)]);
  const a = parseColor(cs[i]), b = parseColor(cs[i + 1]), t = p - i;
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

// ------------------------------------------------------------------- layout
export function prepareLayout(layout) {
  const n = layout.length;
  let cx = 0, cz = 0;
  for (const p of layout) { cx += p[0]; cz += p[2]; }
  cx /= n || 1; cz /= n || 1;
  let rmax = 1e-6;
  for (const p of layout) rmax = Math.max(rmax, Math.hypot(p[0] - cx, p[2] - cz));
  const L = {
    n,
    x: new Float32Array(n), h: new Float32Array(n), z: new Float32Array(n),
    r: new Float32Array(n), a: new Float32Array(n), s: new Float32Array(n),
  };
  for (let i = 0; i < n; i++) {
    const x = (layout[i][0] - cx) / rmax, z = (layout[i][2] - cz) / rmax;
    L.x[i] = x; L.z[i] = z; L.h[i] = clamp01(layout[i][1]);
    L.r[i] = Math.min(1, Math.hypot(x, z));
    L.a[i] = frac(Math.atan2(z, x) / (2 * Math.PI));
    L.s[i] = n > 1 ? i / (n - 1) : 0;
  }
  return L;
}

function axisValue(L, i, axis) {
  switch (axis) {
    case "x": return (L.x[i] + 1) / 2;
    case "z": return (L.z[i] + 1) / 2;
    case "r": return L.r[i];
    case "a": return L.a[i];
    case "s": return L.s[i];
    default: return L.h[i];
  }
}

// ----------------------------------------------------------------- schema
// Each layer type: label, params (drive the editor form), and render().
// render(L, p, t, out, alpha, ctx) writes rgb into out[i*3..] and alpha[i].
// ctx.D is the scene length; ctx.seamless makes speeds loop cleanly.
const AXES = [["h", "višina"], ["a", "okoli (kot)"], ["r", "od sredine navzven"], ["x", "levo-desno"], ["z", "spredaj-zadaj"], ["s", "po žici"]];
const COMMON = [
  { k: "opacity", t: "num", label: "Prosojnost", min: 0, max: 1, step: 0.05, d: 1 },
  { k: "blend", t: "select", label: "Mešanje", options: [["normal", "prekrij"], ["add", "seštej"], ["multiply", "pomnoži"]], d: "normal" },
  { k: "hmin", t: "num", label: "Od višine", min: 0, max: 1, step: 0.01, d: 0 },
  { k: "hmax", t: "num", label: "Do višine", min: 0, max: 1, step: 0.01, d: 1 },
];

// Round a speed so that it completes a whole number of cycles in D seconds:
// the movie then loops on the device without a visible jump.
function loopSpeed(speed, ctx) {
  if (!ctx.seamless || !speed || !ctx.D) return speed;
  const k = Math.round(speed * ctx.D);
  return (k === 0 ? Math.sign(speed) : k) / ctx.D;
}

export const TYPES = {
  solid: {
    label: "Enobarvno", icon: "⬤",
    params: [{ k: "color", t: "color", label: "Barva", d: "#ff2000" }],
    render(L, p, t, out, al) {
      const c = parseColor(p.color);
      for (let i = 0; i < L.n; i++) { out[i * 3] = c[0]; out[i * 3 + 1] = c[1]; out[i * 3 + 2] = c[2]; al[i] = 1; }
    },
  },
  gradient: {
    label: "Prehod barv", icon: "▤",
    params: [
      { k: "colors", t: "colors", label: "Barve", d: ["#ff0000", "#ffaa00", "#0044ff"] },
      { k: "axis", t: "select", label: "Smer", options: AXES, d: "h" },
      { k: "repeat", t: "num", label: "Ponovitve", min: 0.25, max: 8, step: 0.25, d: 1 },
      { k: "speed", t: "num", label: "Hitrost (krogov/s)", min: -2, max: 2, step: 0.05, d: 0.2 },
      { k: "hard", t: "bool", label: "Ostri robovi", d: false },
    ],
    render(L, p, t, out, al, ctx) {
      const sp = loopSpeed(p.speed, ctx);
      for (let i = 0; i < L.n; i++) {
        const c = palette(p.colors, axisValue(L, i, p.axis) * p.repeat - t * sp, true, p.hard);
        out[i * 3] = c[0]; out[i * 3 + 1] = c[1]; out[i * 3 + 2] = c[2]; al[i] = 1;
      }
    },
  },
  rainbow: {
    label: "Mavrica", icon: "🌈",
    params: [
      { k: "axis", t: "select", label: "Smer", options: AXES, d: "a" },
      { k: "repeat", t: "num", label: "Ponovitve", min: 0.25, max: 6, step: 0.25, d: 1 },
      { k: "speed", t: "num", label: "Hitrost (krogov/s)", min: -2, max: 2, step: 0.05, d: 0.25 },
      { k: "saturation", t: "num", label: "Nasičenost", min: 0, max: 1, step: 0.05, d: 1 },
    ],
    render(L, p, t, out, al, ctx) {
      const sp = loopSpeed(p.speed, ctx);
      for (let i = 0; i < L.n; i++) {
        const c = hsv(axisValue(L, i, p.axis) * p.repeat - t * sp, p.saturation, 1);
        out[i * 3] = c[0]; out[i * 3 + 1] = c[1]; out[i * 3 + 2] = c[2]; al[i] = 1;
      }
    },
  },
  spiral: {
    label: "Spirala", icon: "🌀",
    params: [
      { k: "colors", t: "colors", label: "Barve", d: ["#ff0000", "#00c040"] },
      { k: "bands", t: "int", label: "Število pasov", min: 1, max: 8, d: 2 },
      { k: "turns", t: "num", label: "Zavoji od tal do vrha", min: -4, max: 4, step: 0.25, d: 1.5 },
      { k: "speed", t: "num", label: "Vrtenje (obratov/s)", min: -2, max: 2, step: 0.05, d: 0.25 },
      { k: "hard", t: "bool", label: "Ostri robovi", d: true },
    ],
    render(L, p, t, out, al, ctx) {
      const sp = loopSpeed(p.speed, ctx);
      for (let i = 0; i < L.n; i++) {
        const v = (L.a[i] + L.h[i] * p.turns - t * sp) * p.bands;
        const c = palette(p.colors, v, true, p.hard);
        out[i * 3] = c[0]; out[i * 3 + 1] = c[1]; out[i * 3 + 2] = c[2]; al[i] = 1;
      }
    },
  },
  plane: {
    label: "Ravnina skozi smreko", icon: "▬",
    params: [
      { k: "color", t: "color", label: "Barva", d: "#ffffff" },
      { k: "elevation", t: "num", label: "Naklon (°): 90 = vodoravna", min: -90, max: 90, step: 5, d: 90 },
      { k: "azimuth", t: "num", label: "Smer (°)", min: 0, max: 360, step: 5, d: 0 },
      { k: "width", t: "num", label: "Debelina", min: 0.02, max: 0.6, step: 0.01, d: 0.12 },
      { k: "speed", t: "num", label: "Hitrost (prehodov/s)", min: -2, max: 2, step: 0.05, d: 0.5 },
      { k: "bounce", t: "bool", label: "Gor in dol", d: true },
    ],
    render(L, p, t, out, al, ctx) {
      const el = (p.elevation * Math.PI) / 180, az = (p.azimuth * Math.PI) / 180;
      const nx = Math.cos(el) * Math.cos(az), ny = Math.sin(el), nz = Math.cos(el) * Math.sin(az);
      const d = new Float32Array(L.n);
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < L.n; i++) {
        d[i] = L.x[i] * nx + (L.h[i] * 2 - 1) * ny + L.z[i] * nz;
        if (d[i] < lo) lo = d[i];
        if (d[i] > hi) hi = d[i];
      }
      const sp = loopSpeed(p.speed, ctx);
      const ph = frac(t * sp);
      const pos = p.bounce ? 1 - Math.abs(1 - 2 * ph) : ph;
      const span = hi - lo || 1;
      const front = lo - p.width * span + pos * (1 + 2 * p.width) * span;
      const c = parseColor(p.color);
      for (let i = 0; i < L.n; i++) {
        const a = clamp01(1 - Math.abs(d[i] - front) / (p.width * span));
        out[i * 3] = c[0]; out[i * 3 + 1] = c[1]; out[i * 3 + 2] = c[2]; al[i] = smooth(a);
      }
    },
  },
  pulse: {
    label: "Valovi iz točke", icon: "◎",
    params: [
      { k: "color", t: "color", label: "Barva", d: "#00aaff" },
      { k: "cx", t: "num", label: "Točka levo-desno", min: -1, max: 1, step: 0.05, d: 0 },
      { k: "ch", t: "num", label: "Točka višina", min: 0, max: 1, step: 0.05, d: 0.5 },
      { k: "cz", t: "num", label: "Točka spredaj-zadaj", min: -1, max: 1, step: 0.05, d: 0 },
      { k: "rings", t: "int", label: "Število valov", min: 1, max: 6, d: 2 },
      { k: "width", t: "num", label: "Debelina", min: 0.03, max: 0.6, step: 0.01, d: 0.15 },
      { k: "speed", t: "num", label: "Hitrost (valov/s)", min: -2, max: 2, step: 0.05, d: 0.5 },
    ],
    render(L, p, t, out, al, ctx) {
      const c = parseColor(p.color);
      const sp = loopSpeed(p.speed, ctx);
      const maxD = 2.4;
      for (let i = 0; i < L.n; i++) {
        const dist = Math.hypot(L.x[i] - p.cx, (L.h[i] - p.ch) * 2, L.z[i] - p.cz) / maxD;
        let a = 0;
        for (let k = 0; k < p.rings; k++) {
          const front = frac(t * sp + k / p.rings);
          a = Math.max(a, 1 - Math.abs(dist - front) / (p.width / 2));
        }
        out[i * 3] = c[0]; out[i * 3 + 1] = c[1]; out[i * 3 + 2] = c[2]; al[i] = smooth(clamp01(a));
      }
    },
  },
  sparkle: {
    label: "Iskrice", icon: "✨",
    params: [
      { k: "color", t: "color", label: "Barva", d: "#ffffff" },
      { k: "density", t: "num", label: "Gostota", min: 0.01, max: 0.6, step: 0.01, d: 0.08 },
      { k: "duration", t: "num", label: "Trajanje iskre (s)", min: 0.05, max: 2, step: 0.05, d: 0.4 },
      { k: "random_color", t: "bool", label: "Naključne barve", d: false },
      { k: "seed", t: "int", label: "Seme", min: 1, max: 999, d: 7 },
    ],
    render(L, p, t, out, al, ctx) {
      let P = p.duration / Math.max(0.01, p.density);
      if (ctx.seamless && ctx.D) P = ctx.D / Math.max(1, Math.round(ctx.D / P));
      const c0 = parseColor(p.color);
      for (let i = 0; i < L.n; i++) {
        const k = Math.floor(t / P + hash(i, p.seed));
        const ph = frac(t / P + hash(i, p.seed));
        const lit = ph * P < p.duration ? 1 - (ph * P) / p.duration : 0;
        const c = p.random_color ? hsv(hash(i * 31 + k, p.seed + 1), 0.9, 1) : c0;
        out[i * 3] = c[0]; out[i * 3 + 1] = c[1]; out[i * 3 + 2] = c[2]; al[i] = lit * lit;
      }
    },
  },
  snow: {
    label: "Sneženje", icon: "❄",
    params: [
      { k: "color", t: "color", label: "Barva", d: "#ffffff" },
      { k: "count", t: "int", label: "Število snežink", min: 1, max: 80, d: 25 },
      { k: "size", t: "num", label: "Velikost", min: 0.05, max: 0.6, step: 0.01, d: 0.24 },
      { k: "speed", t: "num", label: "Hitrost padanja", min: 0.05, max: 2, step: 0.05, d: 0.35 },
      { k: "seed", t: "int", label: "Seme", min: 1, max: 999, d: 3 },
    ],
    render(L, p, t, out, al, ctx) {
      const c = parseColor(p.color);
      const sp = loopSpeed(p.speed, ctx);
      const flakes = [];
      for (let j = 0; j < p.count; j++) {
        const ang = hash(j, p.seed) * 2 * Math.PI, rad = Math.sqrt(hash(j, p.seed + 1));
        flakes.push([Math.cos(ang) * rad, 1.15 - frac(hash(j, p.seed + 2) + t * sp) * 1.3, Math.sin(ang) * rad]);
      }
      for (let i = 0; i < L.n; i++) {
        let a = 0;
        for (const f of flakes) {
          const d = Math.hypot(L.x[i] - f[0], (L.h[i] - f[1]) * 2, L.z[i] - f[2]);
          if (d < p.size) a = Math.max(a, 1 - d / p.size);
        }
        out[i * 3] = c[0]; out[i * 3 + 1] = c[1]; out[i * 3 + 2] = c[2]; al[i] = smooth(a);
      }
    },
  },
  fire: {
    label: "Ogenj", icon: "🔥",
    params: [
      { k: "height", t: "num", label: "Višina plamenov", min: 0.1, max: 1.5, step: 0.05, d: 0.8 },
      { k: "speed", t: "num", label: "Hitrost", min: 0.1, max: 4, step: 0.1, d: 1.2 },
      { k: "colors", t: "colors", label: "Barve (hladno → vroče)", d: ["#000000", "#ff1500", "#ff7a00", "#ffe066"] },
      { k: "seed", t: "int", label: "Seme", min: 1, max: 999, d: 11 },
    ],
    render(L, p, t, out, al, ctx) {
      const sp = p.speed;
      // Looping noise: blend the field at t with the field one period earlier,
      // so the end of the scene meets its beginning exactly.
      const D = ctx.seamless && ctx.D ? ctx.D : 0;
      const tt = D ? ((t % D) + D) % D : t;
      const m = D ? tt / D : 0;
      const field = (i, tm) => {
        // Noise on a circle around the tree, so the angle has no seam either.
        const ax = Math.cos(L.a[i] * 2 * Math.PI) * 1.6, az = Math.sin(L.a[i] * 2 * Math.PI) * 1.6;
        return valueNoise2(ax + 5, L.h[i] * 5 - tm * sp * 3, p.seed) * 0.6 + valueNoise2(az * 2 + 9, L.h[i] * 9 - tm * sp * 5, p.seed + 3) * 0.4;
      };
      for (let i = 0; i < L.n; i++) {
        const nz = D ? lerp(field(i, tt), field(i, tt - D), m) : field(i, t);
        const heat = clamp01((1 - L.h[i] / p.height) * 1.3 * nz + (1 - L.h[i] / p.height) * 0.35);
        const c = palette(p.colors, heat, false);
        out[i * 3] = c[0]; out[i * 3 + 1] = c[1]; out[i * 3 + 2] = c[2]; al[i] = 1;
      }
    },
  },
  chase: {
    label: "Tek po žici", icon: "➰",
    params: [
      { k: "colors", t: "colors", label: "Barve", d: ["#ff0000", "#ffffff", "#00c040"] },
      { k: "repeat", t: "num", label: "Ponovitve vzorca", min: 1, max: 100, step: 1, d: 20 },
      { k: "speed", t: "num", label: "Hitrost", min: -3, max: 3, step: 0.05, d: 0.3 },
      { k: "hard", t: "bool", label: "Ostri robovi", d: true },
    ],
    render(L, p, t, out, al, ctx) {
      const sp = loopSpeed(p.speed, ctx);
      for (let i = 0; i < L.n; i++) {
        const c = palette(p.colors, L.s[i] * p.repeat - t * sp * p.repeat / 10, true, p.hard);
        out[i * 3] = c[0]; out[i * 3 + 1] = c[1]; out[i * 3 + 2] = c[2]; al[i] = 1;
      }
    },
  },
  paint: {
    label: "Ročno barvanje", icon: "🖌",
    params: [],
    render(L, p, t, out, al) {
      const px = p.pixels || {};
      for (let i = 0; i < L.n; i++) {
        const hex = px[i];
        if (hex) { const c = parseColor(hex); out[i * 3] = c[0]; out[i * 3 + 1] = c[1]; out[i * 3 + 2] = c[2]; al[i] = 1; }
        else al[i] = 0;
      }
    },
  },
  breathe: {
    label: "Dihanje (svetlost)", icon: "〰", modifier: true,
    params: [
      { k: "min", t: "num", label: "Najnižja svetlost", min: 0, max: 1, step: 0.05, d: 0.15 },
      { k: "speed", t: "num", label: "Vdihov na sekundo", min: 0.05, max: 3, step: 0.05, d: 0.3 },
    ],
    gain(L, p, t, ctx) {
      const g = p.min + (1 - p.min) * (0.5 - 0.5 * Math.cos(2 * Math.PI * t * loopSpeed(p.speed, ctx)));
      return () => g;
    },
  },
  blink: {
    label: "Utripanje", icon: "⚡", modifier: true,
    params: [
      { k: "speed", t: "num", label: "Utripov na sekundo", min: 0.1, max: 10, step: 0.1, d: 2 },
      { k: "duty", t: "num", label: "Delež prižganosti", min: 0.05, max: 0.95, step: 0.05, d: 0.5 },
      { k: "alternate", t: "bool", label: "Izmenično (pol, pol)", d: false },
    ],
    gain(L, p, t, ctx) {
      const ph = frac(t * loopSpeed(p.speed, ctx));
      return (i) => {
        const q = p.alternate && (i & 1) ? frac(ph + 0.5) : ph;
        return q < p.duty ? 1 : 0;
      };
    },
  },
  fade_height: {
    label: "Zatemni po višini", icon: "◭", modifier: true,
    params: [
      { k: "bottom", t: "num", label: "Svetlost spodaj", min: 0, max: 1, step: 0.05, d: 1 },
      { k: "top", t: "num", label: "Svetlost zgoraj", min: 0, max: 1, step: 0.05, d: 0.3 },
    ],
    gain(L, p) { return (i) => lerp(p.bottom, p.top, L.h[i]); },
  },
};

export function defaultParams(type) {
  const p = {};
  for (const d of [...TYPES[type].params, ...COMMON]) p[d.k] = Array.isArray(d.d) ? [...d.d] : d.d;
  if (type === "paint") p.pixels = {};
  return p;
}
export const COMMON_PARAMS = COMMON;

export function newLayer(type) {
  return { type, enabled: true, params: defaultParams(type) };
}

function withDefaults(type, params) {
  const p = defaultParams(type);
  for (const k in params || {}) if (params[k] !== undefined) p[k] = params[k];
  return p;
}

// ----------------------------------------------------------------- render
function renderScene(L, scene, t, ctx, acc) {
  acc.fill(0);
  const col = new Float32Array(L.n * 3), al = new Float32Array(L.n);
  for (const layer of scene.layers || []) {
    if (!layer.enabled || !TYPES[layer.type]) continue;
    const T = TYPES[layer.type];
    const p = withDefaults(layer.type, layer.params);
    const op = p.opacity;
    const hmin = Math.min(p.hmin, p.hmax), hmax = Math.max(p.hmin, p.hmax);
    if (T.modifier) {
      const g = T.gain(L, p, t, ctx);
      for (let i = 0; i < L.n; i++) {
        if (L.h[i] < hmin || L.h[i] > hmax) continue;
        const k = lerp(1, g(i), op);
        acc[i * 3] *= k; acc[i * 3 + 1] *= k; acc[i * 3 + 2] *= k;
      }
      continue;
    }
    T.render(L, p, t, col, al, ctx);
    for (let i = 0; i < L.n; i++) {
      if (L.h[i] < hmin || L.h[i] > hmax) continue;
      const a = al[i] * op;
      if (a <= 0) continue;
      for (let c = 0; c < 3; c++) {
        const j = i * 3 + c;
        if (p.blend === "add") acc[j] = Math.min(1, acc[j] + col[j] * a);
        else if (p.blend === "multiply") acc[j] = acc[j] * (1 - a + a * col[j]);
        else acc[j] = acc[j] * (1 - a) + col[j] * a;
      }
    }
  }
  return acc;
}

export function sceneDurations(anim) {
  return (anim.scenes || []).map((s) => Math.max(0.1, Number(s.duration) || 1));
}
export function totalDuration(anim) {
  return sceneDurations(anim).reduce((a, b) => a + b, 0);
}

// Crossfade: scene k fades into k+1 over its last `transition` seconds.  The
// next scene's clock starts at the beginning of the fade, so it has already run
// `transition` seconds when it is fully visible -- and the first scene starts
// at the last scene's transition, so the loop on the device has no jump.
export function renderFrame(anim, L, tg, out) {
  out = out || new Float32Array(L.n * 3);
  const scenes = anim.scenes || [];
  if (!scenes.length) return out.fill(0);
  const D = sceneDurations(anim);
  const total = D.reduce((a, b) => a + b, 0);
  const loop = anim.loop !== false;
  const seamless = anim.seamless !== false;
  let t = loop ? ((tg % total) + total) % total : Math.min(tg, total - 1e-6);
  let k = 0;
  while (k < scenes.length - 1 && t >= D[k]) { t -= D[k]; k++; }
  const trans = (j) => Math.min(Math.max(0, Number(scenes[j].transition) || 0), D[j] * 0.9);
  const prev = k > 0 ? k - 1 : loop ? scenes.length - 1 : -1;
  const offset = prev >= 0 && scenes.length > 1 ? trans(prev) : 0;
  renderScene(L, scenes[k], t + offset, { D: D[k], seamless }, out);
  const T = trans(k);
  const next = k < scenes.length - 1 ? k + 1 : loop && scenes.length > 1 ? 0 : -1;
  if (T > 0 && next >= 0 && t > D[k] - T) {
    const m = (t - (D[k] - T)) / T;
    const tmp = renderScene(L, scenes[next], t - (D[k] - T), { D: D[next], seamless }, new Float32Array(L.n * 3));
    for (let j = 0; j < out.length; j++) out[j] = lerp(out[j], tmp[j], smooth(m));
  }
  return out;
}

// ----------------------------------------------------------------- encode
// rgb 0..1 -> device bytes.  RGBW wire order is (W, R, G, B).
// white: move the common part of r,g,b to the white LED.
// gamma: LEDs are linear; 2.2 makes a gradient look like it does on screen.
export function encodeFrame(rgb, n, opts = {}, out, offset = 0) {
  const bpl = opts.bytesPerLed || 4;
  const gamma = opts.gamma || 2.2;
  const useWhite = opts.white !== false && bpl === 4;
  out = out || new Uint8Array(n * bpl);
  for (let i = 0; i < n; i++) {
    let r = Math.pow(clamp01(rgb[i * 3]), gamma), g = Math.pow(clamp01(rgb[i * 3 + 1]), gamma), b = Math.pow(clamp01(rgb[i * 3 + 2]), gamma);
    let w = 0;
    if (useWhite) { w = Math.min(r, g, b); r -= w; g -= w; b -= w; }
    const o = offset + i * bpl;
    if (bpl === 4) { out[o] = Math.round(w * 255); out[o + 1] = Math.round(r * 255); out[o + 2] = Math.round(g * 255); out[o + 3] = Math.round(b * 255); }
    else { out[o] = Math.round(r * 255); out[o + 1] = Math.round(g * 255); out[o + 2] = Math.round(b * 255); }
  }
  return out;
}

export function frameCount(anim) {
  return Math.max(1, Math.round(totalDuration(anim) * (anim.fps || 20)));
}

// Whole movie, one buffer.  onProgress(0..1) lets the caller keep the UI alive.
export async function renderMovie(anim, L, opts = {}, onProgress) {
  const fps = anim.fps || 20;
  const frames = frameCount(anim);
  const bpl = opts.bytesPerLed || 4;
  const data = new Uint8Array(frames * L.n * bpl);
  const rgb = new Float32Array(L.n * 3);
  const enc = { bytesPerLed: bpl, gamma: anim.gamma || 2.2, white: anim.white !== false };
  for (let f = 0; f < frames; f++) {
    renderFrame(anim, L, f / fps, rgb);
    encodeFrame(rgb, L.n, enc, data, f * L.n * bpl);
    if (onProgress && f % 20 === 19) { onProgress((f + 1) / frames); await new Promise((r) => setTimeout(r, 0)); }
  }
  if (onProgress) onProgress(1);
  return { frames, fps, data };
}

// ----------------------------------------------------------------- presets
const scene = (name, duration, layers, transition = 1) => ({ name, duration, transition, layers });
const L_ = (type, params = {}) => ({ type, enabled: true, params: withDefaults(type, params) });

export const PRESETS = {
  "Božična spirala": () => ({ name: "Božična spirala", fps: 20, scenes: [scene("Spirala", 8, [L_("spiral", { colors: ["#ff0000", "#00b030"], bands: 2, turns: 1.5, speed: 0.25 }), L_("sparkle", { color: "#ffffff", density: 0.05, blend: "add" })], 0)] }),
  "Mavrica okoli": () => ({ name: "Mavrica okoli", fps: 20, scenes: [scene("Mavrica", 6, [L_("rainbow", { axis: "a", repeat: 1, speed: 0.333 })], 0)] }),
  "Sneženje": () => ({ name: "Sneženje", fps: 20, scenes: [scene("Sneg", 10, [L_("solid", { color: "#001a40" }), L_("snow", { count: 40, size: 0.26, speed: 0.3 })], 0)] }),
  "Ogenj": () => ({ name: "Ogenj", fps: 25, scenes: [scene("Ogenj", 8, [L_("fire", {})], 0)] }),
  "Skener": () => ({ name: "Skener", fps: 25, scenes: [scene("Skener", 4, [L_("solid", { color: "#100020" }), L_("plane", { color: "#00e5ff", speed: 0.5, width: 0.1 })], 0)] }),
  "Zlati valovi": () => ({ name: "Zlati valovi", fps: 20, scenes: [scene("Valovi", 6, [L_("solid", { color: "#200800" }), L_("pulse", { color: "#ffb000", ch: 0.15, rings: 3, speed: 0.5 })], 0)] }),
  "Večer (3 prizori)": () => ({
    name: "Večer", fps: 20,
    scenes: [
      scene("Topla bela", 6, [L_("solid", { color: "#ffd9a0" }), L_("sparkle", { color: "#ffffff", density: 0.04, blend: "add" })], 1.5),
      scene("Rdeče-zelena", 6, [L_("spiral", { colors: ["#ff0000", "#00a030"], speed: 0.333 })], 1.5),
      scene("Zlato od tal", 6, [L_("gradient", { colors: ["#ff8800", "#ffd000", "#331100"], axis: "h", speed: 0.333, repeat: 1 })], 1.5),
    ],
  }),
};

export function blankAnimation() {
  return { name: "Nova animacija", fps: 20, gamma: 2.2, white: true, loop: true, seamless: true, scenes: [scene("Prizor 1", 5, [L_("solid", { color: "#ff3000" })], 0)] };
}

// ------------------------------------------------------------ quick effects
// The "Efekti" tab: one tap, then only colours, speed (0..1) and one "amount".
// build() maps those three onto a full animation, so a quick effect can be
// opened in the advanced editor and refined like any other.
const sp = (s, lo, hi) => lo + (hi - lo) * s;   // speed 0..1 -> unit range

export const QUICK = [
  { id: "spiral", name: "Spirala", icon: "mdi:rotate-3d-variant", colors: ["#ff0000", "#00b030"], maxColors: 4, speed: 0.4,
    amount: { label: "Pasovi", min: 1, max: 6, step: 1, d: 2 },
    build: (q) => [L_("spiral", { colors: q.colors, bands: q.amount, turns: 1.5, speed: sp(q.speed, 0.05, 0.8) })] },
  // Flows from the top down: renderer value is axis*repeat - t*speed, so a
  // negative speed moves each hue towards lower heights.
  { id: "rainbow_down", name: "Mavrica po višini", icon: "mdi:arrow-down-bold", speed: 0.4,
    amount: { label: "Ponovitve", min: 1, max: 4, step: 1, d: 1 },
    build: (q) => [L_("rainbow", { axis: "h", repeat: q.amount, speed: -sp(q.speed, 0.05, 0.8) })] },
  { id: "rainbow", name: "Mavrica okoli", icon: "mdi:looks", speed: 0.4,
    amount: { label: "Ponovitve", min: 1, max: 4, step: 1, d: 1 },
    build: (q) => [L_("rainbow", { axis: "a", repeat: q.amount, speed: sp(q.speed, 0.05, 0.8) })] },
  { id: "snow", name: "Sneženje", icon: "mdi:snowflake", colors: ["#001a40", "#ffffff"], maxColors: 2, colorLabels: ["Nebo", "Sneg"], speed: 0.35,
    amount: { label: "Snežinke", min: 10, max: 80, step: 5, d: 40 },
    build: (q) => [L_("solid", { color: q.colors[0] }), L_("snow", { color: q.colors[1] || "#ffffff", count: q.amount, size: 0.26, speed: sp(q.speed, 0.1, 0.9) })] },
  { id: "fire", name: "Ogenj", icon: "mdi:fire", speed: 0.4,
    amount: { label: "Višina plamenov", min: 0.3, max: 1.5, step: 0.1, d: 0.8 },
    build: (q) => [L_("fire", { height: q.amount, speed: sp(q.speed, 0.3, 3) })] },
  { id: "sparkle", name: "Iskrice", icon: "mdi:creation", colors: ["#ffd9a0", "#ffffff"], maxColors: 2, colorLabels: ["Podlaga", "Iskrice"], speed: 0.5,
    amount: { label: "Gostota", min: 0.02, max: 0.3, step: 0.01, d: 0.06 },
    build: (q) => [L_("solid", { color: q.colors[0] }), L_("sparkle", { color: q.colors[1] || "#ffffff", density: q.amount, duration: sp(1 - q.speed, 0.15, 1.2), blend: "add" })] },
  { id: "scanner", name: "Skener", icon: "mdi:arrow-split-horizontal", colors: ["#100020", "#00e5ff"], maxColors: 2, colorLabels: ["Podlaga", "Žarek"], speed: 0.4,
    amount: { label: "Debelina", min: 0.04, max: 0.4, step: 0.02, d: 0.12 },
    build: (q) => [L_("solid", { color: q.colors[0] }), L_("plane", { color: q.colors[1] || "#ffffff", width: q.amount, speed: sp(q.speed, 0.1, 1.2) })] },
  { id: "waves", name: "Valovi", icon: "mdi:waves", colors: ["#200800", "#ffb000"], maxColors: 2, colorLabels: ["Podlaga", "Val"], speed: 0.4,
    amount: { label: "Število valov", min: 1, max: 5, step: 1, d: 3 },
    build: (q) => [L_("solid", { color: q.colors[0] }), L_("pulse", { color: q.colors[1] || "#ffffff", ch: 0.15, rings: q.amount, speed: sp(q.speed, 0.1, 1.2) })] },
  { id: "gradient", name: "Prehod", icon: "mdi:gradient-vertical", colors: ["#ff0000", "#ffaa00", "#0044ff"], maxColors: 5, speed: 0.3,
    amount: { label: "Ponovitve", min: 1, max: 4, step: 1, d: 1 },
    build: (q) => [L_("gradient", { colors: q.colors, axis: "h", repeat: q.amount, speed: sp(q.speed, 0, 0.6) })] },
  { id: "chase", name: "Tek po žici", icon: "mdi:run-fast", colors: ["#ff0000", "#ffffff", "#00c040"], maxColors: 5, speed: 0.4,
    amount: { label: "Dolžina vzorca", min: 5, max: 60, step: 5, d: 20 },
    build: (q) => [L_("chase", { colors: q.colors, repeat: q.amount, speed: sp(q.speed, 0.05, 1.5) })] },
  { id: "blink", name: "Utripanje", icon: "mdi:flash", colors: ["#ff2000"], maxColors: 1, speed: 0.3,
    amount: { label: "Delež prižganosti", min: 0.2, max: 0.8, step: 0.1, d: 0.5 },
    // Half the LEDs on while the other half is off: a modifier dims what is
    // under it, so a second colour layer would only ever cover the first.
    build: (q) => [L_("solid", { color: q.colors[0] }), L_("blink", { speed: sp(q.speed, 0.3, 4), duty: q.amount, alternate: true })] },
  { id: "breathe", name: "Dihanje", icon: "mdi:weather-night", colors: ["#ff6a00"], maxColors: 1, speed: 0.3,
    amount: { label: "Najtemneje", min: 0, max: 0.8, step: 0.05, d: 0.15 },
    build: (q) => [L_("solid", { color: q.colors[0] }), L_("breathe", { min: q.amount, speed: sp(q.speed, 0.1, 1) })] },
  { id: "solid", name: "Ena barva", icon: "mdi:circle", colors: ["#ffd9a0"], maxColors: 1, speed: null, amount: null,
    build: (q) => [L_("solid", { color: q.colors[0] })] },
];

export function quickDefaults(def) {
  return { id: def.id, colors: [...(def.colors || [])], speed: def.speed ?? 0.5, amount: def.amount ? def.amount.d : null };
}

// A quick effect as a full animation.  Length is chosen so the loop is clean
// and short enough to leave room on the tree: 6 s, 20 fps = 120 frames.
export function quickAnimation(q) {
  const def = QUICK.find((d) => d.id === q.id) || QUICK[0];
  return {
    name: def.name, fps: 20, gamma: 2.2, white: true, loop: true, seamless: true,
    quick: { ...q },
    scenes: [{ name: def.name, duration: def.speed == null ? 1 : 6, transition: 0, layers: def.build(q) }],
  };
}
