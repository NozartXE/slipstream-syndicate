// Slipstream Syndicate — all tuning constants in one place.
export const SEED = 20261222;
export const DT = 1 / 60;
export const LAPS = 3;
export const KART_COUNT = 8;
export const PLAYER_INDEX = 4; // grid slot 5 of 8

export const PHYS = {
  topSpeed: 30,          // m/s base ceiling
  accel: 13.5,           // m/s^2 at low speed, tapering
  brake: 22,
  reverseTop: 8,
  drag: 0.012,           // quadratic-ish taper factor
  steerRate: 1.55,       // rad/s at full lock, scaled by speed
  driftSteerMul: 1.45,
  driftGrip: 0.55,       // lateral velocity retained while drifting
  grip: 0.12,            // lateral velocity retained normally
  offroadTop: 17,
  kerbTop: 26,
  kartRadius: 1.1,
};

export const TOW = {
  minDist: 4, maxDist: 18, maxLateral: 2.2, maxHeadingDeg: 35, minSpeed: 12,
  grace: 0.35, decay: 45, switchKeep: 0.6, cooldown: 2.5,
  releaseMin: 40, primeLo: 75, primeHi: 95,
};

export const RACERS = [
  { name: 'VEX',   color: '#e8452c', dark: '#8f2413', skill: 1.015, lane: -2.4 },
  { name: 'MIRA',  color: '#f2a81d', dark: '#9c6708', skill: 1.005, lane: 2.2 },
  { name: 'SOLO',  color: '#2ca58d', dark: '#166857', skill: 0.995, lane: -1.2 },
  { name: 'PIKE',  color: '#7b5ea7', dark: '#4a3570', skill: 1.0,   lane: 1.4 },
  { name: 'YOU',   color: '#2f7fe0', dark: '#17497f', skill: 1.0,   lane: 0 },
  { name: 'JUNO',  color: '#e05a9a', dark: '#8c2f5e', skill: 0.99,  lane: -3.0 },
  { name: 'OTTO',  color: '#8ac926', dark: '#527a12', skill: 0.985, lane: 3.0 },
  { name: 'REZA',  color: '#e8e3d5', dark: '#9a927c', skill: 0.98,  lane: 0.6 },
];

export const ITEMS = ['TURBO', 'SHIELD', 'OIL'];

// Closed-loop control points (x, z) in metres, from the design brief.
export const TRACK_POINTS = [
  [0, 0], [70, -6], [140, -26], [185, -80], [178, -150], [120, -185],
  [60, -168], [18, -205], [-38, -238], [-105, -222], [-148, -160],
  [-138, -92], [-92, -52], [-48, -18],
];
export const TRACK_WIDTHS = [16, 15, 14, 12, 12.5, 13, 14, 13, 12.5, 13, 12, 13, 14, 15];

export const COLORS = {
  skyTop: '#7ec8e8', skyMid: '#bfe6f2', skyLow: '#f6e8c8',
  grass: '#5d9c4e', grassDark: '#4c8740', runoff: '#c9b083',
  asphalt: '#3d4450', asphaltAlt: '#434b58', line: '#e8ecf2',
  kerbA: '#d8402e', kerbB: '#f2f0e8',
  towBuilding: '#7fd4e8', towCharged: '#19c2e8', towPrime: '#ffb020', towOver: '#ff4030',
  panel: 'rgba(12,18,28,0.72)', panelLine: 'rgba(255,255,255,0.18)',
};
