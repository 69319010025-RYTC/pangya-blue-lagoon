import * as THREE from 'three';
import { BALL_RADIUS, HOLE_INFO } from './constants';
import { CourseVisuals, createCourseGroup, createGreenGrid } from './terrain';
import { CameraMode } from './types';

export type GolferAnimMode = 'idle' | 'backswing' | 'swinging';

interface GolferRig {
  root: THREE.Group;
  hipsPivot: THREE.Group;
  torsoPivot: THREE.Group;
  headGroup: THREE.Group;
  armsPivot: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  clubHead: THREE.Mesh;
}

interface BurstParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

export class GameScene {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly ballMesh: THREE.Mesh;
  public readonly golferGroup: THREE.Group;
  public readonly greenGrid: THREE.Group;
  public readonly courseVisuals: CourseVisuals;

  private readonly rig: GolferRig;
  private readonly aimLine: THREE.Line;
  private readonly trailLine: THREE.Line;
  private readonly trailPoints: THREE.Vector3[] = [];
  private readonly targetRing: THREE.Mesh;
  private readonly particles: BurstParticle[] = [];

  private readonly camTargetPos = new THREE.Vector3();
  private readonly camLookAt = new THREE.Vector3();
  private readonly currentLookAt = new THREE.Vector3(0, 2, -50);

  // Swing animation state
  private swingTime = 0;
  private swingActive = false;
  private swingStartBackswing = 0.8;
  private swingIsPutter = false;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#38bdf8');
    this.scene.fog = new THREE.FogExp2('#bae6fd', 0.0011);

    this.camera = new THREE.PerspectiveCamera(
      52,
      window.innerWidth / window.innerHeight,
      0.2,
      1000
    );

    // Sky Dome with tropical gradient
    this.scene.add(this.createSkyDome());

    // Lighting
    const hemi = new THREE.HemisphereLight('#e0f2fe', '#15803d', 0.9);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight('#fffbeb', 1.75);
    sun.position.set(80, 145, 65);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 480;
    sun.shadow.camera.left = -120;
    sun.shadow.camera.right = 120;
    sun.shadow.camera.top = 240;
    sun.shadow.camera.bottom = -240;
    sun.target.position.set(0, 0, -170);
    this.scene.add(sun);
    this.scene.add(sun.target);

    // Course
    this.courseVisuals = createCourseGroup();
    this.scene.add(this.courseVisuals.group);

    // Green slope grid
    this.greenGrid = createGreenGrid(HOLE_INFO.pinPos.x, HOLE_INFO.pinPos.z, 19);
    this.greenGrid.visible = false;
    this.scene.add(this.greenGrid);

    // Golf Ball
    const ballGeo = new THREE.SphereGeometry(BALL_RADIUS, 18, 18);
    const ballMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.2,
      metalness: 0.05,
    });
    this.ballMesh = new THREE.Mesh(ballGeo, ballMat);
    this.ballMesh.castShadow = true;
    this.scene.add(this.ballMesh);

    // Articulated Stylized Golfer
    this.rig = this.createGolferRig();
    this.golferGroup = this.rig.root;
    this.scene.add(this.golferGroup);

    // Aim trajectory preview line
    const aimGeo = new THREE.BufferGeometry();
    const aimMat = new THREE.LineDashedMaterial({
      color: '#fef08a',
      dashSize: 1.8,
      gapSize: 1.1,
      transparent: true,
      opacity: 0.9,
    });
    this.aimLine = new THREE.Line(aimGeo, aimMat);
    this.scene.add(this.aimLine);

    // Ball flight trail
    const trailGeo = new THREE.BufferGeometry();
    const trailMat = new THREE.LineBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.85,
    });
    this.trailLine = new THREE.Line(trailGeo, trailMat);
    this.scene.add(this.trailLine);

    // Target landing ring
    const ringGeo = new THREE.RingGeometry(1.1, 1.55, 24);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#facc15',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
    });
    this.targetRing = new THREE.Mesh(ringGeo, ringMat);
    this.scene.add(this.targetRing);

    window.addEventListener('resize', this.onResize);
  }

  private createSkyDome(): THREE.Mesh {
    const geo = new THREE.SphereGeometry(650, 24, 16);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color('#0284c7') },
        midColor: { value: new THREE.Color('#38bdf8') },
        bottomColor: { value: new THREE.Color('#e0f2fe') },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 midColor;
        uniform vec3 bottomColor;
        varying vec3 vWorldPos;
        void main() {
          float h = normalize(vWorldPos).y;
          vec3 col = mix(bottomColor, midColor, smoothstep(-0.05, 0.25, h));
          col = mix(col, topColor, smoothstep(0.25, 0.8, h));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    return new THREE.Mesh(geo, mat);
  }

  private createGolferRig(): GolferRig {
    const root = new THREE.Group();

    const skinMat = new THREE.MeshStandardMaterial({ color: '#fed7aa', roughness: 0.55 });
    const shirtMat = new THREE.MeshStandardMaterial({ color: '#0284c7', roughness: 0.45 });
    const collarMat = new THREE.MeshStandardMaterial({ color: '#facc15', roughness: 0.4 });
    const shortsMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.6 });
    const shoeMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.4 });
    const capMat = new THREE.MeshStandardMaterial({ color: '#ef4444', roughness: 0.5 });
    const hairMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.8 });
    const gloveMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.4 });
    const shaftMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', metalness: 0.8, roughness: 0.2 });
    const clubHeadMat = new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.85, roughness: 0.2 });

    // Hips Pivot (center of legs/torso)
    const hipsPivot = new THREE.Group();
    hipsPivot.position.set(0, 1.02, 0);
    root.add(hipsPivot);

    // Legs helper
    const makeLeg = (sideX: number): THREE.Group => {
      const leg = new THREE.Group();
      leg.position.set(sideX, 0, 0);

      // Thigh (shorts)
      const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.12, 0.48, 8), shortsMat);
      thigh.position.y = -0.24;
      thigh.castShadow = true;
      leg.add(thigh);

      // Shin (skin)
      const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.085, 0.48, 8), skinMat);
      shin.position.y = -0.7;
      shin.castShadow = true;
      leg.add(shin);

      // Golf Shoe
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.13, 0.34), shoeMat);
      shoe.position.set(0, -0.96, 0.07);
      shoe.castShadow = true;
      leg.add(shoe);

      return leg;
    };

    const leftLeg = makeLeg(-0.21);
    const rightLeg = makeLeg(0.21);
    hipsPivot.add(leftLeg, rightLeg);

    // Torso Pivot
    const torsoPivot = new THREE.Group();
    torsoPivot.position.set(0, 0.06, 0);
    hipsPivot.add(torsoPivot);

    // Pelvis / Shorts waist
    const waist = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.27, 0.24, 10), shortsMat);
    waist.position.y = 0.06;
    waist.castShadow = true;
    torsoPivot.add(waist);

    // Shirt Torso
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.25, 0.72, 10), shirtMat);
    torso.position.y = 0.52;
    torso.castShadow = true;
    torsoPivot.add(torso);

    // Collar accent
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.2, 0.1, 10), collarMat);
    collar.position.y = 0.89;
    torsoPivot.add(collar);

    // Head Group
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 1.14, 0);
    torsoPivot.add(headGroup);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.25, 14, 14), skinMat);
    head.castShadow = true;
    headGroup.add(head);

    // Eyes facing +Z (towards ball)
    const eyeGeo = new THREE.SphereGeometry(0.032, 6, 6);
    const leftEye = new THREE.Mesh(eyeGeo, hairMat);
    leftEye.position.set(-0.08, 0.03, 0.22);
    const rightEye = new THREE.Mesh(eyeGeo, hairMat);
    rightEye.position.set(0.08, 0.03, 0.22);
    headGroup.add(leftEye, rightEye);

    // Cap & Brim
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(0.265, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.52),
      capMat
    );
    cap.position.y = 0.03;
    cap.castShadow = true;
    headGroup.add(cap);

    const brim = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.04, 0.22), capMat);
    brim.position.set(0, 0.09, 0.24);
    brim.rotation.x = 0.15;
    headGroup.add(brim);

    // Arms & Club Pivot (rotates around shoulder center)
    const armsPivot = new THREE.Group();
    armsPivot.position.set(0, 0.78, 0.12);
    torsoPivot.add(armsPivot);

    const makeArm = (sideX: number, tiltZ: number): THREE.Group => {
      const arm = new THREE.Group();
      arm.position.set(sideX, 0, 0);

      // Sleeve
      const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.09, 0.28, 8), shirtMat);
      sleeve.position.y = -0.14;
      sleeve.castShadow = true;
      arm.add(sleeve);

      // Forearm
      const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.065, 0.42, 8), skinMat);
      forearm.position.y = -0.46;
      forearm.castShadow = true;
      arm.add(forearm);

      // Hand / Glove
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 8), gloveMat);
      hand.position.y = -0.68;
      arm.add(hand);

      arm.rotation.z = tiltZ;
      arm.rotation.x = -0.45;
      return arm;
    };

    const leftArm = makeArm(-0.32, 0.38);
    const rightArm = makeArm(0.32, -0.38);
    armsPivot.add(leftArm, rightArm);

    // Golf Club attached to hands
    const clubGroup = new THREE.Group();
    clubGroup.position.set(0, -0.6, 0.28);
    clubGroup.rotation.x = 0.52;
    armsPivot.add(clubGroup);

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.02, 1.38, 8), shaftMat);
    shaft.position.y = -0.58;
    shaft.castShadow = true;
    clubGroup.add(shaft);

    const clubHead = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.16), clubHeadMat);
    clubHead.position.set(0.06, -1.27, 0.04);
    clubHead.castShadow = true;
    clubGroup.add(clubHead);

    return {
      root,
      hipsPivot,
      torsoPivot,
      headGroup,
      armsPivot,
      leftLeg,
      rightLeg,
      clubHead,
    };
  }

  public triggerSwingAnimation(backswingAmount: number, isPutter: boolean): void {
    this.swingActive = true;
    this.swingTime = 0;
    this.swingStartBackswing = Math.max(0.25, backswingAmount);
    this.swingIsPutter = isPutter;
  }

  public triggerImpactBurst(pos: THREE.Vector3, isPangya: boolean): void {
    const count = isPangya ? 26 : 10;
    const colors = isPangya ? ['#facc15', '#38bdf8', '#f43f5e', '#ffffff'] : ['#e2e8f0', '#86efac'];
    const geo = new THREE.OctahedronGeometry(isPangya ? 0.16 : 0.09, 0);

    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: colors[i % colors.length],
        transparent: true,
        opacity: 1,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(pos);
      const angle = Math.random() * Math.PI * 2;
      const speed = (isPangya ? 6 : 3) + Math.random() * (isPangya ? 10 : 4);
      const vel = new THREE.Vector3(
        Math.cos(angle) * speed,
        2 + Math.random() * (isPangya ? 8 : 3),
        Math.sin(angle) * speed
      );
      this.scene.add(mesh);
      this.particles.push({ mesh, vel, life: 0, maxLife: isPangya ? 0.75 : 0.4 });
    }
  }

  public setAimPreview(points: THREE.Vector3[], visible: boolean): void {
    this.aimLine.visible = visible && points.length > 1;
    this.targetRing.visible = visible && points.length > 1;
    if (!this.aimLine.visible) return;

    this.aimLine.geometry.dispose();
    this.aimLine.geometry = new THREE.BufferGeometry().setFromPoints(points);
    this.aimLine.computeLineDistances();

    const last = points[points.length - 1];
    this.targetRing.position.set(last.x, last.y + 0.08, last.z);
  }

  public clearTrail(): void {
    this.trailPoints.length = 0;
    this.trailLine.geometry.dispose();
    this.trailLine.geometry = new THREE.BufferGeometry();
  }

  public setTrailPangya(isPangya: boolean): void {
    const mat = this.trailLine.material as THREE.LineBasicMaterial;
    mat.color.set(isPangya ? '#facc15' : '#38bdf8');
  }

  public pushTrailPoint(pos: THREE.Vector3): void {
    if (
      this.trailPoints.length === 0 ||
      this.trailPoints[this.trailPoints.length - 1].distanceToSquared(pos) > 0.4
    ) {
      this.trailPoints.push(pos.clone());
      this.trailLine.geometry.dispose();
      this.trailLine.geometry = new THREE.BufferGeometry().setFromPoints(this.trailPoints);
    }
  }

  public updateGolferPose(
    ballPos: THREE.Vector3,
    aimAngleRad: number,
    visible: boolean,
    animMode: GolferAnimMode,
    backswingProgress: number,
    isPutter: boolean,
    elapsed: number,
    dt: number
  ): void {
    this.golferGroup.visible = visible;
    if (!visible) return;

    // Stand to the left of the ball relative to aim direction
    const rightX = Math.cos(aimAngleRad);
    const rightZ = Math.sin(aimAngleRad);
    this.golferGroup.position.set(
      ballPos.x - rightX * 1.15,
      ballPos.y - BALL_RADIUS,
      ballPos.z - rightZ * 1.15
    );
    // Face +Z toward ball, +X toward target
    this.golferGroup.rotation.y = -aimAngleRad + Math.PI / 2;

    const swingScale = (this.swingActive ? this.swingIsPutter : isPutter) ? 0.35 : 1.0;

    if (this.swingActive) {
      this.swingTime += dt;
      const downDuration = 0.14;
      const holdDuration = 0.85;

      if (this.swingTime < downDuration) {
        // Fast downswing from backswing to follow-through
        const t = this.swingTime / downDuration;
        const ease = t * t * (3 - 2 * t);
        const startA = -this.swingStartBackswing * swingScale;
        const endA = 1.15 * swingScale;
        const curA = THREE.MathUtils.lerp(startA, endA, ease);

        this.rig.armsPivot.rotation.z = curA * 1.35;
        this.rig.torsoPivot.rotation.y = curA * 0.72;
        this.rig.hipsPivot.rotation.y = curA * 0.4;
      } else if (this.swingTime < downDuration + holdDuration) {
        // Hold stylish follow-through
        const endA = 1.15 * swingScale;
        this.rig.armsPivot.rotation.z = endA * 1.35;
        this.rig.torsoPivot.rotation.y = endA * 0.72;
        this.rig.hipsPivot.rotation.y = endA * 0.4;
      } else {
        this.swingActive = false;
      }
      return;
    }

    if (animMode === 'backswing') {
      const a = -backswingProgress * swingScale;
      this.rig.armsPivot.rotation.z = a * 1.45;
      this.rig.torsoPivot.rotation.y = a * 0.75;
      this.rig.hipsPivot.rotation.y = a * 0.32;
      this.rig.headGroup.rotation.y = -a * 0.45; // keep eyes on the ball
    } else {
      // Idle address pose with gentle breathing
      const breathe = Math.sin(elapsed * 2.6) * 0.025;
      this.rig.armsPivot.rotation.z = breathe;
      this.rig.torsoPivot.rotation.y = 0;
      this.rig.hipsPivot.rotation.y = 0;
      this.rig.headGroup.rotation.y = 0.25; // slight glance toward target
      this.rig.torsoPivot.rotation.x = 0.18; // athletic golf stance lean
    }
  }

  public updateCamera(
    mode: CameraMode,
    ballPos: THREE.Vector3,
    aimAngleRad: number,
    isPutter: boolean,
    dt: number
  ): void {
    if (mode === 'aim') {
      const distBack = isPutter ? 6.2 : 9.8;
      const heightUp = isPutter ? 2.5 : 3.9;
      const dirX = Math.sin(aimAngleRad);
      const dirZ = -Math.cos(aimAngleRad);

      this.camTargetPos.set(
        ballPos.x - dirX * distBack,
        ballPos.y + heightUp,
        ballPos.z - dirZ * distBack
      );
      this.camLookAt.set(
        ballPos.x + dirX * 22,
        ballPos.y + 1.2,
        ballPos.z + dirZ * 22
      );
    } else if (mode === 'overhead') {
      this.camTargetPos.set(0, 145, -100);
      this.camLookAt.set(0, 0, -210);
    } else {
      const pinDirX = HOLE_INFO.pinPos.x - ballPos.x;
      const pinDirZ = HOLE_INFO.pinPos.z - ballPos.z;
      const len = Math.hypot(pinDirX, pinDirZ) || 1;
      const nx = pinDirX / len;
      const nz = pinDirZ / len;

      this.camTargetPos.set(
        ballPos.x - nx * 13,
        Math.max(ballPos.y + 5.5, 7),
        ballPos.z - nz * 13
      );
      this.camLookAt.copy(ballPos).add(new THREE.Vector3(nx * 6, 0.5, nz * 6));
    }

    const lerpFactor = 1 - Math.exp(-6.5 * dt);
    this.camera.position.lerp(this.camTargetPos, lerpFactor);
    this.currentLookAt.lerp(this.camLookAt, lerpFactor);
    this.camera.lookAt(this.currentLookAt);
  }

  public render(elapsed: number, dt: number): void {
    // Animate flag waving
    this.courseVisuals.flagMesh.rotation.y = Math.sin(elapsed * 4.2) * 0.22;

    // Gentle water shimmer
    this.courseVisuals.waterMesh.position.y = Math.sin(elapsed * 1.4) * 0.06;

    // Drift clouds slowly
    for (let i = 0; i < this.courseVisuals.clouds.length; i++) {
      const c = this.courseVisuals.clouds[i];
      c.position.x += (1.2 + i * 0.2) * dt;
      if (c.position.x > 160) c.position.x = -160;
    }

    // Update impact particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.scene.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
        continue;
      }
      p.vel.y -= 12 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += 6 * dt;
      p.mesh.rotation.y += 6 * dt;
      const mat = p.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = 1 - p.life / p.maxLife;
    }

    this.renderer.render(this.scene, this.camera);
  }

  private onResize = (): void => {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  };
}
