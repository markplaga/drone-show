// Drone show engine: show format "drone-show/1".
// Validates a show, builds every formation, assigns drones to targets,
// and answers "where is every drone, and what colour is it, at time t?".
// No three.js here, so it runs in the browser and in Node for tests.

export const FORMAT = 'drone-show/1';

export const LIMITS = {
  minDrones: 1,
  maxDrones: 1000,
  maxSpeed: 8,        // m/s, any direction
  maxVertical: 5,     // m/s, climbing or descending
  minSpacing: 1.5,    // m between any two airborne drones
  padSpacing: 2.0,    // m between drones on the launch pad
  ceiling: 150,       // m, highest allowed altitude
  radius: 200,        // m, furthest allowed distance from the pad centre
};

export const DEFAULT_CENTER = [0, 60, 0];
export const EASINGS = ['linear', 'easeInOutSine', 'easeInOutQuad', 'easeInOutCubic', 'easeInOutQuint', 'easeOutCubic', 'easeInCubic'];
export const SHAPES = ['pad', 'grid', 'line', 'circle', 'polygon', 'star', 'disk', 'sphere', 'torus', 'helix', 'cylinder', 'cone', 'cube', 'spiral', 'wave', 'curve', 'text', 'path', 'points'];
export const CURVES = ['heart', 'rose', 'butterfly', 'lissajous', 'infinity', 'trefoil', 'spiral', 'flower'];
export const EFFECTS = ['none', 'twinkle', 'pulse', 'chase', 'strobe', 'sparkle'];
export const COLOR_MODES = ['solid', 'gradient', 'rainbow', 'palette'];
export const ENVIRONMENTS = ['harbor', 'lake', 'desert', 'stadium', 'alpine'];
export const AXES = ['x', 'y', 'z', 'radial', 'index', 'angle'];
const PLANES = ['xy', 'xz', 'yz'];

// ---------- small helpers ----------
const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isVec = (v, n = 3) => Array.isArray(v) && v.length === n && v.every(isNum);

function rng(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const ease = {
  linear: (u) => u,
  easeInOutSine: (u) => -(Math.cos(Math.PI * u) - 1) / 2,
  easeInOutQuad: (u) => (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2),
  easeInOutCubic: (u) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2),
  easeInOutQuint: (u) => (u < 0.5 ? 16 * u ** 5 : 1 - (-2 * u + 2) ** 5 / 2),
  easeOutCubic: (u) => 1 - (1 - u) ** 3,
  easeInCubic: (u) => u * u * u,
};
// Peak speed of each easing compared with the average speed of the move.
export const EASE_PEAK = { linear: 1, easeInOutSine: 1.571, easeInOutQuad: 2, easeInOutCubic: 3, easeInOutQuint: 5, easeOutCubic: 3, easeInCubic: 3 };
export const DEFAULT_EASING = 'easeInOutSine';

export function hexToRgb(h) {
  const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(String(h).trim());
  if (!m) return null;
  let s = m[1];
  if (s.length === 3) s = s.split('').map((c) => c + c).join('');
  const n = parseInt(s, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
function hsv(h, s, v) {
  h = ((h % 1) + 1) % 1;
  const i = Math.floor(h * 6), f = h * 6 - i;
  const p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
  return [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6];
}
const isHex = (v) => typeof v === 'string' && !!hexToRgb(v);

// ---------- 5x7 pixel font for the "text" shape ----------
const FONT = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11100', '10010', '10001', '10001', '10001', '10010', '11100'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '00010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '10001', '11001', '10101', '10011', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '10101', '01010'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  0: ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  1: ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  2: ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  3: ['11111', '00010', '00100', '00010', '00001', '10001', '01110'],
  4: ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  5: ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  6: ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  7: ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  8: ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  9: ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
  '!': ['00100', '00100', '00100', '00100', '00100', '00000', '00100'],
  '?': ['01110', '10001', '00001', '00010', '00100', '00000', '00100'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  ',': ['00000', '00000', '00000', '00000', '01100', '00100', '01000'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  "'": ['01100', '00100', '01000', '00000', '00000', '00000', '00000'],
  ':': ['00000', '01100', '01100', '00000', '01100', '01100', '00000'],
  '&': ['01100', '10010', '10100', '01000', '10101', '10010', '01101'],
  '+': ['00000', '00100', '00100', '11111', '00100', '00100', '00000'],
  '#': ['01010', '01010', '11111', '01010', '11111', '01010', '01010'],
  '*': ['00000', '01010', '11111', '11111', '01110', '00100', '00000'], // a small heart
};
export const TEXT_CHARS = Object.keys(FONT).join('');

// ---------- formation generators: return local points, centred on 0 ----------
function planeMap(plane) {
  // maps a 2D point (a, b) into 3D for the chosen plane
  if (plane === 'xz') return (a, b) => [a, 0, b];
  if (plane === 'yz') return (a, b) => [0, b, a];
  return (a, b) => [a, b, 0];
}

function resampleClosedOrOpen(poly, n, closed) {
  // distribute n points evenly along a polyline
  const pts = closed ? poly.concat([poly[0]]) : poly;
  const seg = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    seg.push(d); total += d;
  }
  if (n <= 0) return [];
  if (total === 0) return Array.from({ length: n }, () => pts[0].slice());
  const out = [];
  const step = closed ? total / n : total / Math.max(1, n - 1);
  let si = 0, acc = 0;
  for (let k = 0; k < n; k++) {
    let target = k * step;
    if (!closed && k === n - 1) target = total;
    while (si < seg.length - 1 && acc + seg[si] < target) { acc += seg[si]; si++; }
    const a = pts[si], b = pts[si + 1];
    const f = seg[si] ? clamp((target - acc) / seg[si], 0, 1) : 0;
    out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]);
  }
  return out;
}

function curvePolyline(name, size, p, samples = 900) {
  const out = [];
  const s = size / 2;
  for (let i = 0; i < samples; i++) {
    const t = (i / samples) * TAU;
    let x = 0, y = 0, z = 0;
    switch (name) {
      case 'heart':
        x = 16 * Math.sin(t) ** 3 / 17;
        y = (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 17 + 0.1;
        break;
      case 'rose': {
        const k = p.k ?? 5;
        const tt = t * (Number.isInteger(k) && k % 2 === 1 ? 0.5 : 1) * (Number.isInteger(k) ? 1 : 2);
        const r = Math.cos(k * tt);
        x = r * Math.cos(tt); y = r * Math.sin(tt);
        break;
      }
      case 'butterfly': {
        const tt = (i / samples) * 12 * Math.PI;
        const r = Math.exp(Math.sin(tt)) - 2 * Math.cos(4 * tt) + Math.sin((2 * tt - Math.PI) / 24) ** 5;
        x = r * Math.sin(tt) / 4.2; y = r * Math.cos(tt) / 4.2 - 0.1;
        break;
      }
      case 'lissajous': {
        const a = p.a ?? 3, b = p.b ?? 2, d = (p.phase ?? 90) * Math.PI / 180;
        x = Math.sin(a * t + d); y = Math.sin(b * t);
        break;
      }
      case 'infinity': {
        const den = 1 + Math.sin(t) ** 2;
        x = Math.cos(t) / den; y = Math.sin(t) * Math.cos(t) / den * 1.2;
        break;
      }
      case 'trefoil':
        x = (Math.sin(t) + 2 * Math.sin(2 * t)) / 3;
        y = (Math.cos(t) - 2 * Math.cos(2 * t)) / 3;
        z = -Math.sin(3 * t) / 3;
        break;
      case 'spiral': {
        const turns = p.turns ?? 3;
        const f = i / samples;
        const a = f * turns * TAU;
        x = f * Math.cos(a); y = f * Math.sin(a);
        break;
      }
      case 'flower': {
        const petals = p.petals ?? 6;
        const r = 0.55 + 0.45 * Math.abs(Math.cos(petals / 2 * t));
        x = r * Math.cos(t); y = r * Math.sin(t);
        break;
      }
    }
    out.push([x * s, y * s, z * s]);
  }
  return out;
}

// Where a curve crosses itself (a rose's centre, a heart's dip), drop points that
// land on top of others; the spare drones wait dark.
function thin(pts, minDist) {
  if (pts.length < 3) return pts;
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]);
  const minD = minDist ?? 0.9 * (len / pts.length);
  if (!(minD > 0)) return pts;
  const keep = [], grid = new Map(), key = (a, b, c) => a * 73856093 ^ b * 19349663 ^ c * 83492791;
  for (const p of pts) {
    const kx = Math.floor(p[0] / minD), ky = Math.floor(p[1] / minD), kz = Math.floor(p[2] / minD);
    let ok = true;
    for (let a = -1; a <= 1 && ok; a++) for (let b = -1; b <= 1 && ok; b++) for (let c = -1; c <= 1 && ok; c++) {
      for (const q of grid.get(key(kx + a, ky + b, kz + c)) || []) if (Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < minD) { ok = false; break; }
    }
    if (!ok) continue;
    keep.push(p);
    const k = key(kx, ky, kz); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(p);
  }
  return keep;
}

function textPixels(text, height, spacingChars = 1, density = 1) {
  const chars = String(text).toUpperCase().split('');
  const px = height / 6; // 7 rows span 6 gaps
  const pts = [];
  let col = 0;
  for (const ch of chars) {
    const g = FONT[ch] || FONT[' '];
    for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) {
      if (g[r][c] !== '1') continue;
      for (let a = 0; a < density; a++) for (let b = 0; b < density; b++) {
        const o = (k) => (density > 1 ? (k / (density - 1) - 0.5) * px * (1 - 1 / density) : 0);
        pts.push([(col + c) * px + o(a), (6 - r) * px + o(b), 0]);
      }
    }
    col += 5 + spacingChars;
  }
  const width = (col - spacingChars - 1) * px;
  return pts.map((p) => [p[0] - width / 2, p[1] - height / 2, 0]);
}

// Returns { pts: [[x,y,z]...], fixed: bool }. fixed = the shape has its own number of points.
function generate(layer, n, R) {
  const plane = layer.plane || 'xy';
  const map = planeMap(plane);
  switch (layer.shape) {
    case 'grid': {
      const [w, h] = layer.size || [40, 40];
      let cols = layer.cols || Math.max(1, Math.round(Math.sqrt(n * (w / Math.max(h, 0.001)))));
      cols = Math.min(cols, n);
      const rows = Math.ceil(n / cols);
      const dx = cols > 1 ? w / (cols - 1) : 0, dy = rows > 1 ? h / (rows - 1) : 0;
      const pts = [];
      for (let r = 0; r < rows; r++) {
        const inRow = Math.min(cols, n - r * cols);
        const off = ((cols - inRow) * dx) / 2;
        for (let c = 0; c < inRow; c++) pts.push(map(-w / 2 + off + c * dx, h / 2 - r * dy));
      }
      return { pts };
    }
    case 'line': {
      const a = layer.from || [-20, 0, 0], b = layer.to || [20, 0, 0];
      return { pts: resampleClosedOrOpen([a, b], n, false) };
    }
    case 'circle': {
      const r = layer.radius ?? 20, arc = (layer.arc ?? 360) * Math.PI / 180;
      const full = arc >= TAU - 1e-6;
      const pts = [];
      for (let i = 0; i < n; i++) {
        const a = full ? (i / n) * TAU : (n === 1 ? 0 : (i / (n - 1)) * arc - arc / 2) + Math.PI / 2;
        pts.push(map(r * Math.cos(a), r * Math.sin(a)));
      }
      return { pts };
    }
    case 'polygon':
    case 'star': {
      const r = layer.radius ?? 20;
      const k = layer.shape === 'star' ? (layer.points ?? 5) : (layer.sides ?? 6);
      const inner = layer.shape === 'star' ? (layer.innerRadius ?? r * 0.45) : r;
      const verts = [];
      const steps = layer.shape === 'star' ? k * 2 : k;
      for (let i = 0; i < steps; i++) {
        const rr = layer.shape === 'star' && i % 2 ? inner : r;
        const a = Math.PI / 2 + (i / steps) * TAU;
        verts.push(map(rr * Math.cos(a), rr * Math.sin(a)));
      }
      return { pts: thin(resampleClosedOrOpen(verts, n, true)) };
    }
    case 'disk': {
      const r = layer.radius ?? 20, pts = [];
      const golden = Math.PI * (3 - Math.sqrt(5));
      for (let i = 0; i < n; i++) {
        const rr = r * Math.sqrt((i + 0.5) / n), a = i * golden;
        pts.push(map(rr * Math.cos(a), rr * Math.sin(a)));
      }
      return { pts };
    }
    case 'sphere': {
      const r = layer.radius ?? 20, pts = [];
      const golden = Math.PI * (3 - Math.sqrt(5));
      for (let i = 0; i < n; i++) {
        const y = 1 - ((i + 0.5) / n) * 2, rr = Math.sqrt(1 - y * y), a = i * golden;
        pts.push([r * rr * Math.cos(a), r * y, r * rr * Math.sin(a)]);
      }
      return { pts };
    }
    case 'torus': {
      const R0 = layer.radius ?? 25, r = layer.tube ?? 5, pts = [];
      const ringPlane = layer.plane || 'xz';
      const m = planeMap(ringPlane);
      const around = Math.max(3, Math.round(Math.sqrt(n * (R0 / Math.max(r, 0.01)))));
      const across = Math.max(1, Math.ceil(n / around));
      for (let i = 0; i < n; i++) {
        const u = ((i % around) / around) * TAU + (Math.floor(i / around) % 2) * (Math.PI / around);
        const v = (Math.floor(i / around) / across) * TAU;
        const rr = R0 + r * Math.cos(v);
        const flat = m(rr * Math.cos(u), rr * Math.sin(u));
        const h = r * Math.sin(v);
        if (ringPlane === 'xz') flat[1] += h; else if (ringPlane === 'xy') flat[2] += h; else flat[0] += h;
        pts.push(flat);
      }
      return { pts };
    }
    case 'helix': {
      const r = layer.radius ?? 15, hgt = layer.height ?? 60, turns = layer.turns ?? 3, strands = Math.max(1, layer.strands ?? 2);
      const pts = [];
      for (let i = 0; i < n; i++) {
        const s = i % strands, k = Math.floor(i / strands), per = Math.ceil(n / strands);
        const f = per > 1 ? k / (per - 1) : 0.5;
        const a = f * turns * TAU + (s / strands) * TAU;
        pts.push([r * Math.cos(a), -hgt / 2 + f * hgt, r * Math.sin(a)]);
      }
      return { pts };
    }
    case 'cylinder':
    case 'cone': {
      const r = layer.radius ?? 15, hgt = layer.height ?? 40, pts = [];
      const golden = Math.PI * (3 - Math.sqrt(5));
      for (let i = 0; i < n; i++) {
        const u = (i + 0.5) / n;
        // a cone gets more points near its wide base so spacing stays even
        const f = layer.shape === 'cone' ? 1 - Math.sqrt(1 - u) : u;
        const rr = layer.shape === 'cone' ? r * (1 - f) : r;
        const a = i * golden;
        pts.push([rr * Math.cos(a), -hgt / 2 + f * hgt, rr * Math.sin(a)]);
      }
      if (layer.shape === 'cone') {
        // the tip of a cone crowds points together, so drop the ones that land too close
        const area = Math.PI * r * Math.hypot(r, hgt);
        return { pts: thin(pts, 0.7 * Math.sqrt(area / n)) };
      }
      return { pts };
    }
    case 'cube': {
      const s = (layer.size ?? 30) / 2;
      const c = [[-s, -s, -s], [s, -s, -s], [s, s, -s], [-s, s, -s], [-s, -s, s], [s, -s, s], [s, s, s], [-s, s, s]];
      const edges = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
      const per = Math.floor(n / 12), extra = n - per * 12, pts = [];
      edges.forEach((e, k) => {
        const m = per + (k < extra ? 1 : 0);
        for (let i = 0; i < m; i++) {
          const f = (i + 0.5) / m, a = c[e[0]], b = c[e[1]];
          pts.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]);
        }
      });
      return { pts };
    }
    case 'spiral': {
      const r = layer.radius ?? 30, turns = layer.turns ?? 3, r0 = layer.innerRadius ?? r * 0.08, poly = [];
      for (let i = 0; i <= 900; i++) {
        const f = i / 900, a = f * turns * TAU, rr = r0 + (r - r0) * f;
        poly.push(map(rr * Math.cos(a), rr * Math.sin(a)));
      }
      return { pts: resampleClosedOrOpen(poly, n, false) };
    }
    case 'wave': {
      const [w, d] = layer.size || [60, 60];
      const amp = layer.amplitude ?? 5, wl = layer.wavelength ?? 30;
      const cols = Math.max(1, Math.round(Math.sqrt(n * (w / Math.max(d, 0.001))))), rows = Math.ceil(n / cols), pts = [];
      for (let i = 0; i < n; i++) {
        const c = i % cols, r = Math.floor(i / cols);
        const x = cols > 1 ? -w / 2 + (c / (cols - 1)) * w : 0;
        const z = rows > 1 ? -d / 2 + (r / (rows - 1)) * d : 0;
        pts.push([x, amp * Math.sin((TAU * Math.hypot(x, z)) / wl), z]);
      }
      return { pts };
    }
    case 'curve': {
      const size = layer.size ?? 40;
      const poly = curvePolyline(layer.curve || 'heart', size, layer);
      const remap = poly.map((p) => (plane === 'xy' ? p : map(p[0], p[1]).map((v, i) => v + (plane === 'xz' && i === 1 ? p[2] : 0))));
      const closed = layer.curve !== 'spiral';
      return { pts: thin(resampleClosedOrOpen(remap, n, closed)), thinned: true };
    }
    case 'text': {
      const pts = textPixels(layer.text ?? 'HELLO', layer.height ?? 14, layer.letterSpacing ?? 1, layer.density ?? 1).map((p) => map(p[0], p[1]));
      return { pts, fixed: true };
    }
    case 'path': {
      const raw = (layer.points || []).map((p) => (p.length === 2 ? map(p[0], p[1]) : p.slice()));
      return { pts: thin(resampleClosedOrOpen(raw, n, !!layer.closed)) };
    }
    case 'points': {
      const raw = (layer.points || []).map((p) => (p.length === 2 ? map(p[0], p[1]) : p.slice()));
      return { pts: raw, fixed: true };
    }
    default:
      return { pts: Array.from({ length: n }, () => [0, 0, 0]) };
  }
}

function rotateScale(pts, rot, scale) {
  const [rx, ry, rz] = (rot || [0, 0, 0]).map((d) => (d * Math.PI) / 180);
  const s = Array.isArray(scale) ? scale : [scale ?? 1, scale ?? 1, scale ?? 1];
  const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
  return pts.map(([x, y, z]) => {
    x *= s[0]; y *= s[1]; z *= s[2];
    let y1 = y * cx - z * sx, z1 = y * sx + z * cx; y = y1; z = z1;    // X
    let x1 = x * cy + z * sy; z1 = -x * sy + z * cy; x = x1; z = z1;    // Y
    x1 = x * cz - y * sz; y1 = x * sz + y * cz; x = x1; y = y1;         // Z
    return [x, y, z];
  });
}

// ---------- validation ----------
function vColor(c, path, E) {
  if (c === undefined) return;
  if (typeof c === 'string') { if (!isHex(c)) E(path, `"${c}" is not a hex colour like "#ff8800"`); return; }
  if (typeof c !== 'object' || c === null || Array.isArray(c)) return E(path, 'must be a hex string like "#ff8800" or a colour object with "mode"');
  if (!COLOR_MODES.includes(c.mode)) return E(path + '.mode', `must be one of ${COLOR_MODES.join(', ')}`);
  if (c.mode === 'solid' && !isHex(c.value)) E(path + '.value', 'must be a hex colour like "#ff8800"');
  if (c.mode === 'gradient') {
    if (!Array.isArray(c.stops) || c.stops.length < 2) E(path + '.stops', 'needs at least 2 hex colours');
    else c.stops.forEach((s, i) => { if (!isHex(s)) E(`${path}.stops[${i}]`, `"${s}" is not a hex colour`); });
  }
  if (c.mode === 'palette') {
    if (!Array.isArray(c.colors) || c.colors.length < 1) E(path + '.colors', 'needs at least 1 hex colour');
    else c.colors.forEach((s, i) => { if (!isHex(s)) E(`${path}.colors[${i}]`, `"${s}" is not a hex colour`); });
    if (c.by !== undefined && !['index', 'random', 'x', 'y', 'z', 'radial', 'angle'].includes(c.by)) E(path + '.by', 'must be index, random, x, y, z, radial or angle');
  }
  if ((c.mode === 'gradient' || c.mode === 'rainbow') && c.axis !== undefined && !AXES.includes(c.axis)) E(path + '.axis', `must be one of ${AXES.join(', ')}`);
  for (const k of ['cycles', 'speed', 'saturation']) if (c[k] !== undefined && !isNum(c[k])) E(`${path}.${k}`, 'must be a number');
}
function vEffect(e, path, E) {
  if (e === undefined) return;
  if (typeof e === 'string') { if (!EFFECTS.includes(e)) E(path, `must be one of ${EFFECTS.join(', ')}`); return; }
  if (typeof e !== 'object' || e === null) return E(path, 'must be an effect name or an object with "type"');
  if (!EFFECTS.includes(e.type)) E(path + '.type', `must be one of ${EFFECTS.join(', ')}`);
  for (const k of ['speed', 'amount']) if (e[k] !== undefined && !isNum(e[k])) E(`${path}.${k}`, 'must be a number');
  if (e.amount !== undefined && isNum(e.amount) && (e.amount < 0 || e.amount > 1)) E(path + '.amount', 'must be between 0 and 1');
  if (e.axis !== undefined && !AXES.includes(e.axis)) E(path + '.axis', `must be one of ${AXES.join(', ')}`);
}
function vMotion(m, path, E) {
  if (m === undefined) return;
  if (typeof m !== 'object' || m === null || Array.isArray(m)) return E(path, 'must be an object such as {"spin": 20}');
  const known = ['spin', 'axis', 'wave', 'breathe'];
  Object.keys(m).forEach((k) => { if (!known.includes(k)) E(`${path}.${k}`, `unknown motion "${k}" (use spin, axis, wave, breathe)`); });
  if (m.spin !== undefined && !isNum(m.spin)) E(path + '.spin', 'must be degrees per second (number)');
  if (m.axis !== undefined && !['x', 'y', 'z'].includes(m.axis)) E(path + '.axis', 'must be x, y or z');
  if (m.wave !== undefined) {
    if (typeof m.wave !== 'object' || m.wave === null) E(path + '.wave', 'must be {"amplitude", "wavelength", "speed"}');
    else for (const k of ['amplitude', 'wavelength', 'speed']) if (m.wave[k] !== undefined && !isNum(m.wave[k])) E(`${path}.wave.${k}`, 'must be a number');
  }
  if (m.breathe !== undefined) {
    if (typeof m.breathe !== 'object' || m.breathe === null) E(path + '.breathe', 'must be {"amount", "speed"}');
    else for (const k of ['amount', 'speed']) if (m.breathe[k] !== undefined && !isNum(m.breathe[k])) E(`${path}.breathe.${k}`, 'must be a number');
  }
}
const SHAPE_PARAMS = {
  pad: [], grid: ['size', 'cols', 'plane'], line: ['from', 'to'], circle: ['radius', 'arc', 'plane'], polygon: ['sides', 'radius', 'plane'],
  star: ['points', 'radius', 'innerRadius', 'plane'], disk: ['radius', 'plane'], sphere: ['radius'], torus: ['radius', 'tube', 'plane'],
  helix: ['radius', 'height', 'turns', 'strands'], cylinder: ['radius', 'height'], cone: ['radius', 'height'], cube: ['size'],
  spiral: ['radius', 'innerRadius', 'turns', 'plane'], wave: ['size', 'amplitude', 'wavelength'], curve: ['curve', 'size', 'plane', 'k', 'a', 'b', 'phase', 'turns', 'petals'],
  text: ['text', 'height', 'letterSpacing', 'density', 'plane'], path: ['points', 'closed', 'plane'], points: ['points', 'plane'],
};
const LAYER_COMMON = ['shape', 'count', 'center', 'rotate', 'scale', 'color', 'effect', 'motion', 'brightness', 'name'];

function vLayer(L, path, E, W) {
  if (typeof L !== 'object' || L === null || Array.isArray(L)) return E(path, 'must be an object with a "shape"');
  if (!SHAPES.includes(L.shape)) return E(path + '.shape', `"${L.shape}" is not a shape. Use one of: ${SHAPES.join(', ')}`);
  const allowed = new Set([...LAYER_COMMON, ...SHAPE_PARAMS[L.shape]]);
  Object.keys(L).forEach((k) => { if (!allowed.has(k)) W(`${path}.${k}`, `"${k}" is not used by shape "${L.shape}" and will be ignored`); });
  if (L.count !== undefined && !(Number.isInteger(L.count) && L.count >= 0)) E(path + '.count', 'must be a whole number ≥ 0');
  if (L.center !== undefined && !isVec(L.center)) E(path + '.center', 'must be [x, y, z] in metres');
  if (L.rotate !== undefined && !isVec(L.rotate)) E(path + '.rotate', 'must be [x, y, z] in degrees');
  if (L.scale !== undefined && !(isNum(L.scale) || isVec(L.scale))) E(path + '.scale', 'must be a number or [x, y, z]');
  if (L.brightness !== undefined && !(isNum(L.brightness) && L.brightness >= 0 && L.brightness <= 1)) E(path + '.brightness', 'must be between 0 and 1');
  if (L.plane !== undefined && !PLANES.includes(L.plane)) E(path + '.plane', 'must be "xy", "xz" or "yz"');
  for (const k of ['radius', 'height', 'tube', 'innerRadius', 'amplitude', 'wavelength', 'turns', 'arc']) {
    if (L[k] !== undefined && !(isNum(L[k]) && L[k] >= 0)) E(`${path}.${k}`, 'must be a number ≥ 0');
  }
  if (L.density !== undefined && !(Number.isInteger(L.density) && L.density >= 1 && L.density <= 4)) E(path + '.density', 'must be a whole number from 1 to 4');
  if (L.letterSpacing !== undefined && !isNum(L.letterSpacing)) E(path + '.letterSpacing', 'must be a number of pixel columns');
  for (const k of ['sides', 'points', 'strands', 'cols', 'petals']) {
    if (k === 'points' && (L.shape === 'path' || L.shape === 'points')) continue;
    if (L[k] !== undefined && !(Number.isInteger(L[k]) && L[k] >= 1)) E(`${path}.${k}`, 'must be a whole number ≥ 1');
  }
  if (L.shape === 'polygon' && L.sides !== undefined && L.sides < 3) E(path + '.sides', 'must be at least 3');
  if (L.shape === 'star' && L.points !== undefined && L.points < 3) E(path + '.points', 'must be at least 3');
  if (L.size !== undefined) {
    if (L.shape === 'grid' || L.shape === 'wave') { if (!(isVec(L.size, 2) && L.size.every((v) => v >= 0))) E(path + '.size', 'must be [width, height] in metres'); }
    else if (!(isNum(L.size) && L.size > 0)) E(path + '.size', 'must be a number > 0 (metres)');
  }
  if (L.shape === 'line') { for (const k of ['from', 'to']) if (L[k] !== undefined && !isVec(L[k])) E(`${path}.${k}`, 'must be [x, y, z]'); }
  if (L.shape === 'curve' && L.curve !== undefined && !CURVES.includes(L.curve)) E(path + '.curve', `must be one of ${CURVES.join(', ')}`);
  if (L.shape === 'text') {
    if (typeof L.text !== 'string' || !L.text.length) E(path + '.text', 'must be a non-empty string');
    else {
      const bad = [...new Set(L.text.toUpperCase().split('').filter((c) => !FONT[c]))];
      if (bad.length) W(path + '.text', `these characters are not in the font and show as spaces: ${bad.join(' ')} (supported: A-Z 0-9 space ! ? . , - ' : & + # and * for a heart)`);
    }
  }
  if (L.shape === 'path' || L.shape === 'points') {
    if (!Array.isArray(L.points) || L.points.length < (L.shape === 'path' ? 2 : 1)) E(path + '.points', `needs an array of [x, y] or [x, y, z] points (${L.shape === 'path' ? 'at least 2' : 'at least 1'})`);
    else L.points.forEach((p, i) => { if (!(isVec(p, 2) || isVec(p, 3))) E(`${path}.points[${i}]`, 'must be [x, y] or [x, y, z]'); });
  }
  vColor(L.color, path + '.color', E);
  vEffect(L.effect, path + '.effect', E);
  vMotion(L.motion, path + '.motion', E);
}

export function validate(show) {
  const errors = [], warnings = [];
  const E = (path, msg) => errors.push({ path, msg });
  const W = (path, msg) => warnings.push({ path, msg });
  if (typeof show !== 'object' || show === null || Array.isArray(show)) { E('(root)', 'the show must be a JSON object'); return { errors, warnings }; }
  if (show.format !== FORMAT) E('format', `must be exactly "${FORMAT}"`);
  if (typeof show.title !== 'string' || !show.title.trim()) E('title', 'must be a non-empty string');
  if (!Number.isInteger(show.drones) || show.drones < LIMITS.minDrones || show.drones > LIMITS.maxDrones) E('drones', `must be a whole number from ${LIMITS.minDrones} to ${LIMITS.maxDrones}`);
  const topKnown = ['format', 'title', 'author', 'description', 'drones', 'seed', 'music', 'parking', 'scenes', 'environment'];
  Object.keys(show).forEach((k) => { if (!topKnown.includes(k)) W(k, `"${k}" is not part of the format and will be ignored`); });
  if (show.seed !== undefined && !Number.isInteger(show.seed)) E('seed', 'must be a whole number');
  if (show.music !== undefined) {
    const m = show.music;
    if (typeof m !== 'object' || m === null) E('music', 'must be an object');
    else {
      if (m.bpm !== undefined && !(isNum(m.bpm) && m.bpm > 0)) E('music.bpm', 'must be a number > 0');
      if (m.offset !== undefined && !isNum(m.offset)) E('music.offset', 'must be a number of seconds');
      if (m.cues !== undefined) {
        if (!Array.isArray(m.cues)) E('music.cues', 'must be an array of {"t": seconds, "label": "text"}');
        else m.cues.forEach((c, i) => { if (!c || !isNum(c.t) || c.t < 0) E(`music.cues[${i}].t`, 'must be a number of seconds ≥ 0'); });
      }
    }
  }
  if (show.environment !== undefined && !ENVIRONMENTS.includes(show.environment)) W('environment', `unknown place "${show.environment}"; use one of ${ENVIRONMENTS.join(', ')}`);
  if (show.parking !== undefined) {
    if (typeof show.parking !== 'object' || show.parking === null) E('parking', 'must be an object');
    else if (show.parking.center !== undefined && !isVec(show.parking.center)) E('parking.center', 'must be [x, y, z]');
  }
  if (!Array.isArray(show.scenes) || !show.scenes.length) { E('scenes', 'must be a non-empty array'); return { errors, warnings }; }
  const sceneKnown = ['name', 'transition', 'hold', 'easing', 'assign', 'stagger', 'formation', 'layers', 'color', 'effect', 'motion'];
  show.scenes.forEach((s, i) => {
    const p = `scenes[${i}]`;
    if (typeof s !== 'object' || s === null || Array.isArray(s)) return E(p, 'must be an object');
    Object.keys(s).forEach((k) => { if (!sceneKnown.includes(k)) W(`${p}.${k}`, `"${k}" is not a scene field and will be ignored`); });
    if (s.transition !== undefined && !(isNum(s.transition) && s.transition >= 0)) E(p + '.transition', 'must be seconds ≥ 0');
    if (s.hold !== undefined && !(isNum(s.hold) && s.hold >= 0)) E(p + '.hold', 'must be seconds ≥ 0');
    if (s.easing !== undefined && !EASINGS.includes(s.easing)) E(p + '.easing', `must be one of ${EASINGS.join(', ')}`);
    if (s.assign !== undefined && !['auto', 'keep'].includes(s.assign)) E(p + '.assign', 'must be "auto" or "keep"');
    if (s.stagger !== undefined) {
      const st = s.stagger;
      if (typeof st !== 'object' || st === null) E(p + '.stagger', 'must be {"by": "...", "amount": seconds}');
      else {
        if (!['x', 'y', 'z', 'radial', 'index', 'random'].includes(st.by)) E(p + '.stagger.by', 'must be x, y, z, radial, index or random');
        if (!(isNum(st.amount) && st.amount >= 0)) E(p + '.stagger.amount', 'must be seconds ≥ 0');
        else if (isNum(s.transition ?? 6) && st.amount >= (s.transition ?? 6)) E(p + '.stagger.amount', 'must be shorter than the scene\'s transition');
      }
    }
    const hasF = s.formation !== undefined, hasL = s.layers !== undefined;
    if (hasF === hasL) E(p, 'needs exactly one of "formation" (one shape) or "layers" (an array of shapes)');
    if (hasF) vLayer(s.formation, p + '.formation', E, W);
    if (hasL) {
      if (!Array.isArray(s.layers) || !s.layers.length) E(p + '.layers', 'must be a non-empty array');
      else {
        s.layers.forEach((L, j) => vLayer(L, `${p}.layers[${j}]`, E, W));
        if (s.layers.some((L) => L && L.shape === 'pad')) E(p + '.layers', '"pad" can only be used as a scene\'s single "formation"');
        const fixed = s.layers.reduce((a, L) => a + (L && Number.isInteger(L.count) ? L.count : 0), 0);
        if (Number.isInteger(show.drones) && fixed > show.drones) E(p + '.layers', `the layer counts add up to ${fixed}, more than the show's ${show.drones} drones`);
      }
    }
    vColor(s.color, p + '.color', E);
    vEffect(s.effect, p + '.effect', E);
    vMotion(s.motion, p + '.motion', E);
  });
  return { errors, warnings };
}

// ---------- compile ----------
function padPoints(n) {
  const cols = Math.ceil(Math.sqrt(n)), rows = Math.ceil(n / cols), s = LIMITS.padSpacing, pts = [];
  for (let i = 0; i < n; i++) {
    const c = i % cols, r = Math.floor(i / cols);
    pts.push([(c - (cols - 1) / 2) * s, 0, (r - (rows - 1) / 2) * s]);
  }
  return pts;
}
// Unused drones wait with their lights off on a grid behind the lit formation.
function parkingPoints(n, park, lit, meta) {
  let center = park && park.center;
  if (!center) {
    let zMin = Infinity, yLo = Infinity, yHi = -Infinity;
    lit.forEach((p, i) => {
      // a spinning or breathing layer sweeps further than its resting points, so park clear of that too
      const m = meta && meta[i] && meta[i].motion, c = meta && meta[i] && meta[i].center;
      let z = p[2], y0 = p[1], y1 = p[1];
      if (m && c) {
        const g = 1 + Math.abs((m.breathe && (m.breathe.amount ?? 0.15)) || 0);
        const dx = (p[0] - c[0]) * g, dy = (p[1] - c[1]) * g, dz = (p[2] - c[2]) * g;
        z = c[2] + dz; y0 = y1 = c[1] + dy;
        if (m.spin) {
          const ax = m.axis || 'y';
          if (ax === 'y') z = c[2] - Math.hypot(dx, dz);
          else if (ax === 'x') { const r = Math.hypot(dy, dz); z = c[2] - r; y0 = c[1] - r; y1 = c[1] + r; }
          else { const r = Math.hypot(dx, dy); y0 = c[1] - r; y1 = c[1] + r; }
        }
        if (m.wave) { const A = Math.abs(m.wave.amplitude ?? 3) * 2; y0 -= A; y1 += A; }
        z = Math.min(z, p[2]);
      }
      zMin = Math.min(zMin, z); yLo = Math.min(yLo, y0); yHi = Math.max(yHi, y1);
    });
    center = lit.length ? [0, Math.max(25, (yLo + yHi) / 2), zMin - 12] : [0, 35, -40];
  }
  const cols = Math.max(1, Math.ceil(Math.sqrt(n * 3))), s = 3, pts = [];
  const rows = Math.ceil(n / cols);
  for (let i = 0; i < n; i++) {
    const c = i % cols, r = Math.floor(i / cols);
    pts.push([center[0] + (c - (cols - 1) / 2) * s, center[1] + (r - (rows - 1) / 2) * s, center[2]]);
  }
  return pts;
}

function colorFn(spec, R) {
  // returns (u, idx, n, local, t) => [r, g, b]; u: 0..1 along axis
  if (spec === undefined) spec = '#ffffff';
  if (typeof spec === 'string') { const c = hexToRgb(spec); return { fn: () => c, animated: false }; }
  const axis = spec.axis || 'y';
  if (spec.mode === 'solid') { const c = hexToRgb(spec.value); return { fn: () => c, animated: false }; }
  if (spec.mode === 'gradient') {
    const stops = spec.stops.map(hexToRgb);
    return { axis, animated: false, fn: (u) => {
      const x = clamp(u, 0, 1) * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(x)), f = x - i;
      return [0, 1, 2].map((k) => stops[i][k] + (stops[i + 1][k] - stops[i][k]) * f);
    } };
  }
  if (spec.mode === 'rainbow') {
    const cycles = spec.cycles ?? 1, speed = spec.speed ?? 0, sat = spec.saturation ?? 1;
    return { axis, animated: speed !== 0, fn: (u, i, n, t) => hsv(u * cycles + t * speed, sat, 1) };
  }
  if (spec.mode === 'palette') {
    const cols = spec.colors.map(hexToRgb), by = spec.by || 'index';
    const r = rng(9137);
    const randIdx = [];
    return { axis: by === 'index' || by === 'random' ? 'index' : by, animated: false, fn: (u, i) => {
      if (by === 'index') return cols[i % cols.length];
      if (by === 'random') { if (randIdx[i] === undefined) randIdx[i] = Math.floor(r() * cols.length); return cols[randIdx[i]]; }
      return cols[Math.min(cols.length - 1, Math.floor(clamp(u, 0, 0.9999) * cols.length))];
    } };
  }
  return { fn: () => [1, 1, 1], animated: false };
}
const EFFECT_ID = { none: 0, twinkle: 1, pulse: 2, chase: 3, strobe: 4, sparkle: 5 };
function normEffect(e) {
  if (!e) return { type: 'none', speed: 1, amount: 0.6, axis: 'index' };
  if (typeof e === 'string') return { type: e, speed: 1, amount: 0.6, axis: 'index' };
  return { type: e.type, speed: e.speed ?? 1, amount: e.amount ?? 0.6, axis: e.axis || 'index' };
}

function axisValues(pts, axis, center) {
  // returns 0..1 parameter per point along an axis
  const n = pts.length;
  if (axis === 'index') return pts.map((_, i) => (n > 1 ? i / (n - 1) : 0));
  let vals;
  if (axis === 'radial') vals = pts.map((p) => Math.hypot(p[0] - center[0], p[1] - center[1], p[2] - center[2]));
  else if (axis === 'angle') vals = pts.map((p) => (Math.atan2(p[1] - center[1], p[0] - center[0]) / TAU + 1) % 1);
  else { const k = { x: 0, y: 1, z: 2 }[axis] ?? 1; vals = pts.map((p) => p[k]); }
  if (axis === 'angle') return vals;
  let lo = Infinity, hi = -Infinity;
  for (const v of vals) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const span = hi - lo || 1;
  return vals.map((v) => (v - lo) / span);
}

// Pairwise-exchange (2-opt) assignment minimising the sum of squared distances.
// A 2-opt-stable assignment with straight, synchronised moves keeps drones apart
// (the same idea used by real swarm planners), so most shows fly without conflicts.
export function assign(start, targets) {
  const n = start.length;
  const order = new Int32Array(n); // order[i] = target index for drone i
  // initial guess: sort both sets by a projection, then pair them up
  const key = (p) => p[1] * 1.0 + p[0] * 0.013 + p[2] * 0.0007;
  const si = [...Array(n).keys()].sort((a, b) => key(start[a]) - key(start[b]));
  const ti = [...Array(n).keys()].sort((a, b) => key(targets[a]) - key(targets[b]));
  for (let k = 0; k < n; k++) order[si[k]] = ti[k];
  const sx = new Float64Array(n), sy = new Float64Array(n), sz = new Float64Array(n);
  const tx = new Float64Array(n), ty = new Float64Array(n), tz = new Float64Array(n);
  for (let i = 0; i < n; i++) { sx[i] = start[i][0]; sy[i] = start[i][1]; sz[i] = start[i][2]; tx[i] = targets[i][0]; ty[i] = targets[i][1]; tz[i] = targets[i][2]; }
  // Swapping targets of i and j changes the cost by 2 * (s_i - s_j) · (t_i - t_j); swap when that is positive.
  for (let pass = 0; pass < 200; pass++) {
    let swaps = 0;
    for (let i = 0; i < n; i++) {
      let a = order[i];
      for (let j = i + 1; j < n; j++) {
        const b = order[j];
        const gain = (sx[i] - sx[j]) * (tx[a] - tx[b]) + (sy[i] - sy[j]) * (ty[a] - ty[b]) + (sz[i] - sz[j]) * (tz[a] - tz[b]);
        if (gain < -1e-9) { order[i] = b; order[j] = a; a = b; swaps++; }
      }
    }
    if (!swaps) break;
  }
  return order;
}

function motionOffset(p, m, center, tau) {
  if (!m || tau <= 0) return p;
  let [x, y, z] = [p[0] - center[0], p[1] - center[1], p[2] - center[2]];
  if (m.breathe) {
    const s = 1 + (m.breathe.amount ?? 0.15) * Math.sin(TAU * (m.breathe.speed ?? 0.25) * tau);
    x *= s; y *= s; z *= s;
  }
  if (m.spin) {
    const a = (m.spin * Math.PI / 180) * tau, c = Math.cos(a), s = Math.sin(a), ax = m.axis || 'y';
    if (ax === 'y') { const nx = x * c + z * s; z = -x * s + z * c; x = nx; }
    else if (ax === 'x') { const ny = y * c - z * s; z = y * s + z * c; y = ny; }
    else { const nx = x * c - y * s; y = x * s + y * c; x = nx; }
  }
  if (m.wave) {
    const A = m.wave.amplitude ?? 3, wl = m.wave.wavelength ?? 30, sp = m.wave.speed ?? 0.5;
    const k = TAU / wl, d = p[0] - center[0];
    y += A * (Math.sin(k * d - TAU * sp * tau) - Math.sin(k * d));
  }
  return [x + center[0], y + center[1], z + center[2]];
}

export function compile(show) {
  const v = validate(show);
  if (v.errors.length) return { ok: false, errors: v.errors, warnings: v.warnings };
  const warnings = v.warnings.slice();
  const N = show.drones;
  const R = rng(show.seed ?? 12345);
  const scenes = show.scenes.slice();
  const pad = padPoints(N);
  const lastIsPad = scenes[scenes.length - 1].formation && scenes[scenes.length - 1].formation.shape === 'pad';
  if (!lastIsPad) {
    scenes.push({ name: 'Landing (added)', formation: { shape: 'pad' }, transition: 0, hold: 2, color: '#ffffff', _auto: true });
    warnings.push({ path: 'scenes', msg: 'The show did not end on the launch pad, so a landing scene was added. End with {"formation": {"shape": "pad"}} to control it.' });
  }

  // Build each scene's target list (drone-independent), colours and effects per target.
  const built = scenes.map((s, si) => {
    const layers = s.formation ? [s.formation] : s.layers;
    if (layers[0].shape === 'pad') {
      const col = colorFn(s.formation.color ?? s.color ?? '#ffffff', R);
      const eff = normEffect(s.formation.effect ?? s.effect);
      const bright = s.formation.brightness ?? 0.55;
      return { targets: pad.map((p) => p.slice()), lit: pad.map(() => true), meta: pad.map((p, i) => ({ col, eff, bright, layer: 0, center: [0, 0, 0], motion: null, u: axisValues(pad, col.axis || 'y', [0, 0, 0])[i] })) };
    }
    // allocate drones to layers
    let fixedSum = 0, open = 0;
    for (const L of layers) { if (Number.isInteger(L.count)) fixedSum += L.count; else open++; }
    const rest = Math.max(0, N - fixedSum);
    const counts = layers.map((L) => (Number.isInteger(L.count) ? L.count : 0));
    let k = 0;
    layers.forEach((L, j) => { if (!Number.isInteger(L.count)) { counts[j] = Math.floor(rest / open) + (k < rest % open ? 1 : 0); k++; } });
    const targets = [], lit = [], meta = [];
    layers.forEach((L, j) => {
      const want = counts[j];
      if (!want) return;
      const g = generate(L, want, R);
      let pts = g.pts;
      if (g.fixed) {
        if (pts.length > want) {
          if (L.shape === 'text') warnings.push({ path: `scenes[${si}]`, msg: `text "${L.text}" needs ${pts.length} drones but its layer has ${want}; some pixels are missing` });
          const step = pts.length / want; pts = Array.from({ length: want }, (_, i) => pts[Math.floor(i * step)]);
        }
      }
      const center = L.center || DEFAULT_CENTER;
      pts = rotateScale(pts, L.rotate, L.scale).map((p) => [p[0] + center[0], p[1] + center[1], p[2] + center[2]]);
      const col = colorFn(L.color ?? s.color ?? '#ffffff', R);
      const eff = normEffect(L.effect ?? s.effect);
      const motion = L.motion ?? s.motion ?? null;
      const bright = L.brightness ?? 1;
      const us = axisValues(pts, col.axis || 'y', center);
      const effU = axisValues(pts, eff.axis || 'index', center);
      pts.forEach((p, i) => { targets.push(p); lit.push(true); meta.push({ col, eff, bright, layer: j, center, motion, u: us[i], eu: effU[i], li: i, ln: pts.length }); });
    });
    // unused drones park dark
    const spare = N - targets.length;
    if (spare > 0) {
      parkingPoints(spare, show.parking, targets, meta).forEach((p) => { targets.push(p); lit.push(false); meta.push({ col: colorFn('#000000'), eff: normEffect(), bright: 0, layer: -1, center: p, motion: null, u: 0, eu: 0 }); });
    }
    return { targets, lit, meta };
  });

  // Timeline: preflight on the pad, then each scene's transition + hold.
  const preflight = 3;
  const segs = [];
  let t = preflight;
  let cur = pad.map((p) => p.slice());
  // per-drone state arrays per scene
  const plan = [];
  let prevOrder = Int32Array.from({ length: N }, (_, i) => i);
  built.forEach((b, si) => {
    const s = scenes[si];
    // "keep": each drone takes the same slot number it had in the previous scene
    const order = s.assign === 'keep' ? Int32Array.from(prevOrder) : assign(cur, b.targets);
    prevOrder = order;
    const goal = new Float32Array(N * 3), color = new Float32Array(N * 3), bright = new Float32Array(N), eff = new Uint8Array(N);
    const effSpeed = new Float32Array(N), effAmt = new Float32Array(N), effU = new Float32Array(N), seedv = new Float32Array(N);
    const dark = new Uint8Array(N);
    const metas = new Array(N);
    for (let i = 0; i < N; i++) {
      const ti = order[i], m = b.meta[ti], p = b.targets[ti];
      goal[i * 3] = p[0]; goal[i * 3 + 1] = p[1]; goal[i * 3 + 2] = p[2];
      const c = m.col.fn(m.u, m.li ?? ti, m.ln ?? N, 0);
      color[i * 3] = c[0]; color[i * 3 + 1] = c[1]; color[i * 3 + 2] = c[2];
      bright[i] = b.lit[ti] ? m.bright : 0; dark[i] = b.lit[ti] ? 0 : 1;
      eff[i] = EFFECT_ID[m.eff.type] || 0; effSpeed[i] = m.eff.speed; effAmt[i] = m.eff.amount; effU[i] = m.eu ?? 0;
      seedv[i] = R();
      metas[i] = m;
    }
    const trans = s._auto ? autoLandingTime(cur) : (s.transition ?? 6);
    const hold = s.hold ?? 4;
    // stagger delays
    const delay = new Float32Array(N);
    if (s.stagger && s.stagger.amount > 0) {
      const by = s.stagger.by;
      let us;
      if (by === 'random') us = Array.from({ length: N }, () => R());
      else {
        const pts = Array.from({ length: N }, (_, i) => [goal[i * 3], goal[i * 3 + 1], goal[i * 3 + 2]]);
        us = axisValues(pts, by, [0, 60, 0]);
      }
      for (let i = 0; i < N; i++) delay[i] = (s.stagger.reverse ? 1 - us[i] : us[i]) * s.stagger.amount;
    }
    const startPos = Float32Array.from(cur.flat());
    const animatedColor = metas.some((m) => m.col.animated);
    const entry = {
      index: si, name: s.name || `Scene ${si + 1}`, t0: t, t1: t + trans, t2: t + trans + hold,
      transition: trans, hold, easing: s.easing || DEFAULT_EASING, stagger: s.stagger && s.stagger.amount > 0 ? s.stagger.amount : 0,
      start: startPos, goal, color, bright, eff, effSpeed, effAmt, effU, seed: seedv, delay, dark, metas, animatedColor, auto: !!s._auto,
      hasMotion: metas.some((m) => m.motion),
    };
    plan.push(entry);
    // end-of-hold positions become the next start
    const next = [];
    for (let i = 0; i < N; i++) next.push(holdPos(entry, i, hold));
    cur = next;
    t = entry.t2;
  });
  const duration = t + 2;
  const compiled = { ok: true, show, N, plan, pad, duration, preflight, warnings, errors: [] };
  return compiled;
}

function autoLandingTime(cur) {
  let worst = 0;
  for (const p of cur) worst = Math.max(worst, Math.abs(p[1]) / (LIMITS.maxVertical / 1.571 * 0.9), Math.hypot(p[0], p[2]) / (LIMITS.maxSpeed / 1.571 * 0.9));
  return Math.max(10, Math.ceil(worst));
}

function holdPos(e, i, tau) {
  const p = [e.goal[i * 3], e.goal[i * 3 + 1], e.goal[i * 3 + 2]];
  const m = e.metas[i];
  if (!m.motion || e.dark[i]) return p;
  return motionOffset(p, m.motion, m.center, tau);
}

function findScene(c, t) {
  const P = c.plan;
  if (t < P[0].t0) return -1;
  let lo = 0, hi = P.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (P[mid].t0 <= t) lo = mid; else hi = mid - 1; }
  return lo;
}

// Fill pos (N*3) and col (N*3, linear rgb * brightness) for time t.
export function sample(c, t, pos, col, info) {
  const N = c.N, si = findScene(c, t);
  if (si < 0) {
    for (let i = 0; i < N; i++) {
      pos[i * 3] = c.pad[i][0]; pos[i * 3 + 1] = c.pad[i][1]; pos[i * 3 + 2] = c.pad[i][2];
      const b = 0.25 * clamp(t / c.preflight, 0, 1);
      if (col) { col[i * 3] = b; col[i * 3 + 1] = b; col[i * 3 + 2] = b; }
    }
    if (info) { info.scene = -1; info.name = 'Preflight'; info.phase = 'ready'; }
    return;
  }
  const e = c.plan[si], prev = si > 0 ? c.plan[si - 1] : null;
  const fe = ease[e.easing] || ease[DEFAULT_EASING];
  const inTrans = t < e.t1;
  const tau = t - e.t1;
  if (info) { info.scene = si; info.name = e.name; info.phase = inTrans ? 'moving' : 'holding'; info.progress = inTrans ? (t - e.t0) / Math.max(e.transition, 1e-6) : tau / Math.max(e.hold, 1e-6); }
  const D = Math.max(e.transition - e.stagger, 1e-6);
  for (let i = 0; i < N; i++) {
    let x, y, z, f = 1;
    if (inTrans) {
      const u = clamp((t - e.t0 - e.delay[i]) / D, 0, 1);
      f = fe(u);
      x = e.start[i * 3] + (e.goal[i * 3] - e.start[i * 3]) * f;
      y = e.start[i * 3 + 1] + (e.goal[i * 3 + 1] - e.start[i * 3 + 1]) * f;
      z = e.start[i * 3 + 2] + (e.goal[i * 3 + 2] - e.start[i * 3 + 2]) * f;
    } else if (e.hasMotion) {
      const p = holdPos(e, i, tau); x = p[0]; y = p[1]; z = p[2];
    } else { x = e.goal[i * 3]; y = e.goal[i * 3 + 1]; z = e.goal[i * 3 + 2]; }
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    if (!col) continue;
    // colour: cross-fade from the previous scene's light during the move
    let r = e.color[i * 3], g = e.color[i * 3 + 1], b = e.color[i * 3 + 2];
    if (e.animatedColor && !e.dark[i]) {
      const m = e.metas[i];
      if (m.col.animated) { const cc = m.col.fn(m.u, m.li ?? i, m.ln ?? N, t); r = cc[0]; g = cc[1]; b = cc[2]; }
    }
    let br = e.bright[i] * effect(e, i, t, tau);
    if (inTrans && f < 1) {
      let pr = 0.25, pg = 0.25, pb = 0.25, pbr = 1;
      if (prev) {
        pr = prev.color[i * 3]; pg = prev.color[i * 3 + 1]; pb = prev.color[i * 3 + 2];
        pbr = prev.bright[i];
      }
      // dark drones fade out at the start of the move and in at the end
      r = pr + (r - pr) * f; g = pg + (g - pg) * f; b = pb + (b - pb) * f;
      br = pbr + (br - pbr) * f;
    }
    col[i * 3] = r * br; col[i * 3 + 1] = g * br; col[i * 3 + 2] = b * br;
  }
}

function effect(e, i, t, tau) {
  const type = e.eff[i];
  if (!type) return 1;
  const sp = e.effSpeed[i], amt = e.effAmt[i], sd = e.seed[i];
  switch (type) {
    case 1: { // twinkle
      const w = 0.5 + 0.5 * Math.sin(TAU * (sp * (0.6 + sd) * t + sd * 7));
      return 1 - amt * w * w;
    }
    case 2: return 1 - amt * (0.5 + 0.5 * Math.sin(TAU * sp * t)); // pulse
    case 3: { // chase: a bright band travels along the axis
      const ph = ((e.effU[i] - sp * t * 0.25) % 1 + 1) % 1;
      const band = Math.exp(-((Math.min(ph, 1 - ph)) ** 2) / 0.006);
      return 1 - amt + amt * band;
    }
    case 4: return Math.sin(TAU * sp * 2 * t + sd * 0.5) > 0 ? 1 : 1 - amt; // strobe
    case 5: { // sparkle: brief flashes over a dimmed base
      const k = Math.floor(t * sp * 6 + sd * 50), h = Math.sin(k * 12.9898 + i * 78.233) * 43758.5453;
      const r = h - Math.floor(h);
      return r > 0.93 ? 2.2 : 1 - amt * 0.5;
    }
  }
  return 1;
}

// ---------- safety checks: speed, spacing, bounds ----------
export function check(c, opts = {}) {
  const g = checkSteps(c, opts);
  for (;;) { const r = g.next(); if (r.done) return r.value; }
}

// Same as check(), but gives the page a breather every few milliseconds. onProgress gets 0..1.
export function checkAsync(c, opts = {}, onProgress) {
  const g = checkSteps(c, opts);
  return new Promise((resolve, reject) => {
    const step = () => {
      try {
        const end = performance.now() + 12;
        for (;;) {
          const r = g.next();
          if (r.done) { resolve(r.value); return; }
          if (onProgress) onProgress(r.value);
          if (performance.now() > end) break;
        }
        setTimeout(step, 0);
      } catch (e) { reject(e); }
    };
    step();
  });
}

function* checkSteps(c, opts = {}) {
  const N = c.N, dt = opts.dt ?? 0.1;
  const pos = new Float32Array(N * 3), prevPos = new Float32Array(N * 3);
  const issues = [];
  const perScene = new Map();
  const bucket = (si) => {
    if (!perScene.has(si)) perScene.set(si, { scene: si, name: si < 0 ? 'Preflight' : c.plan[si].name, speed: 0, speedT: 0, speedN: new Set(), vert: 0, vertT: 0, vertN: new Set(), close: Infinity, closeT: 0, closeN: 0, high: 0, far: 0 });
    return perScene.get(si);
  };
  sample(c, 0, prevPos);
  const cell = LIMITS.minSpacing;
  const grid = new Map();
  for (let t = dt; t <= c.duration + 1e-9; t += dt) {
    sample(c, t, pos);
    const si = findScene(c, t - dt * 0.5);
    const B = bucket(si);
    grid.clear();
    for (let i = 0; i < N; i++) {
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      const dx = x - prevPos[i * 3], dy = y - prevPos[i * 3 + 1], dz = z - prevPos[i * 3 + 2];
      const sp = Math.hypot(dx, dy, dz) / dt, vs = Math.abs(dy) / dt;
      if (sp > LIMITS.maxSpeed + 0.05) { B.speedN.add(i); if (sp > B.speed) { B.speed = sp; B.speedT = t; } }
      if (vs > LIMITS.maxVertical + 0.05) { B.vertN.add(i); if (vs > B.vert) { B.vert = vs; B.vertT = t; } }
      if (y > LIMITS.ceiling) B.high = Math.max(B.high, y);
      if (y < -0.01) B.low = Math.min(B.low ?? 0, y);
      const rr = Math.hypot(x, z); if (rr > LIMITS.radius) B.far = Math.max(B.far, rr);
      if (y < 0.5) continue; // on the pad
      const kx = Math.floor(x / cell), ky = Math.floor(y / cell), kz = Math.floor(z / cell);
      for (let a = -1; a <= 1; a++) for (let b2 = -1; b2 <= 1; b2++) for (let d = -1; d <= 1; d++) {
        const list = grid.get((kx + a) * 73856093 ^ (ky + b2) * 19349663 ^ (kz + d) * 83492791);
        if (!list) continue;
        for (const j of list) {
          const dd = Math.hypot(x - pos[j * 3], y - pos[j * 3 + 1], z - pos[j * 3 + 2]);
          if (dd < LIMITS.minSpacing - 1e-3) { B.closeN++; if (dd < B.close) { B.close = dd; B.closeT = t; } }
        }
      }
      const key = kx * 73856093 ^ ky * 19349663 ^ kz * 83492791;
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push(i);
    }
    prevPos.set(pos);
    yield t / c.duration;
  }
  // Formation spacing: neighbours closer than ~2.2 m tend to brush past each other mid-move.
  c.plan.forEach((e, si) => {
    const pts = [];
    for (let i = 0; i < N; i++) if (!e.dark[i] && e.goal[i * 3 + 1] > 0.5) pts.push([e.goal[i * 3], e.goal[i * 3 + 1], e.goal[i * 3 + 2]]);
    const d = minPairDistance(pts);
    e.spacing = d;
    if (d < LIMITS.minSpacing) issues.push({ kind: 'spacing', scene: si, t: e.t1, msg: `Scene ${si + 1} "${e.name}": the formation itself puts drones ${d.toFixed(2)} m apart (minimum ${LIMITS.minSpacing} m). Make it bigger or give it fewer drones.` });
    else if (d < 2.1) issues.push({ kind: 'tight', scene: si, t: e.t1, level: 'note', msg: `Scene ${si + 1} "${e.name}": neighbours are ${d.toFixed(2)} m apart in the formation. Around 2.2 m or more keeps moves clear.` });
  });
  const fmt = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
  for (const B of [...perScene.values()].sort((a, b) => a.scene - b.scene)) {
    const where = B.scene >= 0 ? `Scene ${B.scene + 1} "${B.name}"` : B.name;
    if (B.speedN.size) issues.push({ kind: 'speed', scene: B.scene, t: B.speedT, msg: `${where}: ${B.speedN.size} drone${B.speedN.size > 1 ? 's fly' : ' flies'} faster than ${LIMITS.maxSpeed} m/s (top ${B.speed.toFixed(1)} m/s at ${fmt(B.speedT)}). Lengthen this scene's "transition".` });
    if (B.vertN.size) issues.push({ kind: 'vertical', scene: B.scene, t: B.vertT, msg: `${where}: ${B.vertN.size} drone${B.vertN.size > 1 ? 's climb or descend' : ' climbs or descends'} faster than ${LIMITS.maxVertical} m/s (top ${B.vert.toFixed(1)} m/s at ${fmt(B.vertT)}). Lengthen this scene's "transition".` });
    if (B.closeN) issues.push({ kind: 'spacing', scene: B.scene, t: B.closeT, msg: `${where}: drones come within ${B.close.toFixed(2)} m of each other at ${fmt(B.closeT)} (minimum is ${LIMITS.minSpacing} m). Make the shape bigger, use fewer drones in it, or use "assign": "auto" without stagger.` });
    if (B.high) issues.push({ kind: 'bounds', scene: B.scene, t: 0, msg: `${where}: drones reach ${B.high.toFixed(0)} m, above the ${LIMITS.ceiling} m ceiling.` });
    if (B.low) issues.push({ kind: 'bounds', scene: B.scene, t: 0, msg: `${where}: drones go ${(-B.low).toFixed(1)} m below the ground. Raise the "center".` });
    if (B.far) issues.push({ kind: 'bounds', scene: B.scene, t: 0, msg: `${where}: drones fly ${B.far.toFixed(0)} m from the pad, beyond the ${LIMITS.radius} m limit.` });
  }
  return issues;
}

export function minPairDistance(pts) {
  if (pts.length < 2) return Infinity;
  const cell = 3, grid = new Map(), key = (a, b, c) => a * 73856093 ^ b * 19349663 ^ c * 83492791;
  let best = Infinity;
  for (const p of pts) {
    const kx = Math.floor(p[0] / cell), ky = Math.floor(p[1] / cell), kz = Math.floor(p[2] / cell);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
      for (const q of grid.get(key(kx + a, ky + b, kz + c)) || []) best = Math.min(best, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
    }
    const k = key(kx, ky, kz); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(p);
  }
  return best === Infinity ? cell : best;
}

export function formatTime(t) {
  t = Math.max(0, t);
  return `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
}
