// Chase-cam 3D renderer: perspective-projected polygons on a 2D canvas.
// No external assets; every mesh is built from boxes, quads and cones here.
import { COLORS } from './config.js';
import { makeRng } from './race.js';

// hex -> [r,g,b], cached; used for ribbon alpha gradients and distance fog
const rgbCache = new Map();
function rgb(hex) {
  if (!rgbCache.has(hex)) {
    const n = parseInt(hex.slice(1), 16);
    rgbCache.set(hex, [(n >> 16) & 255, (n >> 8) & 255, n & 255]);
  }
  return rgbCache.get(hex);
}
function rgba(hex, a) { const c = rgb(hex); return `rgba(${c[0]},${c[1]},${c[2]},${a})`; }
function mixFog(hex, f) {
  if (f <= 0.01) return hex;
  const c = rgb(hex), fog = [214, 233, 238]; // pale horizon haze
  const m = c.map((v, i) => Math.round(v + (fog[i] - v) * f));
  return `rgb(${m[0]},${m[1]},${m[2]})`;
}

// Per-racer silhouette kit (visual only — physics untouched): wing style,
// helmet and accent colours, nose/pod proportions. Rivals must read as
// different machines at thumbnail size, not one box in eight colours.
const KART_KIT = [
  { wing: 'tall', wingW: 1.7, helmet: '#23272e', accent: '#f4f6f8', noseW: 0.95, pod: 1.0 },   // VEX
  { wing: 'low', wingW: 1.45, helmet: '#f4f6f8', accent: '#23272e', noseW: 0.8, pod: 0.85 },   // MIRA
  { wing: 'fin', wingW: 0.16, helmet: '#ffd23e', accent: '#f4f6f8', noseW: 1.05, pod: 1.1 },   // SOLO
  { wing: 'tall', wingW: 1.85, helmet: '#f4f6f8', accent: '#19c2e8', noseW: 0.85, pod: 1.15 },  // PIKE
  { wing: 'tall', wingW: 1.55, helmet: '#f4f6f8', accent: '#ffd23e', noseW: 0.95, pod: 1.0 },   // YOU
  { wing: 'low', wingW: 1.75, helmet: '#23272e', accent: '#f4f6f8', noseW: 1.0, pod: 0.9 },     // JUNO
  { wing: 'fin', wingW: 0.16, helmet: '#f4f6f8', accent: '#ffd23e', noseW: 0.8, pod: 1.05 },    // OTTO
  { wing: 'tall', wingW: 1.5, helmet: '#d8402e', accent: '#23272e', noseW: 1.1, pod: 0.95 },    // REZA
];

export class Renderer {
  constructor(canvas, track) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.track = track;
    this.camX = 0; this.camZ = 0; this.camY = 4; this.camHeading = 0;
    this.fov = 62;
    this.time = 0;
    this.particles = [];
    this.cosRng = makeRng(13579); // cosmetic stream, separate from gameplay RNG
    this.decor = this.buildDecor();
  }

  buildDecor() {
    const rng = makeRng(987654);
    const items = [];
    const L = this.track.length;
    for (let s = 30; s < L; s += 24 + rng() * 30) {
      const f = this.track.frameAt(s);
      for (const side of [-1, 1]) {
        if (rng() < 0.35) continue;
        const lat = side * (f.width / 2 + 11 + rng() * 16);
        items.push({ kind: 'tree', x: f.x - f.dz * lat, z: f.z + f.dx * lat, s, h: 4.5 + rng() * 3.5, tone: rng() });
      }
    }
    for (let s = 20; s < L; s += 45) {
      const f = this.track.frameAt(s);
      const side = (Math.floor(s / 45) % 2) ? 1 : -1;
      const lat = side * (f.width / 2 + 4.5);
      items.push({ kind: 'lamp', x: f.x - f.dz * lat, z: f.z + f.dx * lat, s, h: 7 });
    }
    const boards = [[0.16, 'TOW!'], [0.34, 'PRIME'], [0.58, 'DRIFT'], [0.82, 'SLINGSHOT']];
    for (const [frac, text] of boards) {
      const f = this.track.frameAt(frac * L);
      const lat = -(f.width / 2 + 9);
      items.push({ kind: 'board', x: f.x - f.dz * lat, z: f.z + f.dx * lat, s: frac * L, text, heading: Math.atan2(f.dx, f.dz) });
    }
    // grandstand + gantry on the start straight
    const gf = this.track.frameAt(6);
    items.push({ kind: 'stand', x: gf.x - gf.dz * -24, z: gf.z + gf.dx * -24, s: 6, heading: Math.atan2(gf.dx, gf.dz) });
    const nf = this.track.frameAt(0);
    items.push({ kind: 'gantry', x: nf.x, z: nf.z, s: 0, heading: Math.atan2(nf.dx, nf.dz), width: nf.width });
    // tyre stacks at the hairpin (tightest curvature), cones in the esses
    let hairpinS = 0, worst = 0;
    for (const sm of this.track.samples) if (sm.curve > worst) { worst = sm.curve; hairpinS = sm.s; }
    for (let k = -2; k <= 2; k++) {
      const f = this.track.frameAt(hairpinS + k * 6);
      const lat = f.width / 2 + 3.4;
      items.push({ kind: 'tyres', x: f.x - f.dz * lat, z: f.z + f.dx * lat, s: hairpinS + k * 6 });
    }
    for (let k = 0; k < 6; k++) {
      const f = this.track.frameAt(L * 0.52 + k * 11);
      const lat = (k % 2 ? 1 : -1) * (f.width / 2 - 1.2);
      items.push({ kind: 'cone', x: f.x - f.dz * lat, z: f.z + f.dx * lat, s: L * 0.52 + k * 11 });
    }
    return items;
  }

  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }
    this.W = this.canvas.width; this.H = this.canvas.height;
  }

  // World -> screen. Returns [sx, sy, depth] or null when behind the camera.
  project(x, y, z) {
    const dx = x - this.camX, dz = z - this.camZ;
    const fx = Math.sin(this.camHeading), fz = Math.cos(this.camHeading);
    const depth = dx * fx + dz * fz;
    if (depth < 0.6) return null;
    const right = dx * -fz + dz * fx;
    const focal = (this.H / 2) / Math.tan((this.fov * Math.PI / 180) / 2);
    return [this.W / 2 + (right / depth) * focal, this.H * 0.54 - ((y - this.camY) / depth) * focal, depth];
  }

  poly(points, fill) {
    const ctx = this.ctx;
    ctx.beginPath();
    points.forEach((p, i) => { if (i === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]); });
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }

  quad3(a, b, c, d, fill) {
    const pa = this.project(...a), pb = this.project(...b), pc = this.project(...c), pd = this.project(...d);
    if (!pa || !pb || !pc || !pd) return;
    this.poly([pa, pb, pc, pd], fill);
  }

  box(cx, cy, cz, heading, w, h, len, colorTop, colorSide, colorRear) {
    const fx = Math.sin(heading), fz = Math.cos(heading);
    const rx = -fz, rz = fx;
    const corner = (side, up, fwd) => [
      cx + rx * side * w / 2 + fx * fwd * len / 2,
      cy + up * h,
      cz + rz * side * w / 2 + fz * fwd * len / 2,
    ];
    const faces = [
      { pts: [corner(-1, 1, -1), corner(1, 1, -1), corner(1, 1, 1), corner(-1, 1, 1)], fill: colorTop },
      { pts: [corner(-1, 0, -1), corner(1, 0, -1), corner(1, 1, -1), corner(-1, 1, -1)], fill: colorRear },
      { pts: [corner(1, 0, -1), corner(1, 0, 1), corner(1, 1, 1), corner(1, 1, -1)], fill: colorSide },
      { pts: [corner(-1, 0, 1), corner(-1, 0, -1), corner(-1, 1, -1), corner(-1, 1, 1)], fill: colorSide },
      { pts: [corner(-1, 0, 1), corner(1, 0, 1), corner(1, 1, 1), corner(-1, 1, 1)], fill: colorSide },
    ];
    const projected = [];
    for (const f of faces) {
      const ps = f.pts.map(p => this.project(...p));
      if (ps.some(p => !p)) continue;
      projected.push({ ps, fill: f.fill, depth: ps.reduce((a, p) => a + p[2], 0) / 4 });
    }
    projected.sort((a, b) => b.depth - a.depth);
    for (const f of projected) this.poly(f.ps, f.fill);
  }

  draw(race, dt) {
    this.resize();
    this.time += dt;
    const ctx = this.ctx, W = this.W, H = this.H;
    const player = race.player;

    // camera: chase position with speed-based pull-back and boost FOV kick
    const boosting = player.boostTime > 0;
    this.fov += ((boosting ? 70 : 62) - this.fov) * Math.min(1, 5 * dt);
    const back = 7.3 + Math.abs(player.speed) * 0.045;
    const fx = Math.sin(player.heading), fz = Math.cos(player.heading);
    const targetX = player.x - fx * back, targetZ = player.z - fz * back;
    const k = Math.min(1, 7 * dt);
    if (this.time < dt * 1.5) { this.camX = targetX; this.camZ = targetZ; this.camHeading = player.heading; }
    this.camX += (targetX - this.camX) * k;
    this.camZ += (targetZ - this.camZ) * k;
    let dh = Math.atan2(Math.sin(player.heading - this.camHeading), Math.cos(player.heading - this.camHeading));
    this.camHeading += dh * Math.min(1, 5.5 * dt);
    const pf = this.track.frameAt(player.s);
    this.camY = pf.elev + 3.05;

    // sky + distant hills
    const sky = ctx.createLinearGradient(0, 0, 0, H * 0.62);
    sky.addColorStop(0, COLORS.skyTop); sky.addColorStop(0.6, COLORS.skyMid); sky.addColorStop(1, COLORS.skyLow);
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    // sun with a soft halo
    const halo = ctx.createRadialGradient(W * 0.66, H * 0.12, 0, W * 0.66, H * 0.12, H * 0.16);
    halo.addColorStop(0, 'rgba(255,244,200,0.85)');
    halo.addColorStop(0.35, 'rgba(255,244,200,0.35)');
    halo.addColorStop(1, 'rgba(255,244,200,0)');
    ctx.fillStyle = halo; ctx.fillRect(W * 0.66 - H * 0.16, H * 0.12 - H * 0.16, H * 0.32, H * 0.32);
    ctx.fillStyle = 'rgba(255,248,216,0.95)';
    ctx.beginPath(); ctx.arc(W * 0.66, H * 0.12, H * 0.042, 0, 7); ctx.fill();
    // two rounded hill layers (summed sines, smooth silhouette); the far
    // layer is pre-hazed toward the sky so depth reads before the fog band
    const hillLayer = (baseY, amp, phase, color, seedA, seedB) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(-4, baseY + 2);
      const steps = 72;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const x = t * (W + 8) - 4;
        const swell = 0.55 + 0.45 * Math.sin(t * seedA + phase)
          + 0.28 * Math.sin(t * seedB + phase * 1.7 + 1.3);
        ctx.lineTo(x, baseY - Math.max(0.08, swell) * amp);
      }
      ctx.lineTo(W + 4, baseY + 2);
      ctx.closePath(); ctx.fill();
    };
    hillLayer(H * 0.565, H * 0.16, this.camHeading * 1.6, '#8fb996', 9.4, 23.0);
    hillLayer(H * 0.578, H * 0.105, this.camHeading * 2.6 + 2.1, '#679c5c', 12.6, 31.0);
    // ground plane: mown bands that grow toward the viewer (perspective
    // spacing) over a soft vertical falloff, so the plain is never one
    // flat fill; the road and its verges paint over the middle
    const ground = ctx.createLinearGradient(0, H * 0.55, 0, H);
    ground.addColorStop(0, '#639a54'); ground.addColorStop(1, COLORS.grassDark);
    ctx.fillStyle = ground; ctx.fillRect(0, H * 0.55, W, H * 0.45);
    let bandY = H * 0.552, bandH = H * 0.006;
    for (let i = 0; bandY < H; i++) {
      ctx.fillStyle = i % 2 ? 'rgba(255,255,235,0.055)' : 'rgba(18,48,20,0.055)';
      ctx.fillRect(0, bandY, W, bandH);
      bandY += bandH; bandH *= 1.55;
    }
    // horizon fog band: melts hill bases and the far grass into the sky
    const fogBand = ctx.createLinearGradient(0, H * 0.40, 0, H * 0.60);
    fogBand.addColorStop(0, 'rgba(230,242,240,0)');
    fogBand.addColorStop(0.72, 'rgba(230,242,240,0.20)');
    fogBand.addColorStop(1, 'rgba(230,242,240,0)');
    ctx.fillStyle = fogBand; ctx.fillRect(0, H * 0.40, W, H * 0.20);

    this.drawRoad(race);
    this.drawDecor(race);
    this.drawItems(race);
    // karts far -> near (player last, biggest)
    const sorted = [...race.karts].sort((a, b) =>
      Math.hypot(b.x - this.camX, b.z - this.camZ) - Math.hypot(a.x - this.camX, a.z - this.camZ));
    for (const kart of sorted) this.drawKart(kart, race);
    this.drawTow(race); // ribbon over the rivals: it is the signature read
    this.drawKart(player, race); // player occludes the stream's near end
    this.drawParticles(race, dt);
    if (boosting) this.drawSpeedLines();
  }

  drawRoad(race) {
    const track = this.track, player = race.player;
    const L = track.length;
    const startS = player.s - 26, endS = player.s + 185;
    const step = 4.5;
    // far to near so nearer quads paint over
    for (let s = endS; s > startS; s -= step) {
      const a = track.frameAt(s), b = track.frameAt(s - step);
      const seg = Math.floor((((s % L) + L) % L) / 9);
      const edge = (f, lat) => [f.x - f.dz * lat, f.elev, f.z + f.dx * lat];
      const ha = a.width / 2, hb = b.width / 2;
      // distance fog: far segments melt toward the horizon haze colour
      const fogF = Math.max(0, Math.min(0.62, ((s - player.s) - 62) / 135)) * 0.62;
      const F = (hex) => mixFog(hex, fogF);
      // runoff / grass verge: mow stripes alternate per segment, with a
      // deterministic patch band on each side so the verge has grain
      this.quad3(edge(a, -(ha + 6.8)), edge(a, ha + 6.8), edge(b, hb + 6.8), edge(b, -(hb + 6.8)),
        F(seg % 2 ? COLORS.grass : COLORS.grassDark));
      for (const side of [-1, 1]) {
        const hash = ((seg * 2654435761 + (side > 0 ? 97 : 13)) >>> 0) % 100 / 100;
        if (hash < 0.72) {
          const lat0 = ha + 2.1 + hash * 2.2, lat1 = lat0 + 1.1 + hash * 1.3;
          const patch = hash < 0.36 ? '#558f47' : '#6cab5a';
          this.quad3(edge(a, side * lat0), edge(a, side * lat1),
            edge(b, side * (lat1 + hb - ha)), edge(b, side * (lat0 + hb - ha)), F(patch));
        }
        // pale worn edge where runoff meets grass
        this.quad3(edge(a, side * (ha + 1.6)), edge(a, side * (ha + 1.95)),
          edge(b, side * (hb + 1.95)), edge(b, side * (hb + 1.6)), F('#d8c49a'));
      }
      this.quad3(edge(a, -(ha + 1.6)), edge(a, ha + 1.6), edge(b, hb + 1.6), edge(b, -(hb + 1.6)),
        F(seg % 2 ? COLORS.runoff : '#bfa678'));
      // kerbs
      const kerb = F(seg % 2 ? COLORS.kerbA : COLORS.kerbB);
      this.quad3(edge(a, -(ha + 0.8)), edge(a, -ha), edge(b, -hb), edge(b, -(hb + 0.8)), kerb);
      this.quad3(edge(a, ha), edge(a, ha + 0.8), edge(b, hb + 0.8), edge(b, hb), kerb);
      // asphalt
      this.quad3(edge(a, -ha), edge(a, ha), edge(b, hb), edge(b, -hb),
        F(seg % 2 ? COLORS.asphalt : COLORS.asphaltAlt));
      // dashed centre line
      if (seg % 2 === 0) this.quad3(edge(a, -0.16), edge(a, 0.16), edge(b, 0.16), edge(b, -0.16), F(COLORS.line));
      // start/finish chequers near s=0
      const wrapped = ((s % L) + L) % L;
      if (wrapped < 4.5) {
        for (let c = 0; c < 8; c++) {
          const lat0 = -ha + (c / 8) * a.width, lat1 = -ha + ((c + 1) / 8) * a.width;
          this.quad3(edge(a, lat0), edge(a, lat1), edge(b, lat1), edge(b, lat0), c % 2 ? '#14181f' : '#f4f6f8');
        }
      }
    }
  }

  drawDecor(race) {
    const L = this.track.length, ps = race.player.s;
    const near = this.decor.filter(d => {
      let delta = ((d.s - ps) % L + L) % L;
      return delta < 190 || delta > L - 30;
    }).sort((a, b) => Math.hypot(b.x - this.camX, b.z - this.camZ) - Math.hypot(a.x - this.camX, a.z - this.camZ));
    const ctx = this.ctx;
    for (const d of near) {
      const base = this.project(d.x, this.track.frameAt(d.s).elev, d.z);
      if (!base) continue;
      const scale = this.H / Math.max(6, base[2]);
      if (d.kind === 'tree') {
        const top = this.project(d.x, this.track.frameAt(d.s).elev + d.h, d.z);
        if (!top) continue;
        ctx.strokeStyle = '#6b4a2b'; ctx.lineWidth = Math.max(1, scale * 0.22);
        ctx.beginPath(); ctx.moveTo(base[0], base[1]); ctx.lineTo(top[0], top[1] + scale * 1.2); ctx.stroke();
        ctx.fillStyle = d.tone > 0.5 ? '#3e7d34' : '#4c9440';
        for (const [ox, oy, r] of [[0, 0, 1.5], [-0.9, 0.7, 1.05], [0.9, 0.7, 1.05]]) {
          ctx.beginPath(); ctx.arc(top[0] + ox * scale, top[1] + oy * scale, r * scale, 0, 7); ctx.fill();
        }
      } else if (d.kind === 'lamp') {
        const top = this.project(d.x, this.track.frameAt(d.s).elev + d.h, d.z);
        if (!top) continue;
        ctx.strokeStyle = '#39424f'; ctx.lineWidth = Math.max(1, scale * 0.14);
        ctx.beginPath(); ctx.moveTo(base[0], base[1]); ctx.lineTo(top[0], top[1]); ctx.stroke();
        ctx.fillStyle = '#ffe9a8';
        ctx.beginPath(); ctx.arc(top[0], top[1], Math.max(1.5, scale * 0.32), 0, 7); ctx.fill();
      } else if (d.kind === 'board') {
        this.box(d.x, this.track.frameAt(d.s).elev + 2.2, d.z, d.heading, 7, 2.6, 0.3, '#20303f', '#18242f', '#f4f7fa');
        const c = this.project(d.x, this.track.frameAt(d.s).elev + 3.6, d.z);
        if (c && c[2] < 120) {
          ctx.fillStyle = '#17324a';
          ctx.font = `800 ${Math.max(8, scale * 1.15)}px system-ui, sans-serif`;
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(d.text, c[0], c[1]);
        }
      } else if (d.kind === 'stand') {
        const elev = this.track.frameAt(d.s).elev;
        for (let tier = 0; tier < 3; tier++) {
          this.box(d.x, elev + tier * 1.7, d.z, d.heading, 26, 1.7, 3.2 - tier * 0.5,
            tier % 2 ? '#5a6b7d' : '#6d8095', '#42505f', '#54687c');
        }
        this.box(d.x, elev + 5.4, d.z, d.heading, 27, 0.35, 4.4, '#c8402e', '#a33224', '#c8402e');
        // crowd speckle
        const rng = makeRng(4242);
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        for (let i = 0; i < 90; i++) {
          const lat = (rng() - 0.5) * 24, tier = Math.floor(rng() * 3);
          const fx = Math.sin(d.heading), fz = Math.cos(d.heading);
          const p = this.project(d.x - fz * lat + fx * 1.8, elev + tier * 1.7 + 1.1, d.z + fx * lat + fz * 1.8);
          if (p) ctx.fillRect(p[0], p[1], Math.max(1, scale * 0.16), Math.max(1, scale * 0.16));
        }
      } else if (d.kind === 'gantry') {
        const elev = this.track.frameAt(d.s).elev;
        const fx = Math.sin(d.heading), fz = Math.cos(d.heading);
        for (const side of [-1, 1]) {
          const lat = side * (d.width / 2 + 1.4);
          this.box(d.x - fz * lat, elev, d.z + fx * lat, d.heading, 0.6, 6.4, 0.6, '#39424f', '#2c343f', '#39424f');
        }
        // slim banner: the gantry frames the straight, it does not shout
        this.box(d.x, elev + 5.85, d.z, d.heading, d.width + 3.4, 1.0, 0.5, '#17324a', '#122636', '#e9eef2');
        this.box(d.x, elev + 5.78, d.z, d.heading, d.width + 3.4, 0.09, 0.54, '#c98a2d', '#a96f1f', '#c98a2d');
        const c = this.project(d.x, elev + 6.35, d.z);
        if (c && c[2] < 160) {
          ctx.fillStyle = '#33506b';
          ctx.font = `700 ${Math.max(8, scale * 0.58)}px system-ui, sans-serif`;
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText('SLIPSTREAM SYNDICATE', c[0], c[1]);
        }
      } else if (d.kind === 'tyres') {
        const elev = this.track.frameAt(d.s).elev;
        for (let i = 0; i < 3; i++) {
          this.box(d.x, elev + i * 0.55, d.z, this.time * 0 + i * 0.4, 1.15, 0.55, 1.15,
            i % 2 ? '#d8402e' : '#23272e', '#191d23', i % 2 ? '#f2f0e8' : '#23272e');
        }
      } else if (d.kind === 'cone') {
        const elev = this.track.frameAt(d.s).elev;
        const tip = this.project(d.x, elev + 0.85, d.z);
        if (!tip) continue;
        const w = Math.max(2, scale * 0.34);
        this.poly([[base[0] - w, base[1]], [base[0] + w, base[1]], [tip[0], tip[1]]], '#e86a17');
        ctx.fillStyle = '#f6f2e8';
        ctx.fillRect(base[0] - w * 0.55, base[1] - (base[1] - tip[1]) * 0.55, w * 1.1, Math.max(1.5, scale * 0.12));
      }
    }
  }

  drawItems(race) {
    const ctx = this.ctx;
    for (const b of race.items.boxes) {
      if (!b.active) continue;
      const f = this.track.frameAt(b.s);
      const bob = Math.sin(this.time * 3 + b.spin) * 0.18;
      const heading = this.time * 1.6 + b.spin;
      this.box(b.x, f.elev + 0.55 + bob, b.z, heading, 1.15, 1.15, 1.15, '#ffd23e', '#e8a81c', '#fff3b0');
      const c = this.project(b.x, f.elev + 1.15 + bob, b.z);
      if (c && c[2] < 90) {
        ctx.fillStyle = '#7a5200';
        ctx.font = `900 ${Math.max(9, this.H / c[2] * 0.85)}px system-ui, sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('?', c[0], c[1]);
      }
    }
    for (const o of race.items.oils) {
      const p = this.project(o.x, this.track.frameAt(race.player.s).elev + 0.04, o.z);
      if (!p) continue;
      const r = Math.max(2, this.H / p[2] * 0.9);
      ctx.fillStyle = 'rgba(18,16,26,0.82)';
      ctx.beginPath(); ctx.ellipse(p[0], p[1], r, r * 0.36, 0, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(120,90,200,0.35)';
      ctx.beginPath(); ctx.ellipse(p[0] - r * 0.3, p[1] - r * 0.1, r * 0.4, r * 0.14, 0, 0, 7); ctx.fill();
    }
  }

  drawTow(race) {
    const tow = race.tow, me = race.player;
    if (!tow.target || tow.charge <= 1) return;
    const target = tow.target;
    const stage = tow.stage();
    const color = stage === 'prime' ? COLORS.towPrime : stage === 'over' ? COLORS.towOver
      : stage === 'charged' ? COLORS.towCharged : COLORS.towBuilding;
    const elev = this.track.frameAt(me.s).elev;
    const targetElev = this.track.frameAt(target.s).elev;
    const width = 0.52 + (tow.charge / 100) * 0.88;
    const ctx = this.ctx;
    // three wind streamers, rival tail -> player nose. Each is drawn in
    // lengthwise segments with an alpha envelope (feathered at the rival,
    // strongest mid-stream, easing into the player's nose) and a width
    // taper, so it reads as moving air — never a solid board.
    const fx = Math.sin(me.heading), fz = Math.cos(me.heading);
    const rx = -fz, rz = fx;
    const SEG = 12;
    for (const off of [-1, 0, 1]) {
      const o = off * width * 1.32;
      const a = [target.x - Math.sin(target.heading) * 1.3 + rx * o, targetElev + 0.62, target.z - Math.cos(target.heading) * 1.3 + rz * o];
      const b = [me.x + fx * 1.5 + rx * o * 0.35, elev + 0.55, me.z + fz * 1.5 + rz * o * 0.35];
      const baseAlpha = off === 0 ? 0.60 : 0.46;
      for (let i = 0; i < SEG; i++) {
        const t0 = i / SEG, t1 = (i + 1) / SEG;
        const tm = (t0 + t1) / 2;
        // alpha envelope + a gentle travelling pulse: smooth airflow,
        // never a glittering centre line
        // envelope fades hard into the player's nose so the stream never
        // washes over the player's helmet
        const envelope = Math.sin(Math.PI * Math.pow(tm, 0.82))
          * (tm > 0.72 ? Math.max(0.12, 1 - (tm - 0.72) / 0.28 * 0.88) : 1);
        const pulse = 0.90 + 0.10 * Math.sin(tm * 9 - this.time * 10 + off * 1.7);
        const alpha = baseAlpha * Math.pow(envelope, 0.45) * pulse;
        if (alpha < 0.015) continue;
        const at = (t) => {
          const wHalf = (width * (0.42 + 0.62 * t)) / 2; // narrow at rival, opens toward player
          const cx = a[0] + (b[0] - a[0]) * t, cy = a[1] + (b[1] - a[1]) * t, cz = a[2] + (b[2] - a[2]) * t;
          return [
            [cx + rx * wHalf, cy, cz + rz * wHalf],
            [cx - rx * wHalf, cy, cz - rz * wHalf],
          ];
        };
        const [aL, aR] = at(t0), [bL, bR] = at(t1);
        const ps = [aL, aR, bR, bL].map(q => this.project(...q));
        if (ps.some(q => !q)) continue;
        this.poly(ps, rgba(color, alpha.toFixed(3)));
        // hairline longitudinal edges only — no closed outline box
        ctx.strokeStyle = rgba(color, Math.min(0.5, alpha * 0.8).toFixed(3));
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(ps[0][0], ps[0][1]); ctx.lineTo(ps[3][0], ps[3][1]);
        ctx.moveTo(ps[1][0], ps[1][1]); ctx.lineTo(ps[2][0], ps[2][1]);
        ctx.stroke();
      }
    }
    // chevrons flowing toward the player
    const pa = this.project(target.x, targetElev + 0.66, target.z);
    const pb = this.project(me.x + fx * 1.6, elev + 0.6, me.z + fz * 1.6);
    if (pa && pb) {
      const dx = pb[0] - pa[0], dy = pb[1] - pa[1];
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len, uy = dy / len, px = -uy, py = ux;
      // open chevron strokes (not filled triangles) drifting to the player
      ctx.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        const t = ((i / 4 + (this.time * 0.55) % 0.25) % 1);
        const cxp = pa[0] + dx * t, cyp = pa[1] + dy * t;
        const size = 6 + t * 9;
        ctx.strokeStyle = `rgba(255,255,255,${(0.5 * Math.sin(Math.PI * t)).toFixed(3)})`;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(cxp - ux * size * 0.4 + px * size * 0.8, cyp - uy * size * 0.4 + py * size * 0.8);
        ctx.lineTo(cxp + ux * size * 0.7, cyp + uy * size * 0.7);
        ctx.lineTo(cxp - ux * size * 0.4 - px * size * 0.8, cyp - uy * size * 0.4 - py * size * 0.8);
        ctx.stroke();
      }
      // sparse wind streaks kept off the centre axis, so the middle of
      // the stream stays a calm sheet of moving air
      for (let i = 0; i < 12; i++) {
        const lane = (i % 2 ? 1 : -1) * (0.24 + ((i * 37) % 7) / 7 * 0.3);
        const speed = 0.45 + ((i * 53) % 10) / 26;
        const t = (i / 12 + this.time * speed) % 1;
        const spread = (0.10 + 0.30 * t) * len * 0.16;
        const cxp = pa[0] + dx * t + px * lane * spread;
        const cyp = pa[1] + dy * t + py * lane * spread;
        const sl = (7 + t * 20) * (0.7 + ((i * 29) % 10) / 18);
        const fade = Math.sin(Math.PI * t);
        ctx.strokeStyle = i % 3 ? `rgba(255,255,255,${(0.30 * fade).toFixed(3)})`
          : rgba(color, (0.45 * fade).toFixed(3));
        ctx.lineWidth = 0.9 + t * 1.4;
        ctx.beginPath();
        ctx.moveTo(cxp - ux * sl, cyp - uy * sl);
        ctx.lineTo(cxp, cyp);
        ctx.stroke();
      }
      ctx.lineCap = 'butt';
      // corner brackets + label on the target
      const tp = this.project(target.x, targetElev + 0.7, target.z);
      if (tp) {
        const bw = Math.max(44, this.H / tp[2] * 2.3), bh = bw * 0.72, arm = bw * 0.3;
        ctx.strokeStyle = color; ctx.lineWidth = 3.4;
        for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          const cxp = tp[0] + sx * bw / 2, cyp = tp[1] + sy * bh / 2;
          ctx.beginPath();
          ctx.moveTo(cxp - sx * arm, cyp); ctx.lineTo(cxp, cyp); ctx.lineTo(cxp, cyp - sy * arm);
          ctx.stroke();
        }
        const label = `TOW ${Math.round(tow.charge)}%`;
        ctx.font = `800 ${Math.max(13, this.H * 0.021)}px system-ui, sans-serif`;
        const tw = ctx.measureText(label).width + 16;
        ctx.fillStyle = 'rgba(10,20,32,0.78)';
        ctx.beginPath(); ctx.roundRect(tp[0] - tw / 2, tp[1] - bh / 2 - this.H * 0.042, tw, this.H * 0.032, 6); ctx.fill();
        ctx.fillStyle = color;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(label, tp[0], tp[1] - bh / 2 - this.H * 0.025);
      }
      // dashed passing lane in prime
      if (stage === 'prime' || stage === 'over') {
        ctx.strokeStyle = 'rgba(255,210,90,0.9)';
        ctx.lineWidth = 3; ctx.setLineDash([10, 8]);
        ctx.beginPath();
        const side = me.lat <= 0 ? 1 : -1;
        for (let k = 0; k <= 6; k++) {
          const f = this.track.frameAt(me.s + k * 4);
          const lat = side * 2.8;
          const p = this.project(f.x - f.dz * lat, f.elev + 0.06, f.z + f.dx * lat);
          if (!p) continue;
          if (k === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]);
        }
        ctx.stroke(); ctx.setLineDash([]);
      }
    }
  }

  drawKart(kart, race) {
    const elev = this.track.frameAt(kart.s).elev;
    const ctx = this.ctx;
    // rivals render 15% larger so the pack reads at chase-cam distance;
    // physics/collision radii are untouched
    const sc = kart === race.player ? 1 : 1.15;
    const B = (cx, cy, cz, heading, w, h, len, ct, cs, cr) => this.box(
      kart.x + (cx - kart.x) * sc, elev + (cy - elev) * sc, kart.z + (cz - kart.z) * sc,
      heading, w * sc, h * sc, len * sc, ct, cs, cr);
    const driftYaw = kart.drifting ? kart.driftDir * 0.42 : 0;
    const heading = kart.heading + driftYaw + kart.steerVis * 0.06;
    // shadow
    const sp = this.project(kart.x, elev + 0.03, kart.z);
    if (sp) {
      const r = Math.max(3, this.H / sp[2] * 0.95 * sc);
      ctx.fillStyle = 'rgba(10,20,14,0.35)';
      ctx.beginPath(); ctx.ellipse(sp[0], sp[1], r, r * 0.34, 0, 0, 7); ctx.fill();
    }
    // wheels
    const fx = Math.sin(heading), fz = Math.cos(heading), rx = -fz, rz = fx;
    for (const [side, fwd] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
      const wx = kart.x + rx * side * 0.72 + fx * fwd * 0.78;
      const wz = kart.z + rz * side * 0.72 + fz * fwd * 0.78;
      B(wx, elev + 0.02, wz, heading, 0.34, 0.52, 0.52, '#262a31', '#171a1f', '#2e333b');
    }
    // body: floor pan, nose, side pods, seat back, rear wing/fin, stripe
    const kit = KART_KIT[kart.index % KART_KIT.length];
    B(kart.x, elev + 0.16, kart.z, heading, 1.5, 0.34, 2.3, kart.color, kart.dark, kart.dark);
    const noseX = kart.x + fx * 1.05, noseZ = kart.z + fz * 1.05;
    B(noseX, elev + 0.2, noseZ, heading, kit.noseW, 0.3, 0.7, kart.color, kart.dark, kart.color);
    for (const side of [-1, 1]) {
      const px = kart.x + rx * side * 0.78 - fx * 0.25, pz = kart.z + rz * side * 0.78 - fz * 0.25;
      B(px, elev + 0.3, pz, heading, 0.34 * kit.pod, 0.4 * kit.pod, 1.15, kart.color, kart.dark, kart.dark);
    }
    // accent deck stripe, readable from the chase cam
    const stripeX = kart.x - fx * 0.62, stripeZ = kart.z - fz * 0.62;
    B(stripeX, elev + 0.5, stripeZ, heading, 0.36, 0.07, 1.15, kit.accent, kit.accent, kit.accent);
    const seatX = kart.x - fx * 0.72, seatZ = kart.z - fz * 0.72;
    B(seatX, elev + 0.42, seatZ, heading, 0.95, 0.85, 0.32, '#23272e', '#171a1f', kart.dark);
    const wingX = kart.x - fx * 1.18, wingZ = kart.z - fz * 1.18;
    if (kit.wing === 'fin') {
      B(wingX, elev + 0.55, wingZ, heading, 0.16, 0.95, 0.85, kit.accent, kart.dark, kart.color);
    } else {
      const wingY = kit.wing === 'tall' ? 0.98 : 0.72;
      B(wingX, elev + wingY, wingZ, heading, kit.wingW, 0.14, 0.5, kart.color, kart.dark, kit.accent);
      B(wingX, elev + 0.5, wingZ, heading, 0.18, wingY - 0.42, 0.3, '#23272e', '#171a1f', '#23272e');
      // wing endplates in accent — the silhouette cue at distance
      for (const side of [-1, 1]) {
        const ex = wingX + rx * side * (kit.wingW / 2 - 0.05), ez = wingZ + rz * side * (kit.wingW / 2 - 0.05);
        B(ex, elev + wingY - 0.12, ez, heading, 0.09, 0.38, 0.55, kit.accent, kit.accent, kit.accent);
      }
    }
    // driver: torso + helmet with visor stripe
    const drvX = kart.x - fx * 0.32, drvZ = kart.z - fz * 0.32;
    B(drvX, elev + 0.5, drvZ, heading, 0.72, 0.62, 0.5, kart.dark, kart.dark, kart.color);
    const hp = this.project(drvX + fx * 0.05, elev + 1.38, drvZ + fz * 0.05);
    if (hp) {
      const r = Math.max(2.5, this.H / hp[2] * 0.34 * sc);
      ctx.fillStyle = kit.helmet;
      ctx.beginPath(); ctx.arc(hp[0], hp[1], r, 0, 7); ctx.fill();
      ctx.fillStyle = kart.color;
      ctx.beginPath(); ctx.arc(hp[0], hp[1] - r * 0.18, r * 0.98, Math.PI * 1.08, Math.PI * 1.92); ctx.fill();
      // centre helmet stripe in accent
      ctx.fillStyle = kit.accent;
      ctx.fillRect(hp[0] - r * 0.16, hp[1] - r * 1.02, r * 0.32, r * 0.72);
      ctx.fillStyle = '#18242f';
      ctx.fillRect(hp[0] - r * 0.8, hp[1] - r * 0.12, r * 1.6, r * 0.3);
    }
    // shield bubble
    if (kart.shieldTime > 0 && sp) {
      const r = Math.max(6, this.H / sp[2] * 1.45);
      ctx.strokeStyle = 'rgba(110,220,255,0.85)'; ctx.lineWidth = 3;
      ctx.fillStyle = 'rgba(110,220,255,0.14)';
      ctx.beginPath(); ctx.arc(sp[0], sp[1] - r * 0.55, r, 0, 7); ctx.fill(); ctx.stroke();
    }
    // boost flame
    if (kart.boostTime > 0) {
      const bx = kart.x - fx * 1.45, bz = kart.z - fz * 1.45;
      const bp = this.project(bx, elev + 0.42, bz);
      const tp = this.project(kart.x - fx * 2.6, elev + 0.42, kart.z - fz * 2.6);
      if (bp && tp) {
        const w = Math.max(3, this.H / bp[2] * 0.3);
        this.poly([[bp[0] - w, bp[1]], [bp[0] + w, bp[1]], [tp[0], tp[1]]], 'rgba(255,150,40,0.9)');
        this.poly([[bp[0] - w * 0.55, bp[1]], [bp[0] + w * 0.55, bp[1]], [tp[0], tp[1]]], 'rgba(255,225,130,0.95)');
      }
    }
    if (kart.bumpFlash > 0 && sp) {
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      const r = Math.max(6, this.H / sp[2] * 1.2);
      ctx.beginPath(); ctx.arc(sp[0], sp[1] - r * 0.5, r, 0, 7); ctx.fill();
    }
  }

  spawnParticles(x, y, z, color, count, spread = 2.2) {
    for (let i = 0; i < count; i++) {
      this.particles.push({
        x, y, z,
        vx: (this.cosRng() - 0.5) * spread, vy: this.cosRng() * 2.4, vz: (this.cosRng() - 0.5) * spread,
        life: 0.55, color,
      });
    }
  }

  drawParticles(race, dt) {
    const player = race.player;
    if (player.drifting && player.driftTier > 0) {
      const elev = this.track.frameAt(player.s).elev;
      this.spawnParticles(player.x, elev + 0.25, player.z,
        player.driftTier === 2 ? '#ff9a2e' : '#4fc3ff', 3, 3);
    }
    if (race.tow.target && race.tow.charge > 5 && this.cosRng() < 0.45) {
      // one soft mote now and then, offset off the stream's centre axis
      const elev = this.track.frameAt(player.s).elev;
      const t = race.tow.target;
      const f = this.cosRng();
      const side = this.cosRng() < 0.5 ? -0.55 : 0.55;
      const rx = -Math.cos(player.heading), rz = Math.sin(player.heading);
      this.spawnParticles(t.x + (player.x - t.x) * f + rx * side,
        elev + 0.45 + this.cosRng() * 0.5,
        t.z + (player.z - t.z) * f + rz * side, '#ffcf7a', 1, 0.35);
    }
    const ctx = this.ctx;
    this.particles = this.particles.filter(p => (p.life -= dt) > 0);
    for (const p of this.particles) {
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.vy -= 5 * dt;
      const sp = this.project(p.x, p.y, p.z);
      if (!sp) continue;
      ctx.globalAlpha = Math.min(1, p.life * 2);
      ctx.fillStyle = p.color;
      const r = Math.max(1.1, this.H / sp[2] * 0.055);
      ctx.beginPath(); ctx.arc(sp[0], sp[1], r, 0, 7); ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  drawSpeedLines() {
    const ctx = this.ctx, W = this.W, H = this.H;
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 2.4;
    for (let i = 0; i < 14; i++) {
      const side = i % 2 ? 1 : -1;
      const y = H * (0.18 + (i / 14) * 0.64);
      const x0 = side > 0 ? W : 0;
      const len = W * (0.07 + ((i * 37) % 10) / 160);
      ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x0 - side * len, y + (y - H / 2) * 0.08); ctx.stroke();
    }
  }
}
