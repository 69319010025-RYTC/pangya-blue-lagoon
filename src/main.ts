import * as THREE from 'three';
import { soundFX } from './audio';
import { CLUBS, HOLE_INFO } from './constants';
import { GameHud } from './hud';
import {
  BallPhysicsState,
  computeTrajectoryPreview,
  createInitialBallState,
  launchBall,
  stepPhysics,
} from './physics';
import { GameScene } from './scene';
import './style.css';
import { sampleTerrain } from './terrain';
import { CameraMode, Club, Spin, SwingPhase, Wind } from './types';

class PangyaGame {
  private readonly gameScene: GameScene;
  private readonly hud: GameHud;

  private ballState: BallPhysicsState;
  private lastSafePos = new THREE.Vector3();

  private phase: SwingPhase = 'aiming';
  private stroke = 1;
  private selectedClub: Club = CLUBS[0];
  private aimAngleRad = 0;
  private spin: Spin = { x: 0, y: 0 };
  private powerShot = false;
  private cameraMode: CameraMode = 'aim';
  private showGreenGrid = false;
  private wind: Wind = { speed: 2.5, angleRad: 0.6 };

  // Swing meter state
  private meterCursor = 0;
  private meterDir = 1;
  private lockedPower: number | null = null;

  // Input state
  private readonly keys = new Set<string>();
  private lastTime = performance.now();
  private elapsed = 0;

  constructor() {
    const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    const hudRoot = document.getElementById('hud') as HTMLElement;

    this.gameScene = new GameScene(canvas);
    this.ballState = createInitialBallState(HOLE_INFO.teePos.x, HOLE_INFO.teePos.z);
    this.lastSafePos.copy(this.ballState.pos);

    this.hud = new GameHud(hudRoot, {
      onSelectClub: (id) => {
        if (this.phase !== 'aiming') return;
        const found = CLUBS.find((c) => c.id === id);
        if (found) {
          this.selectedClub = found;
          soundFX.playClick();
          this.syncHud();
        }
      },
      onTogglePowerShot: () => {
        if (this.phase !== 'aiming') return;
        this.powerShot = !this.powerShot;
        soundFX.playClick();
        this.syncHud();
      },
      onToggleCamera: () => {
        if (this.phase === 'ball_flight') return;
        this.cameraMode = this.cameraMode === 'aim' ? 'overhead' : 'aim';
        soundFX.playClick();
        this.syncHud();
      },
      onToggleGreenGrid: () => {
        this.showGreenGrid = !this.showGreenGrid;
        this.gameScene.greenGrid.visible = this.showGreenGrid;
        soundFX.playClick();
        this.syncHud();
      },
      onSpinChange: (spin) => {
        if (this.phase !== 'aiming') return;
        this.spin = spin;
        this.syncHud();
      },
      onMeterClick: () => this.handleSwingAction(),
      onPlayAgain: () => this.resetHole(),
    });

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));

    this.resetHole();
    requestAnimationFrame(this.loop);
  }

  private resetHole(): void {
    this.ballState = createInitialBallState(HOLE_INFO.teePos.x, HOLE_INFO.teePos.z);
    this.lastSafePos.copy(this.ballState.pos);
    this.stroke = 1;
    this.phase = 'aiming';
    this.powerShot = false;
    this.spin = { x: 0, y: 0 };
    this.cameraMode = 'aim';
    this.meterCursor = 0;
    this.lockedPower = null;
    this.wind = {
      speed: 1.0 + Math.random() * 4.5,
      angleRad: Math.random() * Math.PI * 2,
    };

    this.gameScene.clearTrail();
    this.hud.hideResult();
    this.prepareNextShot();
  }

  private prepareNextShot(): void {
    this.phase = 'aiming';
    this.meterCursor = 0;
    this.meterDir = 1;
    this.lockedPower = null;
    this.cameraMode = 'aim';

    const dx = HOLE_INFO.pinPos.x - this.ballState.pos.x;
    const dz = HOLE_INFO.pinPos.z - this.ballState.pos.z;
    this.aimAngleRad = Math.atan2(dx, -dz);

    const dist = Math.hypot(dx, dz);
    const sample = sampleTerrain(this.ballState.pos.x, this.ballState.pos.z);

    if (sample.surface === 'green') {
      this.selectedClub = CLUBS.find((c) => c.isPutter) ?? CLUBS[CLUBS.length - 1];
      this.showGreenGrid = true;
    } else {
      this.showGreenGrid = dist < 45;
      // Pick shortest club that reaches or Driver if far
      const nonPutters = CLUBS.filter((c) => !c.isPutter);
      this.selectedClub =
        [...nonPutters].reverse().find((c) => c.maxDistance >= dist * 0.95) ?? nonPutters[0];
    }

    this.gameScene.greenGrid.visible = this.showGreenGrid;
    this.syncHud();
  }

  private handleSwingAction(): void {
    if (this.phase === 'aiming') {
      this.phase = 'power_bar';
      this.meterCursor = 0;
      this.meterDir = 1;
      this.lockedPower = null;
      soundFX.playClick();
    } else if (this.phase === 'power_bar') {
      this.lockedPower = Math.max(0.08, this.meterCursor);
      this.phase = 'impact_bar';
      this.meterDir = -1;
      soundFX.playClick();
    } else if (this.phase === 'impact_bar') {
      const powerRatio = this.lockedPower ?? 0.5;
      const isPangya = Math.abs(this.meterCursor) <= 0.028;
      const accuracyError = isPangya
        ? 0
        : THREE.MathUtils.clamp(this.meterCursor * 6.0, -1, 1);

      this.executeShot(powerRatio, accuracyError, isPangya);
    }
  }

  private executeShot(powerRatio: number, accuracyError: number, isPangya: boolean): void {
    const sample = sampleTerrain(this.ballState.pos.x, this.ballState.pos.z);
    this.lastSafePos.copy(this.ballState.pos);

    this.gameScene.clearTrail();
    this.gameScene.setTrailPangya(isPangya);
    this.gameScene.triggerSwingAnimation(powerRatio, Boolean(this.selectedClub.isPutter));
    this.gameScene.triggerImpactBurst(this.ballState.pos, isPangya);

    launchBall(
      this.ballState,
      this.selectedClub,
      this.aimAngleRad,
      powerRatio,
      accuracyError,
      this.spin,
      sample.surface,
      this.powerShot
    );

    this.phase = 'ball_flight';
    this.cameraMode = 'follow';
    this.powerShot = false;

    soundFX.playHit(isPangya, Boolean(this.selectedClub.isPutter));
    if (isPangya) {
      this.hud.showBanner('PANGYA!', '#facc15');
    } else if (Math.abs(accuracyError) < 0.25) {
      this.hud.showBanner('NICE SHOT!', '#4ade80');
    }

    this.syncHud();
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    this.keys.add(e.code);

    if (e.code === 'Space') {
      e.preventDefault();
      this.handleSwingAction();
    } else if (e.code === 'KeyC' && this.phase !== 'ball_flight') {
      this.cameraMode = this.cameraMode === 'aim' ? 'overhead' : 'aim';
      soundFX.playClick();
      this.syncHud();
    } else if (e.code === 'KeyG') {
      this.showGreenGrid = !this.showGreenGrid;
      this.gameScene.greenGrid.visible = this.showGreenGrid;
      soundFX.playClick();
      this.syncHud();
    } else if (e.code === 'KeyP' && this.phase === 'aiming') {
      this.powerShot = !this.powerShot;
      soundFX.playClick();
      this.syncHud();
    } else if (
      (e.code === 'ArrowUp' || e.code === 'KeyW') &&
      this.phase === 'aiming'
    ) {
      const idx = CLUBS.findIndex((c) => c.id === this.selectedClub.id);
      if (idx > 0) {
        this.selectedClub = CLUBS[idx - 1];
        soundFX.playClick();
        this.syncHud();
      }
    } else if (
      (e.code === 'ArrowDown' || e.code === 'KeyS') &&
      this.phase === 'aiming'
    ) {
      const idx = CLUBS.findIndex((c) => c.id === this.selectedClub.id);
      if (idx < CLUBS.length - 1) {
        this.selectedClub = CLUBS[idx + 1];
        soundFX.playClick();
        this.syncHud();
      }
    }
  };

  private syncHud(): void {
    const dist = Math.hypot(
      HOLE_INFO.pinPos.x - this.ballState.pos.x,
      HOLE_INFO.pinPos.z - this.ballState.pos.z
    );
    const sample = sampleTerrain(this.ballState.pos.x, this.ballState.pos.z);

    this.hud.updateInfo(this.stroke, dist, sample.surface, this.wind);
    this.hud.updateControls(
      this.selectedClub,
      this.powerShot,
      this.cameraMode,
      this.showGreenGrid,
      this.spin
    );
    this.hud.updateMinimap(this.ballState.pos.x, this.ballState.pos.z, this.aimAngleRad);
  }

  private loop = (now: number): void => {
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;
    this.elapsed += dt;

    // 1. Aiming rotation
    if (this.phase === 'aiming') {
      const turnSpeed = this.selectedClub.isPutter ? 0.65 : 1.05;
      if (this.keys.has('ArrowLeft') || this.keys.has('KeyA')) {
        this.aimAngleRad -= turnSpeed * dt;
      }
      if (this.keys.has('ArrowRight') || this.keys.has('KeyD')) {
        this.aimAngleRad += turnSpeed * dt;
      }
    }

    // 2. Swing meter animation
    if (this.phase === 'power_bar') {
      this.meterCursor += this.meterDir * 1.15 * dt;
      if (this.meterCursor >= 1.0) {
        this.meterCursor = 1.0;
        this.meterDir = -1;
      } else if (this.meterCursor <= 0.0) {
        this.meterCursor = 0.0;
        this.meterDir = 1;
      }
    } else if (this.phase === 'impact_bar') {
      this.meterCursor -= 1.25 * dt;
      if (this.meterCursor <= -0.14) {
        // Missed impact completely -> shanked shot
        this.executeShot(this.lockedPower ?? 0.5, 0.85, false);
      }
    }

    // 3. Ball physics
    if (this.phase === 'ball_flight') {
      const ev = stepPhysics(this.ballState, dt, this.wind);
      this.gameScene.pushTrailPoint(this.ballState.pos);

      if (ev === 'bounce') {
        soundFX.playBounce();
      } else if (ev === 'holed') {
        this.phase = 'holed';
        soundFX.playHoled();
        this.hud.showBanner('IN THE CUP!', '#4ade80');
        setTimeout(() => this.hud.showResult(this.stroke), 900);
      } else if (ev === 'water' || ev === 'oob') {
        soundFX.playSplash();
        this.hud.showBanner(
          ev === 'water' ? 'WATER HAZARD (+1)' : 'OUT OF BOUNDS (+1)',
          '#f87171'
        );
        this.stroke += 2; // 1 for the shot + 1 penalty
        this.ballState.pos.copy(this.lastSafePos);
        this.ballState.vel.set(0, 0, 0);
        this.ballState.isMoving = false;
        this.prepareNextShot();
      } else if (ev === 'stopped') {
        this.stroke += 1;
        this.prepareNextShot();
      }
    }

    // 4. Sync visuals
    this.gameScene.ballMesh.position.copy(this.ballState.pos);
    const showAim = this.phase === 'aiming' || this.phase === 'power_bar' || this.phase === 'impact_bar';
    const animMode =
      this.phase === 'power_bar' || this.phase === 'impact_bar'
        ? 'backswing'
        : this.phase === 'ball_flight'
        ? 'swinging'
        : 'idle';
    const backswingProgress =
      this.phase === 'power_bar'
        ? this.meterCursor
        : this.phase === 'impact_bar'
        ? this.lockedPower ?? 0.5
        : 0;

    // Keep golfer at the shot origin during early ball flight so follow-through is visible
    const golferAnchor = this.phase === 'ball_flight' ? this.lastSafePos : this.ballState.pos;
    this.gameScene.updateGolferPose(
      golferAnchor,
      this.aimAngleRad,
      this.cameraMode !== 'overhead',
      animMode,
      backswingProgress,
      Boolean(this.selectedClub.isPutter),
      this.elapsed,
      dt
    );

    if (showAim) {
      const sample = sampleTerrain(this.ballState.pos.x, this.ballState.pos.z);
      const previewPts = computeTrajectoryPreview(
        this.ballState.pos,
        this.selectedClub,
        this.aimAngleRad,
        this.spin,
        sample.surface,
        this.powerShot
      );
      this.gameScene.setAimPreview(previewPts, true);
    } else {
      this.gameScene.setAimPreview([], false);
    }

    this.gameScene.updateCamera(
      this.cameraMode,
      this.ballState.pos,
      this.aimAngleRad,
      Boolean(this.selectedClub.isPutter),
      dt
    );

    this.hud.updateSwingMeter(this.phase, this.meterCursor, this.lockedPower);
    if (this.phase === 'aiming' || this.phase === 'ball_flight') {
      this.hud.updateMinimap(this.ballState.pos.x, this.ballState.pos.z, this.aimAngleRad);
    }

    this.gameScene.render(this.elapsed, dt);
    requestAnimationFrame(this.loop);
  };
}

new PangyaGame();
