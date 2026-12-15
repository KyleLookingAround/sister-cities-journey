// The small sounds of things done from the seat, made in the browser (no recordings): a camera's shutter, a quiet
// two-note chime when a secret is noticed, the clip of a ticket being checked; and the guard's words, spoken with the
// device's voice (a British man's where it has one, else any British voice). Its own audio context, started on the
// first tap; follows the sound setting and volume it's given. Changes nothing in the journey.

const GB_MALE = /Google UK English Male|Daniel|Arthur|Oliver|George|Ryan|Thomas|Male/i;

export class Sfx {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  /** What the checks read. */
  readonly heard = { shutter: 0, chime: 0, clip: 0, spoken: 0 };
  constructor(private on: () => boolean, private volume: () => number) {}

  private start(): AudioContext | null {
    if (!this.on()) return null;
    if (!this.ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      try { this.ctx = new AC(); } catch { return null; }
      this.out = this.ctx.createGain(); this.out.connect(this.ctx.destination);
      const n = this.ctx.sampleRate, buf = this.ctx.createBuffer(1, n, n), d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; // cosmetic
      this.noise = buf;
    }
    if (this.ctx.state !== 'running') void this.ctx.resume();
    const v = this.volume(); this.out!.gain.value = v * v * 0.9;
    return this.ctx;
  }
  private burst(at: number, f: number, q: number, gain: number, dur: number, type: BiquadFilterType = 'bandpass'): void {
    const ctx = this.ctx!, s = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = this.noise; fl.type = type; fl.frequency.value = f; fl.Q.value = q;
    g.gain.setValueAtTime(gain, at); g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    s.connect(fl).connect(g).connect(this.out!); s.start(at, Math.random() * 0.5); s.stop(at + dur + 0.02); // cosmetic
  }
  private tone(at: number, f: number, gain: number, dur: number, type: OscillatorType = 'sine'): void {
    const ctx = this.ctx!, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(gain, at + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g).connect(this.out!); o.start(at); o.stop(at + dur + 0.02);
  }

  /** The shutter: the mirror's slap and the curtain, two clicks close together. */
  shutter(): void {
    this.heard.shutter++;
    const ctx = this.start(); if (!ctx) return; const t = ctx.currentTime;
    this.burst(t, 2600, 1.2, 0.5, 0.035); this.tone(t, 180, 0.12, 0.05, 'triangle');
    this.burst(t + 0.075, 3400, 1.5, 0.35, 0.03); this.burst(t + 0.08, 900, 0.8, 0.12, 0.06, 'lowpass');
  }
  /** A secret noticed: two soft bell notes, quieter than the train's chime. */
  chime(): void {
    this.heard.chime++;
    const ctx = this.start(); if (!ctx) return; const t = ctx.currentTime;
    for (const [i, f] of [1046.5, 1568].entries()) { this.tone(t + i * 0.16, f, 0.05, 1.1); this.tone(t + i * 0.16, f * 2.76, 0.008, 0.4); }
  }
  /** The ticket clipped: the punch's snap and a little rattle. */
  clip(): void {
    this.heard.clip++;
    const ctx = this.start(); if (!ctx) return; const t = ctx.currentTime;
    this.burst(t, 4200, 2, 0.45, 0.025); this.burst(t + 0.012, 1500, 1, 0.25, 0.05); this.tone(t, 2300, 0.03, 0.04, 'square');
  }

  /** The guard's words, in their language, a British man's voice first. Quiet at the fastest rates. */
  speak(text: string, lang: string): void {
    this.heard.spoken++;
    if (!this.on() || typeof speechSynthesis === 'undefined') return;
    try {
      const vs = speechSynthesis.getVoices(), base = lang.toLowerCase();
      const pool = vs.filter(v => v.lang.replace('_', '-').toLowerCase() === base);
      const voice = pool.find(v => GB_MALE.test(v.name)) ?? pool[0] ?? null;
      const u = new SpeechSynthesisUtterance(text); u.lang = lang; if (voice) u.voice = voice;
      u.rate = 1.02; u.pitch = voice && GB_MALE.test(voice.name) ? 1 : 0.85; u.volume = Math.max(0.05, this.volume());
      speechSynthesis.speak(u);
    } catch { /* no voice */ }
  }
}
