import * as THREE from 'three';

export class CameraRig {
  private readonly target = new THREE.Vector3();
  yaw = 0; // camera sits at +z of the target and looks toward -z (into the city)
  pitch = 0.62;
  distance = 8.5;
  private readonly desired = new THREE.Vector3();
  private readonly lookAt = new THREE.Vector3();
  private readonly minPitch = 0.15;
  private readonly maxPitch = 1.25;
  private readonly minDist = 4;
  private readonly maxDist = 14;

  constructor(private readonly camera: THREE.PerspectiveCamera) {}

  rotate(dx: number, dy: number): void {
    this.yaw -= dx * 0.0032;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dy * 0.0032, this.minPitch, this.maxPitch);
  }

  zoom(delta: number): void {
    this.distance = THREE.MathUtils.clamp(this.distance + delta, this.minDist, this.maxDist);
  }

  snapTo(p: THREE.Vector3): void {
    this.target.copy(p);
    this.apply(true);
  }

  update(delta: number, p: THREE.Vector3): void {
    this.target.lerp(p, Math.min(1, delta * 8));
    this.apply(false);
  }

  private apply(_snap: boolean): void {
    const horiz = Math.cos(this.pitch) * this.distance;
    const vert = Math.sin(this.pitch) * this.distance;
    this.desired.set(
      this.target.x + Math.sin(this.yaw) * horiz,
      this.target.y + vert,
      this.target.z + Math.cos(this.yaw) * horiz,
    );
    this.camera.position.lerp(this.desired, _snap ? 1 : 0.22);
    this.lookAt.set(this.target.x, this.target.y + 1.4, this.target.z);
    this.camera.lookAt(this.lookAt);
  }
}
