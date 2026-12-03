import * as THREE from 'three';
import { EYE } from '../game/config';
import type { NavGrid } from '../game/nav';
import type { World } from '../world/World';
import { disposeObject3D } from '../utils/dispose';

export type PlacedEye = {
  group: THREE.Group;
  crystal: THREE.Mesh;
  ring: THREE.Mesh;
  spotIndex: number;
  x: number;
  z: number;
  followers: number;
  timer: number;
  progress: number; // 0..1 toward next follower
};

type Follower = {
  x: number; z: number;
  tx: number; tz: number;
  speed: number;
  eye: number;
  phase: number;
  alive: boolean;
};

const MAX_FOLLOWERS = 160;

export class ArrayEyeSystem {
  readonly eyes: PlacedEye[] = [];
  readonly followers: Follower[] = [];
  totalFollowers = 0;

  readonly crowd: THREE.InstancedMesh;
  private readonly crowdGeo: THREE.BufferGeometry;
  private readonly crowdMat: THREE.Material;
  private readonly tmp = new THREE.Object3D();
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  constructor(
    private readonly scene: THREE.Scene,
    private readonly world: World,
    private readonly nav: NavGrid,
  ) {
    this.crowdGeo = makeFollowerGeometry();
    this.crowdMat = new THREE.MeshStandardMaterial({
      color: '#d8c48a',
      roughness: 0.85,
      emissive: '#3a2a08',
      emissiveIntensity: 0.3,
    });
    this.geometries.push(this.crowdGeo);
    this.materials.push(this.crowdMat);
    this.crowd = new THREE.InstancedMesh(this.crowdGeo, this.crowdMat, MAX_FOLLOWERS);
    this.crowd.count = 0;
    this.crowd.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.crowd.castShadow = false;
    this.crowd.frustumCulled = false;
    this.scene.add(this.crowd);
  }

  get eyeCount(): number {
    return this.eyes.length;
  }

  canPlace(): boolean {
    return this.eyes.length < EYE.maxEyes;
  }

  /** Place an eye at the given world spot. Returns the eye or null if invalid. */
  place(spotIndex: number): PlacedEye | null {
    const spot = this.world.eyeSpots[spotIndex];
    if (!spot || spot.taken) return null;
    if (!this.canPlace()) return null;
    spot.taken = true;

    const group = new THREE.Group();
    group.position.set(spot.x, 0, spot.z);

    const decal = this.world.createEyeDecal();
    group.add(decal);

    const crystalGeo = new THREE.OctahedronGeometry(0.42, 0);
    this.geometries.push(crystalGeo);
    const crystalMat = new THREE.MeshStandardMaterial({
      color: '#ffcf5a',
      emissive: '#c8740a',
      emissiveIntensity: 2.0,
      roughness: 0.25,
      metalness: 0.3,
    });
    this.materials.push(crystalMat);
    const crystal = new THREE.Mesh(crystalGeo, crystalMat);
    crystal.position.y = 1.1;
    crystal.castShadow = true;
    group.add(crystal);

    const ringGeo = new THREE.RingGeometry(0.7, 0.8, 8);
    this.geometries.push(ringGeo);
    const ringMat = new THREE.MeshBasicMaterial({ color: '#ffcf5a', transparent: true, opacity: 0.7, side: THREE.DoubleSide });
    this.materials.push(ringMat);
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.05;
    group.add(ring);

    this.scene.add(group);
    const eye: PlacedEye = {
      group, crystal, ring, spotIndex, x: spot.x, z: spot.z,
      followers: 0, timer: 0, progress: 0,
    };
    this.eyes.push(eye);
    return eye;
  }

  update(delta: number, elapsed: number): void {
    // Eyes pulse + collect followers over time.
    for (const eye of this.eyes) {
      eye.crystal.rotation.y += delta * 1.2;
      eye.crystal.position.y = 1.1 + Math.sin(elapsed * 2.2 + eye.x) * 0.12;
      const rm = eye.ring.material as THREE.MeshBasicMaterial;
      rm.opacity = 0.45 + Math.sin(elapsed * 3 + eye.z) * 0.25;
      eye.ring.scale.setScalar(1 + Math.sin(elapsed * 2 + eye.z) * 0.12);

      if (eye.followers < EYE.maxFollowersPerEye) {
        eye.timer += delta;
        eye.progress = Math.min(1, eye.timer / EYE.collectInterval);
        if (eye.timer >= EYE.collectInterval) {
          eye.timer = 0;
          eye.progress = 0;
          this.spawnFollower(eye);
        }
      } else {
        eye.progress = 1;
      }
    }

    // Followers drift toward their eye and mill about.
    for (const f of this.followers) {
      if (!f.alive) continue;
      const eye = this.eyes[f.eye];
      const tx = eye ? eye.x + Math.sin(f.phase) * 2.4 : f.tx;
      const tz = eye ? eye.z + Math.cos(f.phase) * 2.4 : f.tz;
      const dx = tx - f.x;
      const dz = tz - f.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.4) {
        const step = Math.min(d, f.speed * delta);
        const nx = f.x + (dx / d) * step;
        const nz = f.z + (dz / d) * step;
        if (!this.nav.isBlockedWorld(nx, nz)) {
          f.x = nx;
          f.z = nz;
        } else {
          f.phase += 1.3;
        }
      } else {
        f.phase += delta * 0.4;
      }
    }

    this.syncCrowd(elapsed);
  }

  private spawnFollower(eye: PlacedEye): void {
    if (this.followers.length >= MAX_FOLLOWERS) {
      // Recycle the oldest.
      const idx = this.followers.findIndex((f) => f.alive);
      if (idx === -1) return;
      this.followers.splice(idx, 1);
    }
    const p = this.nav.nearestWalkable(eye.x + (Math.random() - 0.5) * 3, eye.z + (Math.random() - 0.5) * 3);
    this.followers.push({
      x: p.x, z: p.z,
      tx: eye.x, tz: eye.z,
      speed: 1.0 + Math.random() * 0.7,
      eye: this.eyes.indexOf(eye),
      phase: Math.random() * Math.PI * 2,
      alive: true,
    });
    eye.followers += 1;
    this.totalFollowers += 1;
  }

  private syncCrowd(elapsed: number): void {
    let n = 0;
    for (const f of this.followers) {
      if (!f.alive) continue;
      this.tmp.position.set(f.x, 0, f.z);
      this.tmp.rotation.set(0, f.phase * 2, 0);
      const s = 0.85 + Math.sin(elapsed * 2 + f.phase) * 0.04;
      this.tmp.scale.set(s, s, s);
      this.tmp.updateMatrix();
      this.crowd.setMatrixAt(n, this.tmp.matrix);
      n += 1;
      if (n >= MAX_FOLLOWERS) break;
    }
    this.crowd.count = n;
    this.crowd.instanceMatrix.needsUpdate = true;
  }

  reset(): void {
    for (const eye of this.eyes) {
      this.world.eyeSpots[eye.spotIndex].taken = false;
      disposeObject3D(eye.group);
      eye.group.removeFromParent();
    }
    this.eyes.length = 0;
    this.followers.length = 0;
    this.totalFollowers = 0;
    this.crowd.count = 0;
    this.crowd.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.reset();
    this.scene.remove(this.crowd);
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }
}

/** A simple robed follower figure (one shared geometry, instanced). */
function makeFollowerGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const robe = new THREE.CylinderGeometry(0.16, 0.3, 0.95, 7);
  robe.translate(0, 0.48, 0);
  const head = new THREE.SphereGeometry(0.13, 7, 6);
  head.translate(0, 1.05, 0);
  parts.push(robe, head);
  return mergeGeometries(parts);
}

/** Minimal geometry merge for non-indexed/compatible simple geometries. */
function mergeGeometries(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  // Use three's merge if available via BufferGeometryUtils is avoided to keep it light;
  // instead build a single non-indexed geometry by concatenating position/normal/uv.
  const pos: number[] = [];
  const norm: number[] = [];
  for (const g of geos) {
    const ng = g.index ? g.toNonIndexed() : g;
    const p = ng.getAttribute('position');
    const n = ng.getAttribute('normal');
    for (let i = 0; i < p.count; i += 1) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      if (n) norm.push(n.getX(i), n.getY(i), n.getZ(i));
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  return out;
}
