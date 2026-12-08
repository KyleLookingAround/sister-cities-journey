// The soundscape's audio graph: every continuous layer built once when the sound starts (noise loops of their own
// lengths, oscillators, filters, gains), then only steered, its targets set from the mix (mix.ts) a few times a second;
// the small sounds (footsteps, pigeons, crows and gulls, a page turning, rattles, the clatter over points, a distant
// train, raindrops, a passing train) made on the moment from a handful of nodes each, placed round the listener with
// panners that follow the camera's turn, and capped in number; and the spaces' echoes, two convolvers cross-faded as
// the place changes. Light detail builds about half as much: no echoes, one murmur band, fewer small sounds.
import { brown, pink, wander, type Samples } from './noise.ts';
import { impulse, SPACES, type Space } from './reverb.ts';
import type { Bird } from './packs.ts';
import type { Detail, Mix } from './mix.ts';

const CTRL_RATE = 3000;   // control curves' sample rate (the lowest every browser takes)
const TC = 0.12;          // seconds to glide to a new target
/** The beds heard from outside the train (through bedOutCut). */
const OUTDOOR = new Set(['surf', 'gale']);

type Rates = Mix['rates'];
type Kind = keyof Rates;
const KINDS: Kind[] = ['steps', 'pigeons', 'birds', 'rattles', 'pages', 'clicks', 'distant', 'drops'];

export class Engine {
  /** Everything the soundscape makes, before the ducking and the master's compressor and limiter. */
  readonly out: GainNode;
  /** How many nodes it built for the continuous layers, and how many small sounds are playing now. */
  built = 0; playing = 0;
  /** What the checks read: how many small sounds of each kind it has made. */
  readonly made: Record<string, number> = {};
  private p: Record<string, AudioParam> = {};
  private sources: AudioScheduledSourceNode[] = [];
  private pinkBuf: AudioBuffer; private brownBuf: AudioBuffer; private slow: AudioBuffer[] = []; private fast: AudioBuffer[] = [];
  private dry: GainNode; private trainBus: GainNode; private fx: GainNode;
  private send: GainNode | null = null; private wet: [GainNode, GainNode] | null = null; private conv: [ConvolverNode | null, ConvolverNode | null] = [null, null];
  private irs = new Map<Space, AudioBuffer>(); private space: Space | '' = ''; private live: 0 | 1 = 0;
  private murmurF: BiquadFilterNode[] = []; private motorOsc: OscillatorNode[] = []; private dieselOsc: OscillatorNode | null = null; private throbOsc: OscillatorNode | null = null;
  private squealOsc: OscillatorNode[] = [];
  private next: Record<Kind, number> = { steps: 3, pigeons: 5, birds: 6, rattles: 2, pages: 20, clicks: 8, distant: 12, drops: 1 };
  private cap: number; private birds: Bird[] = ['pigeon', 'crow'];

  constructor(private ctx: AudioContext, readonly detail: Detail) {
    const full = detail === 'full', sr = ctx.sampleRate;
    this.cap = full ? 24 : 10;
    // the noise: long loops of different lengths, so no two layers repeat together (a shared two-second loop gave a beat)
    this.pinkBuf = this.buffer(pink(Math.round(sr * (full ? 9.7 : 5.3))), sr);
    this.brownBuf = this.buffer(brown(Math.round(sr * (full ? 8.3 : 4.1))), sr);
    for (const s of [37, 41, 29]) this.slow.push(this.buffer(wander(CTRL_RATE * s, CTRL_RATE * 2.8), CTRL_RATE));
    for (const s of [13, 17, 11]) this.fast.push(this.buffer(wander(CTRL_RATE * s, CTRL_RATE * 0.16), CTRL_RATE));
    this.out = this.gain(1);
    // the last stage: a high-pass, open on headphones, taking out on a phone's speaker the lows it can only buzz
    const sum = this.gain(1); sum.connect(this.filter('highpass', 20, 0.7, 'outHP')).connect(this.out);
    this.dry = this.gain(1); this.dry.connect(sum);
    this.fx = this.gain(1); this.fx.connect(this.dry);
    // the train's own sounds, through the body's high-cut when inside
    this.trainBus = this.gain(1);
    const cut = this.filter('lowpass', 9000, 0.5, 'trainCut'); this.trainBus.connect(cut).connect(this.dry);
    // the echoes: the dry mix sent to two convolvers, one fading in as the other fades out
    if (full) {
      this.send = this.gain(1); this.dry.connect(this.send);
      this.wet = [this.gain(0), this.gain(0)]; this.wet[0].connect(sum); this.wet[1].connect(sum);
    }

    // the train: rumble, the rolling roar, the air; all through the train bus
    this.layer('rumble', this.brownBuf, [['lowpass', 100, 0.7, 'rumbleF']], this.trainBus);
    this.layer('roar', this.pinkBuf, [['bandpass', 300, 0.8, 'roarF']], this.trainBus);
    if (full) this.layer('air', this.pinkBuf, [['lowpass', 1000, 0.5, 'airF'], ['highpass', 250, 0.5]], this.trainBus);
    this.layer('hollow', this.brownBuf, [['bandpass', 90, 2]], this.trainBus);
    // the electric drive: a soft whine of a few harmonics (one oscillator: two slightly apart would beat)
    const motorG = this.gain(0, 'motor'); motorG.connect(this.trainBus);
    const whine = this.osc('sine', 60, this.wave([0, 1, 0.45, 0.2, 0.08, 0.04])); whine.connect(motorG); this.motorOsc.push(whine);
    // the diesel: its firing note, low-passed, throbbing with the crank
    const dg = this.gain(0, 'diesel'), throb = this.gain(0.8), dlp = this.filter('lowpass', 160, 0.7, 'dieselLP');
    this.dieselOsc = this.osc('sine', 30, this.wave([0, 1, 0.6, 0.45, 0.3, 0.22, 0.15, 0.1, 0.07, 0.05]));
    this.dieselOsc.connect(dlp).connect(throb).connect(dg).connect(this.trainBus);
    if (full) { this.throbOsc = this.osc('sine', 5); const depth = this.gain(0.2); this.throbOsc.connect(depth).connect(throb.gain); }
    // the tilt's hum (a Pendolino's actuators)
    const tg = this.gain(0, 'tilt'); this.osc('sine', 110, this.wave([0, 1, 0.3, 0.1])).connect(tg).connect(this.trainBus);
    // flange squeal: two inharmonic tones wandering in pitch, straight to the mix (the body doesn't hide it)
    const sg = this.gain(0, 'squeal'); sg.connect(this.dry);
    for (const ratio of full ? [1, 1.41] : [1]) { const o = this.osc('sine', 2000 * ratio); o.connect(sg); this.squealOsc.push(o); const w = this.ctrl(this.fast[0]!), wg = this.gain(60 * ratio); w.connect(wg).connect(o.frequency); }
    // the carriage's air conditioning: a low rush and a faint hum
    const hv = this.layer('hvac', this.brownBuf, [['lowpass', 320, 0.6]], this.dry);
    if (full) { const hum = this.gain(0.12); this.osc('sine', 98, this.wave([0, 1, 0.35, 0.12])).connect(hum).connect(hv); }
    // the rain: drumming overhead, a hiss in the open
    this.layer('rainRoof', this.pinkBuf, [['lowpass', 520, 0.7], ['highpass', 90, 0.5]], this.dry);
    this.layer('rainHiss', this.pinkBuf, [['lowpass', 5000, 0.5, 'rainCut'], ['highpass', 900, 0.5]], this.dry);
    // the wind, in gusts from a slow curve
    const gust = this.gain(full ? 0.25 : 0.7); if (full) this.ctrl(this.slow[0]!).connect(this.gain(0.9)).connect(gust.gain);
    const wl = this.layer('wind', this.brownBuf, [['bandpass', 380, 0.7]], gust); gust.connect(this.dry); void wl;
    // people talking: formant bands of pink noise, each wandering at a syllable's pace, the whole swelling slowly
    const mg = this.gain(0, 'murmur'), mcut = this.filter('lowpass', 4000, 0.5, 'murmurCut'), swell = this.gain(0.55);
    this.ctrl(this.slow[1]!).connect(this.gain(0.6)).connect(swell.gain);
    mcut.connect(swell).connect(mg).connect(this.dry);
    const formants: [number, number][] = full ? [[480, 5], [1250, 6], [2500, 6]] : [[900, 0.9]];
    formants.forEach(([f, q], i) => {
      const src = this.loop(this.pinkBuf), bp = this.filter('bandpass', f, q), g = this.gain(full ? 0.16 : 0.5);
      if (full) this.ctrl(this.fast[i % this.fast.length]!).connect(this.gain(0.6)).connect(g.gain);
      src.connect(bp).connect(g).connect(mcut); this.murmurF.push(bp);
    });
    // and a few voices' pitch under them (wandering between about 100 and 240 Hz, each speaking in bursts), so the
    // murmur is people rather than a hiss
    if (full) for (let i = 0; i < 3; i++) {
      const o = this.osc('triangle', 120 + i * 45), gate = this.gain(0), pitch = this.gain(35);
      this.ctrl(this.slow[i]!).connect(pitch).connect(o.frequency);
      this.ctrl(this.fast[(i + 1) % this.fast.length]!).connect(this.gain(0.6)).connect(gate.gain);
      o.connect(gate); for (const bp of this.murmurF) gate.connect(bp);
    }
    // the PA's hum under a roof (mains, its harmonics), and the town's traffic beyond
    if (full) { const pa = this.gain(0, 'pa'); this.osc('sine', 50, this.wave([0, 0.15, 0.8, 0.6, 0.4, 0.3, 0.15])).connect(pa).connect(this.dry); }
    const tr = this.gain(full ? 0.7 : 0.95); if (full) this.ctrl(this.slow[2]!).connect(this.gain(0.5)).connect(tr.gain);
    this.layer('traffic', this.brownBuf, [['lowpass', 480, 0.6]], tr); tr.connect(this.dry);
  }

  // ---- steering ----

  /** Set every layer's target from the mix; dt the real seconds since the last call (for the small sounds' timers). */
  set(m: Mix, dt: number): void {
    const t = this.ctx.currentTime, to = this.to;
    to('rumble', m.rumble); to('rumbleF', m.rumbleF);
    to('roar', m.roar); to('roarF', m.roarF);
    to('air', m.air); to('airF', m.airF);
    to('trainCut', m.trainCut, 0.4);
    to('hollow', m.hollow, 0.5);
    to('motor', m.motor, 0.25);
    for (const o of this.motorOsc) o.frequency.setTargetAtTime(m.motorF, t, 0.2);
    to('diesel', m.diesel, 0.4);
    if (this.dieselOsc) this.dieselOsc.frequency.setTargetAtTime(m.dieselF, t, 0.6);
    to('dieselLP', m.dieselF * 4, 0.6);
    if (this.throbOsc) this.throbOsc.frequency.setTargetAtTime(m.throb, t, 0.6);
    to('tilt', m.tilt, 0.8);
    to('squeal', m.squeal, 0.35);
    this.squealOsc.forEach((o, i) => o.frequency.setTargetAtTime(m.squealF * (i ? 1.41 : 1), t, 0.5));
    to('hvac', m.hvac, 0.6);
    to('rainRoof', m.rainRoof, 1); to('rainHiss', m.rainHiss, 1); to('rainCut', m.rainCut, 0.6);
    to('wind', m.wind, 1);
    to('murmur', m.murmur, 1.2); to('murmurCut', m.murmurCut, 0.5);
    const base = this.detail === 'full' ? [480, 1250, 2500] : [900];
    this.murmurF.forEach((f, i) => f.frequency.setTargetAtTime(base[i]! * m.murmurScale, t, 0.8));
    to('pa', m.pa, 1); to('traffic', m.traffic, 1.2);
    this.out.gain.setTargetAtTime(m.level, t, 1);
    to('outHP', m.outHP, 0.5);
    to('bedCarriage', m.bedCarriage, 1.5); to('bedRain', m.bedRain, 2); to('bedStation', m.bedStation, 2); to('bedSurf', m.bedSurf, 2); to('bedGale', m.bedGale, 1.5); to('bedOutCut', m.bedOutCut, 0.8);
    this.setSpace(m.space);
    // the small sounds, at random (Poisson) times so nothing falls into a beat
    for (const k of KINDS) {
      const r = m.rates[k];
      if (r <= 0) { this.next[k] = Math.max(this.next[k], 2); continue; }
      this.next[k] -= dt;
      if (this.next[k] <= 0) { this.next[k] = (-Math.log(1 - Math.random() * 0.999) * 60) / r; this.fire(k); } // cosmetic
    }
  }

  /** Glide a named parameter to a target (a parameter Light didn't build is skipped). */
  private to = (name: string, v: number, tc = TC): void => { const p = this.p[name]; if (p) p.setTargetAtTime(v, this.ctx.currentTime, tc); };

  /** The listener faces this way (x east, z south, the camera's forward on the ground). */
  face(fx: number, fz: number): void {
    const l = this.ctx.listener, t = this.ctx.currentTime, n = Math.hypot(fx, fz) || 1;
    if (l.forwardX) { l.forwardX.setTargetAtTime(fx / n, t, 0.03); l.forwardY.setTargetAtTime(0, t, 0.03); l.forwardZ.setTargetAtTime(fz / n, t, 0.03); l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0; }
    else (l as unknown as { setOrientation(a: number, b: number, c: number, d: number, e: number, f: number): void }).setOrientation(fx / n, 0, fz / n, 0, 1, 0);
  }

  /** The birds this place has (from the packs). */
  setBirds(b: Bird[]): void { if (b.length) this.birds = b; }

  /** The echo of a space: the idle convolver gets the new one and fades in as the other fades out. */
  private setSpace(space: Space): void {
    if (!this.wet || !this.send || space === this.space) return;
    this.space = space;
    let ir = this.irs.get(space);
    if (!ir) {
      const [l, r] = impulse(space, this.ctx.sampleRate);
      ir = this.ctx.createBuffer(2, l.length, this.ctx.sampleRate); ir.copyToChannel(l, 0); ir.copyToChannel(r, 1);
      this.irs.set(space, ir);
    }
    const idle: 0 | 1 = this.live ? 0 : 1, t = this.ctx.currentTime;
    this.conv[idle]?.disconnect();
    const c = this.ctx.createConvolver(); c.normalize = false; c.buffer = ir;
    this.send.connect(c); c.connect(this.wet[idle]); this.conv[idle] = c;
    this.wet[idle].gain.setTargetAtTime(SPACES[space].wet, t, 0.5);
    this.wet[this.live].gain.setTargetAtTime(0, t, 0.5);
    this.live = idle;
  }

  // ---- the small sounds ----

  private fire(k: Kind): void {
    switch (k) {
      case 'steps': this.steps(); break;
      case 'pigeons': this.bird('pigeon'); break;
      case 'birds': { const b = this.birds.filter(x => x !== 'pigeon'); if (b.length) this.bird(b[Math.floor(Math.random() * b.length)]!); break; } // cosmetic
      case 'rattles': this.rattle(); break;
      case 'pages': this.page(); break;
      case 'clicks': this.click(); break;
      case 'distant': this.distant(); break;
      case 'drops': this.drop(); break;
    }
  }
  private count(k: string): void { this.made[k] = (this.made[k] ?? 0) + 1; }
  private room(n = 1): boolean { return this.playing + n <= this.cap; }

  /** Somewhere round the listener: at a bearing, a distance and a height (m). */
  private around(dist0: number, dist1: number, y0 = 0, y1 = 0): PannerNode | null {
    if (this.detail !== 'full') return null;
    const a = Math.random() * Math.PI * 2, d = dist0 + Math.random() * (dist1 - dist0), y = y0 + Math.random() * (y1 - y0); // cosmetic
    return this.panner(Math.cos(a) * d, y, Math.sin(a) * d);
  }
  private panner(x: number, y: number, z: number): PannerNode {
    const p = this.ctx.createPanner(); p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = 2; p.rolloffFactor = 0.6; p.maxDistance = 400;
    if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; } else (p as unknown as { setPosition(a: number, b: number, c: number): void }).setPosition(x, y, z);
    p.connect(this.fx);
    return p;
  }

  /** A short tone with an envelope, into `to`. */
  tone(to: AudioNode, type: OscillatorType, f0: number, f1: number, gain: number, at: number, attack: number, hold: number, release: number): void {
    const o = this.ctx.createOscillator(), g = this.ctx.createGain(), end = at + attack + hold + release;
    o.type = type; o.frequency.setValueAtTime(f0, at); o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), end);
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(gain, at + attack); g.gain.setValueAtTime(gain, at + attack + hold); g.gain.exponentialRampToValueAtTime(0.0001, end);
    o.connect(g).connect(to); o.start(at); o.stop(end + 0.05); this.track(o);
  }
  /** A short shaped burst of filtered noise, into `to`. */
  burst(to: AudioNode, type: BiquadFilterType, f0: number, f1: number, q: number, gain: number, at: number, attack: number, hold: number, release: number, buf = this.pinkBuf): void {
    const s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain(), end = at + attack + hold + release;
    s.buffer = buf; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, at); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), end);
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(gain, at + attack); g.gain.setValueAtTime(gain, at + attack + hold); g.gain.exponentialRampToValueAtTime(0.0001, end);
    s.connect(f).connect(g).connect(to); s.start(at, Math.random() * Math.max(0.01, buf.duration - 2)); s.stop(end + 0.05); this.track(s); // cosmetic
  }
  private track(n: AudioScheduledSourceNode): void { this.playing++; n.onended = () => { this.playing--; }; }

  /** Footsteps on paving: a few people's paces going by, heel and toe. */
  private steps(): void {
    const n = 3 + Math.floor(Math.random() * 5); if (!this.room(n * 2)) return; // cosmetic
    const at = this.ctx.currentTime + 0.05, pace = 0.48 + Math.random() * 0.12, p = this.around(3, 14), to = p ?? this.fx, g = 0.035 + Math.random() * 0.03; // cosmetic
    for (let i = 0; i < n; i++) {
      const t = at + i * pace + (Math.random() - 0.5) * 0.04, k = 1 - Math.abs(i - n / 2) / n; // cosmetic
      this.burst(to, 'lowpass', 1400, 700, 0.7, g * k, t, 0.002, 0.01, 0.05);
      this.tone(to, 'sine', 90, 60, g * 0.6 * k, t, 0.002, 0.01, 0.04);
    }
    this.count('steps');
  }
  /** A bird: a pigeon's three-note coo, a crow's caws, a gull's cries. */
  bird(b: Bird): void {
    if (!this.room(4)) return;
    const at = this.ctx.currentTime + 0.05;
    if (b === 'pigeon') {
      const p = this.around(3, 10, 2.5, 6), to = p ?? this.fx, f = 300 + Math.random() * 60, g = 0.02; // cosmetic
      [[0, 0.22, 1], [0.3, 0.42, 1.12], [0.82, 0.25, 0.95]].forEach(([dt, d, r]) => this.tone(to, 'sine', f * r!, f * r! * 0.92, g, at + dt!, 0.05, d! * 0.4, d! * 0.6));
    } else if (b === 'crow') {
      const p = this.around(25, 70, 6, 20), to = p ?? this.fx, n = 2 + Math.floor(Math.random() * 2); // cosmetic
      for (let i = 0; i < n; i++) { const t = at + i * (0.45 + Math.random() * 0.15); this.burst(to, 'bandpass', 1300, 1000, 4, 0.02, t, 0.02, 0.12, 0.12); this.tone(to, 'triangle', 620, 470, 0.008, t, 0.02, 0.12, 0.12); } // cosmetic
    } else {
      const p = this.around(20, 60, 8, 25), to = p ?? this.fx, n = 2 + Math.floor(Math.random() * 3); // cosmetic
      for (let i = 0; i < n; i++) { const t = at + i * (0.5 + Math.random() * 0.3); this.tone(to, 'triangle', 1000, 1500, 0.012, t, 0.05, 0.12, 0.25); this.tone(to, 'sine', 2000, 2900, 0.004, t, 0.05, 0.1, 0.2); } // cosmetic
    }
    this.count(b);
  }
  /** Something in the car's trim ticking with the motion: tiny and woody, near the seat. */
  private rattle(): void {
    if (!this.room(2)) return;
    const at = this.ctx.currentTime + 0.02, p = this.around(0.8, 2.5, 0.5, 1.8), to = p ?? this.fx, f = 900 + Math.random() * 1400; // cosmetic
    this.burst(to, 'bandpass', f, f * 0.9, 6, 0.012, at, 0.001, 0.006, 0.03);
    if (Math.random() < 0.4) this.burst(to, 'bandpass', f * 1.1, f, 6, 0.008, at + 0.05 + Math.random() * 0.05, 0.001, 0.005, 0.025); // cosmetic
    this.count('rattles');
  }
  /** A page turned across the aisle. */
  private page(): void {
    if (!this.room(2)) return;
    const at = this.ctx.currentTime + 0.02, p = this.around(1.2, 3, 0, 0.5), to = p ?? this.fx;
    this.burst(to, 'bandpass', 1800, 3200, 0.8, 0.008, at, 0.06, 0.08, 0.15);
    this.burst(to, 'lowpass', 900, 600, 0.7, 0.01, at + 0.22, 0.005, 0.01, 0.06);
    this.count('pages');
  }
  /** A click from somewhere in the building: a board, a gate, a door. */
  private click(): void {
    if (!this.room(2)) return;
    const at = this.ctx.currentTime + 0.02, p = this.around(8, 25, 2, 5), to = p ?? this.fx;
    this.burst(to, 'bandpass', 2600, 2400, 8, 0.02, at, 0.001, 0.003, 0.02);
    this.burst(to, 'bandpass', 2200, 2000, 8, 0.015, at + 0.07, 0.001, 0.003, 0.02);
    this.count('clicks');
  }
  /** A train far off: a slow swell of rumble and roar. */
  private distant(): void {
    if (!this.room(2)) return;
    const at = this.ctx.currentTime + 0.05, d = 4 + Math.random() * 6, p = this.around(150, 300, 0, 0), to = p ?? this.fx; // cosmetic
    this.burst(to, 'lowpass', 180, 220, 0.7, 0.12, at, d * 0.45, d * 0.1, d * 0.45, this.brownBuf);
    this.burst(to, 'bandpass', 500, 420, 0.8, 0.03, at, d * 0.5, d * 0.1, d * 0.4);
    this.count('distant');
  }
  /** A raindrop ticking on the glass or the roof. */
  private drop(): void {
    if (!this.room(1)) return;
    const at = this.ctx.currentTime + 0.01, p = this.around(0.6, 3, 0.5, 2.5), to = p ?? this.fx, f = 2500 + Math.random() * 2000; // cosmetic
    this.burst(to, 'bandpass', f, f, 5, 0.006, at, 0.001, 0.003, 0.02);
    this.count('drops');
  }

  /** A wheel set over a switch or a crossing: a muted thump and a short click, per axle of the near bogies. */
  clatter(gain: number, speed: number): void {
    if (!this.room(8)) return;
    const at = this.ctx.currentTime + 0.01, axle = 2.6 / Math.max(2, speed), bogie = 17 / Math.max(2, speed);
    for (const t of [0, axle, bogie, bogie + axle]) {
      const j = at + t + Math.random() * 0.01; // cosmetic
      this.tone(this.trainBus, 'triangle', 150, 70, gain, j, 0.002, 0.012, 0.07);
      this.burst(this.trainBus, 'bandpass', 1100, 800, 2, gain * 0.25, j, 0.001, 0.004, 0.03);
    }
    this.count('clatter');
  }
  /** A rail joint (rare on welded track): a soft double thud. */
  joint(gain: number, speed: number): void {
    if (!this.room(4)) return;
    const at = this.ctx.currentTime + 0.01;
    for (const [t, k] of [[0, 1], [2.6 / Math.max(2, speed), 0.8]] as const) {
      this.tone(this.trainBus, 'sine', 95, 55, gain * k, at + t, 0.004, 0.015, 0.12);
      this.burst(this.trainBus, 'lowpass', 260, 120, 0.7, gain * k * 0.35, at + t, 0.002, 0.006, 0.05);
    }
    this.count('joints');
  }
  /** Another train passing: its pressure wave's thump at the nose, a Doppler whoosh moving past on the far track
   *  (ahead to behind along the heading), the tail's thump; muffled inside. */
  pass(dur: number, speed: number, inside: boolean, hx: number, hz: number): void {
    if (!this.room(6)) return;
    const at = this.ctx.currentTime + 0.02, k = (inside ? 0.6 : 1) * Math.min(1, speed / 50), d = Math.max(0.25, Math.min(8, dur));
    const n = Math.hypot(hx, hz) || 1, fx = hx / n, fz = hz / n, rx = -fz, rz = fx;   // forward, and to the right of it
    const side = 3.6, reach = Math.min(60, speed * 1.2);
    const to: AudioNode = this.detail === 'full' ? this.panner(fx * reach + rx * side, 1, fz * reach + rz * side) : this.fx;
    if (to instanceof PannerNode && to.positionX) {
      to.positionX.setValueAtTime(fx * reach + rx * side, at); to.positionZ.setValueAtTime(fz * reach + rz * side, at);
      to.positionX.linearRampToValueAtTime(rx * side, at + 0.15); to.positionZ.linearRampToValueAtTime(rz * side, at + 0.15);
      to.positionX.setValueAtTime(rx * side, at + d); to.positionZ.setValueAtTime(rz * side, at + d);
      to.positionX.linearRampToValueAtTime(-fx * reach + rx * side, at + d + 0.6); to.positionZ.linearRampToValueAtTime(-fz * reach + rz * side, at + d + 0.6);
    }
    const mute = inside ? 0.6 : 1;
    this.tone(to, 'sine', 70, 40, 0.3 * k, at, 0.01, 0.04, 0.25);                                          // the nose's pressure pulse
    this.burst(to, 'bandpass', 900 * mute, 520 * mute, 0.7, 0.14 * k, at + 0.02, 0.1, d, 0.6);             // the whoosh, falling in pitch
    this.burst(to, 'lowpass', 300, 160, 0.7, 0.18 * k, at + 0.02, 0.08, d, 0.5, this.brownBuf);            // its rumble
    this.tone(to, 'sine', 60, 35, 0.22 * k, at + d, 0.01, 0.03, 0.25);                                      // the tail's
    this.count('passes');
  }

  /** A recorded bed (decoded once by the caller), looped under the synthesis: the carriage's through the train's
   *  high-cut, the others straight in; its gain follows the mix from silence. The ends are trimmed a little, past an
   *  MP3's padding, so the loop has no gap. */
  bed(name: string, buf: AudioBuffer): void {
    const key = 'bed' + name[0]!.toUpperCase() + name.slice(1);
    if (this.p[key]) return;
    const s = this.ctx.createBufferSource(); s.buffer = buf; s.loop = true;
    s.loopStart = Math.min(0.05, buf.duration / 4); s.loopEnd = Math.max(s.loopStart + 0.1, buf.duration - 0.05);
    s.start(0, s.loopStart + Math.random() * (s.loopEnd - s.loopStart)); this.sources.push(s); this.built++; // cosmetic
    s.connect(this.gain(0, key)).connect(name === 'carriage' ? this.trainBus : OUTDOOR.has(name) ? this.outBus() : this.dry);
  }
  /** The beds from outside the train (the sea's), through a high-cut that closes when the listener is inside. */
  private outdoor: GainNode | null = null;
  private outBus(): GainNode {
    if (!this.outdoor) { this.outdoor = this.gain(1); this.outdoor.connect(this.filter('lowpass', 7000, 0.6, 'bedOutCut')).connect(this.dry); }
    return this.outdoor;
  }

  /** Stop and let go of everything. */
  dispose(): void {
    for (const s of this.sources) { try { s.stop(); } catch { /* stopped */ } }
    this.out.disconnect();
  }

  // ---- building blocks for the continuous layers ----
  private buffer(d: Samples, sr: number): AudioBuffer { const b = this.ctx.createBuffer(1, d.length, sr); b.copyToChannel(d, 0); return b; }
  private gain(v: number, name?: string): GainNode { const g = this.ctx.createGain(); g.gain.value = v; if (name) this.p[name] = g.gain; this.built++; return g; }
  private filter(type: BiquadFilterType, f: number, q: number, name?: string): BiquadFilterNode {
    const n = this.ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; if (name) this.p[name] = n.frequency; this.built++; return n;
  }
  private loop(buf: AudioBuffer): AudioBufferSourceNode {
    const s = this.ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(0, Math.random() * buf.duration); // cosmetic
    this.sources.push(s); this.built++; return s;
  }
  private ctrl(buf: AudioBuffer): AudioBufferSourceNode { return this.loop(buf); }
  private osc(type: OscillatorType, f: number, wave?: PeriodicWave): OscillatorNode {
    const o = this.ctx.createOscillator(); if (wave) o.setPeriodicWave(wave); else o.type = type; o.frequency.value = f; o.start(); this.sources.push(o); this.built++; return o;
  }
  private wave(h: number[]): PeriodicWave { return this.ctx.createPeriodicWave(new Float32Array(h.length), new Float32Array(h)); }
  /** A noise loop through filters to a gain named `name` (its target from the mix), into `to`. Returns the gain. */
  private layer(name: string, buf: AudioBuffer, filters: [BiquadFilterType, number, number, string?][], to: AudioNode): GainNode {
    let node: AudioNode = this.loop(buf);
    for (const [t, f, q, n] of filters) node = node.connect(this.filter(t, f, q, n));
    const g = this.gain(0, name); node.connect(g).connect(to); return g;
  }
}
