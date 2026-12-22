// Race state machine: countdown -> racing -> finished, laps, standings.
import { DT, LAPS, PLAYER_INDEX, RACERS, PHYS } from './config.js';
import { Track } from './track.js';
import { Kart } from './kart.js';
import { Tow } from './tow.js';
import { Items } from './items.js';
import { aiInput } from './ai.js';

export function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Race {
  constructor(seed) {
    this.track = new Track();
    this.seed = seed;
    this.reset();
  }

  reset() {
    this.rng = makeRng(this.seed);
    this.karts = RACERS.map((spec, i) => new Kart(i, spec));
    this.player = this.karts[PLAYER_INDEX];
    this.karts.forEach((k, i) => {
      const slot = this.track.gridSlot(i);
      k.reset(slot.x, slot.z, slot.heading);
      k.s = ((slot.s % this.track.length) + this.track.length) % this.track.length;
      k.sampleIdx = this.track.nearest(k.x, k.z, Math.floor((k.s / this.track.length) * 720));
      k.progress = slot.s;
      k.lap = 1; k.sector = 0;
    });
    this.tow = new Tow();
    this.items = new Items(this.track);
    this.phase = 'countdown'; // countdown | racing | finished
    this.countdown = 3.6;
    this.time = 0;
    this.events = [];
    this.banner = '';
    this.bannerTime = 0;
    this.bestPosition = 8;
    this.finishOrder = [];
    this.updateStandings();
  }

  updateStandings() {
    this.standings = [...this.karts].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });
    this.standings.forEach((k, i) => { k.position = i + 1; });
    if (this.phase === 'racing') this.bestPosition = Math.min(this.bestPosition, this.player.position);
  }

  // playerInput: {throttle, steer, drift, releaseTow, useItem}
  step(input) {
    this.events.length = 0;
    if (this.bannerTime > 0) this.bannerTime -= DT;
    if (this.phase === 'countdown') {
      this.countdown -= DT;
      if (this.countdown <= 0) { this.phase = 'racing'; this.banner = 'GO!'; this.bannerTime = 1.1; this.events.push({ type: 'go' }); }
      return;
    }
    if (this.phase === 'finished') {
      // karts keep rolling gently behind the results table
      for (const k of this.karts) {
        const ai = aiInput(k, this.track, this.karts, this.player, null, DT, true);
        k.step(DT, { throttle: 0.55, steer: ai.steer, drift: false }, 19, k.surface);
        this.trackKart(k);
      }
      this.collide();
      return;
    }

    this.time += DT;
    const finalSector = this.player.lap === LAPS && this.player.s > this.track.length * 0.75;

    // player
    if (input.releaseTow) {
      const r = this.tow.release(this.player);
      if (r) {
        this.player.boostTime = Math.max(this.player.boostTime, r.duration);
        this.player.boostPower = 14;
        this.player.boostCeil = r.ceil;
        this.tow.passSide = this.player.lat <= 0 ? 1 : -1;
        this.events.push({ type: 'tow-release', prime: r.prime, over: r.over });
        if (r.prime) { this.banner = 'PERFECT SLINGSHOT!'; this.bannerTime = 1.4; }
      } else {
        this.events.push({ type: 'tow-denied' });
      }
    }
    if (input.useItem) this.items.use(this.player, this.events);
    const towEvent = this.tow.update(DT, this.player, this.karts);
    if (towEvent) this.events.push({ type: 'tow-' + towEvent });

    let steer = input.steer;
    if (this.tow.boosting && this.player.boostTime > 0) {
      // gentle pull toward the passing lane; player keeps 75% authority
      const wantLat = this.tow.passSide * 2.8;
      steer = steer * 0.75 + Math.max(-0.5, Math.min(0.5, (wantLat - this.player.lat) * 0.12));
    } else this.tow.boosting = false;

    this.player.step(DT, { throttle: input.throttle, steer, drift: input.drift }, PHYS.topSpeed, this.player.surface);
    this.trackKart(this.player);

    // AI
    for (const k of this.karts) {
      if (k === this.player) continue;
      const ai = aiInput(k, this.track, this.karts, this.player, this.rng, DT, finalSector);
      k.step(DT, ai, ai.ceiling, k.surface);
      this.trackKart(k);
      // AI uses items on a simple timer
      if (k.item && this.rng() < DT * 0.25) this.items.use(k, this.events);
    }

    this.items.update(DT, this.karts, this.rng, this.events);
    this.collide();
    this.updateStandings();

    for (const k of this.karts) {
      if (!k.finished && k.lap > LAPS) {
        k.finished = true;
        k.finishTime = this.time;
        this.finishOrder.push(k);
        if (k === this.player) {
          this.phase = 'finished';
          this.banner = 'FINISH!';
          this.bannerTime = 2;
          this.events.push({ type: 'finish' });
          // project remaining finish times from gaps for the results table
          for (const o of this.standings) {
            if (!o.finished) {
              const remain = (LAPS * this.track.length) - o.progress;
              o.finishTime = this.time + Math.max(0.4, remain / Math.max(12, o.speed));
              o.projected = true;
            }
          }
          this.updateStandings();
        }
      }
    }
  }

  trackKart(k) {
    const idx = this.track.nearest(k.x, k.z, k.sampleIdx);
    const sample = this.track.samples[idx];
    const prevS = k.s;
    k.sampleIdx = idx;
    k.s = sample.s;
    k.lat = this.track.lateral(sample, k.x, k.z);
    k.surface = this.track.surface(sample, k.lat);

    // barrier: slide along the runoff edge instead of bouncing
    const limit = sample.width / 2 + 6.8;
    if (Math.abs(k.lat) > limit) {
      const excess = Math.abs(k.lat) - limit;
      const sign = Math.sign(k.lat);
      // right vector = (-dz, dx); move back toward the centreline
      k.x += sample.dz * sign * excess;
      k.z += -sample.dx * sign * excess;
      k.lat = sign * limit;
      const fx = Math.sin(k.heading), fz = Math.cos(k.heading);
      const latVel = k.vx * -fz + k.vz * fx;
      k.vx -= -fz * latVel * 0.85;
      k.vz -= fx * latVel * 0.85;
      if (Math.abs(k.speed) > 14) { k.bumpFlash = 0.25; if (k === this.player) this.tow.hardBump(); }
    }

    // lap / sector bookkeeping from arc-position wrap
    const L = this.track.length;
    let delta = k.s - prevS;
    if (delta < -L / 2) delta += L;
    if (delta > L / 2) delta -= L;
    k.progress += delta;
    const newLap = Math.floor(k.progress / L) + 1;
    if (newLap > k.lap && this.phase === 'racing') {
      const lapTime = this.time - k.lapStart;
      if (k.lap >= 1 && lapTime > 20) k.bestLap = k.bestLap === null ? lapTime : Math.min(k.bestLap, lapTime);
      k.lapStart = this.time;
      k.lap = newLap;
      if (k === this.player && newLap <= LAPS) {
        this.banner = newLap === LAPS ? 'FINAL LAP!' : `LAP ${newLap}`;
        this.bannerTime = 1.6;
        this.events.push({ type: 'lap', lap: newLap });
      }
    } else if (newLap < k.lap) {
      k.lap = Math.max(1, newLap);
    }
    k.sector = Math.floor((((k.progress % L) + L) % L) / L * 4);

    // wrong-way + stuck watchdog
    const fx = Math.sin(k.heading), fz = Math.cos(k.heading);
    const facing = fx * sample.dx + fz * sample.dz;
    k.wrongWayTime = facing < -0.4 && k.speed > 3 ? k.wrongWayTime + DT : 0;
    k.stuckTime = Math.abs(k.speed) < 1 && this.phase === 'racing' && !k.finished ? k.stuckTime + DT : 0;
    if (k.stuckTime > 3.5) {
      const f = this.track.frameAt(k.s);
      k.x = f.x; k.z = f.z;
      k.heading = Math.atan2(f.dx, f.dz);
      k.vx = f.dx * 8; k.vz = f.dz * 8;
      k.stuckTime = 0;
      this.events.push({ type: 'respawn', kart: k });
    }
  }

  collide() {
    for (let i = 0; i < this.karts.length; i++) {
      for (let j = i + 1; j < this.karts.length; j++) {
        const a = this.karts[i], b = this.karts[j];
        const dx = b.x - a.x, dz = b.z - a.z;
        const d2 = dx * dx + dz * dz, min = PHYS.kartRadius * 2;
        if (d2 > min * min || d2 === 0) continue;
        const d = Math.sqrt(d2), nx = dx / d, nz = dz / d;
        const push = (min - d) / 2;
        a.x -= nx * push; a.z -= nz * push;
        b.x += nx * push; b.z += nz * push;
        const rel = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
        if (rel < 0) {
          const impulse = -rel * 0.6;
          a.vx -= nx * impulse; a.vz -= nz * impulse;
          b.vx += nx * impulse; b.vz += nz * impulse;
          if (rel < -7) {
            a.bumpFlash = 0.25; b.bumpFlash = 0.25;
            if (a === this.player || b === this.player) {
              this.tow.hardBump();
              if (this.tow.boosting) { this.player.boostTime = 0; this.tow.boosting = false; this.player.vx *= 0.72; this.player.vz *= 0.72; }
            }
            this.events.push({ type: 'bump' });
          }
        }
      }
    }
  }
}

export function formatTime(t) {
  if (t === null || t === undefined || !isFinite(t)) return '--:--.-';
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}
