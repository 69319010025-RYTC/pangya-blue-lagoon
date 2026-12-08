import * as THREE from 'three';

export type SurfaceType =
  | 'tee'
  | 'fairway'
  | 'rough'
  | 'bunker'
  | 'green'
  | 'water'
  | 'oob';

export interface Club {
  id: string;
  name: string;
  shortName: string;
  maxDistance: number; // in yards
  loftDeg: number;
  isPutter?: boolean;
}

export type SwingPhase =
  | 'aiming'
  | 'power_bar'
  | 'impact_bar'
  | 'ball_flight'
  | 'holed';

export type CameraMode = 'aim' | 'overhead' | 'follow';

export interface Wind {
  speed: number; // m/s
  angleRad: number; // 0 = blowing towards +Z (towards tee), PI = towards -Z (towards green)
}

export interface Spin {
  x: number; // -1 (left/hook) to +1 (right/slice)
  y: number; // -1 (topspin) to +1 (backspin)
}

export interface TerrainSample {
  height: number;
  surface: SurfaceType;
  normal: THREE.Vector3;
}

export interface ShotResult {
  isPangya: boolean;
  accuracyError: number; // -1 to 1 (0 = dead center)
  powerRatio: number; // 0.05 to 1.0 (or 1.05 on Pangya + PowerShot)
}
