// The journey's sound, made in the browser with the Web Audio API from noise and oscillators (no recordings to
// license): the train's rumble and the hiss of the wheels rising with speed, the clack of the rail joints, the
// traction motors' whine as it pulls away (and lower as it brakes), the hollow boom of a viaduct, the cabin's air and
// a station's murmur, the doors (the warning beeps and the slam, the hiss as they open), and the chime before each
// announcement, which is then spoken with the device's speech synthesis in the announcement's language (a British
// voice for en-GB where the device has one: a female voice first, a touch slower, with short pauses between sentences),
// or played from a recording when the route names one. It starts only after a tap (the browser's rule), follows the
// mute and volume settings, and changes nothing: it reads what the sim says and is told of events.
import type { Announcement } from '../sim/journey.ts';

export interface Hearing {
  /** Train speed (m/s) and acceleration (m/s², negative braking). */
  speed: number; accel: number;
  /** Inside the train, on a viaduct, how far the train is (m) when outside. */
  inside: boolean; viaduct: boolean; dist: number;
  /** At a station (platform, or doors open). */
  station: boolean;
  /** Real seconds to sim seconds now (1, 4, 16). */
  rate: number;
}

const GB_FEMALE = /Google UK English Female|Serena|Kate|Libby|Sonia|Martha|Stephanie|Fiona|Hazel|Susan|Maisie|Bella|Female/i;
// voices that are British by name, for devices that label their language loosely
const GB_NAME = /\bUK\b|British|United Kingdom|Serena|Kate|Daniel|Arthur|Oliver|Libby|Sonia|Ryan|Hazel|Susan|George|Martha|Stephanie|Fiona|Maisie|Thomas/i;

export class Sound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private on: boolean; private volume: number;
  private n: Record<string, AudioParam> = {};
  private motorA: OscillatorNode | null = null; private motorB: OscillatorNode | null = null;
  private dist = 0; private nextJoint = 200; private beepUntil = 0; private nextBeep = 0;
  private speechQueue: string[] = []; private speaking = false; private speechTimer = 0; private audio: HTMLAudioElement | null = null;
  private voices: SpeechSynthesisVoice[] = [];
  /** What the checks read: whether it's running, and how many of each it has played. */
  readonly heard = { running: false, chimes: 0, spoken: 0, doors: 0, beeps: 0, passes: 0 };

  constructor(on: boolean, volume: number) {
    this.on = on; this.volume = volume;
    if (typeof speechSynthesis !== 'undefined') {
      const load = () => { this.voices = speechSynthesis.getVoices(); };
      load(); speechSynthesis.addEventListener?.('voiceschanged', load);
    }
    document.addEventListener('visibilitychange', () => { if (!this.ctx) return; if (document.hidden) { void this.ctx.suspend(); this.stopSpeech(); } else if (this.on) void this.ctx.resume(); });
  }

  /** Start on the player's tap: makes the context and the continuous parts once, resumes it after. */
  start(): void {
    if (this.ctx) { if (this.on && this.ctx.state !== 'running') void this.ctx.resume(); this.heard.running = true; return; }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC(); this.ctx = ctx;
    this.master = ctx.createGain(); this.master.gain.value = 0;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 3;
    this.master.connect(comp).connect(ctx.destination);
    const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    // brown-ish noise for the rumble's body: white noise, lightly integrated
    // The buffer loops, so it must end where it starts: the integrated part wanders, and a jump at the loop point would
    // click (a thump through the rumble's low-pass) every time any of the looping sounds wrapped. Taking out the
    // wander's straight-line drift joins the ends without changing how it sounds.
    let last = 0;
    const brown = new Float32Array(len);
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.04 * w) / 1.04; brown[i] = last * 6; d[i] = w * 0.5; } // cosmetic
    const drift = brown[len - 1]! - brown[0]!;
    for (let i = 0; i < len; i++) d[i] = d[i]! + brown[i]! - drift * i / (len - 1);
    this.noise = buf;
    const chain = (name: string, type: BiquadFilterType, f: number, q: number) => {
      const src = this.loop(), flt = ctx.createBiquadFilter(), g = ctx.createGain();
      flt.type = type; flt.frequency.value = f; flt.Q.value = q; g.gain.value = 0;
      src.connect(flt).connect(g).connect(this.master!);
      this.n[name] = g.gain; this.n[name + 'F'] = flt.frequency;
      return flt;
    };
    chain('rumble', 'lowpass', 120, 0.7);
    chain('wheels', 'bandpass', 1600, 0.9);
    chain('hollow', 'bandpass', 95, 3.5);
    chain('air', 'highpass', 2500, 0.5);
    chain('murmur', 'bandpass', 520, 0.6);
    // the rain: a hiss of it falling, and its drumming on the roof when inside
    chain('rainHiss', 'bandpass', 5200, 0.4);
    chain('rainRoof', 'lowpass', 420, 0.8);
    // the traction motors: two tones a fifth apart through a band, their pitch following the speed
    const mf = ctx.createBiquadFilter(), mg = ctx.createGain(); mf.type = 'bandpass'; mf.Q.value = 2.2; mg.gain.value = 0;
    this.motorA = ctx.createOscillator(); this.motorB = ctx.createOscillator(); this.motorA.type = 'sawtooth'; this.motorB.type = 'triangle';
    this.motorA.connect(mf); this.motorB.connect(mf); mf.connect(mg).connect(this.master);
    this.motorA.start(); this.motorB.start(); this.n['motor'] = mg.gain; this.n['motorF'] = mf.frequency;
    this.level(); this.heard.running = true;
    if (ctx.state !== 'running') void ctx.resume();
  }

  setOn(on: boolean): void { this.on = on; if (on) this.start(); this.level(); if (!on) { this.stopSpeech(); if (this.ctx) void this.ctx.suspend(); } }
  setVolume(v: number): void { this.volume = Math.max(0, Math.min(1, v)); this.level(); }
  private level(): void { if (this.ctx && this.master) this.master.gain.setTargetAtTime(this.on ? this.volume * this.volume * 0.9 : 0, this.ctx.currentTime, 0.05); }

  private loop(): AudioBufferSourceNode {
    const s = this.ctx!.createBufferSource(); s.buffer = this.noise; s.loop = true;
    s.start(0, Math.random() * 1.5); // cosmetic
    return s;
  }
  private set(name: string, v: number, tc = 0.25): void { const p = this.n[name]; if (p && this.ctx) p.setTargetAtTime(v, this.ctx.currentTime, tc); }

  /** Follow the ride: call every frame or so (it only sets targets). */
  update(h: Hearing, dt: number): void {
    const ctx = this.ctx; if (!ctx || !this.on) return;
    const v = Math.abs(h.speed), k = Math.min(1, v / 40);
    // outside, the train is heard by how near it is; inside, all of it, muffled by the body
    const near = h.inside ? 1 : Math.max(0, 1 - h.dist / 450) ** 2;
    const muffle = h.inside ? 0.6 : 1;
    this.set('rumble', (0.08 + 0.55 * Math.pow(k, 0.7)) * near * (v > 0.2 ? 1 : 0.15) * (h.viaduct ? 1.35 : 1));
    this.set('rumbleF', (h.inside ? 90 : 140) + 320 * k * muffle);
    this.set('wheels', 0.09 * Math.pow(k, 1.2) * near * muffle);
    this.set('wheelsF', 900 + 1600 * k);
    this.set('hollow', h.viaduct && v > 2 ? 0.5 * k * near : 0, 0.6);
    this.set('air', h.inside ? 0.022 : 0.006, 1);
    this.set('murmur', h.station ? 0.06 : 0, 1.5);
    // the motors: loud pulling away, softer braking (regenerating), quiet coasting
    const pull = Math.max(0, h.accel) / 0.8, brake = Math.max(0, -h.accel) / 0.7, drive = Math.min(1, pull + 0.45 * brake);
    this.set('motor', (0.05 * drive + 0.008 * k) * near * (v > 0.1 ? 1 : 0), 0.3);
    if (this.motorA && this.motorB) {
      const f = 60 + v * 22;
      this.motorA.frequency.setTargetAtTime(f, ctx.currentTime, 0.2); this.motorB.frequency.setTargetAtTime(f * 1.5, ctx.currentTime, 0.2);
      this.set('motorF', f * 2.2, 0.2);
    }
    // the rail: main lines are welded, so there's no clickety-clack every rail length, only an occasional joint (an
    // insulated joint, a weld, the end of a bridge) every few hundred metres, irregularly: a soft double thud as each
    // bogie's wheels cross it, felt more than heard
    if (v > 1.5 && near > 0.05) {
      this.dist += v * dt * (h.rate > 0 ? 1 : 0);
      if (this.dist > this.nextJoint) {
        this.dist = 0; this.nextJoint = 140 + Math.random() * 260; // cosmetic
        const g = 0.05 * Math.min(1, k * 1.5) * near * muffle; this.clack(g, 0); this.clack(g * 0.8, 2.6 / v);
      }
    }
    // the door warning, while it lasts
    const now = ctx.currentTime;
    if (now < this.beepUntil && now >= this.nextBeep) { this.tone('square', 2200, 2200, 0.05, now, 0.01, 0.17, 0.04); this.nextBeep = now + 0.38; this.heard.beeps++; }
  }

  /** The rain, 0 to 1: its hiss outside, its drumming on the roof inside (where the hiss is muffled). */
  setRain(level: number, inside: boolean): void {
    if (!this.ctx || !this.on) return;
    this.set('rainHiss', level * (inside ? 0.025 : 0.07), 1.2);
    this.set('rainRoof', level * (inside ? 0.16 : 0.03), 1.2);
  }

  /** Another train passing close by: the pressure wave's thump as its nose passes, the roar along it for `dur` real
   *  seconds (louder the faster it closes), and the thump of its tail; muffled inside. */
  passBy(dur: number, speed: number, inside: boolean): void {
    const ctx = this.ctx; if (!ctx || !this.on) return;
    const t = ctx.currentTime, k = (inside ? 0.55 : 1) * Math.min(1, speed / 50), d = Math.max(0.25, Math.min(8, dur));
    this.burst('lowpass', 140, 60, 0.9, 0.55 * k, t, 0.01, 0.05, 0.3);
    this.burst('bandpass', inside ? 500 : 900, inside ? 300 : 600, 0.6, 0.22 * k, t + 0.02, 0.08, d, 0.6);
    this.burst('highpass', 2500, 1800, 0.5, 0.06 * k * (inside ? 0.4 : 1), t + 0.05, 0.1, d * 0.8, 0.5);
    this.burst('lowpass', 120, 60, 0.9, 0.4 * k, t + d, 0.01, 0.04, 0.3);
    this.heard.passes++;
  }

  // ---- events ----

  /** The doors: opening (a hiss and the slide) or the warning beeps then closing (beeps, then the slam). */
  doors(open: boolean, inside: boolean): void {
    const ctx = this.ctx; if (!ctx || !this.on) return;
    const t = ctx.currentTime, k = inside ? 1 : 0.6;
    if (open) { this.burst('highpass', 3000, 1500, 0.7, 0.12 * k, t, 0.02, 0.3, 0.5); this.burst('bandpass', 700, 400, 1, 0.16 * k, t + 0.3, 0.05, 0.9, 0.3); this.tone('sine', 880, 880, 0.05 * k, t + 0.1, 0.01, 0.15, 0.2); }
    else { this.burst('bandpass', 600, 350, 1, 0.16 * k, t, 0.05, 1.2, 0.2); this.burst('lowpass', 260, 90, 0.7, 0.5 * k, t + 1.4, 0.005, 0.03, 0.25); }
    this.heard.doors++;
  }
  /** The door warning beeps for the next `secs` real seconds. */
  beep(secs: number): void { if (this.ctx) { this.beepUntil = this.ctx.currentTime + secs; this.nextBeep = this.ctx.currentTime; } }
  /** A bus's bell, a stop requested: two bright dings. */
  bell(): void {
    const ctx = this.ctx; if (!ctx || !this.on) return; const t = ctx.currentTime;
    this.tone('sine', 1318, 1318, 0.06, t, 0.004, 0.04, 0.5); this.tone('sine', 1318, 1318, 0.06, t + 0.24, 0.004, 0.04, 0.6);
  }
  /** Brakes on, the last few metres into a stop: a falling hiss and a faint squeal. */
  brakes(): void {
    const ctx = this.ctx; if (!ctx || !this.on) return; const t = ctx.currentTime;
    this.burst('bandpass', 2400, 900, 1.2, 0.06, t, 0.2, 1.2, 0.8); this.tone('sine', 2600, 2300, 0.01, t + 0.8, 0.2, 0.6, 0.4);
  }

  /** An announcement: the chime (the station's, or the operator's on board), then the words. */
  announce(a: Announcement, rate: number): void {
    const ctx = this.ctx; if (!ctx || !this.on) return;
    const t = ctx.currentTime;
    const notes = a.where === 'platform' ? [659.3, 523.3, 784] : /avanti/i.test(a.operator) ? [587.3, 880, 740] : /crosscountry/i.test(a.operator) ? [784, 659.3] : [659.3, 523.3];
    notes.forEach((f, i) => { this.tone('sine', f, f, 0.14, t + i * 0.42, 0.01, 0.06, 1.0); this.tone('sine', f * 2, f * 2, 0.025, t + i * 0.42, 0.01, 0.03, 0.5); });
    this.heard.chimes++;
    // at the fastest rates the words would fall far behind: the chime alone
    if (rate > 4) return;
    const wait = notes.length * 420 + 500;
    if (a.audio) { this.play(a.audio, a, wait); return; }
    this.say(a.text, a.lang, wait, a.operator);
  }

  private play(src: string, a: Announcement, wait: number): void {
    this.stopSpeech();
    const el = new Audio(src); el.volume = this.volume; this.audio = el;
    el.addEventListener('error', () => { if (this.audio === el) { this.audio = null; this.say(a.text, a.lang, 0, a.operator); } });
    setTimeout(() => { if (this.audio === el) void el.play().catch(() => this.say(a.text, a.lang, 0, a.operator)); }, wait);
    this.heard.spoken++;
  }

  /** The best voice the device has for a language: for British English only a British voice (a female one first),
   *  never an American or other English one; null if the device has none, and the browser's own choice for the
   *  language is used. */
  voiceFor(lang: string): SpeechSynthesisVoice | null {
    const vs = this.voices.length ? this.voices : (typeof speechSynthesis !== 'undefined' ? speechSynthesis.getVoices() : []);
    const norm = (l: string) => l.replace('_', '-').toLowerCase(), want = norm(lang), base = want.split('-')[0]!;
    const exact = vs.filter(v => norm(v.lang) === want);
    let pool: SpeechSynthesisVoice[];
    if (want === 'en-gb') pool = exact.length ? exact : vs.filter(v => GB_NAME.test(v.name) && norm(v.lang).startsWith('en'));
    else pool = exact.length ? exact : vs.filter(v => norm(v.lang).split('-')[0] === base);
    if (!pool.length) return null;
    const score = (v: SpeechSynthesisVoice) => (want === 'en-gb' && GB_FEMALE.test(v.name) ? 4 : 0) + (/natural|neural|enhanced|premium/i.test(v.name) ? 2 : 0) + (v.localService ? 1 : 0) + (/google/i.test(v.name) ? 1 : 0);
    return [...pool].sort((a, b) => score(b) - score(a))[0] ?? null;
  }

  private say(text: string, lang: string, wait: number, operator: string): void {
    if (typeof speechSynthesis === 'undefined') return;
    this.stopSpeech();
    // a sentence at a time, with a short pause between, as a station's announcer reads
    this.speechQueue = text.split(/(?<=[.?!])\s+/).filter(Boolean);
    const voice = this.voiceFor(lang), avanti = /avanti/i.test(operator);
    const next = () => {
      const s = this.speechQueue.shift(); if (!s) { this.speaking = false; return; }
      const u = new SpeechSynthesisUtterance(s); u.lang = lang; if (voice) u.voice = voice;
      u.rate = avanti ? 0.96 : 0.92; u.pitch = 1; u.volume = Math.max(0.05, this.volume);
      u.onend = () => { this.speechTimer = window.setTimeout(next, 260); };
      u.onerror = () => { this.speaking = false; };
      speechSynthesis.speak(u);
    };
    this.speaking = true; this.heard.spoken++;
    this.speechTimer = window.setTimeout(next, wait);
  }

  /** Stop any words mid-sentence (a skip, a mute, the page hidden). */
  stopSpeech(): void {
    clearTimeout(this.speechTimer); this.speechQueue = []; this.speaking = false;
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
    if (this.audio) { this.audio.pause(); this.audio = null; }
  }

  // ---- the building blocks ----
  private burst(type: BiquadFilterType, f0: number, f1: number, q: number, gain: number, at: number, attack: number, hold: number, release: number): void {
    const ctx = this.ctx!, src = this.loop(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, at); f.frequency.exponentialRampToValueAtTime(f1, at + attack + hold + release);
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(gain, at + attack); g.gain.setValueAtTime(gain, at + attack + hold); g.gain.exponentialRampToValueAtTime(0.0001, at + attack + hold + release);
    src.connect(f).connect(g).connect(this.master!); src.stop(at + attack + hold + release + 0.05);
  }
  private tone(type: OscillatorType, f0: number, f1: number, gain: number, at: number, attack: number, hold: number, release: number): void {
    const ctx = this.ctx!, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, at); o.frequency.exponentialRampToValueAtTime(f1, at + attack + hold + release);
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(gain, at + attack); g.gain.setValueAtTime(gain, at + attack + hold); g.gain.exponentialRampToValueAtTime(0.0001, at + attack + hold + release);
    o.connect(g).connect(this.master!); o.start(at); o.stop(at + attack + hold + release + 0.05);
  }
  /** A wheel crossing a rail joint: a short low thud with only a touch of click, not a burst of hiss. */
  private clack(gain: number, after: number): void {
    const t = this.ctx!.currentTime + after;
    this.tone('sine', 95, 55, gain, t, 0.004, 0.015, 0.12);
    this.burst('lowpass', 260, 120, 0.7, gain * 0.35, t, 0.002, 0.006, 0.05);
  }
}
