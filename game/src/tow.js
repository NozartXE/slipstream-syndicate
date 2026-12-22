// Drafting ("tow-ribbon") mechanic: acquire a rival ahead, charge the meter
// in their wake, release inside the prime window for a slingshot pass.
import { TOW } from './config.js';

export class Tow {
  constructor() {
    this.target = null;      // Kart or null
    this.charge = 0;         // 0..100
    this.grace = 0;
    this.cooldown = 0;
    this.boosting = false;
    this.releases = 0;
    this.perfects = 0;
    this.bestCharge = 0;
    this.flash = 0;          // denied-release feedback timer
    this.passSide = 1;
  }

  stage() {
    if (this.cooldown > 0) return 'cooldown';
    if (this.charge >= 96) return 'over';
    if (this.charge >= TOW.primeLo) return 'prime';
    if (this.charge >= TOW.releaseMin) return 'charged';
    return 'building';
  }

  // Geometry of `other` relative to `me`: longitudinal gap + lateral offset.
  static relative(me, other) {
    const fx = Math.sin(me.heading), fz = Math.cos(me.heading);
    const dx = other.x - me.x, dz = other.z - me.z;
    return {
      lon: dx * fx + dz * fz,
      lat: dx * -fz + dz * fx,
      dist: Math.hypot(dx, dz),
      headingDiff: Math.abs(Math.atan2(Math.sin(other.heading - me.heading), Math.cos(other.heading - me.heading))),
    };
  }

  candidate(me, karts) {
    let best = null, bestScore = Infinity;
    for (const k of karts) {
      if (k === me || k.finished) continue;
      const r = Tow.relative(me, k);
      if (r.lon < TOW.minDist || r.lon > TOW.maxDist) continue;
      if (Math.abs(r.lat) > TOW.maxLateral) continue;
      if (r.headingDiff > TOW.maxHeadingDeg * Math.PI / 180) continue;
      const score = Math.abs(r.lon - 9) + Math.abs(r.lat) * 2.2;
      if (score < bestScore) { bestScore = score; best = { kart: k, rel: r, score }; }
    }
    return best;
  }

  chargeRate(lon, lat) {
    let base;
    if (lon >= 7 && lon <= 11) base = 34;
    else if (lon >= 4 && lon < 7 || lon > 11 && lon <= 15) base = 24;
    else base = 14;
    return base * Math.max(0.45, 1 - Math.abs(lat) / 4);
  }

  // Returns events: 'acquired' | 'lost' | null. Mutates charge/cooldown.
  update(dt, me, karts) {
    if (this.flash > 0) this.flash -= dt;
    if (this.cooldown > 0) {
      this.cooldown -= dt;
      this.target = null;
      return null;
    }
    if (me.speed < TOW.minSpeed && !this.target) {
      this.charge = Math.max(0, this.charge - TOW.decay * dt);
      return null;
    }
    const cand = this.candidate(me, karts);
    let event = null;
    if (cand && (!this.target || cand.kart === this.target)) {
      if (!this.target) event = 'acquired';
      this.target = cand.kart;
      this.grace = TOW.grace;
      this.charge = Math.min(100, this.charge + this.chargeRate(cand.rel.lon, cand.rel.lat) * dt);
    } else if (cand && this.target && cand.kart !== this.target) {
      // switch only to a clearly better wake; keep 60% of the charge
      const cur = Tow.relative(me, this.target);
      const curScore = Math.abs(cur.lon - 9) + Math.abs(cur.lat) * 2.2;
      if (cand.score < curScore * 0.75) {
        this.target = cand.kart;
        this.charge *= TOW.switchKeep;
        this.grace = TOW.grace;
        event = 'acquired';
      } else if (cur.lon >= TOW.minDist && cur.lon <= TOW.maxDist && Math.abs(cur.lat) <= TOW.maxLateral) {
        this.grace = TOW.grace;
        this.charge = Math.min(100, this.charge + this.chargeRate(cur.lon, cur.lat) * dt);
      } else {
        event = this.decayStep(dt);
      }
    } else {
      event = this.decayStep(dt);
    }
    this.bestCharge = Math.max(this.bestCharge, this.charge);
    return event;
  }

  decayStep(dt) {
    if (this.grace > 0) { this.grace -= dt; return null; }
    if (this.target) { this.target = null; return 'lost'; }
    this.charge = Math.max(0, this.charge - TOW.decay * dt);
    return null;
  }

  hardBump() { this.charge *= 0.5; }

  // Attempt release. Returns {duration, ceil, prime, over} or null (denied).
  release(me) {
    if (this.cooldown > 0 || this.charge < TOW.releaseMin) { this.flash = 0.35; return null; }
    const c = this.charge;
    const prime = c >= TOW.primeLo && c <= TOW.primeHi;
    const over = c > TOW.primeHi;
    const result = {
      duration: 0.9 + (c / 100) * 0.9,
      ceil: 6 + (Math.min(c, 95) - 40) / 60 * 5 + (prime || over ? 1.5 : 0),
      prime, over,
    };
    this.releases++;
    if (prime) this.perfects++;
    this.charge = 0;
    this.target = null;
    this.cooldown = TOW.cooldown;
    this.boosting = true;
    return result;
  }
}
