// AI rivals: waypoint lookahead, curvature throttle, bounded rubber-band.
import { PHYS } from './config.js';

export function aiInput(kart, track, karts, player, rng, dt, finalSector) {
  const look = 9 + Math.abs(kart.speed) * 0.55;
  let lane = kart.lane;
  // avoid a kart directly ahead: shift to the emptier side
  for (const other of karts) {
    if (other === kart) continue;
    const dx = other.x - kart.x, dz = other.z - kart.z;
    const fx = Math.sin(kart.heading), fz = Math.cos(kart.heading);
    const lon = dx * fx + dz * fz, lat = dx * -fz + dz * fx;
    if (lon > 0 && lon < 7 && Math.abs(lat) < 2.4) lane += lat > 0 ? -2.6 : 2.6;
  }
  lane = Math.max(-4.4, Math.min(4.4, lane));
  const f = track.frameAt(kart.s + look);
  const tx = f.x - f.dz * lane, tz = f.z + f.dx * lane;
  const want = Math.atan2(tx - kart.x, tz - kart.z);
  let diff = Math.atan2(Math.sin(want - kart.heading), Math.cos(want - kart.heading));
  const steer = Math.max(-1, Math.min(1, diff * 2.1));

  // throttle from curvature ahead: brake for the hairpin, flat on straights
  const ahead = track.frameAt(kart.s + 16 + Math.abs(kart.speed) * 0.7);
  const curveSpeed = 30 - Math.min(17, ahead.curve * 30);
  let throttle = 1;
  if (kart.speed > curveSpeed + 2.5) throttle = -0.7;
  else if (kart.speed > curveSpeed) throttle = 0.15;

  // bounded rubber-band vs the player, off in the final sector
  let ceiling = PHYS.topSpeed * kart.skill;
  if (!finalSector && player) {
    const gap = player.progress - kart.progress;
    let adj = 0;
    if (gap > 160) adj = 0.07; else if (gap > 80) adj = 0.04;
    else if (gap < -160) adj = -0.05; else if (gap < -80) adj = -0.03;
    ceiling *= 1 + adj;
  }

  // simple AI drafting: tailing anyone for 2 s earns a small boost
  kart.aiTowCooldown = Math.max(0, kart.aiTowCooldown - dt);
  let tailing = false;
  for (const other of karts) {
    if (other === kart) continue;
    const dx = other.x - kart.x, dz = other.z - kart.z;
    const fx = Math.sin(kart.heading), fz = Math.cos(kart.heading);
    const lon = dx * fx + dz * fz, lat = dx * -fz + dz * fx;
    if (lon > 4 && lon < 15 && Math.abs(lat) < 2 && kart.speed > 14) tailing = true;
  }
  kart.aiTowTime = tailing ? kart.aiTowTime + dt : 0;
  if (kart.aiTowTime > 2 && kart.aiTowCooldown <= 0) {
    kart.boostTime = Math.max(kart.boostTime, 1);
    kart.boostPower = 8; kart.boostCeil = 3;
    kart.aiTowCooldown = 8; kart.aiTowTime = 0;
  }

  // rare seeded wide line, never a spin
  if (rng && rng() < dt * 0.004) kart.lane = Math.max(-4, Math.min(4, kart.lane + (rng() - 0.5) * 3));

  const drift = Math.abs(diff) > 0.62 && kart.speed > 16;
  return { throttle, steer, drift, ceiling };
}
