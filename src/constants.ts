import { Club } from './types';

export const HOLE_INFO = {
  number: 1,
  name: 'Blue Lagoon',
  par: 4,
  teePos: { x: 0, z: 0 },
  pinPos: { x: 2, z: -340 },
};

// 1 world unit = 1 yard
// Gravity in yards/s^2 (9.81 m/s^2 / 0.9144 m/yd ≈ 10.73)
export const GRAVITY_YDS = 10.73;

export const BALL_RADIUS = 0.22; // Slightly oversized for 3D visibility
export const CUP_RADIUS = 0.85; // Generous arcade-style cup radius (Pangya feel)

export const CLUBS: Club[] = [
  { id: '1W', name: '1 Wood (Driver)', shortName: '1W', maxDistance: 240, loftDeg: 11.5 },
  { id: '3W', name: '3 Wood', shortName: '3W', maxDistance: 210, loftDeg: 15.5 },
  { id: '5I', name: '5 Iron', shortName: '5I', maxDistance: 175, loftDeg: 24 },
  { id: '7I', name: '7 Iron', shortName: '7I', maxDistance: 145, loftDeg: 32 },
  { id: 'PW', name: 'Pitching Wedge', shortName: 'PW', maxDistance: 105, loftDeg: 44 },
  { id: 'PT', name: 'Putter', shortName: 'PT', maxDistance: 35, loftDeg: 0, isPutter: true },
];

export const SURFACE_POWER_MULT: Record<string, number> = {
  tee: 1.0,
  fairway: 1.0,
  rough: 0.8,
  bunker: 0.58,
  green: 1.0,
  water: 1.0,
  oob: 1.0,
};

export const SURFACE_LABELS: Record<string, { label: string; color: string }> = {
  tee: { label: 'TEE', color: '#38bdf8' },
  fairway: { label: 'FAIRWAY', color: '#4ade80' },
  rough: { label: 'ROUGH', color: '#a3e635' },
  bunker: { label: 'BUNKER', color: '#fbbf24' },
  green: { label: 'GREEN', color: '#34d399' },
  water: { label: 'WATER', color: '#60a5fa' },
  oob: { label: 'O.B.', color: '#f87171' },
};
