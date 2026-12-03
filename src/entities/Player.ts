import * as THREE from 'three';
import { PLAYER } from '../game/config';
import type { World } from '../world/World';

export type MoveIntent = {
  forward: number; // -1..1 (camera-relative)
  strafe: number; // -1..1
  sneak: boolean;
  run: boolean;
};

export class Player {
  readonly group = new THREE.Group();
  readonly position = new THREE.Vector3();
  yaw = 0;
  speed = 0;
  sneaking = false;
  running = false;
  invisible = false;
  assassinating = false;
  health = PLAYER.health;

  private readonly body: THREE.Group;
  private readonly cloak: THREE.Mesh;
  private readonly hat: THREE.Mesh;
  private readonly staff: THREE.Group;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private bob = 0;

  constructor() {
    this.body = new THREE.Group();
    this.group.add(this.body);

    const robeMat = new THREE.MeshStandardMaterial({ color: '#c9a227', roughness: 0.7, metalness: 0.05, emissive: '#3a2a00', emissiveIntensity: 0.25 });
    const clothMat = new THREE.MeshStandardMaterial({ color: '#e8d9a8', roughness: 0.85 });
    const darkMat = new THREE.MeshStandardMaterial({ color: '#2a1d12', roughness: 0.8 });
    const hatMat = new THREE.MeshStandardMaterial({ color: '#b8912f', roughness: 0.6, metalness: 0.2, emissive: '#4a3400', emissiveIntensity: 0.3 });
    this.materials.push(robeMat, clothMat, darkMat, hatMat);

    // Robe (tapered cylinder)
    const robeGeo = new THREE.CylinderGeometry(0.32, 0.55, 1.5, 10);
    this.geometries.push(robeGeo);
    this.cloak = new THREE.Mesh(robeGeo, robeMat);
    this.cloak.position.y = 0.78;
    this.cloak.castShadow = true;
    this.body.add(this.cloak);

    // Torso wrap
    const torsoGeo = new THREE.CylinderGeometry(0.28, 0.34, 0.7, 10);
    this.geometries.push(torsoGeo);
    const torso = new THREE.Mesh(torsoGeo, clothMat);
    torso.position.y = 1.45;
    torso.castShadow = true;
    this.body.add(torso);

    // Head
    const headGeo = new THREE.SphereGeometry(0.22, 12, 10);
    this.geometries.push(headGeo);
    const head = new THREE.Mesh(headGeo, darkMat);
    head.position.y = 1.92;
    this.body.add(head);

    // Taoist straw hat (wide brim cone)
    const hatGeo = new THREE.ConeGeometry(0.55, 0.34, 16, 1, true);
    this.geometries.push(hatGeo);
    this.hat = new THREE.Mesh(hatGeo, hatMat);
    this.hat.position.y = 2.06;
    this.hat.castShadow = true;
    this.body.add(this.hat);

    // Nine-section staff (九节杖)
    this.staff = new THREE.Group();
    const rodGeo = new THREE.CylinderGeometry(0.035, 0.035, 2.2, 6);
    this.geometries.push(rodGeo);
    const rod = new THREE.Mesh(rodGeo, darkMat);
    rod.position.y = 1.1;
    this.staff.add(rod);
    for (let i = 0; i < 9; i += 1) {
      const ringGeo = new THREE.TorusGeometry(0.06, 0.015, 6, 10);
      this.geometries.push(ringGeo);
      const ring = new THREE.Mesh(ringGeo, hatMat);
      ring.position.y = 0.25 + i * 0.22;
      ring.rotation.x = Math.PI / 2;
      this.staff.add(ring);
    }
    this.staff.position.set(0.45, 0, 0.1);
    this.staff.rotation.z = 0.12;
    this.body.add(this.staff);

    this.group.position.copy(this.position);
  }

  get eyeHeight(): number {
    return 1.7;
  }

  update(delta: number, intent: MoveIntent, world: World, cameraYaw: number): void {
    if (this.assassinating) {
      this.speed = 0;
      return;
    }

    this.sneaking = intent.sneak && !intent.run;
    this.running = intent.run && !intent.sneak;

    // Camera-relative movement basis.
    const fx = Math.sin(cameraYaw);
    const fz = Math.cos(cameraYaw);
    const rx = Math.cos(cameraYaw);
    const rz = -Math.sin(cameraYaw);

    let mx = fx * intent.forward + rx * intent.strafe;
    let mz = fz * intent.forward + rz * intent.strafe;
    const len = Math.hypot(mx, mz);
    if (len > 1) {
      mx /= len;
      mz /= len;
    }

    let target = PLAYER.walkSpeed;
    if (this.sneaking) target = PLAYER.sneakSpeed;
    else if (this.running) target = PLAYER.runSpeed;
    if (this.invisible) target *= 2.0; // 神行符

    const targetSpeed = len > 0.01 ? target : 0;
    this.speed += (targetSpeed - this.speed) * Math.min(1, delta * 10);

    if (len > 0.01) {
      const desiredYaw = Math.atan2(mx, mz);
      let diff = desiredYaw - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.yaw += diff * Math.min(1, delta * 12);
    }

    let nx = this.position.x + mx * this.speed * delta;
    let nz = this.position.z + mz * this.speed * delta;
    const resolved = world.resolveCollision(nx, nz, PLAYER.radius);
    nx = resolved.x;
    nz = resolved.z;
    this.position.x = nx;
    this.position.z = nz;

    this.group.position.set(nx, 0, nz);
    this.group.rotation.y = this.yaw;

    // Walk bob
    this.bob += this.speed * delta * 2.4;
    this.body.position.y = Math.abs(Math.sin(this.bob)) * 0.06;
    this.body.rotation.z = Math.sin(this.bob) * 0.03;

    // Sneak crouch
    const crouch = this.sneaking ? 0.16 : 0;
    this.cloak.scale.y += ((1 - crouch) - this.cloak.scale.y) * Math.min(1, delta * 8);
    this.hat.position.y = 2.06 - crouch * 0.5;

    // 神行符 shimmer
    const mat = this.cloak.material as THREE.MeshStandardMaterial;
    if (this.invisible) {
      mat.opacity = 0.45;
      mat.transparent = true;
    } else {
      mat.opacity = 1;
      mat.transparent = false;
    }
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.group.removeFromParent();
  }
}
