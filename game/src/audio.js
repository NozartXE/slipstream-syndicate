// Procedural WebAudio: engine, tow wind, release, pickup, countdown, finish.
export class GameAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engine = null;
    this.wind = null;
  }

  ensure() {
    if (this.ctx || typeof window === 'undefined' || !window.AudioContext) return;
    try {
      this.ctx = new window.AudioContext();
      const ctx = this.ctx;
      this.master = ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(ctx.destination);
      // engine: two detuned saws through a lowpass
      this.engineGain = ctx.createGain(); this.engineGain.gain.value = 0;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
      this.oscA = ctx.createOscillator(); this.oscA.type = 'sawtooth';
      this.oscB = ctx.createOscillator(); this.oscB.type = 'square';
      this.oscA.connect(lp); this.oscB.connect(lp);
      lp.connect(this.engineGain); this.engineGain.connect(this.master);
      this.oscA.start(); this.oscB.start();
      // tow wind: filtered noise
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      let seed = 22222;
      for (let i = 0; i < len; i++) { seed = (seed * 16807) % 2147483647; data[i] = seed / 2147483647 * 2 - 1; }
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      this.windFilter = ctx.createBiquadFilter(); this.windFilter.type = 'bandpass';
      this.windFilter.frequency.value = 600; this.windFilter.Q.value = 1.1;
      this.windGain = ctx.createGain(); this.windGain.gain.value = 0;
      src.connect(this.windFilter); this.windFilter.connect(this.windGain);
      this.windGain.connect(this.master);
      src.start();
    } catch { this.ctx = null; }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
    return this.muted;
  }

  update(speed, towCharge, racing) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const rpm = 55 + Math.abs(speed) * 6.5;
    this.oscA.frequency.setTargetAtTime(rpm, t, 0.05);
    this.oscB.frequency.setTargetAtTime(rpm * 0.503, t, 0.05);
    this.engineGain.gain.setTargetAtTime(racing ? 0.055 : 0.015, t, 0.1);
    this.windGain.gain.setTargetAtTime(towCharge > 2 ? 0.02 + towCharge / 100 * 0.11 : 0, t, 0.08);
    this.windFilter.frequency.setTargetAtTime(500 + towCharge * 9, t, 0.08);
  }

  blip(freq, dur = 0.14, type = 'sine', gain = 0.16, slideTo = null) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = type; osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g); g.connect(this.master);
    osc.start(t); osc.stop(t + dur + 0.02);
  }

  event(type) {
    if (!this.ctx) return;
    if (type === 'go') this.blip(880, 0.35, 'square', 0.14);
    else if (type === 'count') this.blip(440, 0.16, 'square', 0.12);
    else if (type === 'tow-acquired') this.blip(660, 0.12, 'sine', 0.1, 990);
    else if (type === 'tow-release') this.blip(320, 0.5, 'sawtooth', 0.14, 1280);
    else if (type === 'tow-denied') this.blip(180, 0.12, 'square', 0.08);
    else if (type === 'pickup') { this.blip(784, 0.1, 'sine', 0.14); setTimeout(() => this.blip(1175, 0.14, 'sine', 0.14), 70); }
    else if (type === 'use') this.blip(520, 0.2, 'triangle', 0.15, 1040);
    else if (type === 'bump') this.blip(110, 0.18, 'triangle', 0.2, 60);
    else if (type === 'lap') { this.blip(659, 0.12, 'sine', 0.13); setTimeout(() => this.blip(988, 0.18, 'sine', 0.13), 90); }
    else if (type === 'finish') [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => this.blip(f, 0.3, 'triangle', 0.16), i * 140));
  }
}
