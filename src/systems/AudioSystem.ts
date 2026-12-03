export class AudioSystem {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private ambientNodes: Array<OscillatorNode | AudioBufferSourceNode> = [];
  private unlocked = false;
  private muted = false;

  constructor() {
    const unlock = () => {
      void this.unlock();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
  }

  async unlock(): Promise<void> {
    if (this.unlocked) return;
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    this.ctx = new Ctor();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.6;
    this.master.connect(this.ctx.destination);
    await this.ctx.resume();
    this.unlocked = true;
    this.startAmbient();
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.6, this.ctx.currentTime, 0.05);
  }

  isMuted(): boolean {
    return this.muted;
  }

  private startAmbient(): void {
    if (!this.ctx || !this.master || this.ambientNodes.length > 0) return;
    const ambient = this.ctx.createGain();
    ambient.gain.value = 0.045;
    ambient.connect(this.master);
    // Low drone + a slow pentatonic pluck loop suggestion via filtered noise.
    for (const f of [58.27, 87.31, 116.54]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = f;
      const g = this.ctx.createGain();
      g.gain.value = 0.5;
      osc.connect(g).connect(ambient);
      osc.start();
      this.ambientNodes.push(osc);
    }
    const buf = this.ctx.createBuffer(1, this.ctx.sampleRate * 2, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = (Math.random() * 2 - 1) * 0.4;
    const noise = this.ctx.createBufferSource();
    noise.buffer = buf;
    noise.loop = true;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 420;
    const ng = this.ctx.createGain();
    ng.gain.value = 0.02;
    noise.connect(bp).connect(ng).connect(this.master);
    noise.start();
    this.ambientNodes.push(noise);
  }

  /** Plucked guqin-like note. */
  pluck(freq: number, vol = 0.18): void {
    if (!this.ready()) return;
    const now = this.ctx!.currentTime;
    const osc = this.ctx!.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = freq;
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(vol, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);
    const lp = this.ctx!.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1800;
    osc.connect(lp).connect(g).connect(this.master!);
    osc.start(now);
    osc.stop(now + 0.95);
  }

  /** Percussive drum hit. */
  drum(vol = 0.3): void {
    if (!this.ready()) return;
    const now = this.ctx!.currentTime;
    const osc = this.ctx!.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.3);
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.4);
    osc.connect(g).connect(this.master!);
    osc.start(now);
    osc.stop(now + 0.42);
    this.noiseBurst(now, 0.12, 900, vol * 0.35);
  }

  /** Sword swish for assassination. */
  swish(): void {
    if (!this.ready()) return;
    this.noiseBurst(this.ctx!.currentTime, 0.18, 3200, 0.16);
  }

  /** Discovery sting (dissonant). */
  alert(): void {
    if (!this.ready()) return;
    const now = this.ctx!.currentTime;
    this.tone(now, 440, 0.28, 'sawtooth', 0.11);
    this.tone(now + 0.02, 466, 0.3, 'sawtooth', 0.09);
  }

  /** Thunder crack for 五雷正法. */
  thunder(): void {
    if (!this.ready()) return;
    const now = this.ctx!.currentTime;
    this.noiseBurst(now, 0.9, 2400, 0.3);
    const osc = this.ctx!.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(90, now);
    osc.frequency.exponentialRampToValueAtTime(30, now + 0.8);
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0.3, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);
    osc.connect(g).connect(this.master!);
    osc.start(now);
    osc.stop(now + 0.95);
  }

  /** Bright chime for placing an eye / pickup. */
  chime(): void {
    if (!this.ready()) return;
    const now = this.ctx!.currentTime;
    [523.25, 659.25, 783.99].forEach((f, i) => this.tone(now + i * 0.07, f, 0.5, 'sine', 0.14));
  }

  coin(): void {
    if (!this.ready()) return;
    const now = this.ctx!.currentTime;
    this.tone(now, 1318, 0.12, 'square', 0.06);
    this.tone(now + 0.05, 1760, 0.14, 'square', 0.05);
  }

  private ready(): boolean {
    return !!this.ctx && this.ctx.state === 'running' && !!this.master;
  }

  private tone(start: number, freq: number, dur: number, type: OscillatorType, vol: number): void {
    const osc = this.ctx!.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(vol, start + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(g).connect(this.master!);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  }

  private noiseBurst(start: number, dur: number, cutoff: number, vol: number): void {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, Math.max(1, len), ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(cutoff, start);
    lp.frequency.exponentialRampToValueAtTime(Math.max(80, cutoff * 0.25), start + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, start);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    src.connect(lp).connect(g).connect(this.master!);
    src.start(start);
  }

  dispose(): void {
    for (const n of this.ambientNodes) {
      try {
        n.stop();
      } catch {
        /* already stopped */
      }
    }
    this.ambientNodes.length = 0;
    void this.ctx?.close();
    this.ctx = null;
    this.master = null;
    this.unlocked = false;
  }
}
