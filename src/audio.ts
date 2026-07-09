// Minimal Web Audio synth cues. Never required; no files. Starts on first input.
export class Audio {
  private ctx: AudioContext | null = null;
  muted = false;
  private master: GainNode | null = null;

  start() {
    if (this.ctx) return;
    try {
      this.ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.35;
      this.master.connect(this.ctx.destination);
    } catch { this.ctx = null; }
  }

  toggleMute() { this.muted = !this.muted; if (this.master) this.master.gain.value = this.muted ? 0 : 0.35; }

  private beep(freq: number, dur: number, type: OscillatorType, vol = 1, slideTo?: number) {
    if (!this.ctx || !this.master || this.muted) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.02);
  }

  cue(name: string) {
    switch (name) {
      case 'eat': this.beep(520 + Math.random() * 40, 0.06, 'square', 0.25); break;
      case 'sonar': this.beep(760, 0.35, 'sine', 0.4, 340); break;
      case 'ink': this.beep(180, 0.25, 'sawtooth', 0.3, 60); break;
      case 'lpulse': this.beep(300, 0.3, 'sine', 0.15, 200); break;
      case 'flare': this.beep(240, 0.4, 'triangle', 0.25, 520); break;
      case 'caught': this.beep(200, 0.5, 'sawtooth', 0.5, 50); break;
      case 'bonus': this.beep(660, 0.12, 'square', 0.35, 990); break;
      case 'clear': this.beep(440, 0.5, 'sine', 0.4, 880); break;
    }
  }
}
