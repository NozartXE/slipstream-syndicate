// Closed Catmull-Rom circuit: sampled centreline, arc length, surface queries.
import { TRACK_POINTS, TRACK_WIDTHS } from './config.js';

const SAMPLES = 720;

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return [
    0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

export class Track {
  constructor() {
    const pts = TRACK_POINTS, n = pts.length;
    this.samples = [];
    for (let i = 0; i < SAMPLES; i++) {
      const u = (i / SAMPLES) * n;
      const seg = Math.floor(u) % n, t = u - Math.floor(u);
      const p = catmull(pts[(seg - 1 + n) % n], pts[seg], pts[(seg + 1) % n], pts[(seg + 2) % n], t);
      const w0 = TRACK_WIDTHS[seg], w1 = TRACK_WIDTHS[(seg + 1) % n];
      const width = w0 + (w1 - w0) * (t * t * (3 - 2 * t));
      // gentle elevation for rendering only; physics stays in XZ
      const elev = 2.2 * Math.sin(u * Math.PI * 6 / n) + 1.1 * Math.sin(u * Math.PI * 2 / n + 1.2); // periodic: no cliff at the line
      this.samples.push({ x: p[0], z: p[1], width, elev, s: 0, dx: 0, dz: 0, curve: 0 });
    }
    let total = 0;
    for (let i = 0; i < SAMPLES; i++) {
      const a = this.samples[i], b = this.samples[(i + 1) % SAMPLES];
      a.s = total;
      total += Math.hypot(b.x - a.x, b.z - a.z);
    }
    this.length = total;
    for (let i = 0; i < SAMPLES; i++) {
      const prev = this.samples[(i - 1 + SAMPLES) % SAMPLES];
      const next = this.samples[(i + 1) % SAMPLES];
      const a = this.samples[i];
      const len = Math.hypot(next.x - prev.x, next.z - prev.z) || 1;
      a.dx = (next.x - prev.x) / len; a.dz = (next.z - prev.z) / len;
    }
    for (let i = 0; i < SAMPLES; i++) {
      const a = this.samples[i], b = this.samples[(i + 14) % SAMPLES];
      const dot = Math.max(-1, Math.min(1, a.dx * b.dx + a.dz * b.dz));
      a.curve = Math.acos(dot); // heading change over ~19 m ahead
    }
  }

  at(index) { return this.samples[((index % SAMPLES) + SAMPLES) % SAMPLES]; }

  // Nearest sample near a hint index (local search, wraps).
  nearest(x, z, hint) {
    let best = hint, bestD = Infinity;
    for (let k = -40; k <= 40; k++) {
      const i = (((hint + k) % SAMPLES) + SAMPLES) % SAMPLES;
      const s = this.samples[i];
      const d = (s.x - x) ** 2 + (s.z - z) ** 2;
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }

  // Frame at arc position s (metres, wraps): centre, heading, width, elevation.
  frameAt(s) {
    const wrapped = ((s % this.length) + this.length) % this.length;
    let lo = 0, hi = SAMPLES - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.samples[mid].s <= wrapped) lo = mid; else hi = mid - 1;
    }
    const a = this.samples[lo], b = this.samples[(lo + 1) % SAMPLES];
    const segLen = ((b.s - a.s) + this.length) % this.length || 1;
    const t = (wrapped - a.s) / segLen;
    return {
      x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t,
      dx: a.dx + (b.dx - a.dx) * t, dz: a.dz + (b.dz - a.dz) * t,
      width: a.width + (b.width - a.width) * t,
      elev: a.elev + (b.elev - a.elev) * t,
      curve: a.curve, index: lo,
    };
  }

  // Signed lateral offset of a point from the centreline sample.
  lateral(sample, x, z) {
    // left normal of heading (dx,dz) is (dz,-dx) in XZ with y-up right-handed view
    return -(x - sample.x) * sample.dz + (z - sample.z) * sample.dx; // + = right of heading
  }

  surface(sample, lat) {
    const half = sample.width / 2, a = Math.abs(lat);
    if (a <= half) return 'asphalt';
    if (a <= half + 0.8) return 'kerb';
    if (a <= half + 6.8) return 'runoff';
    return 'wall';
  }

  // Grid slot: two columns behind the start line (s=0).
  gridSlot(slot) {
    const row = Math.floor(slot / 2), col = slot % 2;
    const s = -10 - row * 7;
    const lat = col === 0 ? -3.2 : 3.2;
    const f = this.frameAt(s);
    return {
      x: f.x - f.dz * lat, z: f.z + f.dx * lat,
      heading: Math.atan2(f.dx, f.dz), s, lat,
    };
  }
}

export { SAMPLES };
