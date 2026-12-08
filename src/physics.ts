import * as THREE from 'three';
import {
  BALL_RADIUS,
  CUP_RADIUS,
  GRAVITY_YDS,
  HOLE_INFO,
  SURFACE_POWER_MULT,
} from './constants';
import { sampleTerrain } from './terrain';
import { Club, Spin, SurfaceType, Wind } from './types';

export interface BallPhysicsState {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  spin: Spin;
  isRolling: boolean;
  isFirstBounce: boolean;
  isMoving: boolean;
  carryDistance: number;
  startPos: THREE.Vector3;
}

export type PhysicsEvent = 'none' | 'bounce' | 'stopped' | 'holed' | 'water' | 'oob';

const SURFACE_RESTITUTION: Record<SurfaceType, number> = {
  tee: 0.45,
  fairway: 0.48,
  rough: 0.28,
  bunker: 0.12,
  green: 0.42,
  water: 0.0,
  oob: 0.0,
};

const SURFACE_ROLL_FRICTION: Record<SurfaceType, number> = {
  tee: 4.5,
  fairway: 4.2,
  rough: 9.5,
  bunker: 16.0,
  green: 2.35,
  water: 10.0,
  oob: 10.0,
};

export function createInitialBallState(x: number, z: number): BallPhysicsState {
  const sample = sampleTerrain(x, z);
  const pos = new THREE.Vector3(x, sample.height + BALL_RADIUS, z);
  return {
    pos,
    vel: new THREE.Vector3(0, 0, 0),
    spin: { x: 0, y: 0 },
    isRolling: false,
    isFirstBounce: true,
    isMoving: false,
    carryDistance: 0,
    startPos: pos.clone(),
  };
}

/**
 * Compute initial velocity for a shot given club, aim, power, accuracy, and spin.
 */
export function launchBall(
  state: BallPhysicsState,
  club: Club,
  aimAngleRad: number,
  powerRatio: number,
  accuracyError: number,
  spin: Spin,
  lieSurface: SurfaceType,
  powerShot: boolean
): void {
  const lieMult = SURFACE_POWER_MULT[lieSurface] ?? 1.0;
  const powerBoost = powerShot && !club.isPutter ? 1.08 : 1.0;
  const clampedPower = Math.max(0.05, Math.min(1.1, powerRatio));

  // Accuracy error bends the launch direction (0 on Pangya)
  const maxErrorRad = club.isPutter ? 0.14 : 0.22;
  const launchAngle = aimAngleRad - accuracyError * maxErrorRad;

  const dirX = Math.sin(launchAngle);
  const dirZ = -Math.cos(launchAngle);

  state.startPos.copy(state.pos);
  state.carryDistance = 0;
  state.isFirstBounce = true;
  state.isMoving = true;
  state.spin = { x: spin.x, y: spin.y };

  if (club.isPutter) {
    // Putting: ground roll only
    const targetDist = club.maxDistance * clampedPower;
    const friction = SURFACE_ROLL_FRICTION.green;
    const speed = Math.sqrt(2 * friction * targetDist);
    state.vel.set(dirX * speed, 0, dirZ * speed);
    state.isRolling = true;
    return;
  }

  // Carry target is ~88% of club maxDistance (roll accounts for remaining ~12%)
  const targetCarry = club.maxDistance * 0.88 * lieMult * powerBoost * clampedPower;
  const loftRad = THREE.MathUtils.degToRad(club.loftDeg - spin.y * 2.5);
  const sin2Theta = Math.max(0.25, Math.sin(2 * loftRad));
  const v0 = Math.sqrt((targetCarry * GRAVITY_YDS) / sin2Theta);

  const vHoriz = v0 * Math.cos(loftRad);
  const vVert = v0 * Math.sin(loftRad);

  state.vel.set(dirX * vHoriz, vVert, dirZ * vHoriz);
  state.isRolling = false;
}

/**
 * Advance ball physics by dt seconds.
 */
export function stepPhysics(
  state: BallPhysicsState,
  dt: number,
  wind: Wind
): PhysicsEvent {
  if (!state.isMoving) return 'none';

  const subSteps = 4;
  const subDt = Math.min(dt, 0.05) / subSteps;
  let lastEvent: PhysicsEvent = 'none';

  const windVecX = Math.sin(wind.angleRad) * wind.speed;
  const windVecZ = -Math.cos(wind.angleRad) * wind.speed;

  for (let s = 0; s < subSteps; s++) {
    if (!state.isMoving) break;

    const sample = sampleTerrain(state.pos.x, state.pos.z);

    // Check cup capture first
    const distToPin = Math.hypot(
      state.pos.x - HOLE_INFO.pinPos.x,
      state.pos.z - HOLE_INFO.pinPos.z
    );
    const horizSpeed = Math.hypot(state.vel.x, state.vel.z);
    if (
      distToPin <= CUP_RADIUS &&
      state.pos.y <= sample.height + BALL_RADIUS + 0.6 &&
      horizSpeed < 16
    ) {
      state.pos.set(HOLE_INFO.pinPos.x, sample.height - 0.1, HOLE_INFO.pinPos.z);
      state.vel.set(0, 0, 0);
      state.isMoving = false;
      return 'holed';
    }

    if (!state.isRolling) {
      // Airborne forces: gravity + wind + spin curve + light air drag
      state.vel.y -= GRAVITY_YDS * subDt;

      // Wind drift proportional to wind velocity
      const windInfluence = 0.24;
      state.vel.x += (windVecX - state.vel.x * 0.015) * windInfluence * subDt;
      state.vel.z += (windVecZ - state.vel.z * 0.015) * windInfluence * subDt;

      // Side spin (Magnus force perpendicular to horizontal velocity)
      if (Math.abs(state.spin.x) > 0.01 && horizSpeed > 1) {
        const rightX = -state.vel.z / horizSpeed;
        const rightZ = state.vel.x / horizSpeed;
        const magnusAccel = state.spin.x * 3.8;
        state.vel.x += rightX * magnusAccel * subDt;
        state.vel.z += rightZ * magnusAccel * subDt;
      }

      state.pos.addScaledVector(state.vel, subDt);

      // Re-sample terrain after moving
      const ground = sampleTerrain(state.pos.x, state.pos.z);
      if (state.pos.y <= ground.height + BALL_RADIUS) {
        if (ground.surface === 'water') {
          state.isMoving = false;
          return 'water';
        }
        if (ground.surface === 'oob') {
          state.isMoving = false;
          return 'oob';
        }

        if (state.isFirstBounce) {
          state.carryDistance = Math.hypot(
            state.pos.x - state.startPos.x,
            state.pos.z - state.startPos.z
          );
          state.isFirstBounce = false;

          // Apply topspin/backspin impulse on first bounce
          const speedH = Math.hypot(state.vel.x, state.vel.z);
          if (speedH > 0.5) {
            const spinFactor = 1 - state.spin.y * 0.38; // backspin (+1) slows forward roll, topspin (-1) boosts
            state.vel.x *= spinFactor;
            state.vel.z *= spinFactor;
          }
        }

        state.pos.y = ground.height + BALL_RADIUS;

        // Reflect velocity off terrain normal
        const restitution = SURFACE_RESTITUTION[ground.surface];
        const vDotN = state.vel.dot(ground.normal);
        if (vDotN < 0) {
          state.vel.addScaledVector(ground.normal, -(1 + restitution) * vDotN);
          // Tangential ground damping on bounce
          state.vel.x *= 0.82;
          state.vel.z *= 0.82;
          lastEvent = 'bounce';
        }

        // Transition to rolling if bounce vertical speed is small
        if (Math.abs(state.vel.y) < 1.6) {
          state.vel.y = 0;
          state.isRolling = true;
        }
      }
    } else {
      // Rolling on terrain
      const ground = sampleTerrain(state.pos.x, state.pos.z);

      if (ground.surface === 'water') {
        state.isMoving = false;
        return 'water';
      }
      if (ground.surface === 'oob') {
        state.isMoving = false;
        return 'oob';
      }

      // Slope gravity acceleration: g * (normal projected onto XZ)
      const slopeAccelX = ground.normal.x * GRAVITY_YDS * 0.85;
      const slopeAccelZ = ground.normal.z * GRAVITY_YDS * 0.85;
      state.vel.x += slopeAccelX * subDt;
      state.vel.z += slopeAccelZ * subDt;

      // Rolling friction opposite to velocity
      const speed = Math.hypot(state.vel.x, state.vel.z);
      const friction = SURFACE_ROLL_FRICTION[ground.surface];
      if (speed > 0.001) {
        const decel = Math.min(speed, friction * subDt);
        state.vel.x -= (state.vel.x / speed) * decel;
        state.vel.z -= (state.vel.z / speed) * decel;
      }

      state.pos.x += state.vel.x * subDt;
      state.pos.z += state.vel.z * subDt;

      const newGround = sampleTerrain(state.pos.x, state.pos.z);
      state.pos.y = newGround.height + BALL_RADIUS;

      const finalSpeed = Math.hypot(state.vel.x, state.vel.z);
      const slopeMag = Math.hypot(newGround.normal.x, newGround.normal.z);
      if (finalSpeed < 0.14 && slopeMag < 0.08) {
        state.vel.set(0, 0, 0);
        state.isMoving = false;
        return 'stopped';
      }
    }
  }

  return lastEvent;
}

/**
 * Compute a short trajectory preview arc for the aiming phase.
 */
export function computeTrajectoryPreview(
  startPos: THREE.Vector3,
  club: Club,
  aimAngleRad: number,
  spin: Spin,
  lieSurface: SurfaceType,
  powerShot: boolean
): THREE.Vector3[] {
  const points: THREE.Vector3[] = [];
  const tempState: BallPhysicsState = {
    pos: startPos.clone(),
    vel: new THREE.Vector3(),
    spin: { ...spin },
    isRolling: false,
    isFirstBounce: true,
    isMoving: true,
    carryDistance: 0,
    startPos: startPos.clone(),
  };

  launchBall(tempState, club, aimAngleRad, 1.0, 0, spin, lieSurface, powerShot);

  const dt = 0.06;
  const maxSteps = club.isPutter ? 22 : 48;
  points.push(tempState.pos.clone());

  for (let i = 0; i < maxSteps; i++) {
    const ev = stepPhysics(tempState, dt, { speed: 0, angleRad: 0 });
    points.push(tempState.pos.clone());
    if (ev === 'stopped' || ev === 'water' || ev === 'oob' || ev === 'holed') {
      break;
    }
    if (!club.isPutter && !tempState.isFirstBounce) {
      break;
    }
  }

  return points;
}
