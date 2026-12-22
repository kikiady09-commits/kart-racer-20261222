// Lantern Bay circuit geometry: a closed Catmull-Rom spline through hand-placed
// control points on a coastal island at dusk. Everything else (rendering, AI,
// lap counting, the minimap) reads from the sampled centreline built here.

export const WORLD = { w: 2800, h: 2000 };
export const TRACK_HALF = 86;          // half the asphalt width, world px
export const TOTAL_LAPS = 3;

// The bay loop: start/finish on the harbour straight (bottom left), up the
// cliff climb, across the lantern market, down through the pine esses and
// back along the beach. Points are ordered in racing direction.
const CONTROL = [
  [520, 1520], [470, 1120], [600, 760], [920, 520], [1280, 560],
  [1560, 400], [1960, 430], [2280, 640], [2330, 980], [2080, 1260],
  [2320, 1540], [1980, 1740], [1560, 1580], [1240, 1760], [880, 1660],
];

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return [
    0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

// Sample the spline densely and precompute tangent / normal / arc length so
// progress tracking is a cheap local search instead of a global scan.
export function buildTrack() {
  const pts = [];
  const n = CONTROL.length;
  const per = 48;
  for (let i = 0; i < n; i++) {
    const p0 = CONTROL[(i - 1 + n) % n], p1 = CONTROL[i];
    const p2 = CONTROL[(i + 1) % n], p3 = CONTROL[(i + 2) % n];
    for (let j = 0; j < per; j++) pts.push(catmull(p0, p1, p2, p3, j / per));
  }
  const m = pts.length;
  const samples = [];
  let length = 0;
  for (let i = 0; i < m; i++) {
    const [x, y] = pts[i];
    const [nx, ny] = pts[(i + 1) % m];
    const [px, py] = pts[(i - 1 + m) % m];
    let tx = nx - px, ty = ny - py;
    const tl = Math.hypot(tx, ty) || 1;
    tx /= tl; ty /= tl;
    if (i > 0) length += Math.hypot(x - pts[i - 1][0], y - pts[i - 1][1]);
    samples.push({ x, y, tx, ty, nx: -ty, ny: tx, s: length, angle: Math.atan2(ty, tx) });
  }
  const total = length + Math.hypot(pts[0][0] - pts[m - 1][0], pts[0][1] - pts[m - 1][1]);
  return { samples, total, count: m };
}

// Point at arc-length distance `s` (wraps), shifted sideways by `lat`.
export function pointAt(track, s, lat = 0) {
  const wrapped = ((s % track.total) + track.total) % track.total;
  const sm = track.samples;
  // binary search on cumulative length
  let lo = 0, hi = sm.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (sm[mid].s <= wrapped) lo = mid; else hi = mid - 1;
  }
  const a = sm[lo], b = sm[(lo + 1) % sm.length];
  const segLen = ((b.s - a.s) + track.total) % track.total || 1;
  const f = Math.min(1, (wrapped - a.s) / segLen);
  const x = a.x + (b.x - a.x) * f, y = a.y + (b.y - a.y) * f;
  return { x: x + a.nx * lat, y: y + a.ny * lat, angle: a.angle, index: lo };
}

// Nearest centreline sample to (x, y), searching a window around `hint` so a
// kart can never snap to a parallel part of the circuit.
export function nearestOnTrack(track, x, y, hint) {
  const sm = track.samples, m = sm.length;
  let best = hint, bestD = Infinity;
  for (let k = -70; k <= 90; k++) {
    const i = ((hint + k) % m + m) % m;
    const dx = x - sm[i].x, dy = y - sm[i].y;
    const d = dx * dx + dy * dy;
    if (d < bestD) { bestD = d; best = i; }
  }
  const a = sm[best];
  const lat = (x - a.x) * a.nx + (y - a.y) * a.ny;
  const along = (x - a.x) * a.tx + (y - a.y) * a.ty;
  return { index: best, s: a.s + along, lat, dist: Math.sqrt(bestD) };
}

// Deterministic RNG (mulberry32) so scenery and item rolls are stable per seed.
export function makeRng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export function angleLerp(a, b, t) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
export function angleDiff(a, b) {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
