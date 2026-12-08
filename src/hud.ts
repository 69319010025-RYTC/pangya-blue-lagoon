import { CLUBS, HOLE_INFO, SURFACE_LABELS } from './constants';
import rytcLogo from './rytc.png';
import { getSurfaceAt } from './terrain';
import { CameraMode, Club, Spin, SurfaceType, SwingPhase, Wind } from './types';

export interface HudCallbacks {
  onSelectClub: (clubId: string) => void;
  onTogglePowerShot: () => void;
  onToggleCamera: () => void;
  onToggleGreenGrid: () => void;
  onSpinChange: (spin: Spin) => void;
  onMeterClick: () => void;
  onPlayAgain: () => void;
}

export class GameHud {
  private readonly strokeEl: HTMLElement;
  private readonly distEl: HTMLElement;
  private readonly surfaceEl: HTMLElement;
  private readonly windArrowEl: HTMLElement;
  private readonly windSpeedEl: HTMLElement;
  private readonly minimapCanvas: HTMLCanvasElement;
  private readonly minimapBg: HTMLCanvasElement;

  private readonly clubButtons = new Map<string, HTMLButtonElement>();
  private readonly powerShotBtn: HTMLButtonElement;
  private readonly camBtn: HTMLButtonElement;
  private readonly gridBtn: HTMLButtonElement;

  private readonly meterHintEl: HTMLElement;
  private readonly powerFillEl: HTMLElement;
  private readonly cursorEl: HTMLElement;
  private readonly powerLockEl: HTMLElement;

  private readonly spinBallEl: HTMLElement;
  private readonly spinDotEl: HTMLElement;

  private readonly bannerEl: HTMLElement;
  private readonly resultModalEl: HTMLElement;
  private readonly resultRankEl: HTMLElement;
  private readonly resultDetailEl: HTMLElement;

  private bannerTimer: number | null = null;

  constructor(root: HTMLElement, callbacks: HudCallbacks) {
    root.innerHTML = `
      <div class="hud-row">
        <div class="left-top">
          <img class="brand-logo" src="${rytcLogo}" alt="RYTC Logo" />
          <div class="panel">
            <div class="hole-title">HOLE ${HOLE_INFO.number} • ${HOLE_INFO.name} (PAR ${HOLE_INFO.par})</div>
            <div class="hole-stats">
              <div>Stroke: <span class="stat-val" id="hud-stroke">1</span></div>
              <div>Pin: <span class="stat-val" id="hud-dist">340</span> yds</div>
            </div>
            <div class="surface-badge" id="hud-surface">TEE</div>
          </div>
        </div>

        <div class="right-top">
          <div class="panel wind-box">
            <div class="wind-arrow" id="hud-wind-arrow">↑</div>
            <div>
              <div style="font-size:0.75rem;opacity:0.8">WIND</div>
              <div style="font-weight:700"><span id="hud-wind-speed">0.0</span> m/s</div>
            </div>
          </div>
          <canvas class="minimap-canvas" id="hud-minimap" width="120" height="220"></canvas>
        </div>
      </div>

      <div class="banner-toast" id="hud-banner">PANGYA!</div>

      <div class="hud-row hud-bottom">
        <div class="panel clubs-panel">
          <div class="club-grid" id="hud-clubs"></div>
          <button class="btn" id="hud-powershot">⚡ Power Shot (P)</button>
        </div>

        <div class="swing-container">
          <div class="meter-hint" id="hud-hint">A/D หรือ ←/→ เล็งทิศทาง • กด Space หรือคลิกแถบเพื่อตี</div>
          <div class="swing-bar-wrap" id="hud-meter">
            <div class="swing-power-fill" id="hud-power-fill"></div>
            <div class="pangya-zone"></div>
            <div class="impact-center-line"></div>
            <div class="power-lock-marker" id="hud-power-lock"></div>
            <div class="swing-cursor" id="hud-cursor"></div>
          </div>
        </div>

        <div class="panel spin-panel">
          <div style="font-size:0.78rem;opacity:0.85">SPIN</div>
          <div class="spin-ball" id="hud-spin-ball" title="คลิกเพื่อปรับจุดตี (Spin)">
            <div class="spin-dot" id="hud-spin-dot"></div>
          </div>
          <div class="cam-controls">
            <button class="btn" id="hud-cam" title="สลับมุมกล้อง (C)">📷 Aim</button>
            <button class="btn" id="hud-grid" title="แสดงเส้นกรีน (G)">⊞ Grid</button>
          </div>
        </div>
      </div>

      <div class="result-modal" id="hud-result">
        <div class="result-card">
          <div class="result-rank" id="hud-result-rank">BIRDIE!</div>
          <div class="result-detail" id="hud-result-detail">จบหลุมใน 3 สโตรก (Par 4)</div>
          <button class="btn btn-play-again" id="hud-play-again">เล่นใหม่อีกครั้ง</button>
        </div>
      </div>
    `;

    this.strokeEl = root.querySelector('#hud-stroke')!;
    this.distEl = root.querySelector('#hud-dist')!;
    this.surfaceEl = root.querySelector('#hud-surface')!;
    this.windArrowEl = root.querySelector('#hud-wind-arrow')!;
    this.windSpeedEl = root.querySelector('#hud-wind-speed')!;
    this.minimapCanvas = root.querySelector('#hud-minimap') as HTMLCanvasElement;

    this.powerShotBtn = root.querySelector('#hud-powershot') as HTMLButtonElement;
    this.camBtn = root.querySelector('#hud-cam') as HTMLButtonElement;
    this.gridBtn = root.querySelector('#hud-grid') as HTMLButtonElement;

    this.meterHintEl = root.querySelector('#hud-hint')!;
    this.powerFillEl = root.querySelector('#hud-power-fill')!;
    this.cursorEl = root.querySelector('#hud-cursor')!;
    this.powerLockEl = root.querySelector('#hud-power-lock')!;

    this.spinBallEl = root.querySelector('#hud-spin-ball')!;
    this.spinDotEl = root.querySelector('#hud-spin-dot')!;

    this.bannerEl = root.querySelector('#hud-banner')!;
    this.resultModalEl = root.querySelector('#hud-result')!;
    this.resultRankEl = root.querySelector('#hud-result-rank')!;
    this.resultDetailEl = root.querySelector('#hud-result-detail')!;

    // Build club buttons
    const clubsRoot = root.querySelector('#hud-clubs')!;
    for (const club of CLUBS) {
      const btn = document.createElement('button');
      btn.className = 'btn';
      btn.innerHTML = `${club.shortName}<span class="club-sub">${club.maxDistance}y</span>`;
      btn.addEventListener('click', () => callbacks.onSelectClub(club.id));
      clubsRoot.appendChild(btn);
      this.clubButtons.set(club.id, btn);
    }

    this.powerShotBtn.addEventListener('click', callbacks.onTogglePowerShot);
    this.camBtn.addEventListener('click', callbacks.onToggleCamera);
    this.gridBtn.addEventListener('click', callbacks.onToggleGreenGrid);
    root.querySelector('#hud-meter')!.addEventListener('click', callbacks.onMeterClick);
    root.querySelector('#hud-play-again')!.addEventListener('click', callbacks.onPlayAgain);

    // Spin ball click/drag
    const handleSpinPointer = (e: PointerEvent) => {
      const rect = this.spinBallEl.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
      const len = Math.hypot(nx, ny);
      const clampedX = len > 1 ? nx / len : nx;
      const clampedY = len > 1 ? ny / len : ny;
      callbacks.onSpinChange({ x: clampedX, y: -clampedY });
    };

    let draggingSpin = false;
    this.spinBallEl.addEventListener('pointerdown', (e) => {
      draggingSpin = true;
      handleSpinPointer(e);
    });
    window.addEventListener('pointermove', (e) => {
      if (draggingSpin) handleSpinPointer(e);
    });
    window.addEventListener('pointerup', () => {
      draggingSpin = false;
    });

    // Pre-render static minimap terrain once
    this.minimapBg = document.createElement('canvas');
    this.minimapBg.width = this.minimapCanvas.width;
    this.minimapBg.height = this.minimapCanvas.height;
    this.bakeMinimapBackground();
  }

  private bakeMinimapBackground(): void {
    const ctx = this.minimapBg.getContext('2d');
    if (!ctx) return;

    const w = this.minimapBg.width;
    const h = this.minimapBg.height;
    const minX = -70;
    const maxX = 70;
    const minZ = -390;
    const maxZ = 30;

    const colorMap: Record<SurfaceType, string> = {
      tee: '#22c55e',
      fairway: '#4ade80',
      rough: '#15803d',
      bunker: '#fde68a',
      green: '#86efac',
      water: '#0284c7',
      oob: '#0f172a',
    };

    for (let py = 0; py < h; py += 2) {
      const wz = minZ + (py / h) * (maxZ - minZ);
      for (let px = 0; px < w; px += 2) {
        const wx = minX + (px / w) * (maxX - minX);
        const surf = getSurfaceAt(wx, wz);
        ctx.fillStyle = colorMap[surf];
        ctx.fillRect(px, py, 2, 2);
      }
    }
  }

  public updateMinimap(ballX: number, ballZ: number, aimAngleRad: number): void {
    const ctx = this.minimapCanvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(this.minimapBg, 0, 0);

    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;
    const toPx = (wx: number, wz: number) => ({
      x: ((wx - -70) / 140) * w,
      y: ((wz - -390) / 420) * h,
    });

    const pin = toPx(HOLE_INFO.pinPos.x, HOLE_INFO.pinPos.z);
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(pin.x, pin.y, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const ball = toPx(ballX, ballZ);
    // Aim line
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.85)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(ball.x, ball.y);
    ctx.lineTo(
      ball.x + Math.sin(aimAngleRad) * 28,
      ball.y - Math.cos(aimAngleRad) * 28
    );
    ctx.stroke();

    // Ball dot
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(ball.x, ball.y, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  public updateInfo(
    stroke: number,
    distToPin: number,
    surface: SurfaceType,
    wind: Wind
  ): void {
    this.strokeEl.textContent = String(stroke);
    this.distEl.textContent = Math.max(0, Math.round(distToPin)).toString();

    const surfInfo = SURFACE_LABELS[surface] ?? SURFACE_LABELS.fairway;
    this.surfaceEl.textContent = surfInfo.label;
    this.surfaceEl.style.backgroundColor = surfInfo.color;

    this.windSpeedEl.textContent = wind.speed.toFixed(1);
    const deg = (wind.angleRad * 180) / Math.PI;
    this.windArrowEl.style.transform = `rotate(${deg}deg)`;
  }

  public updateControls(
    selectedClub: Club,
    powerShot: boolean,
    cameraMode: CameraMode,
    showGreenGrid: boolean,
    spin: Spin
  ): void {
    this.clubButtons.forEach((btn, id) => {
      btn.classList.toggle('active', id === selectedClub.id);
    });
    this.powerShotBtn.classList.toggle('power-active', powerShot);

    const camLabel = cameraMode === 'overhead' ? '🗺️ Map' : cameraMode === 'follow' ? '🎥 Follow' : '📷 Aim';
    this.camBtn.textContent = camLabel;
    this.gridBtn.classList.toggle('active', showGreenGrid);

    this.spinDotEl.style.left = `${50 + spin.x * 38}%`;
    this.spinDotEl.style.top = `${50 + spin.y * 38}%`;
  }

  public updateSwingMeter(
    phase: SwingPhase,
    cursorNorm: number,
    lockedPowerNorm: number | null
  ): void {
    // 14% is the impact center line; 14% -> 96% is the power range (82% span)
    const IMPACT_PCT = 14;
    const SPAN_PCT = 82;

    const toPct = (norm: number) => IMPACT_PCT + norm * SPAN_PCT;

    this.cursorEl.style.left = `${Math.max(2, Math.min(98, toPct(cursorNorm)))}%`;

    if (lockedPowerNorm !== null) {
      this.powerFillEl.style.width = `${Math.max(0, lockedPowerNorm * SPAN_PCT)}%`;
      this.powerLockEl.style.display = 'block';
      this.powerLockEl.style.left = `${toPct(lockedPowerNorm)}%`;
    } else {
      this.powerFillEl.style.width = `${Math.max(0, cursorNorm * SPAN_PCT)}%`;
      this.powerLockEl.style.display = 'none';
    }

    if (phase === 'aiming') {
      this.meterHintEl.textContent = 'A/D หรือ ←/→ เล็งทิศทาง • กด Space หรือคลิกแถบเพื่อตี';
    } else if (phase === 'power_bar') {
      this.meterHintEl.textContent = 'กด Space / คลิก เพื่อล็อกความแรง!';
    } else if (phase === 'impact_bar') {
      this.meterHintEl.textContent = 'กด Space / คลิก ที่แถบสีทอง (PANGYA!)';
    } else if (phase === 'ball_flight') {
      this.meterHintEl.textContent = 'ลูกกำลังลอย...';
    }
  }

  public showBanner(text: string, color = '#facc15'): void {
    this.bannerEl.textContent = text;
    this.bannerEl.style.color = color;
    this.bannerEl.classList.add('show');
    if (this.bannerTimer !== null) {
      window.clearTimeout(this.bannerTimer);
    }
    this.bannerTimer = window.setTimeout(() => {
      this.bannerEl.classList.remove('show');
    }, 1700);
  }

  public showResult(strokes: number): void {
    const diff = strokes - HOLE_INFO.par;
    let rank = 'PAR';
    if (strokes === 1) rank = 'HOLE IN ONE!';
    else if (diff <= -2) rank = 'EAGLE!';
    else if (diff === -1) rank = 'BIRDIE!';
    else if (diff === 0) rank = 'PAR';
    else if (diff === 1) rank = 'BOGEY';
    else rank = `+${diff}`;

    this.resultRankEl.textContent = rank;
    this.resultDetailEl.textContent = `จบหลุม ${HOLE_INFO.name} ใน ${strokes} สโตรก (Par ${HOLE_INFO.par})`;
    this.resultModalEl.classList.add('show');
  }

  public hideResult(): void {
    this.resultModalEl.classList.remove('show');
  }
}
