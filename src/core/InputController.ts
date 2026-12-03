export type MoveIntent = {
  forward: number;
  strafe: number;
  sneak: boolean;
  run: boolean;
};

export class InputController {
  private readonly keys = new Set<string>();
  private stickVector = { x: 0, y: 0 };
  private sneakHeld = false;
  private runHeld = false;
  private readonly boundDown: (e: KeyboardEvent) => void;
  private readonly boundUp: (e: KeyboardEvent) => void;

  constructor(
    canvas: HTMLCanvasElement,
    private readonly hooks: {
      onKeyAction: (code: string) => void;
      onRotate: (dx: number, dy: number) => void;
      onZoom: (d: number) => void;
    },
  ) {
    this.boundDown = (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      hooks.onKeyAction(e.code);
    };
    this.boundUp = (e) => this.keys.delete(e.code);
    window.addEventListener('keydown', this.boundDown);
    window.addEventListener('keyup', this.boundUp);

    canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this.bindStick();
    this.bindButtons();
  }

  // ---- Keyboard ----
  private isDown(code: string): boolean {
    return this.keys.has(code);
  }

  readIntent(): MoveIntent {
    let forward = 0;
    let strafe = 0;
    if (this.isDown('KeyW') || this.isDown('ArrowUp')) forward += 1;
    if (this.isDown('KeyS') || this.isDown('ArrowDown')) forward -= 1;
    if (this.isDown('KeyA') || this.isDown('ArrowLeft')) strafe -= 1;
    if (this.isDown('KeyD') || this.isDown('ArrowRight')) strafe += 1;

    forward += -this.stickVector.y;
    strafe += this.stickVector.x;

    forward = Math.max(-1, Math.min(1, forward));
    strafe = Math.max(-1, Math.min(1, strafe));

    const sneak = this.isDown('ShiftLeft') || this.isDown('ShiftRight') || this.sneakHeld;
    const run = this.isDown('KeyR') || this.runHeld;
    return { forward, strafe, sneak, run };
  }

  // ---- Mouse look ----
  private dragging = false;
  private last = { x: 0, y: 0 };
  private activePointers = new Map<number, { x: number; y: number }>();
  private pinchDist: number | null = null;

  private onPointerDown = (e: PointerEvent): void => {
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.activePointers.size === 1) {
      this.dragging = true;
      this.last = { x: e.clientX, y: e.clientY };
    } else if (this.activePointers.size === 2) {
      this.dragging = false;
      const pts = [...this.activePointers.values()];
      this.pinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (this.activePointers.has(e.pointerId)) {
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    if (this.activePointers.size === 2 && this.pinchDist !== null) {
      const pts = [...this.activePointers.values()];
      const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      this.hooks.onZoom((this.pinchDist - d) * 0.02);
      this.pinchDist = d;
      return;
    }
    if (this.dragging) {
      const dx = e.clientX - this.last.x;
      const dy = e.clientY - this.last.y;
      this.last = { x: e.clientX, y: e.clientY };
      this.hooks.onRotate(dx, dy);
    }
  };

  private onPointerUp = (e: PointerEvent): void => {
    this.activePointers.delete(e.pointerId);
    if (this.activePointers.size < 2) this.pinchDist = null;
    if (this.activePointers.size === 0) this.dragging = false;
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.hooks.onZoom(e.deltaY * 0.01);
  };

  // ---- Touch controls ----
  private bindStick(): void {
    const stick = document.querySelector('#touch-stick') as HTMLElement | null;
    const knob = document.querySelector('#touch-knob') as HTMLElement | null;
    if (!stick || !knob) return;
    let id: number | null = null;
    let cx = 0;
    let cy = 0;
    const R = () => stick.getBoundingClientRect().width * 0.4;

    stick.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const r = stick.getBoundingClientRect();
      cx = r.left + r.width / 2;
      cy = r.top + r.height / 2;
      id = e.pointerId;
      stick.setPointerCapture(e.pointerId);
      move(e.clientX, e.clientY);
    });
    stick.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      move(e.clientX, e.clientY);
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = null;
      this.stickVector = { x: 0, y: 0 };
      knob.style.transform = 'translate(-50%, -50%)';
    };
    stick.addEventListener('pointerup', end);
    stick.addEventListener('pointercancel', end);

    const move = (x: number, y: number) => {
      const dx = x - cx;
      const dy = y - cy;
      const d = Math.hypot(dx, dy) || 1;
      const clamped = Math.min(d, R());
      const nx = (dx / d) * (clamped / R());
      const ny = (dy / d) * (clamped / R());
      this.stickVector = { x: nx, y: ny };
      knob.style.transform = `translate(calc(-50% + ${nx * R()}px), calc(-50% + ${ny * R()}px))`;
    };
  }

  private bindButtons(): void {
    const hold = (sel: string, on: () => void, off: () => void) => {
      const el = document.querySelector(sel) as HTMLElement | null;
      if (!el) return;
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        on();
      });
      for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) {
        el.addEventListener(ev, () => off());
      }
    };
    hold('#btn-sneak', () => { this.sneakHeld = true; }, () => { this.sneakHeld = false; });
    hold('#btn-run', () => { this.runHeld = true; }, () => { this.runHeld = false; });

    const tap = (sel: string, code: string) => {
      const el = document.querySelector(sel) as HTMLElement | null;
      if (!el) return;
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.hooks.onKeyAction(code);
      });
    };
    tap('#btn-eye', 'KeyE');
    tap('#btn-assassinate', 'KeyF');
    tap('#btn-ability1', 'Digit1');
    tap('#btn-ability2', 'Digit2');
    tap('#btn-dev', 'Backquote');
  }

  dispose(): void {
    window.removeEventListener('keydown', this.boundDown);
    window.removeEventListener('keyup', this.boundUp);
  }
}
