import * as THREE from 'three';
import { Loop } from '../core/Loop';
import { InputController } from '../core/InputController';
import { createRenderer, resizeRenderer } from '../core/Renderer';
import { PostFX } from '../systems/PostFX';
import { CameraRig } from '../systems/CameraRig';
import { AudioSystem } from '../systems/AudioSystem';
import { Hud } from '../systems/Hud';
import { DeveloperPanel } from '../systems/DeveloperPanel';
import { ArrayEyeSystem } from '../systems/ArrayEyeSystem';
import { World } from '../world/World';
import { NavGrid } from './nav';
import { Player } from '../entities/Player';
import { Guard } from '../entities/Guard';
import { ABILITIES, EYE, GUARD, LEVEL, PLAYER } from './config';

type Phase = 'menu' | 'playing' | 'won' | 'lost';

type Ally = {
  group: THREE.Group;
  position: THREE.Vector3;
  cooldown: number;
  bob: number;
};

export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(55, 1, 0.1, 220);
  private readonly postfx: PostFX;
  private readonly nav = new NavGrid();
  private readonly world: World;
  private readonly player = new Player();
  private readonly guards: Guard[] = [];
  private readonly allies: Ally[] = [];
  private readonly eyes: ArrayEyeSystem;
  private readonly audio = new AudioSystem();
  private readonly camRig: CameraRig;
  private readonly hud: Hud;
  private readonly panel: DeveloperPanel;
  private readonly input: InputController;
  private readonly loop: Loop;

  private phase: Phase = 'menu';
  private gold = LEVEL.startingGold;
  private timeLeft = LEVEL.timeLimit;
  private frame = 0;
  private elapsed = 0;
  private fps = 60;
  private fpsAccum = 0;
  private fpsFrames = 0;

  private staffActive = false;
  private staffTimer = 0;
  private swiftTimer = 0;
  private readonly cooldowns: Record<string, number> = { thunder: 0, swift: 0, summon: 0, staff: 0 };
  private assassinateTarget: Guard | null = null;
  private assassinateProgress = 0;
  private damageFlash = 0;
  private maxDpr = 2;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = createRenderer(canvas);
    this.renderer.toneMappingExposure = 1.3;
    this.postfx = new PostFX(this.renderer, this.scene, this.camera);

    this.world = new World(this.nav, this.scene);
    this.world.build();
    this.eyes = new ArrayEyeSystem(this.scene, this.world, this.nav);

    this.scene.add(this.player.group);
    this.camRig = new CameraRig(this.camera);

    this.hud = new Hud(() => this.beginPlay());
    this.panel = new DeveloperPanel({
      thunder: () => this.castThunder(),
      swift: () => this.castSwift(),
      addGold: () => this.addGold(),
      summon: () => this.castSummon(),
      staff: () => this.castStaff(),
      toggleEye: () => this.tryPlaceEye(),
    });

    this.input = new InputController(canvas, {
      onKeyAction: (code) => this.onKeyAction(code),
      onRotate: (dx, dy) => this.camRig.rotate(dx, dy),
      onZoom: (d) => this.camRig.zoom(d),
    });

    this.spawnGuards();
    this.resize();
    this.camRig.snapTo(this.player.position);

    this.installDebugHooks();

    this.loop = new Loop((delta, elapsedSec) => this.update(delta, elapsedSec), () => this.render());
    this.showIntro();
    this.publishDiagnostics();
  }

  /**
   * QA hooks, gated behind `?debug`. Kept out of the normal release path so the
   * automated tests can drive the full loop (place eye → followers → win).
   */
  private installDebugHooks(): void {
    if (!new URLSearchParams(window.location.search).has('debug')) return;
    const qa = {
      teleport: (x: number, z: number) => {
        const p = this.nav.nearestWalkable(x, z);
        this.player.position.set(p.x, 0, p.z);
        this.camRig.snapTo(this.player.position);
      },
      placeEyeNearest: () => this.tryPlaceEye(),
      grantFollowers: (n: number) => {
        this.eyes.totalFollowers = Math.max(this.eyes.totalFollowers, n);
      },
      addGold: (n: number) => {
        this.gold += n;
      },
      state: () => ({
        phase: this.phase,
        believers: this.eyes.totalFollowers,
        eyes: this.eyes.eyeCount,
        gold: this.gold,
        health: this.player.health,
        timeLeft: this.timeLeft,
      }),
    };
    (window as unknown as { __UPRISING_QA__?: typeof qa }).__UPRISING_QA__ = qa;
    (window as unknown as { __UPRISING_SCENE__?: THREE.Scene }).__UPRISING_SCENE__ = this.scene;
    // Honest draw-call/triangle measurement: the composer's last pass overwrites
    // renderer.info, so measure with a direct scene render.
    (window as unknown as { __UPRISING_MEASURE__?: () => unknown }).__UPRISING_MEASURE__ = () => {
      let pointLights = 0;
      let instancedBatches = 0;
      this.scene.traverse((o) => {
        if ((o as THREE.PointLight).isPointLight) pointLights += 1;
        if ((o as THREE.InstancedMesh).isInstancedMesh) instancedBatches += 1;
      });
      this.renderer.info.reset();
      this.renderer.render(this.scene, this.camera);
      const info = this.renderer.info;
      return {
        drawCalls: info.render.calls,
        triangles: info.render.triangles,
        geometries: info.memory.geometries,
        textures: info.memory.textures,
        pointLights,
        instancedBatches,
        guards: this.guards.length,
      };
    };
  }

  start(): void {
    this.loop.start();
  }

  // ---------- Setup ----------

  private spawnGuards(): void {
    const routes = this.makeRoutes();
    routes.forEach((route, i) => {
      const spawn = route[0];
      const g = new Guard(spawn, route, this.world.occluders, this.nav, i % 2 === 0 ? 0x8a2a2a : 0x2f4a7a);
      this.guards.push(g);
      this.scene.add(g.group);
    });
  }

  private makeRoutes(): Array<Array<{ x: number; z: number }>> {
    const anchors = [
      { x: -8, z: 18 }, { x: 8, z: 18 }, { x: -18, z: 8 }, { x: 18, z: 8 },
      { x: -6, z: -2 }, { x: 6, z: -2 }, { x: -18, z: -14 }, { x: 18, z: -14 }, { x: 0, z: -18 },
    ];
    const offsets = [
      { x: -5, z: 0 }, { x: 0, z: -5 }, { x: 5, z: 0 }, { x: 0, z: 5 },
    ];
    return anchors.map((a) => {
      const route = [this.nav.nearestWalkable(a.x, a.z)];
      for (const o of offsets) {
        const p = this.nav.nearestWalkable(
          THREE.MathUtils.clamp(a.x + o.x, -26, 26),
          THREE.MathUtils.clamp(a.z + o.z, -26, 26),
        );
        route.push(p);
      }
      return route;
    });
  }

  // ---------- Flow ----------

  private showIntro(): void {
    this.phase = 'menu';
    this.hud.showOverlay(
      '苍天已死',
      '你是早期的张角。趁夜潜入官军戒备的城池，在隐秘处布置<b>阵眼</b>，<br>广纳信徒。避开巡逻视线，从背后接近守卫可施符暗杀。<br><br>' +
        '<b>WASD</b> 移动 · <b>Shift</b> 潜行 · <b>R</b> 疾跑 · <b>拖动</b> 转视角 · <b>滚轮</b> 缩放<br>' +
        '<b>E</b> 布置阵眼 · <b>F</b> 暗杀 · <b>1–5</b> 秘术 · <b>`</b> 天书<br><br>' +
        `目标：限时 ${Math.floor(LEVEL.timeLimit / 60)} 分钟内广纳 <b>${EYE.targetFollowers}</b> 名信徒并存活。`,
      '起事',
    );
  }

  private beginPlay(): void {
    if (this.phase === 'playing') return;
    if (this.phase === 'won' || this.phase === 'lost') {
      this.resetLevel();
    }
    this.phase = 'playing';
    this.hud.markStarted();
    void this.audio.unlock();
    this.audio.drum();
    this.panel.setOpen(false);
  }

  private resetLevel(): void {
    this.eyes.reset();
    this.gold = LEVEL.startingGold;
    this.timeLeft = LEVEL.timeLimit;
    this.player.health = PLAYER.health;
    this.player.position.set(this.world.spawnPoint.x, 0, this.world.spawnPoint.z);
    this.player.assassinating = false;
    this.player.invisible = false;
    this.staffActive = false;
    this.swiftTimer = 0;
    this.staffTimer = 0;
    for (const k of Object.keys(this.cooldowns)) this.cooldowns[k] = 0;
    for (const g of this.guards) {
      g.resetTo(g.route[0]);
    }
    for (const a of this.allies) {
      this.scene.remove(a.group);
      disposeAlly(a.group);
    }
    this.allies.length = 0;
    this.assassinateTarget = null;
    this.assassinateProgress = 0;
  }

  // ---------- Input ----------

  private onKeyAction(code: string): void {
    switch (code) {
      case 'KeyE': this.tryPlaceEye(); break;
      case 'KeyF': this.tryAssassinate(); break;
      case 'Digit1': this.castThunder(); break;
      case 'Digit2': this.castSwift(); break;
      case 'Digit3': this.addGold(); break;
      case 'Digit4': this.castSummon(); break;
      case 'Digit5': this.castStaff(); break;
      case 'KeyM': this.audio.setMuted(!this.audio.isMuted()); break;
      case 'Backquote': this.panel.toggle(); break;
      case 'Enter': if (this.phase !== 'playing') this.beginPlay(); break;
      default: break;
    }
  }

  // ---------- Abilities ----------

  private castThunder(): void {
    if (this.phase !== 'playing') return;
    if (this.cooldowns.thunder > 0) return;
    this.cooldowns.thunder = ABILITIES.thunder.cooldown;
    for (const g of this.guards) g.stun(ABILITIES.thunder.stunDuration);
    this.audio.thunder();
    this.hud.showAlert('五雷正法 · 群敌眩晕');
    this.flashScreen('#ffe6a0');
  }

  private castSwift(): void {
    if (this.phase !== 'playing') return;
    if (this.cooldowns.swift > 0) return;
    this.cooldowns.swift = ABILITIES.swift.cooldown;
    this.swiftTimer = ABILITIES.swift.duration;
    this.player.invisible = true;
    this.audio.chime();
    this.hud.showAlert('神行符 · 疾行隐身');
  }

  private addGold(): void {
    if (this.phase !== 'playing') return;
    this.gold += ABILITIES.gold.amount;
    this.audio.coin();
    this.hud.showAlert(`天书赐金 +${ABILITIES.gold.amount}`);
  }

  private castSummon(): void {
    if (this.phase !== 'playing') return;
    if (this.cooldowns.summon > 0) return;
    if (this.allies.length >= 3) {
      this.hud.showAlert('力士已满（3）');
      return;
    }
    this.cooldowns.summon = ABILITIES.summon.cooldown;
    const p = this.nav.nearestWalkable(
      this.player.position.x + (Math.random() - 0.5) * 2,
      this.player.position.z + (Math.random() - 0.5) * 2,
    );
    const ally = this.makeAlly(p.x, p.z);
    this.allies.push(ally);
    this.scene.add(ally.group);
    this.audio.drum();
    this.hud.showAlert('黄巾力士 · 召唤');
  }

  private castStaff(): void {
    if (this.phase !== 'playing') return;
    if (this.cooldowns.staff > 0) return;
    if (this.staffActive) return;
    this.cooldowns.staff = ABILITIES.staff.cooldown;
    this.staffActive = true;
    this.staffTimer = 20;
    this.audio.pluck(392);
    this.hud.showAlert('九节杖 · 暗杀强化 20 秒');
  }

  private flashScreen(_color: string): void {
    this.damageFlash = Math.max(this.damageFlash, 0.5);
  }

  // ---------- Interactions ----------

  private tryPlaceEye(): void {
    if (this.phase !== 'playing') return;
    if (!this.eyes.canPlace()) {
      this.hud.showAlert(`阵眼已达上限（${EYE.maxEyes}）`);
      return;
    }
    const spot = this.nearestEyeSpot(2.4);
    // NOTE: spot is an index; index 0 is valid, so test against null (not falsy).
    if (spot === null) {
      this.hud.showAlert('此处无法布置阵眼');
      return;
    }
    if (this.gold < EYE.cost) {
      this.hud.showAlert(`金币不足（需 ${EYE.cost}）`);
      return;
    }
    const eye = this.eyes.place(spot);
    if (!eye) return;
    this.gold -= EYE.cost;
    this.audio.chime();
    this.hud.showAlert('阵眼已布置 · 广纳信徒');
  }

  private nearestEyeSpot(maxDist: number): number | null {
    let best = -1;
    let bestD = maxDist;
    this.world.eyeSpots.forEach((s, i) => {
      if (s.taken) return;
      const d = Math.hypot(s.x - this.player.position.x, s.z - this.player.position.z);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    return best === -1 ? null : best;
  }

  private tryAssassinate(): void {
    if (this.phase !== 'playing') return;
    if (this.assassinateTarget) return;
    const range = PLAYER.assassinateRange * (this.staffActive ? ABILITIES.staff.rangeMul : 1);
    const target = this.findAssassinateTarget(range);
    if (!target) {
      this.hud.showAlert('需从背后接近守卫');
      return;
    }
    this.assassinateTarget = target;
    this.assassinateProgress = 0;
    this.player.assassinating = true;
    this.audio.swish();
  }

  private findAssassinateTarget(range: number): Guard | null {
    let best: Guard | null = null;
    let bestD = range;
    for (const g of this.guards) {
      if (g.dead || g.state === 'chase' || g.state === 'stunned') continue;
      const dx = g.position.x - this.player.position.x;
      const dz = g.position.z - this.player.position.z;
      const d = Math.hypot(dx, dz);
      if (d > bestD) continue;
      // Must be behind the guard: guard facing away from player.
      const guardFacing = Math.atan2(
        this.player.position.x - g.position.x,
        this.player.position.z - g.position.z,
      );
      let diff = guardFacing - g.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      if (Math.abs(diff) < Math.PI * 0.45) continue; // guard is looking toward player
      bestD = d;
      best = g;
    }
    return best;
  }

  // ---------- Allies ----------

  private makeAlly(x: number, z: number): Ally {
    const group = new THREE.Group();
    const robeGeo = new THREE.CylinderGeometry(0.32, 0.5, 1.5, 9);
    const robeMat = new THREE.MeshStandardMaterial({ color: '#d8b23a', roughness: 0.7, emissive: '#4a3500', emissiveIntensity: 0.3 });
    const headGeo = new THREE.SphereGeometry(0.22, 10, 8);
    const turbanMat = new THREE.MeshStandardMaterial({ color: '#e8c84a', roughness: 0.6, emissive: '#5a4200', emissiveIntensity: 0.4 });
    const bladeGeo = new THREE.BoxGeometry(0.08, 1.1, 0.16);
    const bladeMat = new THREE.MeshStandardMaterial({ color: '#c0c6cc', roughness: 0.3, metalness: 0.85 });
    const robe = new THREE.Mesh(robeGeo, robeMat);
    robe.position.y = 0.78;
    robe.castShadow = true;
    group.add(robe);
    const head = new THREE.Mesh(headGeo, turbanMat);
    head.position.y = 1.7;
    group.add(head);
    const blade = new THREE.Mesh(bladeGeo, bladeMat);
    blade.position.set(0.5, 1.2, 0);
    group.add(blade);
    group.position.set(x, 0, z);
    return { group, position: new THREE.Vector3(x, 0, z), cooldown: 0, bob: 0 };
  }

  private updateAllies(delta: number): void {
    for (const ally of this.allies) {
      ally.cooldown -= delta;
      let target: Guard | null = null;
      let bestD = 40;
      for (const g of this.guards) {
        if (g.dead) continue;
        const d = Math.hypot(g.position.x - ally.position.x, g.position.z - ally.position.z);
        if (d < bestD) {
          bestD = d;
          target = g;
        }
      }
      if (target) {
        const dx = target.position.x - ally.position.x;
        const dz = target.position.z - ally.position.z;
        const d = Math.hypot(dx, dz) || 1;
        const speed = 4.2;
        if (d > 1.3) {
          const nx = ally.position.x + (dx / d) * speed * delta;
          const nz = ally.position.z + (dz / d) * speed * delta;
          if (!this.nav.isBlockedWorld(nx, nz)) {
            ally.position.x = nx;
            ally.position.z = nz;
          }
          ally.group.rotation.y = Math.atan2(dx, dz);
        } else if (ally.cooldown <= 0) {
          target.kill();
          ally.cooldown = 1.1;
          this.audio.swish();
        }
      }
      ally.bob += delta * 8;
      ally.group.position.set(ally.position.x, Math.abs(Math.sin(ally.bob)) * 0.05, ally.position.z);
    }
  }

  // ---------- Loop ----------

  private update(deltaRaw: number, elapsedSec: number): void {
    this.frame += 1;
    this.elapsed = elapsedSec;
    this.fpsAccum += deltaRaw;
    this.fpsFrames += 1;
    if (this.fpsAccum > 0.5) {
      this.fps = this.fpsFrames / this.fpsAccum;
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    const resized = resizeRenderer(this.renderer, this.camera, this.maxDpr);
    if (resized || this.frame <= 2) {
      this.postfx.setSize(this.canvas.clientWidth, this.canvas.clientHeight);
    }

    const delta = Math.min(deltaRaw, 0.05);

    if (this.phase === 'playing') {
      this.timeLeft -= delta;
      this.tickCooldowns(delta);
      this.updatePlayer(delta);
      this.updateGuards(delta);
      this.updateAllies(delta);
      this.eyes.update(delta, elapsedSec);
      this.checkWinLose();
    } else {
      // Menu backdrop: keep guards patrolling slowly for a living city.
      this.updateGuards(delta * 0.6);
    }

    this.world.update(elapsedSec);
    this.camRig.update(deltaRaw, this.player.position);
    this.updateHud();
    this.publishDiagnostics();
  }

  private tickCooldowns(delta: number): void {
    for (const k of Object.keys(this.cooldowns)) {
      if (this.cooldowns[k] > 0) this.cooldowns[k] = Math.max(0, this.cooldowns[k] - delta);
    }
    if (this.swiftTimer > 0) {
      this.swiftTimer -= delta;
      if (this.swiftTimer <= 0) this.player.invisible = false;
    }
    if (this.staffActive) {
      this.staffTimer -= delta;
      if (this.staffTimer <= 0) this.staffActive = false;
    }
    if (this.damageFlash > 0) this.damageFlash -= delta;
  }

  private updatePlayer(delta: number): void {
    const intent = this.input.readIntent();
    this.player.update(delta, intent, this.world, this.camRig.yaw);

    // Assassination progress
    if (this.assassinateTarget) {
      const t = this.assassinateTarget;
      if (t.dead) {
        this.finishAssassinate();
      } else {
        const time = PLAYER.assassinateTime * (this.staffActive ? ABILITIES.staff.speedMul : 1);
        this.assassinateProgress += delta / time;
        this.player.group.position.copy(t.position).add(
          new THREE.Vector3(Math.sin(t.yaw) * 0.8, 0, Math.cos(t.yaw) * 0.8),
        );
        this.player.yaw = t.yaw;
        if (this.assassinateProgress >= 1) {
          t.kill();
          this.gold += 40;
          this.audio.drum(0.25);
          this.finishAssassinate();
        }
      }
    }
  }

  private finishAssassinate(): void {
    this.assassinateTarget = null;
    this.assassinateProgress = 0;
    this.player.assassinating = false;
  }

  private updateGuards(delta: number): void {
    const light = this.world.lightLevel(this.player.position.x, this.player.position.z);
    const snapshot = {
      position: this.player.position,
      sneaking: this.player.sneaking,
      running: this.player.running,
      invisible: this.player.invisible,
      lightLevel: light,
    };

    for (const g of this.guards) {
      g.update(delta, snapshot, this.elapsed);
    }

    // Separation so guards do not overlap / clip through each other.
    for (let i = 0; i < this.guards.length; i += 1) {
      const a = this.guards[i];
      if (a.dead) continue;
      for (let j = i + 1; j < this.guards.length; j += 1) {
        const b = this.guards[j];
        if (b.dead) continue;
        const dx = b.position.x - a.position.x;
        const dz = b.position.z - a.position.z;
        const d = Math.hypot(dx, dz);
        const minD = GUARD.radius * 2.2;
        if (d > 0.0001 && d < minD) {
          const push = (minD - d) / 2;
          const ux = dx / d;
          const uz = dz / d;
          const ra = this.world.resolveCollision(a.position.x - ux * push, a.position.z - uz * push, GUARD.radius);
          const rb = this.world.resolveCollision(b.position.x + ux * push, b.position.z + uz * push, GUARD.radius);
          a.position.x = ra.x;
          a.position.z = ra.z;
          b.position.x = rb.x;
          b.position.z = rb.z;
        }
      }
    }

    // Contact damage from chasing guards.
    if (this.phase === 'playing') {
      for (const g of this.guards) {
        if (g.dead || g.state !== 'chase') continue;
        const d = Math.hypot(g.position.x - this.player.position.x, g.position.z - this.player.position.z);
        if (d < 1.2) {
          this.player.health -= 28 * delta;
          if (this.damageFlash <= 0) this.audio.drum(0.22);
          this.damageFlash = 0.35;
          if (this.player.health <= 0) {
            this.player.health = 0;
            this.endGame(false, '你被官军擒获');
          }
        }
      }
    }
  }

  private checkWinLose(): void {
    if (this.eyes.totalFollowers >= EYE.targetFollowers) {
      this.endGame(true, '大业已成');
      return;
    }
    if (this.timeLeft <= 0) {
      this.timeLeft = 0;
      this.endGame(false, '天色将明，功亏一篑');
    }
  }

  private endGame(won: boolean, reason: string): void {
    if (this.phase !== 'playing') return;
    this.phase = won ? 'won' : 'lost';
    if (won) this.audio.chime();
    else this.audio.alert();
    this.hud.showOverlay(
      won ? '苍天已死 · 大业已成' : '起事失败',
      `${reason}<br><br>信徒 <b>${this.eyes.totalFollowers}</b> · 阵眼 <b>${this.eyes.eyeCount}</b> · 剩余时间 <b>${Math.floor(this.timeLeft)}s</b>`,
      won ? '再起一次' : '重整旗鼓',
    );
  }

  private updateHud(): void {
    let detection = 0;
    let spotted = false;
    let stunned = 0;
    let alive = 0;
    for (const g of this.guards) {
      if (g.dead) continue;
      alive += 1;
      if (g.state === 'stunned') stunned += 1;
      if (g.detection > detection) detection = g.detection;
      if (g.state === 'chase') spotted = true;
    }

    let objective = `布置阵眼，广纳信徒（${this.eyes.totalFollowers}/${EYE.targetFollowers}）`;
    if (this.phase === 'won') objective = '大业已成';
    else if (this.phase === 'lost') objective = '起事失败';

    const nearSpot = this.nearestEyeSpot(2.4) !== null;
    const range = PLAYER.assassinateRange * (this.staffActive ? ABILITIES.staff.rangeMul : 1);
    const canAssassinate = this.findAssassinateTarget(range) !== null;

    let prompt: string | null = null;
    if (this.assassinateTarget) prompt = '暗杀中…';
    else if (canAssassinate) prompt = 'F · 符咒暗杀';
    else if (nearSpot) prompt = `E · 布置阵眼（${EYE.cost} 金）`;

    this.hud.update({
      objective,
      gold: this.gold,
      believers: this.eyes.totalFollowers,
      eyes: this.eyes.eyeCount,
      maxEyes: EYE.maxEyes,
      targetFollowers: EYE.targetFollowers,
      timeLeft: this.timeLeft,
      detection,
      spotted,
      prompt,
      stealthBonus: this.world.lightLevel(this.player.position.x, this.player.position.z) < 0.42 && this.player.sneaking,
    });
    this.panel.update({
      x: this.player.position.x,
      z: this.player.position.z,
      gold: this.gold,
      believers: this.eyes.totalFollowers,
      eyes: this.eyes.eyeCount,
      fps: this.fps,
      guardsAlive: alive,
      guardsStunned: stunned,
    });
  }

  private render(): void {
    this.postfx.render();
  }

  private resize(): void {
    resizeRenderer(this.renderer, this.camera, this.maxDpr);
    this.postfx.setSize(this.canvas.clientWidth, this.canvas.clientHeight);
  }

  private publishDiagnostics(): void {
    const info = this.renderer.info;
    window.__THREE_GAME_DIAGNOSTICS__ = {
      frame: this.frame,
      phase: this.phase,
      gold: Math.floor(this.gold),
      believers: this.eyes.totalFollowers,
      eyes: this.eyes.eyeCount,
      health: Math.round(this.player.health),
      timeLeft: Math.round(this.timeLeft),
      fps: this.fps,
      guardsAlive: this.guards.filter((g) => !g.dead).length,
      allies: this.allies.length,
      player: {
        position: { x: this.player.position.x, y: 0, z: this.player.position.z },
        speed: this.player.speed,
      },
      renderer: {
        calls: info.render.calls,
        triangles: info.render.triangles,
        geometries: info.memory.geometries,
        textures: info.memory.textures,
      },
      canvas: {
        clientWidth: this.canvas.clientWidth,
        clientHeight: this.canvas.clientHeight,
        width: this.canvas.width,
        height: this.canvas.height,
        dpr: Math.min(window.devicePixelRatio || 1, this.maxDpr),
      },
      // Deterministic probe targets for automated QA.
      eyeSpots: this.world.eyeSpots.map((s) => ({ x: s.x, z: s.z, taken: s.taken })),
      guards: this.guards.map((g) => ({ x: g.position.x, z: g.position.z, state: g.state, dead: g.dead })),
    };
  }

  dispose(): void {
    this.loop.stop();
    this.input.dispose();
    this.panel.dispose();
    this.audio.dispose();
    this.eyes.dispose();
    this.world.dispose();
    for (const g of this.guards) g.dispose();
    for (const a of this.allies) {
      this.scene.remove(a.group);
      disposeAlly(a.group);
    }
    this.player.dispose();
    this.postfx.dispose();
    this.renderer.dispose();
    window.__THREE_GAME_DIAGNOSTICS__ = undefined;
  }
}

function disposeAlly(group: THREE.Group): void {
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const m = mesh.material as THREE.Material | undefined;
    if (m) m.dispose();
  });
}
