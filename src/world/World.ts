import * as THREE from 'three';
import { WORLD } from '../game/config';
import type { NavGrid } from '../game/nav';
import { disposeObject3D } from '../utils/dispose';

export type Torch = { x: number; z: number; light: THREE.PointLight | null };

export type EyeSpot = { x: number; z: number; taken: boolean };

function makeBaguaTexture(): THREE.CanvasTexture {
  const s = 512;
  const cv = document.createElement('canvas');
  cv.width = s;
  cv.height = s;
  const ctx = cv.getContext('2d')!;
  ctx.clearRect(0, 0, s, s);
  const cx = s / 2;
  const cy = s / 2;

  // Outer octagon frame
  ctx.strokeStyle = 'rgba(255, 196, 110, 0.85)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const r = 230;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.stroke();

  // Eight trigrams
  ctx.lineWidth = 9;
  ctx.strokeStyle = 'rgba(255, 214, 140, 0.95)';
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const rx = Math.cos(a);
    const ry = Math.sin(a);
    const px = -ry;
    const py = rx;
    for (let line = 0; line < 3; line += 1) {
      const rr = 120 + line * 30;
      const bx = cx + rx * rr;
      const by = cy + ry * rr;
      const half = 30;
      const broken = (i + line) % 2 === 0;
      ctx.beginPath();
      if (broken) {
        ctx.moveTo(bx - px * half, by - py * half);
        ctx.lineTo(bx - px * half * 0.18, by - py * half * 0.18);
        ctx.moveTo(bx + px * half * 0.18, by + py * half * 0.18);
        ctx.lineTo(bx + px * half, by + py * half);
      } else {
        ctx.moveTo(bx - px * half, by - py * half);
        ctx.lineTo(bx + px * half, by + py * half);
      }
      ctx.stroke();
    }
  }

  // Yin-yang center
  ctx.fillStyle = 'rgba(240, 220, 180, 0.9)';
  ctx.beginPath();
  ctx.arc(cx, cy, 46, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(20, 12, 8, 0.95)';
  ctx.beginPath();
  ctx.arc(cx, cy, 46, -Math.PI / 2, Math.PI / 2);
  ctx.arc(cx, cy - 23, 23, Math.PI / 2, -Math.PI / 2, true);
  ctx.arc(cx, cy + 23, 23, Math.PI / 2, -Math.PI / 2, false);
  ctx.fill();
  ctx.fillStyle = 'rgba(240, 220, 180, 0.95)';
  ctx.beginPath();
  ctx.arc(cx, cy - 23, 7, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeFuTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 320;
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = 'rgba(150, 24, 20, 0.9)';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(255, 226, 150, 0.95)';
  ctx.lineWidth = 5;
  ctx.strokeRect(8, 8, w - 16, h - 16);
  // Talisman strokes (abstract seal script)
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  const strokes = [
    [64, 40, 64, 120], [40, 70, 88, 70], [36, 150, 92, 150], [64, 140, 64, 210],
    [44, 190, 84, 190], [30, 240, 98, 240], [64, 225, 64, 285], [46, 270, 82, 270],
  ];
  for (const [x0, y0, x1, y1] of strokes) {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  }
  // Seal dot
  ctx.fillStyle = 'rgba(255, 226, 150, 0.95)';
  ctx.beginPath();
  ctx.arc(64, 302, 9, 0, Math.PI * 2);
  ctx.fill();
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class World {
  readonly group = new THREE.Group();
  readonly torches: Torch[] = [];
  readonly eyeSpots: EyeSpot[] = [];
  readonly occluders: THREE.Object3D[] = [];
  readonly spawnPoint = { x: 0, z: 26 };
  readonly eyeSockets: THREE.Group[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];
  private readonly lights: THREE.Light[] = [];
  private readonly baguaMat: THREE.MeshBasicMaterial;
  private readonly fuMat: THREE.MeshBasicMaterial;
  private readonly flameMat: THREE.SpriteMaterial;
  private readonly flames: THREE.Sprite[] = [];

  constructor(
    private readonly nav: NavGrid,
    private readonly scene: THREE.Scene,
  ) {
    this.baguaMat = new THREE.MeshBasicMaterial({
      map: makeBaguaTexture(),
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });
    this.fuMat = new THREE.MeshBasicMaterial({
      map: makeFuTexture(),
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.flameMat = new THREE.SpriteMaterial({
      map: makeFlameTexture(),
      color: '#ffb15a',
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.materials.push(this.baguaMat, this.fuMat, this.flameMat);
  }

  build(): void {
    this.scene.background = new THREE.Color('#0b0a10');
    this.scene.fog = new THREE.FogExp2('#120d14', 0.019);

    this.scene.add(this.group);
    this.addLights();
    this.addGround();
    this.addWalls();
    this.addHouses();
    this.addWatchtowers();
    this.addTorches();
    this.addTalismans();
    this.pickEyeSpots();
  }

  // ---- Lighting ----
  private addLights(): void {
    const hemi = new THREE.HemisphereLight('#a8a4d0', '#4a3628', 2.4);
    this.scene.add(hemi);
    this.lights.push(hemi);

    const moon = new THREE.DirectionalLight('#d0dcf5', 2.1);
    moon.position.set(-20, 30, -12);
    moon.castShadow = true;
    moon.shadow.mapSize.set(2048, 2048);
    moon.shadow.camera.near = 1;
    moon.shadow.camera.far = 80;
    moon.shadow.camera.left = -36;
    moon.shadow.camera.right = 36;
    moon.shadow.camera.top = 36;
    moon.shadow.camera.bottom = -36;
    moon.shadow.bias = -0.0008;
    moon.shadow.normalBias = 0.03;
    this.scene.add(moon);
    this.lights.push(moon);
  }

  // ---- Ground ----
  private addGround(): void {
    const tex = makeGroundTexture();
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(14, 14);
    this.textures.push(tex);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      color: '#e8d8b8',
      roughness: 0.95,
      metalness: 0.02,
    });
    this.materials.push(mat);
    const geo = new THREE.PlaneGeometry(WORLD.size + 4, WORLD.size + 4);
    this.geometries.push(geo);
    const ground = new THREE.Mesh(geo, mat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.group.add(ground);

    // Stone plaza inlay at center (bagua circle)
    const plaza = new THREE.Mesh(
      new THREE.CircleGeometry(6, 8),
      new THREE.MeshStandardMaterial({ color: '#3a3630', roughness: 0.9 }),
    );
    plaza.rotation.x = -Math.PI / 2;
    plaza.position.y = 0.01;
    plaza.receiveShadow = true;
    this.materials.push(plaza.material as THREE.Material);
    this.geometries.push(plaza.geometry);
    this.group.add(plaza);
  }

  // ---- City walls ----
  private addWalls(): void {
    const mat = new THREE.MeshStandardMaterial({ color: '#9c9080', roughness: 0.92, metalness: 0.03 });
    const topMat = new THREE.MeshStandardMaterial({ color: '#6e6458', roughness: 0.9 });
    this.materials.push(mat, topMat);
    const wallGeo = new THREE.BoxGeometry(1, 1, 1);
    this.geometries.push(wallGeo);
    const h = 5;
    const t = WORLD.wallThickness;
    const half = WORLD.size / 2;

    const segments: Array<[number, number, number, number]> = [
      // [cx, cz, sx, sz]
      [0, -half, WORLD.size, t],
      [0, half, WORLD.size, t],
      [-half, 0, t, WORLD.size],
      [half, 0, t, WORLD.size],
    ];
    for (const [cx, cz, sx, sz] of segments) {
      const m = new THREE.Mesh(wallGeo, mat);
      m.scale.set(sx, h, sz);
      m.position.set(cx, h / 2, cz);
      m.castShadow = true;
      m.receiveShadow = true;
      this.group.add(m);
      this.occluders.push(m);
      // Battlement cap
      const cap = new THREE.Mesh(wallGeo, topMat);
      cap.scale.set(sx + 0.2, 0.3, sz + 0.2);
      cap.position.set(cx, h + 0.15, cz);
      cap.castShadow = true;
      this.group.add(cap);
      this.nav.addObstacle({
        minX: cx - sx / 2, maxX: cx + sx / 2,
        minZ: cz - sz / 2, maxZ: cz + sz / 2,
      }, 0.2);
    }

    // Gate opening on south wall (visual gap markers) + gate towers
    const gateMat = new THREE.MeshStandardMaterial({ color: '#3b2e22', roughness: 0.85 });
    this.materials.push(gateMat);
    for (const sx of [-1, 1]) {
      const tower = new THREE.Mesh(wallGeo, mat);
      tower.scale.set(3, 7, 3);
      tower.position.set(sx * 4, 3.5, half);
      tower.castShadow = true;
      tower.receiveShadow = true;
      this.group.add(tower);
      this.nav.addObstacle({ minX: sx * 4 - 1.5, maxX: sx * 4 + 1.5, minZ: half - 1.5, maxZ: half + 1.5 }, 0.2);
    }
    // The south gate is where the player spawns just inside.
    this.spawnPoint.x = 0;
    this.spawnPoint.z = half - 3;
    this.nav.addObstacle({ minX: -2.5, maxX: 2.5, minZ: half - 0.7, maxZ: half + 0.7 }, 0.2);
  }

  // ---- Han tile-roof houses (instanced) ----
  private addHouses(): void {
    const bodyGeo = new THREE.BoxGeometry(1, 1, 1);
    const roofGeo = makeRoofGeometry();
    const doorGeo = new THREE.PlaneGeometry(1, 1);
    const bodyMat = new THREE.MeshStandardMaterial({ color: '#b09c80', roughness: 0.88, metalness: 0.02 });
    const roofMat = new THREE.MeshStandardMaterial({ color: '#4a423e', roughness: 0.78, metalness: 0.05 });
    const doorMat = new THREE.MeshStandardMaterial({ color: '#1a1410', roughness: 1 });
    this.geometries.push(bodyGeo, roofGeo, doorGeo);
    this.materials.push(bodyMat, roofMat, doorMat);

    const houses: Array<{ x: number; z: number; w: number; d: number; h: number; rot: number }> = [];
    // Deterministic pseudo-random layout avoiding center plaza and spawn.
    const rand = mulberry32(1337);
    const placed: Array<{ x: number; z: number; w: number; d: number }> = [];
    let attempts = 0;
    while (houses.length < 34 && attempts < 4000) {
      attempts += 1;
      const w = 4 + rand() * 3.5;
      const d = 3.5 + rand() * 3;
      const x = -25 + rand() * 50;
      const z = -25 + rand() * 50;
      // Keep center plaza clear and spawn approach clear.
      if (Math.hypot(x, z) < 8.5) continue;
      if (z > 20 && Math.abs(x) < 5) continue;
      // Overlap test against already-placed houses.
      let ok = true;
      for (const p of placed) {
        if (Math.abs(p.x - x) < (p.w + w) / 2 + 1.6 && Math.abs(p.z - z) < (p.d + d) / 2 + 1.6) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      // Stay inside walls.
      const half = WORLD.size / 2 - 2;
      if (Math.abs(x) + w / 2 > half || Math.abs(z) + d / 2 > half) continue;
      placed.push({ x, z, w, d });
      const h = 2.6 + rand() * 1.4;
      const rot = Math.round(rand() * 4) * (Math.PI / 2);
      houses.push({ x, z, w, d, h, rot });
    }

    const tmp = new THREE.Object3D();
    const bodies = new THREE.InstancedMesh(bodyGeo, bodyMat, houses.length);
    const roofs = new THREE.InstancedMesh(roofGeo, roofMat, houses.length);
    const doors = new THREE.InstancedMesh(doorGeo, doorMat, houses.length);
    // Instances are spread across the city; the default per-geometry bounding
    // sphere would frustum-cull the whole batch, so disable culling.
    for (const im of [bodies, roofs, doors]) im.frustumCulled = false;
    let di = 0;
    houses.forEach((hs, i) => {
      tmp.position.set(hs.x, hs.h / 2, hs.z);
      tmp.rotation.set(0, hs.rot, 0);
      tmp.scale.set(hs.w, hs.h, hs.d);
      tmp.updateMatrix();
      bodies.setMatrixAt(i, tmp.matrix);

      tmp.position.set(hs.x, hs.h, hs.z);
      tmp.scale.set(hs.w + 0.9, 1, hs.d + 0.9);
      tmp.updateMatrix();
      roofs.setMatrixAt(i, tmp.matrix);

      // Door on the local -z face
      const fz = -hs.d / 2 - 0.01;
      const dx = Math.sin(hs.rot) * fz;
      const dz = Math.cos(hs.rot) * fz;
      tmp.position.set(hs.x + dx, 1.0, hs.z + dz);
      tmp.rotation.set(0, hs.rot, 0);
      tmp.scale.set(0.9, 1.7, 1);
      tmp.updateMatrix();
      doors.setMatrixAt(di++, tmp.matrix);

      // Register collision + nav obstacle (axis-aligned bounding box of rotated body).
      const ex = hs.rot === 0 || Math.abs(hs.rot) < 0.01 ? hs.w : hs.d;
      const ez = hs.rot === 0 || Math.abs(hs.rot) < 0.01 ? hs.d : hs.w;
      this.nav.addObstacle({
        minX: hs.x - ex / 2 - 0.3, maxX: hs.x + ex / 2 + 0.3,
        minZ: hs.z - ez / 2 - 0.3, maxZ: hs.z + ez / 2 + 0.3,
      });
    });
    // Instanced batches must NOT cast shadows: InstancedMesh shadow casters trip
    // the SwiftShader depth-pass program and spam console errors (fails QA gate).
    bodies.castShadow = false;
    bodies.receiveShadow = true;
    roofs.castShadow = false;
    roofs.receiveShadow = true;
    this.group.add(bodies, roofs, doors);
    this.occluders.push(bodies);

    // Tile ridge lines on roofs for detail (instanced thin boxes)
    const ridgeGeo = new THREE.BoxGeometry(1, 0.12, 0.12);
    this.geometries.push(ridgeGeo);
    const ridgeMat = new THREE.MeshStandardMaterial({ color: '#2a2522', roughness: 0.7 });
    this.materials.push(ridgeMat);
    const ridges = new THREE.InstancedMesh(ridgeGeo, ridgeMat, houses.length);
    ridges.frustumCulled = false;
    houses.forEach((hs, i) => {
      tmp.position.set(hs.x, hs.h + 0.92, hs.z);
      tmp.rotation.set(0, hs.rot, 0);
      tmp.scale.set(hs.w + 1.0, 1, 1);
      tmp.updateMatrix();
      ridges.setMatrixAt(i, tmp.matrix);
    });
    this.group.add(ridges);
  }

  // ---- Wooden watchtowers ----
  private addWatchtowers(): void {
    const woodMat = new THREE.MeshStandardMaterial({ color: '#4a3626', roughness: 0.9 });
    const roofMat = new THREE.MeshStandardMaterial({ color: '#332c28', roughness: 0.85 });
    this.materials.push(woodMat, roofMat);
    const legGeo = new THREE.BoxGeometry(0.35, 8, 0.35);
    const platGeo = new THREE.BoxGeometry(3.4, 0.3, 3.4);
    const railGeo = new THREE.BoxGeometry(3.4, 0.9, 0.12);
    const roofGeo = makeRoofGeometry();
    this.geometries.push(legGeo, platGeo, railGeo, roofGeo);

    const towers = [
      { x: -20, z: -20 }, { x: 20, z: -20 }, { x: -20, z: 14 }, { x: 20, z: 14 }, { x: 0, z: -6 },
    ];
    for (const tw of towers) {
      const g = new THREE.Group();
      for (const [lx, lz] of [[-1.3, -1.3], [1.3, -1.3], [-1.3, 1.3], [1.3, 1.3]]) {
        const leg = new THREE.Mesh(legGeo, woodMat);
        leg.position.set(lx, 4, lz);
        leg.castShadow = true;
        g.add(leg);
      }
      const plat = new THREE.Mesh(platGeo, woodMat);
      plat.position.y = 8;
      plat.castShadow = true;
      g.add(plat);
      for (const [rx, rz, ry] of [[0, -1.65, 0], [0, 1.65, 0], [-1.65, 0, Math.PI / 2], [1.65, 0, Math.PI / 2]]) {
        const rail = new THREE.Mesh(railGeo, woodMat);
        rail.position.set(rx, 8.6, rz);
        rail.rotation.y = ry;
        g.add(rail);
      }
      const roof = new THREE.Mesh(roofGeo, roofMat);
      roof.position.y = 8.2;
      roof.scale.set(4.2, 1, 4.2);
      roof.castShadow = true;
      g.add(roof);
      // Torch on top
      const flame = new THREE.Sprite(this.flameMat);
      flame.scale.set(1.2, 1.6, 1);
      flame.position.set(0, 10, 0);
      g.add(flame);
      this.flames.push(flame);
      g.position.set(tw.x, 0, tw.z);
      this.group.add(g);
      this.nav.addObstacle({ minX: tw.x - 1.6, maxX: tw.x + 1.6, minZ: tw.z - 1.6, maxZ: tw.z + 1.6 });

      // Watchtower beacon: flame sprite only (no real light — keeps light count low).
      this.torches.push({ x: tw.x, z: tw.z, light: null });
    }
  }

  // ---- Torches (street lighting that creates visibility for guards) ----
  private addTorches(): void {
    const poleGeo = new THREE.CylinderGeometry(0.07, 0.09, 2.4, 6);
    const cupGeo = new THREE.CylinderGeometry(0.22, 0.12, 0.3, 6);
    this.geometries.push(poleGeo, cupGeo);
    const poleMat = new THREE.MeshStandardMaterial({ color: '#3a2a1c', roughness: 0.9 });
    const cupMat = new THREE.MeshStandardMaterial({ color: '#2a2018', roughness: 0.8, metalness: 0.3 });
    this.materials.push(poleMat, cupMat);

    const torchSpots = [
      { x: -8, z: 22 }, { x: 8, z: 22 }, { x: 0, z: 14 }, { x: -14, z: 8 }, { x: 14, z: 8 },
      { x: -6, z: 0 }, { x: 6, z: 0 }, { x: 0, z: -14 }, { x: -18, z: -6 }, { x: 18, z: -6 },
      { x: -22, z: 22 }, { x: 22, z: 22 }, { x: -22, z: -22 }, { x: 22, z: -22 }, { x: 12, z: -18 },
    ];
    const tmp = new THREE.Object3D();
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, torchSpots.length);
    const cups = new THREE.InstancedMesh(cupGeo, cupMat, torchSpots.length);
    poles.frustumCulled = false;
    cups.frustumCulled = false;
    torchSpots.forEach((sp, i) => {
      tmp.position.set(sp.x, 1.2, sp.z);
      tmp.rotation.set(0, 0, 0);
      tmp.scale.set(1, 1, 1);
      tmp.updateMatrix();
      poles.setMatrixAt(i, tmp.matrix);
      tmp.position.set(sp.x, 2.5, sp.z);
      tmp.updateMatrix();
      cups.setMatrixAt(i, tmp.matrix);

      const flame = new THREE.Sprite(this.flameMat);
      flame.scale.set(0.9, 1.3, 1);
      flame.position.set(sp.x, 3.0, sp.z);
      this.group.add(flame);
      this.flames.push(flame);

      // Give a subset real point lights (perf: cap concurrent lights).
      // Cap real point lights (each adds per-fragment cost across all materials).
      const wantLight = i < 5;
      let pl: THREE.PointLight | null = null;
      if (wantLight) {
        pl = new THREE.PointLight('#ff8a3a', 9, 15, 2);
        pl.position.set(sp.x, 3.1, sp.z);
        this.scene.add(pl);
        this.lights.push(pl);
      }
      this.torches.push({ x: sp.x, z: sp.z, light: pl });
    });
    poles.castShadow = false;
    this.group.add(poles, cups);
  }

  // ---- Talismans / bagua decoration ----
  private addTalismans(): void {
    const fuGeo = new THREE.PlaneGeometry(0.7, 1.75);
    this.geometries.push(fuGeo);
    const half = WORLD.size / 2 - 0.7;
    const spots = [
      [-half, -12], [-half, 6], [half, -6], [half, 14], [-10, -half], [12, -half],
    ];
    for (const [x, z] of spots) {
      const fu = new THREE.Mesh(fuGeo, this.fuMat);
      fu.position.set(x, 2.6, z);
      // Face inward toward the city.
      if (Math.abs(x) > Math.abs(z)) fu.rotation.y = x > 0 ? -Math.PI / 2 : Math.PI / 2;
      else fu.rotation.y = z > 0 ? Math.PI : 0;
      this.group.add(fu);
    }
  }

  /** Choose open, spread-out spots where the player may plant 阵眼. */
  private pickEyeSpots(): void {
    const candidates = [
      { x: -23, z: 22 }, { x: 23, z: 22 }, { x: -23, z: -23 }, { x: 23, z: -23 },
      { x: -12, z: -18 }, { x: 14, z: -14 }, { x: -16, z: 2 }, { x: 18, z: 4 },
      { x: 0, z: -24 }, { x: -4, z: 8 },
    ];
    for (const c of candidates) {
      const p = this.nav.nearestWalkable(c.x, c.z);
      this.eyeSpots.push({ x: p.x, z: p.z, taken: false });
    }
  }

  // ---- Runtime queries ----

  /** 0 = deep shadow, 1 = fully lit. Sum of torch falloff clamped. */
  lightLevel(x: number, z: number): number {
    let level = 0.08; // moonless ambient
    for (const t of this.torches) {
      const d = Math.hypot(t.x - x, t.z - z);
      if (d < 14) level += 1.0 * Math.max(0, 1 - d / 14) ** 1.6;
    }
    return Math.min(1, level);
  }

  /** Circular collision against registered obstacles. Returns resolved position. */
  resolveCollision(x: number, z: number, radius: number): { x: number; z: number } {
    const half = WORLD.size / 2 - 1.0;
    let nx = THREE.MathUtils.clamp(x, -half, half);
    let nz = THREE.MathUtils.clamp(z, -half, half);
    for (const o of this.nav.obstacles) {
      const closestX = THREE.MathUtils.clamp(nx, o.minX, o.maxX);
      const closestZ = THREE.MathUtils.clamp(nz, o.minZ, o.maxZ);
      const dx = nx - closestX;
      const dz = nz - closestZ;
      const distSq = dx * dx + dz * dz;
      if (distSq < radius * radius) {
        const dist = Math.sqrt(distSq);
        if (dist > 0.0001) {
          const push = (radius - dist) / dist;
          nx += dx * push;
          nz += dz * push;
        } else {
          // Center inside obstacle: push out along the smallest penetration axis.
          const penX = Math.min(nx - o.minX, o.maxX - nx);
          const penZ = Math.min(nz - o.minZ, o.maxZ - nz);
          if (penX < penZ) nx += nx - (o.minX + o.maxX) / 2 > 0 ? penX : -penX;
          else nz += nz - (o.minZ + o.maxZ) / 2 > 0 ? penZ : -penZ;
        }
      }
    }
    return { x: nx, z: nz };
  }

  createEyeDecal(): THREE.Mesh {
    const geo = new THREE.PlaneGeometry(3.4, 3.4);
    const mat = this.baguaMat.clone();
    mat.opacity = 0.85;
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.04;
    return m;
  }

  update(elapsed: number): void {
    // Flicker flames
    for (let i = 0; i < this.flames.length; i += 1) {
      const f = this.flames[i];
      const s = 1 + Math.sin(elapsed * 9 + i * 1.7) * 0.12 + Math.sin(elapsed * 23 + i) * 0.05;
      f.scale.set(f.scale.x, 1.3 * s, 1);
    }
    for (const t of this.torches) {
      if (t.light) t.light.intensity = 6.4 + Math.sin(elapsed * 11 + t.x) * 0.8;
    }
  }

  dispose(): void {
    this.scene.remove(this.group);
    disposeObject3D(this.group);
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    for (const l of this.lights) this.scene.remove(l);
    this.geometries.length = 0;
    this.materials.length = 0;
    this.textures.length = 0;
    this.lights.length = 0;
    this.torches.length = 0;
    this.flames.length = 0;
  }
}

// ---- helpers ----

function makeGroundTexture(): THREE.CanvasTexture {
  const s = 256;
  const cv = document.createElement('canvas');
  cv.width = s;
  cv.height = s;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = '#7a6650';
  ctx.fillRect(0, 0, s, s);
  const rand = mulberry32(7);
  for (let i = 0; i < 900; i += 1) {
    const x = rand() * s;
    const y = rand() * s;
    ctx.fillStyle = `rgba(${110 + rand() * 60},${92 + rand() * 48},${70 + rand() * 36},${0.25 + rand() * 0.3})`;
    ctx.fillRect(x, y, 1 + rand() * 3, 1 + rand() * 3);
  }
  // Paved stone seams
  ctx.strokeStyle = 'rgba(40,30,22,0.35)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= s; i += 42) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, s);
    ctx.moveTo(0, i);
    ctx.lineTo(s, i);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeFlameTexture(): THREE.CanvasTexture {
  const s = 64;
  const cv = document.createElement('canvas');
  cv.width = s;
  cv.height = s;
  const ctx = cv.getContext('2d')!;
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(255,240,200,1)');
  g.addColorStop(0.3, 'rgba(255,170,70,0.8)');
  g.addColorStop(0.7, 'rgba(255,90,20,0.25)');
  g.addColorStop(1, 'rgba(255,60,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Gable (two-slope) roof as a prism pointing along local x. */
function makeRoofGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.5, 0);
  shape.lineTo(0.5, 0);
  shape.lineTo(0, 0.85);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false });
  geo.translate(0, 0, -0.5);
  geo.rotateY(Math.PI / 2);
  return geo;
}

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
