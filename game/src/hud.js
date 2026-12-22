// HUD, minimap, menu and results — drawn on the game canvas so the
// dossier screenshots capture exactly what a player sees.
import { COLORS, LAPS, TOW } from './config.js';
import { formatTime } from './race.js';

export class Hud {
  constructor(canvas, track) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.track = track;
    // minimap bounds from the centreline
    let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
    for (const s of track.samples) {
      minX = Math.min(minX, s.x); maxX = Math.max(maxX, s.x);
      minZ = Math.min(minZ, s.z); maxZ = Math.max(maxZ, s.z);
    }
    this.mapBounds = { minX, maxX, minZ, maxZ };
  }

  panel(x, y, w, h) {
    const ctx = this.ctx;
    ctx.fillStyle = COLORS.panel;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 10); ctx.fill();
    ctx.strokeStyle = COLORS.panelLine; ctx.lineWidth = 1.2; ctx.stroke();
  }

  text(str, x, y, size, color = '#fff', weight = 700, align = 'left') {
    const ctx = this.ctx;
    ctx.fillStyle = color;
    ctx.font = `${weight} ${size}px system-ui, sans-serif`;
    ctx.textAlign = align; ctx.textBaseline = 'middle';
    ctx.fillText(str, x, y);
  }

  draw(race, mode) {
    const W = this.canvas.width, H = this.canvas.height;
    const u = H / 720; // design unit
    if (mode === 'menu') return this.drawMenu(race, W, H, u);
    if (mode === 'results') return this.drawResults(race, W, H, u);
    this.drawRaceHud(race, W, H, u);
    if (mode === 'paused') {
      this.panel(W / 2 - 150 * u, H / 2 - 60 * u, 300 * u, 120 * u);
      this.text('PAUSED', W / 2, H / 2 - 22 * u, 34 * u, '#fff', 800, 'center');
      this.text('P resume · R restart · M mute', W / 2, H / 2 + 24 * u, 17 * u, '#cfe3f2', 600, 'center');
    }
  }

  drawRaceHud(race, W, H, u) {
    const ctx = this.ctx, p = race.player;
    // top-left: position / lap / times
    this.panel(18 * u, 16 * u, 196 * u, 118 * u);
    this.text(`${p.position}`, 38 * u, 58 * u, 62 * u, '#fff', 900);
    this.text('/8', 38 * u + ctx.measureText(`${p.position}`).width + 34 * u, 66 * u, 28 * u, '#9fb8cc', 700);
    this.text(`LAP ${Math.min(p.lap, LAPS)}/${LAPS}`, 38 * u, 104 * u, 21 * u, '#ffd23e', 800);
    this.text(formatTime(race.time), 122 * u, 104 * u, 19 * u, '#e8f2fa', 700);
    if (p.bestLap) this.text(`BEST ${formatTime(p.bestLap)}`, 38 * u, 126 * u, 14 * u, '#9fb8cc', 600);

    // top-right: ONE panel — minimap on top, compact standings beneath it.
    // (Was two stacked panels eating ~22% of the right edge.)
    const mw = 178 * u, mapH = 118 * u, rowH = 16.5 * u;
    const mh = mapH + 10 * u + race.standings.length * rowH + 8 * u;
    const mx = W - mw - 16 * u, my = 14 * u;
    this.panel(mx, my, mw, mh);
    this.drawMinimap(race, mx + 9 * u, my + 8 * u, mw - 18 * u, mapH - 12 * u);
    ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(mx + 10 * u, my + mapH + 2 * u);
    ctx.lineTo(mx + mw - 10 * u, my + mapH + 2 * u);
    ctx.stroke();
    race.standings.forEach((k, i) => {
      const y = my + mapH + 12 * u + i * rowH;
      ctx.fillStyle = k.color;
      ctx.beginPath(); ctx.roundRect(mx + 12 * u, y - 5.5 * u, 11 * u, 11 * u, 3); ctx.fill();
      this.text(`${i + 1}`, mx + 32 * u, y, 13 * u, k === p ? '#ffd23e' : '#9fb8cc', 800);
      this.text(k.name, mx + 52 * u, y, 13.5 * u, k === p ? '#ffd23e' : '#dbe9f4', k === p ? 900 : 600);
      if (k === p) this.text('◀', mx + mw - 14 * u, y, 12 * u, '#ffd23e', 900, 'right');
    });

    // bottom-left: speed + drift state
    this.panel(18 * u, H - 104 * u, 188 * u, 86 * u);
    const kmh = Math.round(Math.abs(p.speed) * 3.6);
    this.text(`${kmh}`, 38 * u, H - 68 * u, 46 * u, '#fff', 900);
    this.text('km/h', 118 * u, H - 58 * u, 17 * u, '#9fb8cc', 700);
    const driftLabel = p.drifting
      ? (p.driftTier === 2 ? 'DRIFT BOOST!' : p.driftTier === 1 ? 'DRIFT…' : 'DRIFT')
      : 'SHIFT = drift';
    const driftColor = p.driftTier === 2 ? '#ff9a2e' : p.driftTier === 1 ? '#4fc3ff' : '#7d94a8';
    this.text(driftLabel, 38 * u, H - 32 * u, 16 * u, driftColor, 800);

    // bottom-right: item slot
    const iw = 150 * u, ix = W - iw - 18 * u, iy = H - 104 * u;
    this.panel(ix, iy, iw, 86 * u);
    this.text('ITEM  [F]', ix + 16 * u, iy + 20 * u, 14 * u, '#9fb8cc', 700);
    if (p.item) {
      const icon = p.item === 'TURBO' ? '»' : p.item === 'SHIELD' ? '◎' : '●';
      const col = p.item === 'TURBO' ? '#ffb020' : p.item === 'SHIELD' ? '#6edcff' : '#c9a7ff';
      this.text(icon, ix + 16 * u, iy + 56 * u, 36 * u, col, 900);
      this.text(p.item, ix + 58 * u, iy + 56 * u, 23 * u, '#fff', 800);
    } else {
      ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      ctx.beginPath(); ctx.roundRect(ix + 16 * u, iy + 36 * u, 44 * u, 40 * u, 8); ctx.stroke();
      ctx.setLineDash([]);
      this.text('empty', ix + 72 * u, iy + 56 * u, 17 * u, '#7d94a8', 600);
    }
    if (p.shieldTime > 0) this.text('SHIELD UP', ix + 16 * u, iy - 14 * u, 15 * u, '#6edcff', 800);

    // centre-bottom: tow meter (the signature readout)
    this.drawTowMeter(race, W, H, u);

    // countdown / banner / wrong way
    if (race.phase === 'countdown') {
      const n = Math.ceil(race.countdown - 0.6);
      const label = n >= 1 ? `${n}` : 'GO!';
      this.text(label, W / 2, H * 0.34, 96 * u, n >= 1 ? '#fff' : '#7ee787', 900, 'center');
      this.text('WASD drive · SHIFT drift · SPACE release tow · F item', W / 2, H * 0.34 + 74 * u, 19 * u, '#e8f2fa', 700, 'center');
    } else if (race.bannerTime > 0 && race.banner) {
      this.text(race.banner, W / 2, H * 0.2, 44 * u, '#ffd23e', 900, 'center');
    }
    if (p.wrongWayTime > 0.4) {
      this.text('WRONG WAY!', W / 2, H * 0.3, 34 * u, '#ff5040', 900, 'center');
    }
  }

  drawTowMeter(race, W, H, u) {
    const tow = race.tow;
    if (!tow.target && tow.charge <= 0 && tow.cooldown <= 0) {
      // faint hint so the mechanic is discoverable
      this.text('tail a rival to charge the TOW', W / 2, H - 44 * u, 16 * u, 'rgba(220,240,255,0.75)', 700, 'center');
      return;
    }
    const ctx = this.ctx;
    const mw = Math.min(W * 0.34, 440 * u), mh = 54 * u;
    const mx = W / 2 - mw / 2, my = H - mh - 26 * u;
    this.panel(mx - 14 * u, my - 12 * u, mw + 28 * u, mh + 24 * u);
    const stage = tow.stage();
    const label = tow.cooldown > 0 ? 'TOW RECHARGING'
      : stage === 'prime' ? 'LEPAS!  [SPACE]'
      : stage === 'over' ? 'OVERCHARGE — LEPAS!'
      : stage === 'charged' ? 'TOW READY  [SPACE]'
      : 'TOW CHARGING…';
    const col = stage === 'prime' ? COLORS.towPrime : stage === 'over' ? COLORS.towOver
      : stage === 'charged' ? COLORS.towCharged : '#bfe9f7';
    const pulse = stage === 'prime' ? 1 + Math.sin(race.time * 11) * 0.06 : 1;
    this.text(label, W / 2, my + 2 * u, 21 * u * pulse, col, 900, 'center');
    // bar with stage segments + prime zone hatch
    const bx = mx, by = my + 20 * u, bw = mw, bh = 20 * u;
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 6); ctx.fill();
    // prime zone
    ctx.fillStyle = 'rgba(110,230,140,0.4)';
    ctx.fillRect(bx + bw * TOW.primeLo / 100, by, bw * (TOW.primeHi - TOW.primeLo) / 100, bh);
    const frac = tow.cooldown > 0 ? 1 - tow.cooldown / TOW.cooldown : tow.charge / 100;
    ctx.fillStyle = tow.flash > 0 ? '#ff5040' : col;
    ctx.beginPath(); ctx.roundRect(bx, by, Math.max(8 * u, bw * frac), bh, 6); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1.4;
    for (const mark of [TOW.releaseMin, TOW.primeLo, TOW.primeHi]) {
      ctx.beginPath();
      ctx.moveTo(bx + bw * mark / 100, by - 3 * u);
      ctx.lineTo(bx + bw * mark / 100, by + bh + 3 * u);
      ctx.stroke();
    }
    this.text(tow.cooldown > 0 ? '' : `${Math.round(tow.charge)}%`, bx + bw + 12 * u, by + bh / 2, 19 * u, '#fff', 800);
    this.text('PRIME', bx + bw * (TOW.primeLo + TOW.primeHi) / 200, by - 11 * u, 12 * u, '#8fe6a8', 800, 'center');
  }

  drawMinimap(race, x, y, w, h) {
    const ctx = this.ctx, b = this.mapBounds;
    const sx = w / (b.maxX - b.minX), sz = h / (b.maxZ - b.minZ);
    const s = Math.min(sx, sz);
    const ox = x + (w - (b.maxX - b.minX) * s) / 2;
    const oy = y + (h - (b.maxZ - b.minZ) * s) / 2;
    const px = (wx) => ox + (wx - b.minX) * s;
    const pz = (wz) => oy + (wz - b.minZ) * s;
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = Math.max(3, h * 0.035);
    ctx.lineJoin = 'round';
    ctx.beginPath();
    this.track.samples.forEach((sm, i) => {
      if (i % 6) return;
      if (i === 0) ctx.moveTo(px(sm.x), pz(sm.z)); else ctx.lineTo(px(sm.x), pz(sm.z));
    });
    ctx.closePath(); ctx.stroke();
    // start line tick
    const f0 = this.track.frameAt(0);
    ctx.fillStyle = '#ffd23e';
    ctx.fillRect(px(f0.x) - 3, pz(f0.z) - 3, 6, 6);
    for (const k of race.karts) {
      if (k === race.player) continue;
      ctx.fillStyle = k.color;
      ctx.beginPath(); ctx.arc(px(k.x), pz(k.z), Math.max(3, h * 0.03), 0, 7); ctx.fill();
    }
    const p = race.player;
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#17324a'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(px(p.x), pz(p.z), Math.max(4.5, h * 0.042), 0, 7); ctx.fill(); ctx.stroke();
  }

  drawMenu(race, W, H, u) {
    const ctx = this.ctx;
    const grad = ctx.createLinearGradient(0, H * 0.55, 0, H);
    grad.addColorStop(0, 'rgba(8,16,26,0)');
    grad.addColorStop(1, 'rgba(8,16,26,0.72)');
    ctx.fillStyle = grad; ctx.fillRect(0, H * 0.5, W, H * 0.5);
    this.text('SLIPSTREAM SYNDICATE', W / 2, H * 0.16, 54 * u, '#fff', 900, 'center');
    this.text('Draft a rival. Charge the tow-ribbon. Release in the PRIME window and slingshot past.',
      W / 2, H * 0.16 + 44 * u, 21 * u, '#d8ecfa', 700, 'center');
    const bw = 620 * u, bx = W / 2 - bw / 2, by = H * 0.68;
    this.panel(bx, by, bw, 168 * u);
    const lines = [
      ['WASD / arrows', 'drive'], ['SHIFT', 'drift → mini-boost'],
      ['SPACE / E', 'release tow (prime = 75–95%)'], ['F', 'use item'],
      ['P pause · R restart · M mute', '8 karts · 3 laps'],
    ];
    lines.forEach(([a, b], i) => {
      const y = by + 28 * u + i * 28 * u;
      this.text(a, bx + 28 * u, y, 18 * u, '#ffd23e', 800);
      this.text(b, bx + 300 * u, y, 18 * u, '#e8f2fa', 600);
    });
    this.text('Press ENTER to race', W / 2, by + 196 * u, 26 * u, '#7ee787', 900, 'center');
  }

  drawResults(race, W, H, u) {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(8,14,22,0.45)';
    ctx.fillRect(0, 0, W, H);
    const bw = 640 * u, bh = 470 * u, bx = W / 2 - bw / 2, by = H / 2 - bh / 2;
    this.panel(bx, by, bw, bh);
    this.text('RACE RESULTS', W / 2, by + 42 * u, 38 * u, '#fff', 900, 'center');
    this.text(`You finished P${race.player.position} of 8`, W / 2, by + 82 * u, 21 * u, '#ffd23e', 800, 'center');
    const winner = race.standings[0];
    race.standings.forEach((k, i) => {
      const y = by + 128 * u + i * 34 * u;
      if (k === race.player) {
        ctx.fillStyle = 'rgba(255,210,62,0.16)';
        ctx.beginPath(); ctx.roundRect(bx + 18 * u, y - 15 * u, bw - 36 * u, 30 * u, 7); ctx.fill();
      }
      ctx.fillStyle = k.color;
      ctx.beginPath(); ctx.roundRect(bx + 34 * u, y - 9 * u, 18 * u, 18 * u, 4); ctx.fill();
      this.text(`P${i + 1}`, bx + 66 * u, y, 20 * u, '#fff', 900);
      this.text(k.name, bx + 116 * u, y, 20 * u, k === race.player ? '#ffd23e' : '#e8f2fa', 800);
      const gap = i === 0 ? formatTime(k.finishTime) : `+${(k.finishTime - winner.finishTime).toFixed(1)}s`;
      this.text(gap, bx + 330 * u, y, 19 * u, '#dbe9f4', 700);
      this.text(`best ${formatTime(k.bestLap)}`, bx + 460 * u, y, 17 * u, '#9fb8cc', 600);
    });
    const tow = race.tow;
    this.text(`Tow releases ${tow.releases} · perfect ${tow.perfects} · best charge ${Math.round(tow.bestCharge)}% · best position P${race.bestPosition}`,
      W / 2, by + bh - 58 * u, 18 * u, '#bfe9f7', 700, 'center');
    this.text('Press R to race again', W / 2, by + bh - 26 * u, 20 * u, '#7ee787', 800, 'center');
  }
}
