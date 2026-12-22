// Item boxes on the racing line: Turbo / Shield / Oil, seeded draw.
import { ITEMS } from './config.js';

export class Items {
  constructor(track) {
    this.boxes = [];
    const spots = [0.06, 0.22, 0.38, 0.55, 0.71, 0.87];
    for (const frac of spots) {
      for (const lat of [-3.4, 0, 3.4]) {
        const f = track.frameAt(frac * track.length);
        this.boxes.push({
          x: f.x - f.dz * lat, z: f.z + f.dx * lat,
          s: frac * track.length, lat, active: true, respawn: 0, spin: frac * 9 + lat,
        });
      }
    }
    this.oils = []; // {x,z,age,owner}
  }

  update(dt, karts, rng, events) {
    for (const b of this.boxes) {
      if (!b.active) {
        b.respawn -= dt;
        if (b.respawn <= 0) b.active = true;
        continue;
      }
      for (const k of karts) {
        if (k.item || k.finished) continue;
        if (Math.hypot(k.x - b.x, k.z - b.z) < 2.1) {
          b.active = false; b.respawn = 6;
          k.item = ITEMS[Math.floor(rng() * ITEMS.length)];
          events.push({ type: 'pickup', kart: k, item: k.item });
          break;
        }
      }
    }
    for (let i = this.oils.length - 1; i >= 0; i--) {
      const o = this.oils[i];
      o.age += dt;
      if (o.age > 25) { this.oils.splice(i, 1); continue; }
      if (o.age < 1.2) continue;
      for (const k of karts) {
        if (k === o.owner || k.spinTime > 0 || k.finished) continue;
        if (Math.hypot(k.x - o.x, k.z - o.z) < 1.7) {
          if (k.shieldTime > 0) { k.shieldTime = 0; events.push({ type: 'shield-block', kart: k }); }
          else { k.spinTime = 1.1; events.push({ type: 'spin', kart: k }); }
          this.oils.splice(i, 1);
          break;
        }
      }
    }
  }

  use(kart, events) {
    if (!kart.item) return false;
    const item = kart.item;
    kart.item = null;
    if (item === 'TURBO') { kart.boostTime = Math.max(kart.boostTime, 1.6); kart.boostPower = 14; kart.boostCeil = 7; }
    else if (item === 'SHIELD') { kart.shieldTime = 8; }
    else if (item === 'OIL') {
      const fx = Math.sin(kart.heading), fz = Math.cos(kart.heading);
      this.oils.push({ x: kart.x - fx * 3, z: kart.z - fz * 3, age: 0, owner: kart });
    }
    events.push({ type: 'use', kart, item });
    return true;
  }
}
