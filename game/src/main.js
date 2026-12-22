// Slipstream Syndicate — entry point, input, fixed-step game loop.
import { DT, SEED } from './config.js';
import { Race } from './race.js';
import { Renderer } from './render.js';
import { Hud } from './hud.js';
import { GameAudio } from './audio.js';
import { stageShot } from './shots.js';

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed')) || SEED;
const shot = params.get('shot');

const race = new Race(seed);
const renderer = new Renderer(canvas, race.track);
const hud = new Hud(canvas, race.track);
const audio = new GameAudio();

let mode = 'menu'; // menu | race | paused | results
const keys = new Set();
let releaseQueued = false;
let itemQueued = false;
let lastCount = 4;

if (shot) {
  const staged = stageShot(race, shot);
  mode = staged.mode;
  // settle the camera behind the player before the capture frame
  renderer.time = 10;
  for (let i = 0; i < 90; i++) renderer.draw(race, DT);
  hud.draw(race, mode);
  status.textContent = `shot ${shot} ${JSON.stringify(staged.assert)}`;
  document.title = `shot-${shot}`;
  window.__shotAssert = staged.assert;
} else {
  addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
    if (e.repeat) return;
    keys.add(k);
    audio.ensure();
    if (k === 'enter' && mode === 'menu') startRace();
    else if (k === 'r' && mode !== 'menu') startRace();
    else if ((k === 'p' || k === 'escape') && (mode === 'race' || mode === 'paused')) {
      mode = mode === 'race' ? 'paused' : 'race';
    } else if (k === 'm') {
      status.textContent = audio.toggleMute() ? 'muted' : 'sound on';
    }
    if (k === ' ' || k === 'e') releaseQueued = true;
    if (k === 'f') itemQueued = true;
  });
  addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  canvas.addEventListener('pointerdown', () => {
    audio.ensure();
    if (mode === 'menu') startRace();
  });

  let acc = 0, last = performance.now();
  const frame = (now) => {
    requestAnimationFrame(frame);
    let elapsed = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (mode === 'menu') {
      // attract mode: AI laps behind the menu
      acc += elapsed;
      while (acc >= DT) { race.step({ throttle: 0, steer: 0, drift: false }); acc -= DT; }
      if (race.phase === 'countdown') race.phase = 'racing';
      renderer.draw(race, elapsed);
      hud.draw(race, 'menu');
      return;
    }
    if (mode === 'paused') {
      renderer.draw(race, 0);
      hud.draw(race, 'paused');
      return;
    }
    acc += elapsed;
    while (acc >= DT) {
      const input = readInput();
      race.step(input);
      acc -= DT;
      for (const ev of race.events) audio.event(ev.type);
      if (race.phase === 'countdown') {
        const n = Math.ceil(race.countdown - 0.6);
        if (n !== lastCount && n >= 1) { audio.event('count'); lastCount = n; }
      }
      if (race.phase === 'finished' && mode === 'race') mode = 'results';
    }
    renderer.draw(race, elapsed);
    hud.draw(race, mode);
    audio.update(race.player.speed, race.tow.charge, race.phase === 'racing');
    status.textContent = `P${race.player.position} lap ${Math.min(race.player.lap, 3)} tow ${Math.round(race.tow.charge)}%`;
  };
  requestAnimationFrame(frame);
}

function startRace() {
  race.reset();
  mode = 'race';
  lastCount = 4;
  releaseQueued = false;
  itemQueued = false;
  status.textContent = 'race started';
}

function readInput() {
  const up = keys.has('w') || keys.has('arrowup');
  const down = keys.has('s') || keys.has('arrowdown');
  const left = keys.has('a') || keys.has('arrowleft');
  const right = keys.has('d') || keys.has('arrowright');
  const input = {
    throttle: up ? 1 : down ? -1 : 0,
    steer: (right ? 1 : 0) - (left ? 1 : 0),
    drift: keys.has('shift'),
    releaseTow: releaseQueued,
    useItem: itemQueued,
  };
  releaseQueued = false;
  itemQueued = false;
  return input;
}
