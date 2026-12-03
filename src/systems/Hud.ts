export type HudState = {
  objective: string;
  gold: number;
  believers: number;
  eyes: number;
  maxEyes: number;
  targetFollowers: number;
  timeLeft: number;
  detection: number; // 0..100 max across guards
  spotted: boolean;
  prompt: string | null;
  stealthBonus: boolean; // in shadow
};

export class Hud {
  private readonly el = {
    objective: this.q('#hud-objective'),
    gold: this.q('#hud-gold'),
    believers: this.q('#hud-believers'),
    eyes: this.q('#hud-eyes'),
    timer: this.q('#hud-timer'),
    detectionFill: this.q('#stealth-fill'),
    detectionBar: this.q('.stealth-bar'),
    stealthLabel: this.q('#stealth-label'),
    stealthBox: this.q('#stealth-indicator'),
    prompt: this.q('#prompt'),
    alert: this.q('#alert'),
    overlay: this.q('#overlay'),
    overlayTitle: this.q('#overlay-title'),
    overlayBody: this.q('#overlay-body'),
    overlayBtn: this.q('#overlay-btn'),
    celebration: this.q('#celebration'),
  };

  private alertTimer: number | null = null;
  private celebrationTimer: number | null = null;
  private prevValues = { gold: -1, believers: -1, eyes: -1 };

  constructor(private readonly onStart: () => void) {
    this.el.overlayBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.onStart();
    });
  }

  private q<T extends HTMLElement = HTMLElement>(sel: string): T {
    const el = document.querySelector<T>(sel);
    if (!el) throw new Error(`Missing element: ${sel}`);
    return el;
  }

  update(s: HudState): void {
    this.el.objective.textContent = s.objective;

    // Stat bump animation on value change
    const goldVal = Math.floor(s.gold);
    if (this.prevValues.gold !== -1 && goldVal !== this.prevValues.gold) {
      this.triggerBump(this.el.gold);
    }
    this.el.gold.textContent = String(goldVal);
    this.prevValues.gold = goldVal;

    if (this.prevValues.believers !== -1 && s.believers !== this.prevValues.believers) {
      this.triggerBump(this.el.believers);
      this.showCelebration('+1 信徒');
    }
    this.el.believers.textContent = `${s.believers}/${s.targetFollowers}`;
    this.prevValues.believers = s.believers;

    if (this.prevValues.eyes !== -1 && s.eyes !== this.prevValues.eyes) {
      this.triggerBump(this.el.eyes);
      this.showCelebration('阵眼已布置');
    }
    this.el.eyes.textContent = `${s.eyes}/${s.maxEyes}`;
    this.prevValues.eyes = s.eyes;

    const m = Math.floor(Math.max(0, s.timeLeft) / 60);
    const sec = Math.floor(Math.max(0, s.timeLeft) % 60);
    this.el.timer.textContent = `${m}:${sec.toString().padStart(2, '0')}`;
    this.el.timer.classList.toggle('urgent', s.timeLeft < 30);

    // Stealth bar with warning/danger states
    const d = Math.max(0, Math.min(100, s.detection));
    this.el.detectionFill.style.width = `${d}%`;
    this.el.detectionBar.classList.toggle('warning', d > 35 && d <= 70);
    this.el.detectionBar.classList.toggle('danger', d > 70);
    this.el.stealthLabel.textContent = s.spotted ? '已暴露' : s.stealthBonus ? '匿于阴影' : '隐秘';
    this.el.stealthBox.classList.toggle('spotted', s.spotted);
    this.el.stealthBox.classList.toggle('shadow', s.stealthBonus && !s.spotted);

    if (s.prompt) {
      this.el.prompt.textContent = s.prompt;
      this.el.prompt.classList.add('show');
    } else {
      this.el.prompt.classList.remove('show');
    }
  }

  private triggerBump(el: HTMLElement): void {
    el.classList.remove('bump');
    // Force reflow to restart animation
    void el.offsetWidth;
    el.classList.add('bump');
  }

  showCelebration(text: string): void {
    this.el.celebration.classList.add('show');
    if (this.celebrationTimer !== null) window.clearTimeout(this.celebrationTimer);
    this.celebrationTimer = window.setTimeout(() => {
      this.el.celebration.classList.remove('show');
    }, 800);

    // Floating text
    const floatEl = document.createElement('div');
    floatEl.className = 'float-text';
    floatEl.textContent = text;
    document.getElementById('app')?.appendChild(floatEl);
    window.setTimeout(() => floatEl.remove(), 1200);
  }

  showAlert(text: string): void {
    this.el.alert.textContent = text;
    this.el.alert.classList.add('show');
    if (this.alertTimer !== null) window.clearTimeout(this.alertTimer);
    this.alertTimer = window.setTimeout(() => this.el.alert.classList.remove('show'), 1400);
  }

  showOverlay(title: string, body: string, btn: string): void {
    this.el.overlay.hidden = false;
    this.el.overlayTitle.textContent = title;
    this.el.overlayBody.innerHTML = body;
    this.el.overlayBtn.textContent = btn;
  }

  hideOverlay(): void {
    this.el.overlay.hidden = true;
  }

  markStarted(): void {
    this.el.overlay.hidden = true;
  }
}
