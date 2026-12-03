import { ABILITIES, EYE } from '../game/config';

export type PanelState = {
  x: number;
  z: number;
  gold: number;
  believers: number;
  eyes: number;
  fps: number;
  guardsAlive: number;
  guardsStunned: number;
};

export class DeveloperPanel {
  private readonly root: HTMLElement;
  private readonly coords: HTMLElement;
  private readonly goldEl: HTMLElement;
  private readonly believersEl: HTMLElement;
  private readonly eyesEl: HTMLElement;
  private readonly extra: HTMLElement;
  private readonly bookIcon: HTMLElement;
  private open = false;

  constructor(hooks: {
    thunder: () => void;
    swift: () => void;
    addGold: () => void;
    summon: () => void;
    staff: () => void;
    toggleEye: () => void;
  }) {
    this.root = document.querySelector('#dev-panel') as HTMLElement;
    this.coords = document.querySelector('#dev-coords') as HTMLElement;
    this.goldEl = document.querySelector('#dev-gold') as HTMLElement;
    this.believersEl = document.querySelector('#dev-believers') as HTMLElement;
    this.eyesEl = document.querySelector('#dev-eyes') as HTMLElement;
    this.extra = document.querySelector('#dev-extra') as HTMLElement;
    this.bookIcon = document.querySelector('#book-icon') as HTMLElement;

    this.bind('#dev-thunder', hooks.thunder);
    this.bind('#dev-swift', hooks.swift);
    this.bind('#dev-gold', hooks.addGold);
    this.bind('#dev-summon', hooks.summon);
    this.bind('#dev-staff', hooks.staff);
    this.bind('#dev-eye', hooks.toggleEye);
    this.bookIcon.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggle();
    });
    // Toggling is driven centrally by Game.onKeyAction (Backquote) so the real
    // ` key and the touch 天书 button both route through a single code path.
    this.renderLabels();
  }

  private bind(sel: string, fn: () => void): void {
    const el = document.querySelector(sel) as HTMLElement;
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      fn();
      this.flash(el);
    });
  }

  private flash(el: HTMLElement): void {
    el.classList.remove('dev-flash');
    void el.offsetWidth;
    el.classList.add('dev-flash');
  }

  toggle(): void {
    this.open = !this.open;
    this.root.classList.toggle('open', this.open);
    this.bookIcon.classList.toggle('active', this.open);
  }

  setOpen(v: boolean): void {
    this.open = v;
    this.root.classList.toggle('open', v);
    this.bookIcon.classList.toggle('active', v);
  }

  update(s: PanelState): void {
    this.coords.textContent = `(${s.x.toFixed(1)}, ${s.z.toFixed(1)})`;
    this.goldEl.textContent = String(Math.floor(s.gold));
    this.believersEl.textContent = String(s.believers);
    this.eyesEl.textContent = `${s.eyes}/${EYE.maxEyes}`;
    this.extra.textContent = `FPS ${s.fps.toFixed(0)} · 官军 ${s.guardsAlive} · 眩晕 ${s.guardsStunned}`;
  }

  private renderLabels(): void {
    const set = (sel: string, text: string) => {
      const el = document.querySelector(sel) as HTMLElement;
      if (el) el.textContent = text;
    };
    set('#dev-thunder', `${ABILITIES.thunder.key} · ${ABILITIES.thunder.name}`);
    set('#dev-swift', `${ABILITIES.swift.key} · ${ABILITIES.swift.name}`);
    set('#dev-gold', `${ABILITIES.gold.key} · +${ABILITIES.gold.amount} 金币`);
    set('#dev-summon', `${ABILITIES.summon.key} · ${ABILITIES.summon.name}`);
    set('#dev-staff', `${ABILITIES.staff.key} · ${ABILITIES.staff.name}`);
    set('#dev-eye', `E · 布置阵眼`);
  }

  dispose(): void {
    // Panel toggling is owned by Game.onKeyAction; no listeners to detach here.
  }
}
