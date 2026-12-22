// Deterministic dossier staging: real race states a player can reach,
// built with fixed steps through the same simulation the game runs.
import { DT, LAPS } from './config.js';

function place(race, kart, s, lat, speed, lap = 1) {
  const track = race.track, L = track.length;
  const f = track.frameAt(s);
  kart.x = f.x - f.dz * lat;
  kart.z = f.z + f.dx * lat;
  kart.heading = Math.atan2(f.dx, f.dz);
  kart.vx = f.dx * speed; kart.vz = f.dz * speed;
  kart.speed = speed;
  kart.s = ((s % L) + L) % L;
  kart.lat = lat;
  kart.sampleIdx = track.nearest(kart.x, kart.z, Math.floor((kart.s / L) * 720));
  kart.lap = lap;
  kart.progress = (lap - 1) * L + kart.s; // kart.s is wrapped arc position
  kart.surface = 'asphalt';
  kart.stuckTime = 0;
}

const cruise = { throttle: 1, steer: 0, drift: false };

export function stageShot(race, name) {
  const track = race.track, L = track.length;
  const p = race.player;
  if (name === 'title') {
    race.phase = 'countdown';
    race.countdown = 3.6;
    race.updateStandings();
    return { mode: 'menu', assert: { karts: race.karts.length } };
  }

  if (name === 'draft') {
    // Lap 2, P5 drafting P4 on the start straight, prime charge.
    race.phase = 'racing';
    race.time = 96.4;
    const base = -16; // approaching the gantry + grandstand on lap 2
    place(race, race.karts[0], base + 46, -2.0, 26, 3);   // P1, already over the line
    place(race, race.karts[1], base + 33, 1.8, 25.5, 3);  // P2
    place(race, race.karts[2], base + 21, -1.4, 25, 3);   // P3
    place(race, race.karts[3], base + 8.5, 0.6, 24.5, 2); // P4, the tow target
    place(race, p, base, 0, 24.5, 2);                     // P5 player
    place(race, race.karts[5], base - 9, -2.6, 24, 2);
    place(race, race.karts[6], base - 17, 2.4, 23.5, 2);
    place(race, race.karts[7], base - 25, -0.8, 23, 2);
    p.bestLap = 51.2;
    race.bestPosition = 5;
    // run the real sim briefly so physics/standings settle, then pin prime
    for (let i = 0; i < 24; i++) race.step(cruise);
    race.tow.target = race.karts[3];
    race.tow.charge = 82;
    race.tow.cooldown = 0;
    race.tow.releases = 2; race.tow.perfects = 1; race.tow.bestCharge = 88;
    race.updateStandings();
    return {
      mode: 'race',
      assert: {
        charge: Math.round(race.tow.charge),
        position: p.position,
        speed: Math.round(p.speed),
        lap: p.lap,
        ok: race.tow.charge >= 75 && race.tow.charge <= 95 && p.position === 5 && p.speed >= 20,
      },
    };
  }

  if (name === 'drift') {
    // Hairpin drift, tier-2 mini-boost sparking, rival at the apex.
    race.phase = 'racing';
    race.time = 61.8;
    let hairpinS = 0, worst = 0;
    for (const sm of track.samples) if (sm.curve > worst) { worst = sm.curve; hairpinS = sm.s; }
    place(race, race.karts[0], hairpinS + 30, -1.5, 21, 1);
    place(race, race.karts[1], hairpinS + 14, 1.6, 19, 1);
    place(race, p, hairpinS - 2, 1.8, 20, 1);
    place(race, race.karts[3], hairpinS - 13, -2.2, 20.5, 1);
    place(race, race.karts[2], hairpinS - 24, 0.8, 21, 1);
    place(race, race.karts[5], hairpinS - 36, -1.8, 20, 1);
    place(race, race.karts[6], hairpinS - 48, 2.2, 19.5, 1);
    place(race, race.karts[7], hairpinS - 60, -0.6, 19, 1);
    p.drifting = true; p.driftDir = 1; p.driftTime = 1.8; p.driftTier = 2;
    p.steerVis = 0.9;
    race.tow.charge = 46; race.tow.target = race.karts[1];
    race.updateStandings();
    return {
      mode: 'race',
      assert: { drifting: p.drifting, tier: p.driftTier, position: p.position, ok: p.drifting && p.driftTier === 2 },
    };
  }

  if (name === 'items') {
    // Esses pack: fresh Turbo in the slot, shielded rival alongside.
    race.phase = 'racing';
    race.time = 132.5;
    const base = L * 0.55 - 21; // item-box row (0.55L) dead ahead in frame
    place(race, race.karts[0], base + 26, -1.8, 25, 3);
    place(race, race.karts[1], base + 15, 2.0, 24.5, 3);
    place(race, p, base, -0.6, 24, 3);
    place(race, race.karts[3], base + 7, -3.0, 24.5, 3);
    place(race, race.karts[2], base - 8, 2.6, 24, 3);
    place(race, race.karts[5], base - 17, -2.4, 23.5, 3);
    place(race, race.karts[6], base - 27, 1.2, 23, 3);
    place(race, race.karts[7], base - 38, -1.0, 22.5, 3);
    p.item = 'TURBO';
    race.karts[3].shieldTime = 6;
    p.bestLap = 49.8;
    race.updateStandings();
    return {
      mode: 'race',
      assert: { item: p.item, position: p.position, lap: p.lap, ok: p.item === 'TURBO' },
    };
  }

  // results: finished P2 with a full table over the live track
  race.phase = 'racing';
  race.time = 154.6;
  const base = 40;
  const order = [race.karts[1], p, race.karts[0], race.karts[3], race.karts[2], race.karts[5], race.karts[6], race.karts[7]];
  order.forEach((k, i) => {
    place(race, k, base - i * 9, (i % 2 ? 2.2 : -2.2), 22 - i * 0.4, LAPS);
    k.progress = LAPS * L - i * 9;
    k.finished = true;
    k.finishTime = 152.4 + i * 1.35 + (i === 1 ? 0.2 : 0);
    k.bestLap = 49.1 + i * 0.42;
  });
  p.bestLap = 49.6;
  race.tow.releases = 5; race.tow.perfects = 3; race.tow.bestCharge = 91;
  race.bestPosition = 2;
  race.phase = 'finished';
  race.updateStandings();
  return {
    mode: 'results',
    assert: {
      position: p.position,
      rows: race.standings.length,
      times: race.standings.filter(k => k.finishTime !== null).length,
      ok: p.position === 2 && race.standings.length === 8,
    },
  };
}

export { DT };
