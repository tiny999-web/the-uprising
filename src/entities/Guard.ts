import * as THREE from 'three';
import { GUARD, type GuardState } from '../game/config';
import type { NavGrid } from '../game/nav';

export type PlayerSnapshot = {
  position: THREE.Vector3;
  sneaking: boolean;
  running: boolean;
  invisible: boolean;
  lightLevel: number; // 0 shadow .. 1 lit
};

const tmpRay = new THREE.Raycaster();
const tmpDir = new THREE.Vector3();
const tmpTo = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class Guard {
  readonly group = new THREE.Group();
  state: GuardState = 'patrol';
  detection = 0; // 0..100
  dead = false;
  stunnedTimer = 0;
  readonly position = new THREE.Vector3();
  yaw = 0;

  private readonly body: THREE.Group;
  private readonly cone: THREE.Mesh;
  private readonly lantern: THREE.Sprite;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  readonly route: Array<{ x: number; z: number }>;
  private routeIndex = 0;
  private path: Array<{ x: number; z: number }> = [];
  private pathIndex = 0;
  private repathTimer = 0;
  private loseSight = 0;
  private lastKnown = new THREE.Vector3();
  private waitTimer = 0;
  private bob = 0;

  constructor(
    spawn: { x: number; z: number },
    route: Array<{ x: number; z: number }>,
    private readonly occluders: THREE.Object3D[],
    private readonly nav: NavGrid,
    tint = 0x8a2a2a,
  ) {
    this.route = route;
    this.position.set(spawn.x, 0, spawn.z);

    this.body = new THREE.Group();
    this.group.add(this.body);

    const armorMat = new THREE.MeshStandardMaterial({ color: tint, roughness: 0.55, metalness: 0.35 });
    const clothMat = new THREE.MeshStandardMaterial({ color: '#2b2420', roughness: 0.85 });
    const skinMat = new THREE.MeshStandardMaterial({ color: '#c79b78', roughness: 0.7 });
    const metalMat = new THREE.MeshStandardMaterial({ color: '#9aa0a8', roughness: 0.35, metalness: 0.85 });
    const lanternMat = new THREE.MeshStandardMaterial({
      color: '#ffcf7a', emissive: '#ff9a3a', emissiveIntensity: 2.2, roughness: 0.4,
    });
    this.materials.push(armorMat, clothMat, skinMat, metalMat, lanternMat);

    const torsoGeo = new THREE.CylinderGeometry(0.3, 0.38, 0.9, 10);
    this.geometries.push(torsoGeo);
    const torso = new THREE.Mesh(torsoGeo, armorMat);
    torso.position.y = 1.25;
    torso.castShadow = true;
    this.body.add(torso);

    const skirtGeo = new THREE.CylinderGeometry(0.38, 0.46, 0.7, 10);
    this.geometries.push(skirtGeo);
    const skirt = new THREE.Mesh(skirtGeo, clothMat);
    skirt.position.y = 0.5;
    this.body.add(skirt);

    const headGeo = new THREE.SphereGeometry(0.2, 10, 8);
    this.geometries.push(headGeo);
    const head = new THREE.Mesh(headGeo, skinMat);
    head.position.y = 1.85;
    this.body.add(head);

    const helmGeo = new THREE.ConeGeometry(0.26, 0.34, 10);
    this.geometries.push(helmGeo);
    const helm = new THREE.Mesh(helmGeo, metalMat);
    helm.position.y = 2.02;
    this.body.add(helm);

    // Spear
    const spearGeo = new THREE.CylinderGeometry(0.025, 0.025, 2.4, 6);
    this.geometries.push(spearGeo);
    const spear = new THREE.Mesh(spearGeo, clothMat);
    spear.position.set(0.42, 1.2, 0.1);
    this.body.add(spear);
    const tipGeo = new THREE.ConeGeometry(0.06, 0.28, 6);
    this.geometries.push(tipGeo);
    const tip = new THREE.Mesh(tipGeo, metalMat);
    tip.position.set(0.42, 2.5, 0.1);
    this.body.add(tip);

    // Lantern (emissive, no real light for perf)
    const lampGeo = new THREE.SphereGeometry(0.12, 8, 6);
    this.geometries.push(lampGeo);
    const lamp = new THREE.Mesh(lampGeo, lanternMat);
    lamp.position.set(-0.42, 1.5, 0.25);
    this.body.add(lamp);
    this.lantern = makeGlowSprite('#ff9a3a');
    this.lantern.scale.set(0.7, 0.7, 1);
    this.lantern.position.set(-0.42, 1.5, 0.25);
    this.body.add(this.lantern);

    // Vision cone indicator (flat sector on ground)
    this.cone = makeConeMesh(GUARD.viewDistance, GUARD.fovDeg);
    this.cone.position.y = 0.06;
    this.group.add(this.cone);

    this.group.position.copy(this.position);
    this.pickPathTo(this.route[0]);
  }

  get isAlive(): boolean {
    return !this.dead;
  }

  get canSee(): boolean {
    return this.state === 'chase' || this.state === 'suspicious';
  }

  stun(duration: number): void {
    if (this.dead) return;
    this.state = 'stunned';
    this.stunnedTimer = duration;
    this.detection = 0;
    this.cone.visible = false;
  }

  kill(): void {
    if (this.dead) return;
    this.dead = true;
    this.state = 'dead';
    this.detection = 0;
    this.cone.visible = false;
    this.body.rotation.x = Math.PI / 2.1;
    this.body.position.y = 0.25;
    this.lantern.visible = false;
  }

  /** Full reset back to the start of its patrol route. */
  resetTo(spawn: { x: number; z: number }): void {
    this.dead = false;
    this.state = 'patrol';
    this.detection = 0;
    this.stunnedTimer = 0;
    this.routeIndex = 0;
    this.waitTimer = 0;
    this.loseSight = 0;
    this.body.rotation.x = 0;
    this.body.rotation.z = 0;
    this.body.position.y = 0;
    this.lantern.visible = true;
    this.cone.visible = true;
    this.position.set(spawn.x, 0, spawn.z);
    this.group.position.copy(this.position);
    this.pickPathTo(this.route[0]);
  }

  /**
   * Raycaster-based FOV test: within range + cone + unoccluded by buildings.
   * Returns 0..1 visibility strength (closer = stronger).
   */
  private visibilityTo(target: THREE.Vector3): number {
    const dx = target.x - this.position.x;
    const dz = target.z - this.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist > GUARD.viewDistance) return 0;

    const angle = Math.atan2(dx, dz);
    let diff = angle - this.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const half = THREE.MathUtils.degToRad(GUARD.fovDeg) / 2;
    if (Math.abs(diff) > half) return 0;

    // Raycast from guard eye to target against building occluders.
    tmpTo.set(target.x, target.y + 1.2, target.z);
    tmpDir.subVectors(tmpTo, this.eyeWorld).normalize();
    tmpRay.set(this.eyeWorld, tmpDir);
    tmpRay.far = dist;
    const hits = tmpRay.intersectObjects(this.occluders, false);
    if (hits.length > 0) return 0;

    // Closer targets register more strongly.
    return THREE.MathUtils.clamp(1.15 - dist / GUARD.viewDistance, 0.25, 1);
  }

  private readonly eyeWorld = new THREE.Vector3();

  update(delta: number, player: PlayerSnapshot, elapsed: number): void {
    this.eyeWorld.set(this.position.x, 1.7, this.position.z);

    if (this.dead) return;

    if (this.state === 'stunned') {
      this.stunnedTimer -= delta;
      this.body.rotation.z = Math.sin(elapsed * 14) * 0.08;
      if (this.stunnedTimer <= 0) {
        this.state = 'patrol';
        this.body.rotation.z = 0;
        this.cone.visible = true;
      }
      this.updateCone('#7a7a7a');
      return;
    }

    // ---- Perception ----
    let visibility = 0;
    if (!player.invisible) {
      visibility = this.visibilityTo(player.position);
      // Shadow mechanic: in deep shadow a sneaking player is nearly invisible.
      const shadowFactor = THREE.MathUtils.clamp(player.lightLevel * 1.25, 0, 1);
      if (player.sneaking && shadowFactor < 0.42) visibility *= 0.15;
      // Running makes noise: guards notice even from behind at short range.
      if (player.running) {
        const hearDist = Math.hypot(player.position.x - this.position.x, player.position.z - this.position.z);
        if (hearDist < GUARD.hearingRadius && visibility === 0) {
          this.becomeSuspicious(player.position);
        }
      }
    }

    if (visibility > 0) {
      this.detection += GUARD.detectRate * visibility * (delta / 1);
      this.lastKnown.copy(player.position);
      if (this.detection >= 100) this.enterChase();
      else if (this.detection > 18) this.state = 'suspicious';
    } else {
      this.detection -= 22 * delta;
      if (this.detection < 0) this.detection = 0;
      if (this.state === 'suspicious' && this.detection <= 0) this.state = 'patrol';
    }
    this.detection = THREE.MathUtils.clamp(this.detection, 0, 100);

    // ---- Behaviour ----
    switch (this.state) {
      case 'patrol':
        this.patrol(delta);
        this.updateCone('#9fb4d8');
        break;
      case 'suspicious':
        this.moveToward(this.lastKnown, GUARD.patrolSpeed * 1.25, delta);
        this.faceTarget(this.lastKnown, delta, 4);
        if (this.distTo(this.lastKnown) < 1.4 || this.loseSightCheck(delta)) {
          if (this.detection <= 0) this.state = 'patrol';
        }
        this.updateCone('#f0b429');
        break;
      case 'chase':
        this.moveToward(this.lastKnown, GUARD.chaseSpeed, delta);
        this.faceTarget(player.position, delta, 7);
        if (this.visibilityTo(player.position) > 0) {
          this.lastKnown.copy(player.position);
          this.loseSight = 0;
        } else {
          this.loseSight += delta;
          if (this.loseSight > GUARD.loseSightTime) {
            this.state = 'suspicious';
            this.detection = 55;
            this.loseSight = 0;
          }
        }
        this.updateCone('#e03131');
        break;
      default:
        break;
    }

    // ---- Presentation ----
    this.group.position.copy(this.position);
    this.group.rotation.y = this.yaw;
    this.bob += this.deltaSpeed * delta * 2.6;
    this.body.position.y = Math.abs(Math.sin(this.bob)) * 0.05;
  }

  private deltaSpeed = 0;

  private loseSightCheck(delta: number): boolean {
    this.waitTimer += delta;
    if (this.waitTimer > 2.5) {
      this.waitTimer = 0;
      return true;
    }
    return false;
  }

  private enterChase(): void {
    if (this.state !== 'chase') this.loseSight = 0;
    this.state = 'chase';
    this.repathTimer = 0;
  }

  private becomeSuspicious(pos: THREE.Vector3): void {
    if (this.state === 'chase') return;
    this.state = 'suspicious';
    this.detection = Math.max(this.detection, 40);
    this.lastKnown.copy(pos);
    this.repathTimer = 0;
  }

  private patrol(delta: number): void {
    if (this.waitTimer > 0) {
      this.waitTimer -= delta;
      return;
    }
    const target = this.route[this.routeIndex];
    if (this.distTo(target) < 0.9) {
      this.routeIndex = (this.routeIndex + 1) % this.route.length;
      this.waitTimer = 0.8;
      this.pickPathTo(this.route[this.routeIndex]);
      return;
    }
    this.moveToward(target, GUARD.patrolSpeed, delta);
  }

  private distTo(p: { x: number; z: number }): number {
    return Math.hypot(p.x - this.position.x, p.z - this.position.z);
  }

  private moveToward(target: { x: number; z: number }, speed: number, delta: number): void {
    this.repathTimer -= delta;
    if (this.repathTimer <= 0 || this.pathIndex >= this.path.length) {
      this.pickPathTo(target);
      this.repathTimer = 0.6;
    }

    let next = this.path[this.pathIndex] ?? target;
    if (Math.hypot(next.x - this.position.x, next.z - this.position.z) < 0.5) {
      this.pathIndex += 1;
      next = this.path[this.pathIndex] ?? target;
    }

    const dx = next.x - this.position.x;
    const dz = next.z - this.position.z;
    const d = Math.hypot(dx, dz) || 1;
    let nx = this.position.x + (dx / d) * speed * delta;
    let nz = this.position.z + (dz / d) * speed * delta;
    // Soft separation from other guards is handled by the manager; here just move.
    const resolved = this.nav.isBlockedWorld(nx, nz);
    if (resolved) {
      const p = this.nav.nearestWalkable(nx, nz);
      nx = p.x;
      nz = p.z;
    }
    this.position.x = nx;
    this.position.z = nz;
    this.deltaSpeed = speed;
    const desired = Math.atan2(dx, dz);
    let diff = desired - this.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.yaw += diff * Math.min(1, delta * 6);
  }

  private faceTarget(target: { x: number; z: number }, delta: number, rate: number): void {
    const desired = Math.atan2(target.x - this.position.x, target.z - this.position.z);
    let diff = desired - this.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.yaw += diff * Math.min(1, delta * rate);
  }

  private pickPathTo(target: { x: number; z: number }): void {
    this.path = this.nav.findPath(this.position.x, this.position.z, target.x, target.z);
    if (this.path.length > 1) this.pathIndex = 1;
    else this.pathIndex = 0;
  }

  private updateCone(color: string): void {
    const mat = this.cone.material as THREE.MeshBasicMaterial;
    mat.color.set(color);
    const on = this.state !== 'stunned';
    this.cone.visible = on;
    if (on) {
      mat.opacity = this.state === 'chase' ? 0.26 : this.state === 'suspicious' ? 0.18 : 0.11;
    }
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    const cm = this.cone.material as THREE.Material;
    cm.dispose();
    this.cone.geometry.dispose();
    this.group.removeFromParent();
  }
}

function makeConeMesh(range: number, fovDeg: number): THREE.Mesh {
  const half = THREE.MathUtils.degToRad(fovDeg) / 2;
  const segs = 22;
  const verts: number[] = [];
  // Sector centered on +z (guard forward), matching atan2(x,z) convention.
  for (let i = 0; i <= segs; i += 1) {
    const a = -half + (i / segs) * half * 2;
    verts.push(0, 0, 0);
    verts.push(Math.sin(a) * range, 0, Math.cos(a) * range);
    const a2 = -half + ((i + 1) / segs) * half * 2;
    verts.push(Math.sin(a2) * range, 0, Math.cos(a2) * range);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  const mat = new THREE.MeshBasicMaterial({
    color: '#6f86b0',
    transparent: true,
    opacity: 0.1,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = 0;
  // Sector is drawn in local space around +z; the group rotates by yaw.
  void UP;
  return mesh;
}

export function makeGlowSprite(color: string): THREE.Sprite {
  const s = 64;
  const cv = document.createElement('canvas');
  cv.width = s;
  cv.height = s;
  const ctx = cv.getContext('2d')!;
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(255,230,170,1)');
  g.addColorStop(0.4, 'rgba(255,150,60,0.5)');
  g.addColorStop(1, 'rgba(255,120,40,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Sprite(new THREE.SpriteMaterial({
    map: tex, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
}
