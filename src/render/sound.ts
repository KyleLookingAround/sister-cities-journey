// The journey's sound: a front on the soundscape engine (src/render/soundscape/), which makes everything in the browser
// with the Web Audio API from noise and oscillators (no recordings to license): the train by its unit (an electric's
// whine, a Voyager's diesel throb, a Pendolino's tilt hum), its rumble and roll rising with speed, the line under it
// (squeal on tight curves, clatter over the points at a station's throat, the hollow of a viaduct), passing trains, the
// weather, and the place's bed (a station's murmur, footsteps and pigeons, the carriage's air conditioning and low
// talk, traffic and birds outside), each in its own echo; the doors (the warning beeps, the slam, the hiss as they
// open), and the chime before each announcement, which is then spoken with the device's speech synthesis in the
// announcement's language (a British voice for en-GB where the device has one: a female voice first, a touch slower,
// with short pauses between sentences), or played from a recording when the route names one, the rest ducking under
// it. Everything passes a compressor and a limiter. It starts only after a tap (the browser's rule), follows the mute,
// volume and detail settings, sleeps while the page is hidden, and changes nothing: it reads what the sim says and is
// told of events.
import type { Announcement } from '../sim/journey.ts';
import type { Track } from '../sim/route.ts';
import type { FeatureKind, LatLon, PlaceDef, TrackNetDef } from '../sim/types.ts';
import type { Engine } from './soundscape/engine.ts';
import { BEDS } from './soundscape/packs.ts';
import { blankMix, EarAdapt, mixFor, unitKind, type Detail, type Habitat, type LineKind, type Listen, type Mode, type Output, type Place } from './soundscape/mix.ts';
import { curveAt, lineAcoustics, roofAt, roofsOf, switchesCrossed, type LineAcoustics, type RoofShape } from './soundscape/acoustics.ts';
import { birdsOf, chimeNotes, countryOf } from './soundscape/packs.ts';

export interface Hearing {
  /** Train speed (m/s) and acceleration (m/s², negative braking). */
  speed: number; accel: number;
  /** Inside the train, on a viaduct, how far the train is (m) when outside. */
  inside: boolean; viaduct: boolean; dist: number;
  /** At a station (platform, or doors open). */
  station: boolean;
  /** Real seconds to sim seconds now (1, 4, 16). */
  rate: number;
  /** Where the passenger hears from, when the caller knows better than inside/station (a roof is found from x, z). */
  place?: Place;
  /** The listener's position in the frame and the way the camera faces (on the ground). */
  x?: number; z?: number; fx?: number; fz?: number;
  /** The unit's class (src/sim/units.ts id), or 'bus'. */
  unit?: string;
  /** The train's track, its OSM nodes and its middle's chainage; its heading; the feature under it. */
  track?: Track; net?: TrackNetDef; s?: number; hx?: number; hz?: number; feature?: FeatureKind | null;
  /** The doors, 0 shut to 1 open; the night 0 to 1; the wind (m/s); the rain 0 to 1. */
  doors?: number; night?: number; wind?: number; rain?: number;
  /** How much of the ground round the listener is sea, 0 to 1. */
  sea?: number;
}

const GB_FEMALE = /Google UK English Female|Serena|Kate|Libby|Sonia|Martha|Stephanie|Fiona|Hazel|Susan|Maisie|Bella|Female/i;
// voices that are British by name, for devices that label their language loosely
const GB_NAME = /\bUK\b|British|United Kingdom|Serena|Kate|Daniel|Arthur|Oliver|Libby|Sonia|Ryan|Hazel|Susan|George|Martha|Stephanie|Fiona|Maisie|Thomas/i;
/** How often the mix is worked out and its targets set, s (the frames in between only count time). */
const MIX_EVERY = 0.05;
/** The beds kept for a moment, loaded only when the mix first wants them, with the mix's gain for each. */
const MOMENT_BEDS = [['surf', 'bedSurf'], ['gale', 'bedGale']] as const;
/** How far below the rest the scene sits under an announcement (linear). */
const DUCK = 0.45;

export class Sound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null; private duck: GainNode | null = null; private events: GainNode | null = null; private chimes: GainNode | null = null;
  private engine: Engine | null = null;
  /** The engine's code, fetched on the first start (its own chunk: not in the page's first load). */
  private engineCode: typeof import('./soundscape/engine.ts') | null = null;
  /** Ears adapt (mix.ts EarAdapt): steady layers ease down after a few minutes; new ones are heard afresh. */
  private ears = new EarAdapt();
  /** The recorded beds: wanted (the setting), and each decoded once, kept for a rebuild. */
  private bedsOn = false; private bedBufs = new Map<string, AudioBuffer>(); private bedLoading = false;
  private on: boolean; private volume: number; private detail: Detail; private mode: Mode; private output: Output;
  private listen: Listen = { place: 'platform', unit: 'emu', line: 'open', habitat: 'urban', detail: 'full', speed: 0, accel: 0, near: 0, doors: 0, curve: 0, rain: 0, wind: 0, night: 0 };
  private mix = blankMix();
  private mixAcc = 0; private dtAcc = 0;
  private roofs: RoofShape[] = []; private origin: LatLon | null = null; private where = 'gb'; private habitat: Habitat = 'urban';
  private line: LineAcoustics | null = null; private lineOf: Track | null = null; private lastS = NaN;
  private hx = 0; private hz = -1; private rain = 0;
  private dist = 0; private nextJoint = 200; private beepUntil = 0; private nextBeep = 0; private duckUntil = 0;
  private speechQueue: string[] = []; private speaking = false; private speechTimer = 0; private audio: HTMLAudioElement | null = null;
  private voices: SpeechSynthesisVoice[] = [];
  /** What the checks read: whether it's running, how many of each it has played, and the engine's state. */
  readonly heard = { running: false, chimes: 0, spoken: 0, doors: 0, beeps: 0, passes: 0, clatter: 0, nodes: 0, playing: 0, place: '', space: '', detail: '' as string, mode: '' as string, output: '' as string, beds: false, bedsLoaded: 0, updates: 0, made: {} as Record<string, number> };

  constructor(on: boolean, volume: number, detail: Detail = 'full', mode: Mode = 'calm', output: Output = 'headphones') {
    this.on = on; this.volume = volume; this.detail = detail; this.mode = mode; this.output = output;
    if (typeof speechSynthesis !== 'undefined') {
      const load = () => { this.voices = speechSynthesis.getVoices(); };
      load(); speechSynthesis.addEventListener?.('voiceschanged', load);
    }
    document.addEventListener('visibilitychange', () => { if (!this.ctx) return; if (document.hidden) { void this.ctx.suspend(); this.stopSpeech(); } else if (this.on) void this.ctx.resume(); });
  }

  /** Start on the player's tap: makes the context, the master chain and the engine once, resumes it after. */
  start(): void {
    if (this.ctx) { if (this.on && this.ctx.state !== 'running') void this.ctx.resume(); this.heard.running = true; return; }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC({ latencyHint: 'playback' }); this.ctx = ctx;
    // the master: the scene ducks under announcements; a gentle compressor holds the mix together and a limiter
    // catches anything that would clip; then the volume
    this.duck = ctx.createGain();
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -22; comp.knee.value = 12; comp.ratio.value = 3; comp.attack.value = 0.01; comp.release.value = 0.3;
    const limit = ctx.createDynamicsCompressor(); limit.threshold.value = -4; limit.knee.value = 0; limit.ratio.value = 20; limit.attack.value = 0.002; limit.release.value = 0.1;
    this.master = ctx.createGain(); this.master.gain.value = 0;
    this.duck.connect(comp); comp.connect(limit).connect(this.master).connect(ctx.destination);
    this.events = ctx.createGain(); this.events.connect(this.duck);
    this.chimes = ctx.createGain(); this.chimes.connect(comp);
    this.build();
    this.level(); this.heard.running = true;
    if (ctx.state !== 'running') void ctx.resume();
  }
  private build(): void {
    if (!this.ctx || !this.duck) return;
    if (!this.engineCode) { void import('./soundscape/engine.ts').then(m => { this.engineCode = m; this.build(); }).catch(e => console.warn('the sound could not be loaded', e)); return; }
    this.engine?.dispose();
    this.engine = new this.engineCode.Engine(this.ctx, this.detail); this.engine.out.connect(this.duck);
    this.engine.setBirds(birdsOf(this.where, this.habitat, true));
    for (const [n, b] of this.bedBufs) this.engine.bed(n, b);
    if (this.bedsOn) void this.loadBeds();
    this.heard.nodes = this.engine.built; this.heard.detail = this.detail; this.heard.mode = this.mode; this.heard.output = this.output; this.heard.made = this.engine.made;
  }

  setOn(on: boolean): void { this.on = on; if (on) this.start(); this.level(); if (!on) { this.stopSpeech(); if (this.ctx) void this.ctx.suspend(); } }
  setVolume(v: number): void { this.volume = Math.max(0, Math.min(1, v)); this.level(); }
  /** Full or Light: Light builds about half the layers, no echoes and fewer small sounds, for low-end phones. */
  setDetail(d: Detail): void { if (d === this.detail) return; this.detail = d; this.build(); }
  /** Calm or Full: the mix (mix.ts); the next mix update glides to it. */
  setMode(m: Mode): void { this.mode = m; this.heard.mode = m; }
  /** Speaker or Headphones (mix.ts speaker()); the next mix update glides to it. */
  setOutput(o: Output): void { this.output = o; this.heard.output = o; }
  /** The recorded beds on or off; on, they're fetched and decoded once, after the sound has started (never before:
   *  the first page stays light), then looped under the synthesis. */
  setBeds(on: boolean): void { this.bedsOn = on; this.heard.beds = on; if (on) void this.loadBeds(); }
  /** The everyday beds (those not kept for a moment), all at once. */
  private async loadBeds(): Promise<void> {
    if (!this.ctx || this.bedLoading) return;
    this.bedLoading = true;
    try { for (const [name, b] of Object.entries(BEDS)) if (!b.moment) await this.loadBed(name); } finally { this.bedLoading = false; }
  }
  /** One bed, fetched and decoded once; a moment's (the sea's) only when the mix first wants it. */
  private bedAsked = new Set<string>();
  private async loadBed(name: string): Promise<void> {
    const b = BEDS[name];
    if (!this.ctx || !b || this.bedAsked.has(name)) return;
    this.bedAsked.add(name);
    try {
      const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/', res = await fetch(base + b.file); if (!res.ok) return;
      const buf = await this.ctx.decodeAudioData(await res.arrayBuffer());
      this.bedBufs.set(name, buf); this.engine?.bed(name, buf); this.heard.bedsLoaded = this.bedBufs.size;
    } catch { /* that bed stays out: the synthesis carries on */ }
  }
  private level(): void { if (this.ctx && this.master) this.master.gain.setTargetAtTime(this.on ? this.volume * this.volume * 0.9 : 0, this.ctx.currentTime, 0.05); }

  /** The journey's stations (for their canopies and sheds), the frame's origin, the language (for the country's
   *  packs) and the habitat (for its birds and traffic). */
  setWorld(places: Iterable<PlaceDef>, origin: LatLon, lang: string, habitat: Habitat = 'urban'): void {
    this.roofs = roofsOf(places, origin); this.origin = origin; this.where = countryOf(lang); this.habitat = habitat;
    this.engine?.setBirds(birdsOf(this.where, habitat, true));
  }

  /** Follow the ride: call every frame (it counts time, and a few times a second works out the mix and sets targets). */
  update(h: Hearing, dt: number): void {
    const eng = this.engine; if (!this.ctx || !eng || !this.on) return;
    const v = Math.abs(h.speed);
    // the line under the train: measured once a track, then its curve and the switches crossed since the last frame
    if (h.track && h.track !== this.lineOf && this.origin) { this.lineOf = h.track; this.line = lineAcoustics(h.track, h.net, this.origin); this.lastS = NaN; }
    if (h.hx !== undefined && h.hz !== undefined) { this.hx = h.hx; this.hz = h.hz; }
    const near = h.inside ? 1 : Math.max(0, 1 - h.dist / 450) ** 2;
    if (this.line && h.s !== undefined && h.track === this.lineOf) {
      const crossed = Number.isNaN(this.lastS) || Math.abs(h.s - this.lastS) > 60 ? 0 : switchesCrossed(this.line, this.lastS, h.s);
      if (crossed && h.rate <= 4 && v > 1 && near > 0.05) { eng.clatter(0.05 * Math.min(1, 0.4 + v / 25) * near * (h.inside ? 0.8 : 1), v); this.heard.clatter++; }
      this.lastS = h.s;
    }
    // the rail: main lines are welded, so only an occasional joint (an insulated joint, a weld, the end of a bridge)
    // every few hundred metres, irregularly: a soft double thud as each bogie's wheels cross it, felt more than heard
    if (v > 1.5 && near > 0.05 && h.unit !== 'bus') {
      this.dist += v * dt * (h.rate > 0 ? 1 : 0);
      if (this.dist > this.nextJoint) {
        this.dist = 0; this.nextJoint = 140 + Math.random() * 260; // cosmetic
        eng.joint(0.04 * Math.min(1, v / 25) * near * (h.inside ? 0.7 : 1), v);
      }
    }
    // the door warning, while it lasts
    const now = this.ctx.currentTime;
    if (now < this.beepUntil && now >= this.nextBeep && this.events) { eng.tone(this.events, 'square', 2200, 2200, 0.035, now, 0.01, 0.17, 0.04); this.nextBeep = now + 0.38; this.heard.beeps++; }
    if (this.duckUntil && now > this.duckUntil && !this.speaking && !this.audio) this.unduck();
    // the mix, a few times a second
    this.mixAcc += dt; this.dtAcc += dt;
    if (this.mixAcc < MIX_EVERY) return;
    this.mixAcc = 0;
    const l = this.listen;
    l.place = this.placeOf(h); l.unit = h.unit === 'bus' ? 'bus' : unitKind(h.unit ?? ''); l.line = lineKind(h.feature ?? (h.viaduct ? 'viaduct' : null));
    l.habitat = this.habitat; l.detail = this.detail; l.mode = this.mode; l.output = this.output; l.beds = this.bedsOn;
    l.speed = h.speed; l.accel = h.accel; l.near = near; l.doors = h.doors ?? (h.station && h.inside ? 0.3 : 0);
    l.curve = this.line && h.s !== undefined ? curveAt(this.line, h.s) : 0;
    l.rain = h.rain ?? this.rain; l.wind = h.wind ?? 3; l.night = h.night ?? 0; l.sea = h.sea ?? 0;
    mixFor(l, this.mix); this.ears.apply(this.mix, this.dtAcc);
    if (this.bedsOn) for (const [name, key] of MOMENT_BEDS) if (this.mix[key] > 0.001 && !this.bedAsked.has(name)) void this.loadBed(name);
    eng.set(this.mix, this.dtAcc); this.dtAcc = 0;
    if (h.fx !== undefined && h.fz !== undefined) eng.face(h.fx, h.fz);
    this.heard.place = l.place; this.heard.space = this.mix.space; this.heard.playing = eng.playing; this.heard.updates++;
  }
  private placeOf(h: Hearing): Place {
    const p = h.place ?? (h.inside ? 'carriage' : h.station ? 'platform' : 'outside');
    if (p === 'platform' && h.x !== undefined && h.z !== undefined) { const r = roofAt(this.roofs, h.x, h.z); if (r) return r; }
    return p;
  }

  /** The rain, 0 to 1 (its drumming and hiss come from the place's mix). */
  setRain(level: number, _inside?: boolean): void { this.rain = Math.max(0, Math.min(1, level)); }

  /** Another train passing close by: its nose's pressure pulse, a whoosh moving past for `dur` real seconds (louder
   *  the faster it closes), its tail's; muffled inside. */
  passBy(dur: number, speed: number, inside: boolean): void {
    if (!this.ctx || !this.on || !this.engine) return;
    this.engine.pass(dur, speed, inside, this.hx, this.hz);
    this.heard.passes++;
  }

  // ---- events ----

  /** The doors: opening (a hiss and the slide) or the warning beeps then closing (beeps, then the slam). */
  doors(open: boolean, inside: boolean): void {
    const ctx = this.ctx, e = this.engine, to = this.events; if (!ctx || !this.on || !e || !to) return;
    const t = ctx.currentTime, k = inside ? 1 : 0.6;
    if (open) { e.burst(to, 'bandpass', 2400, 1400, 0.7, 0.07 * k, t, 0.02, 0.25, 0.4); e.burst(to, 'bandpass', 600, 380, 1, 0.12 * k, t + 0.3, 0.05, 0.9, 0.3); e.tone(to, 'sine', 880, 880, 0.04 * k, t + 0.1, 0.01, 0.15, 0.2); }
    else { e.burst(to, 'bandpass', 550, 350, 1, 0.12 * k, t, 0.05, 1.2, 0.2); e.burst(to, 'lowpass', 240, 90, 0.7, 0.4 * k, t + 1.4, 0.005, 0.03, 0.25); }
    this.heard.doors++;
  }
  /** The door warning beeps for the next `secs` real seconds. */
  beep(secs: number): void { if (this.ctx) { this.beepUntil = this.ctx.currentTime + secs; this.nextBeep = this.ctx.currentTime; } }
  /** A bus's bell, a stop requested: two bright dings. */
  bell(): void {
    const ctx = this.ctx, e = this.engine, to = this.events; if (!ctx || !this.on || !e || !to) return; const t = ctx.currentTime;
    e.tone(to, 'sine', 1318, 1318, 0.05, t, 0.004, 0.04, 0.5); e.tone(to, 'sine', 1318, 1318, 0.05, t + 0.24, 0.004, 0.04, 0.6);
  }
  /** Brakes on, the last few metres into a stop: a soft falling sigh and a faint squeal. */
  brakes(): void {
    const ctx = this.ctx, e = this.engine, to = this.events; if (!ctx || !this.on || !e || !to) return; const t = ctx.currentTime;
    e.burst(to, 'bandpass', 1400, 700, 1, 0.035, t, 0.2, 1.0, 0.8); e.tone(to, 'sine', 2400, 2150, 0.006, t + 0.8, 0.2, 0.6, 0.4);
  }

  /** An announcement: the chime (the station's, or the operator's on board), then the words. */
  announce(a: Announcement, rate: number): void {
    const ctx = this.ctx; if (!ctx || !this.on) return;
    const t = ctx.currentTime;
    const notes = chimeNotes(this.where, a.where === 'platform', a.operator), e = this.engine, to = this.chimes;
    if (e && to) notes.forEach((f, i) => { e.tone(to, 'sine', f, f, 0.12, t + i * 0.42, 0.01, 0.06, 1.0); e.tone(to, 'sine', f * 2, f * 2, 0.02, t + i * 0.42, 0.01, 0.03, 0.5); });
    // the scene sinks under the chime and the words (about fourteen characters a second, read slowly)
    this.duckFor(notes.length * 0.42 + 0.5 + (rate > 4 ? 1 : a.text.length / 13 + 1));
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
    el.addEventListener('ended', () => { if (this.audio === el) { this.audio = null; this.unduck(); } });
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
      const s = this.speechQueue.shift(); if (!s) { this.speaking = false; this.unduck(); return; }
      const u = new SpeechSynthesisUtterance(s); u.lang = lang; if (voice) u.voice = voice;
      u.rate = avanti ? 0.96 : 0.92; u.pitch = 1; u.volume = Math.max(0.05, this.volume);
      u.onend = () => { this.speechTimer = window.setTimeout(next, 260); };
      u.onerror = () => { this.speaking = false; this.unduck(); };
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

  /** The scene sinks under an announcement until it's said (or `secs` at most), then comes back. */
  private duckFor(secs: number): void {
    const ctx = this.ctx; if (!ctx || !this.duck) return;
    this.duck.gain.setTargetAtTime(DUCK, ctx.currentTime, 0.25); this.duckUntil = ctx.currentTime + secs;
  }
  private unduck(): void {
    const ctx = this.ctx; this.duckUntil = 0; if (!ctx || !this.duck) return;
    this.duck.gain.setTargetAtTime(1, ctx.currentTime, 0.8);
  }
}

/** The kind of line from the feature under the train. */
function lineKind(f: FeatureKind | null): LineKind {
  return f === 'viaduct' ? 'viaduct' : f === 'bridge' ? 'bridge' : f === 'cutting' ? 'cutting' : f === 'tunnel' ? 'tunnel' : 'open';
}
