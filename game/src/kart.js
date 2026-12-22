// One kart's arcade physics — shared by the player and every AI rival.
import { PHYS } from './config.js';

export class Kart {
  constructor(index, spec) {
    this.index = index;
    this.name = spec.name; this.color = spec.color; this.dark = spec.dark;
    this.skill = spec.skill; this.lane = spec.lane;
    this.reset(0, 0, 0);
  }

  reset(x, z, heading) {
    this.x = x; this.z = z; this.heading = heading;
    this.vx = 0; this.vz = 0;
    this.speed = 0;            // forward speed m/s (signed)
    this.steerVis = 0;         // visual front-wheel / body lean input -1..1
    this.drifting = false;
    this.driftDir = 0;
    this.driftTime = 0;
    this.driftTier = 0;        // 0 none, 1 blue, 2 orange mini-boost ready
    this.boostTime = 0;
    this.boostPower = 0;
    this.boostCeil = 0;
    this.sampleIdx = 0;
    this.s = 0;                // arc position on centreline
    this.lat = 0;
    this.lap = 1;
    this.progress = 0;         // lap*length + s, for standings
    this.sector = 0;
    this.finished = false;
    this.finishTime = null;
    this.bestLap = null;
    this.lapStart = 0;
    this.item = null;
    this.shieldTime = 0;
    this.spinTime = 0;
    this.stuckTime = 0;
    this.wrongWayTime = 0;
    this.surface = 'asphalt';
    this.aiTowTime = 0;
    this.aiTowCooldown = 0;
    this.bumpFlash = 0;
  }

  forward() { return [Math.sin(this.heading), Math.cos(this.heading)]; }

  // input: {throttle -1..1, steer -1..1, drift bool}
  step(dt, input, ceiling, surface) {
    const [fx, fz] = this.forward();
    let fSpeed = this.vx * fx + this.vz * fz;
    // lateral velocity component (right vector = (-fz, fx))
    let lSpeed = this.vx * -fz + this.vz * fx;

    let top = ceiling;
    if (surface === 'runoff') top = Math.min(top, PHYS.offroadTop);
    if (surface === 'kerb') top = Math.min(top, PHYS.kerbTop);
    if (this.boostTime > 0) top += this.boostCeil;

    if (this.spinTime > 0) {
      this.spinTime -= dt;
      this.heading += 9 * dt;
      fSpeed *= Math.max(0, 1 - 3.2 * dt);
    } else {
      // steering authority grows with speed, fades near top speed
      const speedFac = Math.min(1, Math.abs(fSpeed) / 9) * (1 - 0.35 * Math.min(1, Math.abs(fSpeed) / PHYS.topSpeed));
      const wantDrift = input.drift && Math.abs(input.steer) > 0.25 && fSpeed > 11;
      if (wantDrift && !this.drifting) { this.drifting = true; this.driftDir = Math.sign(input.steer); this.driftTime = 0; }
      if (this.drifting) {
        if (!input.drift || fSpeed < 7) {
          // release: pay out the mini-boost
          if (this.driftTier === 2) { this.boostTime = Math.max(this.boostTime, 1.15); this.boostPower = 13; this.boostCeil = 5; }
          else if (this.driftTier === 1) { this.boostTime = Math.max(this.boostTime, 0.65); this.boostPower = 10; this.boostCeil = 3; }
          this.drifting = false; this.driftTime = 0; this.driftTier = 0;
        } else {
          this.driftTime += dt;
          this.driftTier = this.driftTime > 1.5 ? 2 : this.driftTime > 0.7 ? 1 : 0;
        }
      }
      const steerMul = this.drifting ? PHYS.driftSteerMul : 1;
      this.heading += input.steer * PHYS.steerRate * steerMul * speedFac * dt * (fSpeed < 0 ? -1 : 1);
      this.steerVis += (input.steer - this.steerVis) * Math.min(1, 10 * dt);

      if (input.throttle > 0) {
        const taper = Math.max(0, 1 - fSpeed / (top + 6));
        fSpeed += PHYS.accel * input.throttle * (0.35 + 0.65 * taper) * dt;
      } else if (input.throttle < 0) {
        if (fSpeed > 0.6) fSpeed += PHYS.brake * input.throttle * dt;
        else fSpeed = Math.max(-PHYS.reverseTop, fSpeed + 7 * input.throttle * dt);
      }
      // rolling drag toward the ceiling
      if (fSpeed > top) fSpeed -= (fSpeed - top) * 1.6 * dt + 2 * dt;
      fSpeed -= fSpeed * PHYS.drag * dt * Math.abs(fSpeed) * 0.12;
      if (surface === 'runoff') fSpeed -= fSpeed * 0.55 * dt;
      if (this.boostTime > 0) {
        this.boostTime -= dt;
        fSpeed += this.boostPower * dt;
      }
    }

    // grip: kill lateral velocity (less while drifting -> the slide)
    const keep = Math.pow(this.drifting ? PHYS.driftGrip : PHYS.grip, dt * 8);
    lSpeed *= keep;
    if (this.drifting) lSpeed += this.driftDir * 2.6 * dt * Math.min(1, fSpeed / 20);

    const [nfx, nfz] = this.forward();
    this.vx = nfx * fSpeed + -nfz * lSpeed;
    this.vz = nfz * fSpeed + nfx * lSpeed;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.speed = fSpeed;
    if (this.shieldTime > 0) this.shieldTime -= dt;
    if (this.bumpFlash > 0) this.bumpFlash -= dt;
  }
}
