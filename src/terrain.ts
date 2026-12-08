import * as THREE from 'three';
import { CUP_RADIUS, HOLE_INFO } from './constants';
import { SurfaceType, TerrainSample } from './types';

const WATER_LEVEL = 0.0;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function dist2D(x1: number, z1: number, x2: number, z2: number): number {
  return Math.hypot(x1 - x2, z1 - z2);
}

/**
 * Centerline X of the fairway as a function of Z (0 at tee, -340 at pin).
 */
function fairwayCenterX(z: number): number {
  const t = Math.max(0, Math.min(1, -z / 340));
  // Gentle S-curve: swings slightly left in mid-fairway, returns to +2 at pin
  return -10 * Math.sin(t * Math.PI * 1.15) + 2 * t;
}

/**
 * Determine the surface type at (x, z) before height adjustments.
 */
export function getSurfaceAt(x: number, z: number): SurfaceType {
  if (x < -75 || x > 75 || z > 35 || z < -400) {
    return 'oob';
  }

  const { teePos, pinPos } = HOLE_INFO;

  // Tee box: rectangular pad around (0, 0)
  if (Math.abs(x - teePos.x) <= 7.5 && Math.abs(z - teePos.z) <= 6.5) {
    return 'tee';
  }

  // Green: organic ellipse around pinPos
  const gx = (x - pinPos.x) / 18;
  const gz = (z - pinPos.z) / 17;
  const greenDist = Math.hypot(gx, gz);
  if (greenDist <= 1.0) {
    return 'green';
  }

  // Greenside bunkers
  if (dist2D(x, z, 18, -325) <= 7.5) return 'bunker';
  if (dist2D(x, z, -15, -352) <= 6.5) return 'bunker';
  // Fairway bunker
  if (dist2D(x, z, -24, -205) <= 8.0) return 'bunker';

  // Lagoon water hazards
  // 1. Right-side ocean/lagoon bordering the hole
  const rightWaterEdge = 28 + 6 * Math.sin(z * 0.025);
  if (x > rightWaterEdge) return 'water';

  // 2. Front-right lagoon inlet before the green (z between -260 and -312, x > 4)
  const inletDist = Math.hypot((x - 16) / 18, (z - -286) / 22);
  if (inletDist <= 1.0) return 'water';

  // 3. Left-side lagoon far out
  const leftWaterEdge = -44 + 5 * Math.cos(z * 0.02);
  if (x < leftWaterEdge) return 'water';

  // 4. Behind green water
  if (z < -370) return 'water';
  if (z > 18) return 'water';

  // Fairway corridor from z = -42 to z = -318
  if (z <= -42 && z >= -318) {
    const cx = fairwayCenterX(z);
    // Slightly narrower near the lagoon inlet (-260..-305)
    const widthFactor = z < -250 && z > -310 ? 15 : 21;
    if (Math.abs(x - cx) <= widthFactor) {
      return 'fairway';
    }
  }

  // Apron / collar around green
  if (greenDist <= 1.18) {
    return 'fairway';
  }

  return 'rough';
}

/**
 * Deterministic terrain height at (x, z) in yards.
 */
export function getHeightAt(x: number, z: number): number {
  const surface = getSurfaceAt(x, z);

  if (surface === 'water') {
    return -1.4;
  }

  const { teePos, pinPos } = HOLE_INFO;

  // Base rolling tropical island elevation
  let h =
    1.8 +
    0.9 * Math.sin(x * 0.055) * Math.cos(z * 0.035) +
    0.45 * Math.cos(x * 0.11 + z * 0.04);

  // Tee box flat elevated pad at y = 2.6
  const teeBlend =
    1 - smoothstep(6.5, 14, Math.max(Math.abs(x - teePos.x), Math.abs(z - teePos.z)));
  h = THREE.MathUtils.lerp(h, 2.6, teeBlend);

  // Gentle valley dip in mid-fairway (-140..-240) for visual depth
  const midDip = Math.exp(-Math.pow((z + 185) / 65, 2));
  h -= 0.7 * midDip;

  // Green plateau at y = 2.4 with subtle readable slope
  const greenR = Math.hypot((x - pinPos.x) / 18, (z - pinPos.z) / 17);
  const greenBlend = 1 - smoothstep(0.85, 1.45, greenR);
  const greenSlope =
    2.4 + (x - pinPos.x) * 0.032 + (z - pinPos.z) * 0.022 + 0.12 * Math.sin((x - pinPos.x) * 0.18);
  h = THREE.MathUtils.lerp(h, greenSlope, greenBlend);

  // Depress bunkers slightly
  const bunkerCenters = [
    { bx: 18, bz: -325, r: 7.5 },
    { bx: -15, bz: -352, r: 6.5 },
    { bx: -24, bz: -205, r: 8.0 },
  ];
  for (const b of bunkerCenters) {
    const d = dist2D(x, z, b.bx, b.bz);
    if (d < b.r + 2) {
      const bowl = 1 - smoothstep(0, b.r + 2, d);
      h -= 0.75 * bowl;
    }
  }

  // Slope down toward water edges
  if (x > 22) {
    h -= smoothstep(22, 34, x) * 1.8;
  }
  if (x < -38) {
    h -= smoothstep(-38, -50, x) * 1.8;
  }
  if (z < -360) {
    h -= smoothstep(-360, -376, z) * 1.8;
  }

  return Math.max(-0.5, h);
}

/**
 * Sample height, surface type, and surface normal at (x, z).
 */
export function sampleTerrain(x: number, z: number): TerrainSample {
  const surface = getSurfaceAt(x, z);
  const height = getHeightAt(x, z);

  const eps = 0.4;
  const hL = getHeightAt(x - eps, z);
  const hR = getHeightAt(x + eps, z);
  const hD = getHeightAt(x, z - eps);
  const hU = getHeightAt(x, z + eps);

  const normal = new THREE.Vector3(hL - hR, 2 * eps, hD - hU).normalize();

  return { height, surface, normal };
}

const SURFACE_COLORS: Record<SurfaceType, THREE.Color> = {
  tee: new THREE.Color('#22c55e'),
  fairway: new THREE.Color('#34d349'),
  rough: new THREE.Color('#15803d'),
  bunker: new THREE.Color('#fde68a'),
  green: new THREE.Color('#4ade80'),
  water: new THREE.Color('#0284c7'),
  oob: new THREE.Color('#166534'),
};

function createPalmTree(x: number, y: number, z: number, scale = 1): THREE.Group {
  const group = new THREE.Group();
  group.position.set(x, y, z);
  group.scale.setScalar(scale);

  // Curved trunk segments
  const trunkMat = new THREE.MeshStandardMaterial({
    color: '#92400e',
    roughness: 0.9,
  });
  let curY = 0;
  let curX = 0;
  const segs = 5;
  for (let i = 0; i < segs; i++) {
    const rBot = 0.42 - i * 0.05;
    const rTop = 0.37 - i * 0.05;
    const segH = 1.8;
    const geo = new THREE.CylinderGeometry(rTop, rBot, segH, 7);
    const mesh = new THREE.Mesh(geo, trunkMat);
    curX += i * 0.14;
    curY += segH * 0.92;
    mesh.position.set(curX, curY - segH * 0.45, 0);
    mesh.rotation.z = -i * 0.08;
    mesh.castShadow = true;
    group.add(mesh);
  }

  // Fronds
  const leafMat = new THREE.MeshStandardMaterial({
    color: '#16a34a',
    roughness: 0.7,
    side: THREE.DoubleSide,
  });
  const topY = curY;
  const frondCount = 7;
  for (let i = 0; i < frondCount; i++) {
    const angle = (i / frondCount) * Math.PI * 2;
    const frondGeo = new THREE.ConeGeometry(0.9, 4.2, 4);
    frondGeo.scale(1, 1, 0.18);
    const frond = new THREE.Mesh(frondGeo, leafMat);
    frond.position.set(
      curX + Math.cos(angle) * 1.6,
      topY - 0.1,
      Math.sin(angle) * 1.6
    );
    frond.rotation.order = 'YXZ';
    frond.rotation.y = -angle + Math.PI / 2;
    frond.rotation.x = Math.PI * 0.62;
    frond.castShadow = true;
    group.add(frond);
  }

  // Coconuts
  const cocoMat = new THREE.MeshStandardMaterial({ color: '#451a03', roughness: 0.8 });
  const cocoGeo = new THREE.SphereGeometry(0.26, 8, 8);
  for (let c = 0; c < 3; c++) {
    const a = (c / 3) * Math.PI * 2;
    const coco = new THREE.Mesh(cocoGeo, cocoMat);
    coco.position.set(curX + Math.cos(a) * 0.35, topY - 0.35, Math.sin(a) * 0.35);
    group.add(coco);
  }

  group.rotation.y = (x * 13 + z * 7) % (Math.PI * 2);
  return group;
}

function createRock(x: number, y: number, z: number, scale = 1): THREE.Mesh {
  const geo = new THREE.DodecahedronGeometry(1.1, 0);
  geo.scale(1.2, 0.7, 1.0);
  const mat = new THREE.MeshStandardMaterial({
    color: '#94a3b8',
    roughness: 0.92,
    flatShading: true,
  });
  const rock = new THREE.Mesh(geo, mat);
  rock.position.set(x, y + 0.25 * scale, z);
  rock.scale.setScalar(scale);
  rock.rotation.set(x * 0.3, z * 0.5, 0.15);
  rock.castShadow = true;
  rock.receiveShadow = true;
  return rock;
}

function createBush(x: number, y: number, z: number, hasFlowers = true): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const leafMat = new THREE.MeshStandardMaterial({
    color: '#15803d',
    roughness: 0.85,
    flatShading: true,
  });
  const blobs: Array<[number, number, number, number]> = [
    [0, 0.55, 0, 0.75],
    [-0.55, 0.4, 0.2, 0.55],
    [0.5, 0.42, -0.2, 0.58],
  ];
  for (const [bx, by, bz, r] of blobs) {
    const m = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 1), leafMat);
    m.position.set(bx, by, bz);
    m.castShadow = true;
    g.add(m);
  }
  if (hasFlowers) {
    const flowerMat = new THREE.MeshStandardMaterial({
      color: (Math.abs(Math.round(x)) % 2 === 0) ? '#f43f5e' : '#facc15',
      roughness: 0.5,
    });
    const fGeo = new THREE.SphereGeometry(0.13, 6, 6);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const fl = new THREE.Mesh(fGeo, flowerMat);
      fl.position.set(Math.cos(a) * 0.55, 0.85 + (i % 2) * 0.15, Math.sin(a) * 0.55);
      g.add(fl);
    }
  }
  return g;
}

function createDistantIsland(x: number, z: number, radius: number, height: number): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, -0.4, z);
  const hillGeo = new THREE.ConeGeometry(radius, height, 7);
  const hillMat = new THREE.MeshStandardMaterial({
    color: '#166534',
    roughness: 0.9,
    flatShading: true,
  });
  const hill = new THREE.Mesh(hillGeo, hillMat);
  hill.position.y = height * 0.4;
  g.add(hill);

  const beachGeo = new THREE.CylinderGeometry(radius * 1.15, radius * 1.25, 1.2, 9);
  const beachMat = new THREE.MeshStandardMaterial({ color: '#fde68a', roughness: 0.95 });
  const beach = new THREE.Mesh(beachGeo, beachMat);
  beach.position.y = 0.5;
  g.add(beach);
  return g;
}

function createCloud(x: number, y: number, z: number, scale = 1): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.scale.setScalar(scale);
  const mat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.9,
    flatShading: true,
    transparent: true,
    opacity: 0.92,
  });
  const puffs: Array<[number, number, number, number]> = [
    [0, 0, 0, 4.2],
    [-3.6, -0.6, 0.4, 3.0],
    [3.8, -0.5, -0.3, 3.2],
    [1.2, 1.1, 0.2, 2.8],
  ];
  for (const [px, py, pz, r] of puffs) {
    const m = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 1), mat);
    m.position.set(px, py, pz);
    g.add(m);
  }
  return g;
}

export interface CourseVisuals {
  group: THREE.Group;
  flagMesh: THREE.Mesh;
  waterMesh: THREE.Mesh;
  clouds: THREE.Group[];
}

/**
 * Build the complete 3D course mesh, water, tee markers, flagstick, and palm trees.
 */
export function createCourseGroup(): CourseVisuals {
  const group = new THREE.Group();

  // 1. High-resolution vertex-colored terrain mesh
  const minX = -80;
  const maxX = 80;
  const minZ = -400;
  const maxZ = 40;
  const segX = 128;
  const segZ = 280;

  const width = maxX - minX;
  const depth = maxZ - minZ;

  const terrainGeo = new THREE.PlaneGeometry(width, depth, segX, segZ);
  terrainGeo.rotateX(-Math.PI / 2);

  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);

  const centerX = (minX + maxX) / 2;
  const centerZ = (minZ + maxZ) / 2;

  for (let i = 0; i < posAttr.count; i++) {
    const wx = posAttr.getX(i) + centerX;
    const wz = posAttr.getZ(i) + centerZ;
    posAttr.setX(i, wx);
    posAttr.setZ(i, wz);

    const h = getHeightAt(wx, wz);
    posAttr.setY(i, h);

    const surface = getSurfaceAt(wx, wz);
    const baseCol = SURFACE_COLORS[surface].clone();

    // Checkerboard mowing pattern on fairway & green for Pangya feel
    if (surface === 'fairway') {
      const stripe = (Math.floor(wx / 4) + Math.floor(wz / 4)) % 2 === 0;
      if (stripe) baseCol.multiplyScalar(1.07);
      else baseCol.multiplyScalar(0.95);
    } else if (surface === 'green') {
      const stripe = (Math.floor(wx / 2.5) + Math.floor(wz / 2.5)) % 2 === 0;
      if (stripe) baseCol.multiplyScalar(1.06);
    } else if (surface === 'rough') {
      const noise = 0.94 + 0.1 * Math.sin(wx * 0.4) * Math.cos(wz * 0.4);
      baseCol.multiplyScalar(noise);
    }

    // Sandy tropical shoreline transition near water level
    if (surface !== 'water' && h < 0.72) {
      const sandBlend = 1 - smoothstep(0.05, 0.72, h);
      baseCol.lerp(new THREE.Color('#fde68a'), sandBlend * 0.85);
    }

    colors[i * 3] = baseCol.r;
    colors[i * 3 + 1] = baseCol.g;
    colors[i * 3 + 2] = baseCol.b;
  }

  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.02,
  });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // 2. Tropical Blue Lagoon Water Plane
  const waterGeo = new THREE.PlaneGeometry(500, 650, 32, 32);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = new THREE.MeshStandardMaterial({
    color: '#0ea5e9',
    roughness: 0.15,
    metalness: 0.35,
    transparent: true,
    opacity: 0.86,
  });
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.set(0, WATER_LEVEL, -180);
  waterMesh.receiveShadow = true;
  group.add(waterMesh);

  // 3. Tee Markers
  const teeY = getHeightAt(HOLE_INFO.teePos.x, HOLE_INFO.teePos.z);
  const markerGeo = new THREE.SphereGeometry(0.28, 12, 12);
  const markerMat = new THREE.MeshStandardMaterial({ color: '#38bdf8', roughness: 0.3 });
  for (const offset of [-3.5, 3.5]) {
    const m = new THREE.Mesh(markerGeo, markerMat);
    m.position.set(HOLE_INFO.teePos.x + offset, teeY + 0.25, HOLE_INFO.teePos.z);
    m.castShadow = true;
    group.add(m);
  }

  // 4. Cup & Flagstick at Pin
  const { pinPos } = HOLE_INFO;
  const pinY = getHeightAt(pinPos.x, pinPos.z);

  const cupGeo = new THREE.CylinderGeometry(CUP_RADIUS, CUP_RADIUS, 0.2, 24);
  const cupMat = new THREE.MeshBasicMaterial({ color: '#111827' });
  const cupMesh = new THREE.Mesh(cupGeo, cupMat);
  cupMesh.position.set(pinPos.x, pinY - 0.06, pinPos.z);
  group.add(cupMesh);

  const cupRimGeo = new THREE.RingGeometry(CUP_RADIUS * 0.92, CUP_RADIUS * 1.12, 24);
  cupRimGeo.rotateX(-Math.PI / 2);
  const cupRimMat = new THREE.MeshBasicMaterial({ color: '#f8fafc' });
  const cupRim = new THREE.Mesh(cupRimGeo, cupRimMat);
  cupRim.position.set(pinPos.x, pinY + 0.02, pinPos.z);
  group.add(cupRim);

  const poleGeo = new THREE.CylinderGeometry(0.06, 0.06, 7.5, 8);
  const poleMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.3 });
  const poleMesh = new THREE.Mesh(poleGeo, poleMat);
  poleMesh.position.set(pinPos.x, pinY + 3.75, pinPos.z);
  poleMesh.castShadow = true;
  group.add(poleMesh);

  const flagGeo = new THREE.PlaneGeometry(2.6, 1.5, 8, 2);
  flagGeo.translate(1.3, 0, 0);
  const flagMat = new THREE.MeshStandardMaterial({
    color: '#ef4444',
    roughness: 0.5,
    side: THREE.DoubleSide,
  });
  const flagMesh = new THREE.Mesh(flagGeo, flagMat);
  flagMesh.position.set(pinPos.x, pinY + 6.7, pinPos.z);
  flagMesh.castShadow = true;
  group.add(flagMesh);

  // 5. Palm Trees framing the course
  const palmSpots: Array<[number, number, number]> = [
    [-16, 4, 1.1],
    [16, 2, 1.0],
    [-28, -45, 1.2],
    [22, -60, 0.95],
    [-32, -115, 1.15],
    [21, -140, 1.1],
    [-35, -180, 1.0],
    [23, -210, 1.2],
    [-30, -260, 1.1],
    [-28, -320, 1.05],
    [24, -345, 1.15],
    [-18, -365, 0.95],
    [12, -366, 1.0],
  ];

  for (const [px, pz, scale] of palmSpots) {
    const py = getHeightAt(px, pz);
    if (py > 0.2) {
      group.add(createPalmTree(px, py, pz, scale));
    }
  }

  // 6. Coastal Rocks & Flowering Bushes
  const rockSpots: Array<[number, number, number]> = [
    [24, -120, 1.5],
    [26, -265, 1.8],
    [19, -298, 1.3],
    [-40, -145, 1.7],
    [-36, -310, 1.4],
    [14, -365, 1.5],
  ];
  for (const [rx, rz, sc] of rockSpots) {
    const ry = getHeightAt(rx, rz);
    group.add(createRock(rx, Math.max(0, ry), rz, sc));
  }

  const bushSpots: Array<[number, number]> = [
    [-11, 5],
    [11, 4],
    [-15, -35],
    [17, -48],
    [-25, -165],
    [19, -185],
    [-22, -335],
    [20, -352],
  ];
  for (const [bx, bz] of bushSpots) {
    const by = getHeightAt(bx, bz);
    if (by > 0.3) {
      group.add(createBush(bx, by, bz, true));
    }
  }

  // 7. Distant Tropical Islands on the Horizon
  group.add(createDistantIsland(125, -160, 26, 18));
  group.add(createDistantIsland(-130, -240, 32, 22));
  group.add(createDistantIsland(70, -455, 38, 26));
  group.add(createDistantIsland(-85, -470, 28, 19));

  // 8. Fluffy Drifting Clouds
  const clouds: THREE.Group[] = [];
  const cloudSpots: Array<[number, number, number, number]> = [
    [-65, 58, -110, 1.4],
    [75, 65, -210, 1.7],
    [-45, 70, -340, 1.5],
    [85, 56, -380, 1.3],
    [10, 74, -270, 1.6],
  ];
  for (const [cx, cy, cz, sc] of cloudSpots) {
    const c = createCloud(cx, cy, cz, sc);
    clouds.push(c);
    group.add(c);
  }

  return { group, flagMesh, waterMesh, clouds };
}

/**
 * Create a Pangya-style green slope grid overlay around the pin.
 */
export function createGreenGrid(centerX: number, centerZ: number, radius: number): THREE.Group {
  const gridGroup = new THREE.Group();
  const step = 3.0;
  const dotGeo = new THREE.SphereGeometry(0.11, 6, 6);

  for (let dx = -radius; dx <= radius; dx += step) {
    for (let dz = -radius; dz <= radius; dz += step) {
      const wx = centerX + dx;
      const wz = centerZ + dz;
      const surface = getSurfaceAt(wx, wz);
      if (surface !== 'green') continue;

      const sample = sampleTerrain(wx, wz);
      // Color dot by slope steepness
      const slopeMag = Math.hypot(sample.normal.x, sample.normal.z);
      const col = slopeMag > 0.045 ? '#f59e0b' : '#e2e8f0';
      const dotMat = new THREE.MeshBasicMaterial({
        color: col,
        transparent: true,
        opacity: 0.78,
      });
      const dot = new THREE.Mesh(dotGeo, dotMat);
      dot.position.set(wx, sample.height + 0.08, wz);
      gridGroup.add(dot);
    }
  }

  return gridGroup;
}
