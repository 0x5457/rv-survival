// Tiny WebAudio synth for UI / event blips (no assets). Fails silently when audio is unavailable.
export class Sfx {
  private ctx: AudioContext | null = null;
  private muted = false;

  unlock(): void {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AC) this.ctx = new AC();
      }
      if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
    } catch {
      this.ctx = null;
    }
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    return this.muted;
  }

  private blip(freq: number, dur: number, type: OscillatorType, gain: number, when = 0, slideTo?: number): void {
    if (!this.ctx || this.muted) return;
    try {
      const t = this.ctx.currentTime + when;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
      g.gain.setValueAtTime(gain, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g);
      g.connect(this.ctx.destination);
      o.start(t);
      o.stop(t + dur + 0.03);
    } catch {
      /* ignore audio errors */
    }
  }

  click(): void {
    this.blip(540, 0.05, 'square', 0.035);
  }
  valve(open: boolean): void {
    this.blip(open ? 430 : 320, 0.07, 'square', 0.05, 0, open ? 620 : 220);
    this.blip(open ? 720 : 190, 0.08, 'triangle', 0.04, 0.07);
  }
  breaker(tripped = false): void {
    this.blip(tripped ? 110 : 180, 0.12, 'square', 0.07, 0, tripped ? 60 : 120);
    this.blip(tripped ? 70 : 120, 0.16, 'sawtooth', 0.05, 0.05);
  }
  alarm(): void {
    for (let i = 0; i < 3; i++) this.blip(i % 2 ? 660 : 880, 0.12, 'square', 0.045, i * 0.16);
  }
  buzzer(): void {
    this.blip(130, 0.32, 'sawtooth', 0.07, 0, 90);
    this.blip(126, 0.32, 'square', 0.04, 0.02);
  }
  success(): void {
    [523, 659, 784, 1047].forEach((f, i) => this.blip(f, 0.24, 'triangle', 0.075, i * 0.13));
  }
  fail(): void {
    [392, 330, 262, 196].forEach((f, i) => this.blip(f, 0.28, 'triangle', 0.07, i * 0.16));
  }
  chime(): void {
    this.blip(784, 0.16, 'triangle', 0.06);
    this.blip(1047, 0.22, 'triangle', 0.055, 0.12);
  }
  thud(): void {
    this.blip(90, 0.18, 'sine', 0.09, 0, 45);
  }
  spray(): void {
    this.blip(1240, 0.14, 'triangle', 0.03, 0, 420);
    this.blip(880, 0.26, 'sawtooth', 0.016, 0.02, 240);
    this.blip(1680, 0.08, 'square', 0.012, 0.0, 900);
  }
  deny(): void {
    this.blip(190, 0.09, 'square', 0.035, 0, 140);
  }
}
