// The sky: where the sun is for the route's date, clock and place (the NOAA approximation, good to a fraction of a
// degree), a dome that follows the camera with a zenith-to-horizon gradient and a warm glow round the sun, its small
// soft disc and corona (warmer low down),
// and a layer of soft clouds drifting overhead. The place follows the train (setPlace) and the clock is the journey's
// base clock, turned to UTC by the base's offset (src/sim/zones.ts), so the sun rises and sets where the passenger is:
// late November, mid-morning in Stockport a low sun in the south-south-east about ten degrees up, higher in the
// Languedoc. Drawn, so nothing here changes the journey. Colours from the --map-* tokens.
import * as THREE from 'three';
import { mapColor } from './palette.ts';
import { SURFACE } from './scene.ts';
import { RAYS_GLSL } from './materials.ts';
import { GLOW_BINS, glowAround, lightsSettled, nightLights } from './townglow.ts';
import { moonVector, siderealAngle, sunVector } from '../sim/sun.ts';

const DOME = 8000;           // inside the camera's far plane (9000), beyond the fog's far edge
const CLOUD_Y = 1100, CLOUD_SPREAD = 14000, CLOUDS = 46;

/** The sun's direction (unit vector, x east, y up, z south) for an ISO date, a base clock (s), the base's offset from
 *  UTC (s) and a place (src/sim/sun.ts). */
export function sunDirection(date: string, clock: number, lat: number, lon: number, out = new THREE.Vector3(), offset = 0): THREE.Vector3 {
  sunVector(date, clock - offset, lat, lon, out); return out;
}

/** A soft round puff, drawn once on a canvas. */
function puff(): THREE.Texture {
  const s = 128, cv = document.createElement('canvas'); cv.width = cv.height = s;
  const ctx = cv.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.5, 'rgba(255,255,255,0.6)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, s, s);
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const hash = (a: number, b: number) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };

export class Sky {
  readonly dir = new THREE.Vector3(0.3, 0.2, 0.9).normalize();
  /** 0 at night to 1 in full day, from the sun's height. */
  daylight = 1;
  private dome: THREE.Mesh; private clouds: THREE.InstancedMesh;
  private u: { zenith: { value: THREE.Color }; horizon: { value: THREE.Color }; glow: { value: THREE.Color }; sun: { value: THREE.Color }; sunDir: { value: THREE.Vector3 }; disc: { value: number }; uTown: { value: Float32Array }; uTownCol: { value: THREE.Color }; uTownOn: { value: number }; uTownCloud: { value: number }; uMoonDir: { value: THREE.Vector3 }; uMoonLit: { value: number }; uMoonOn: { value: number }; uMoonCol: { value: THREE.Color }; uRays: { value: number }; uRayOff: { value: number } };
  /** Where the town glow was last worked out (src/render/townglow.ts), so it's done again only after a couple of km. */
  private glowAt = { lat: 999, lon: 999 };
  private skyLit = 0;
  private moonLit = 0;
  /** The clear day's colours, and the weather's cloud cover (setCloud), greying the sky and hiding the sun. */
  private base!: { zenith: THREE.Color; horizon: THREE.Color; glow: THREE.Color };
  private cloud = 0;
  private puffs: { x: number; y: number; z: number; w: number; d: number }[] = [];
  private drift = 0; private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private p = new THREE.Vector3(); private s = new THREE.Vector3();
  private cloudMat: THREE.MeshBasicMaterial;
  /** The stars (tools/stars.mjs): one points draw on the dome, turned with the sky by the sidereal time; loaded the
   *  first time it gets dark. */
  private stars: THREE.Points | null = null; private starsAsked = false;
  private starU = { uStars: { value: 0 }, uLimit: { value: 5.5 }, uPx: { value: 1 }, uBlue: { value: mapColor('star-blue', '#b4c8ff') }, uWhite: { value: mapColor('star-white', '#fff7ec') }, uRed: { value: mapColor('star-red', '#ffc98e') } };
  private turn = new THREE.Matrix4(); private utc = 0;

  constructor(scene: THREE.Scene, private date: string, private lat: number, private lon: number, private offset = 0) {
    this.u = { zenith: { value: mapColor('sky-zenith', '#5f8fd0').clone() }, horizon: { value: mapColor('sky-horizon', '#d9e3ea').clone() },
      glow: { value: mapColor('sky-glow', '#ffe2b0').clone() }, sun: { value: mapColor('sun', '#fff4dc').clone() }, sunDir: { value: this.dir }, disc: { value: 1 },
      uTown: { value: new Float32Array(GLOW_BINS) }, uTownCol: { value: mapColor('town-glow', '#ada597').clone() }, uTownOn: { value: 0 }, uTownCloud: { value: 0 },
      uMoonDir: { value: new THREE.Vector3(0, -1, 0) }, uMoonLit: { value: 0 }, uMoonOn: { value: 0 }, uMoonCol: { value: mapColor('moon-disc', '#e9e6da').clone() }, uRays: SURFACE.rays, uRayOff: SURFACE.rayOff };
    this.base = { zenith: this.u.zenith.value.clone(), horizon: this.u.horizon.value.clone(), glow: this.u.glow.value.clone() };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u, side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 zenith; uniform vec3 horizon; uniform vec3 glow; uniform vec3 sun; uniform vec3 sunDir; uniform float disc; varying vec3 vDir;
        uniform float uTown[${GLOW_BINS}]; uniform vec3 uTownCol; uniform float uTownOn; uniform float uTownCloud;
        uniform vec3 uMoonDir; uniform float uMoonLit; uniform float uMoonOn; uniform vec3 uMoonCol;
        ${RAYS_GLSL}
        void main(){
          vec3 d = normalize(vDir); float h = d.y;
          vec3 col = mix(horizon, zenith, pow(clamp(h, 0.0, 1.0), 0.55));
          col = mix(col, horizon * 0.82, clamp(-h * 6.0, 0.0, 1.0));
          float s = max(dot(d, sunDir), 0.0);
          // a broad warm brightening of the sky towards the sun, kept gentle so it doesn't blow out to a white circle
          col += glow * (pow(s, 6.0) * 0.14 + pow(s, 40.0) * 0.1) * (1.0 - 0.5 * clamp(h, 0.0, 1.0));
          // sunbeams: with a low sun under broken cloud, shafts of light and shadow fan out from it across the sky, faded
          // out higher up and far round from the sun
          if (uRays > 0.0) col += glow * uRays * (sunRays(d, sunDir) - 0.35) * pow(s, 3.0) * 0.3 * (1.0 - 0.6 * clamp(h, 0.0, 1.0));
          // the sun: a small disc a little over its real half a degree across, a soft edge, and a corona fading out over
          // a few degrees round it, warmer the lower it is; bright, but not the blown-out white circle a 3x disc was
          col += sun * (pow(s, 2200.0) * 0.45 + pow(s, 300.0) * 0.12) * disc;
          col = mix(col, sun * 1.4, smoothstep(0.99988, 0.99994, s) * disc);
          // the towns' glow after dark: low over the horizon towards each town, by the land's light that way
          // (src/render/townglow.ts), higher and broader lit up from beneath a cloud deck
          if (uTownOn > 0.0) {
            float fb = (atan(d.x, -d.z) / 6.2831853 + 1.0) * ${GLOW_BINS}.0;
            int i0 = int(floor(fb)) % ${GLOW_BINS};
            float g = mix(uTown[i0], uTown[(i0 + 1) % ${GLOW_BINS}], fract(fb));
            col += uTownCol * min(g, 1.3) * uTownOn * exp(-max(h, 0.0) * mix(22.0, 5.0, uTownCloud)) * mix(0.08, 0.2, uTownCloud);
          }
          // the moon: a disc the sun's size, lit on the side towards the sun by its phase (src/sim/sun.ts moonVector), a
          // faint glow round it; pale by day, gone behind cloud
          if (uMoonOn > 0.0) {
            float m = dot(d, uMoonDir);
            if (m > 0.9995) {
              vec3 mu = normalize(sunDir - uMoonDir * dot(sunDir, uMoonDir)), mv = cross(uMoonDir, mu);
              vec3 pd = (d - uMoonDir * m) / 0.0125; float x = dot(pd, mu), y = dot(pd, mv), r2 = x * x + y * y;
              float lit = smoothstep(-0.08, 0.08, x + (2.0 * uMoonLit - 1.0) * sqrt(max(0.0, 1.0 - y * y)));
              float edge = 1.0 - smoothstep(0.85, 1.0, r2);
              col = mix(col, uMoonCol * mix(0.06, 1.0, lit), edge * uMoonOn);
            }
            col += uMoonCol * pow(max(m, 0.0), 900.0) * 0.06 * uMoonLit * uMoonOn;
          }
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(DOME, 48, 24), mat);
    this.dome.renderOrder = -10; this.dome.frustumCulled = false; scene.add(this.dome);
    // the clouds: flat puffs, a few to a cloud, scattered by a fixed hash (cosmetic)
    this.cloudMat = new THREE.MeshBasicMaterial({ map: puff(), transparent: true, depthWrite: false, opacity: 0.85, color: mapColor('cloud', '#ffffff'), fog: false });
    const g = new THREE.PlaneGeometry(1, 1); g.rotateX(Math.PI / 2);
    for (let c = 0; c < CLOUDS; c++) {
      const cx = (hash(c, 1) - 0.5) * CLOUD_SPREAD, cz = (hash(c, 2) - 0.5) * CLOUD_SPREAD, big = 300 + hash(c, 3) * 520;
      for (let k = 0, n = 3 + Math.floor(hash(c, 4) * 4); k < n; k++) {
        const w = big * (0.55 + hash(c, 10 + k) * 0.7);
        this.puffs.push({ x: cx + (hash(c, 20 + k) - 0.5) * big, y: CLOUD_Y + hash(c, 30 + k) * 120, z: cz + (hash(c, 40 + k) - 0.5) * big * 0.6, w, d: w * (0.5 + hash(c, 50 + k) * 0.3) });
      }
    }
    this.clouds = new THREE.InstancedMesh(g, this.cloudMat, this.puffs.length);
    this.clouds.frustumCulled = false; this.clouds.renderOrder = -9; scene.add(this.clouds);
  }

  /** The horizon colour, for the fog and the background. */
  get horizon(): THREE.Color { return this.u.horizon.value; }

  /** The sun for a clock time (seconds after midnight); call when the clock moves on (cheap). */
  setClock(clock: number): void {
    sunDirection(this.date, clock, this.lat, this.lon, this.dir, this.offset);
    this.utc = clock - this.offset; this.turnStars();
    this.moonLit = moonVector(this.date, this.utc, this.lat, this.lon, this.u.uMoonDir.value); this.u.uMoonLit.value = this.moonLit;
    // the daylight: full with the sun 10° up, gone at the end of civil twilight (6° down), so the half hour after
    // sunset still has its light in the sky
    this.daylight = Math.max(0, Math.min(1, (this.dir.y + 0.105) / 0.275));
    this.recolour();
  }

  /** A new day (and the base clock's offset from UTC on it): the sun is for it from the next setClock. */
  setDate(date: string, offset: number): void { this.date = date; this.offset = offset; }

  /** Whether the towns' glow is due and not in yet: after dark, till the map of the night's lights has come (or
   *  failed) and the glow's been worked out for about here (the next setClock), counted as pending by the views'
   *  tools, so a picture isn't taken before it (20 December: the sleeper at Preston with and without its glow, by
   *  when the map came). */
  get glowDue(): boolean {
    if (!(this.u.uTownOn.value > 0) || (lightsSettled() && !nightLights())) return false;
    return !nightLights() || Math.abs(this.lat - this.glowAt.lat) > 0.02 || Math.abs(this.lon - this.glowAt.lon) > 0.03;
  }

  /** Where the passenger is (the sun is for there from the next setClock). */
  setPlace(lat: number, lon: number): void { this.lat = lat; this.lon = lon; }

  /** The weather's cloud cover, 0 clear to 1 overcast: greys the sky, hides the sun and thickens the clouds. */
  setCloud(cloud: number): void { this.cloud = Math.max(0, Math.min(1, cloud)); this.recolour(); }

  /** The dome's colours from the daylight and the cloud: blue by day, grey under cloud, a warm glow low round the
   *  sun at dusk, deep blue at night. Colours from the --map-sky-* tokens. */
  private recolour(): void {
    const c = this.cloud, dl = this.daylight, night = 1 - Math.min(1, dl * 1.25), dusk = Math.max(0, 1 - Math.abs(dl - 0.3) / 0.3) * (1 - c * 0.75);
    const zg = mapColor('sky-zenith-grey', '#8d97a3'), hg = mapColor('sky-horizon-grey', '#b9bec3');
    const zn = mapColor('sky-zenith-night', '#0a1022'), hn = mapColor('sky-horizon-night', '#1c2232'), dg = mapColor('sky-glow-dusk', '#ff9a5a');
    this.u.zenith.value.copy(this.base.zenith).lerp(zg, c * 0.92).lerp(zn, night);
    this.u.horizon.value.copy(this.base.horizon).lerp(hg, c * 0.85).lerp(hn, night).lerp(dg, dusk * 0.28);
    // (gone once the sun is well down, from 4 to 12 degrees under: it was kept all night towards the sun under the
    // horizon, a warm band low in the sky till dawn, a dusk that never ended; area review, 20 December)
    const twi = Math.min(1, Math.max(0, (this.dir.y + 0.21) / 0.14));
    this.u.glow.value.copy(this.base.glow).lerp(dg, Math.min(1, night + dusk)).multiplyScalar((1 - c * 0.85) * twi * twi);
    // (the haze over the land glows towards the sun as the sky does, src/render/materials.ts weathered)
    SURFACE.skyGlow.value.copy(this.u.glow.value); SURFACE.sunDir.value.copy(this.dir);
    this.u.disc.value = 1 - Math.min(1, Math.max(0, (c - 0.35) / 0.4));
    // the sun's own colour: warmer as it nears the horizon (through more air), white-gold high up
    const low = 1 - Math.min(1, Math.max(0, this.dir.y / 0.35));
    this.u.sun.value.copy(mapColor('sun', '#fff4dc')).lerp(dg, low * low * 0.45);
    this.cloudMat.opacity = 0.5 + 0.45 * c;
    this.cloudMat.color.copy(mapColor('cloud', '#ffffff')).lerp(mapColor('cloud-grey', '#a9b0b8'), c * 0.8).lerp(dg, dusk * 0.35).multiplyScalar(0.12 + 0.88 * Math.min(1, dl * 1.4));
    this.clouds.count = Math.round(this.puffs.length * (0.3 + 0.7 * c));
    // the towns' glow: from just after sunset, all of it by the end of civil twilight
    const lights = Math.min(1, Math.max(0, (0.02 - this.dir.y) / 0.125));
    this.u.uTownOn.value = lights; this.u.uTownCloud.value = c;
    // sunbeams: a low sun, from just under the horizon to about 12 degrees up, strongest through broken cloud, a little
    // even in a clear sky's haze, none under a full deck
    const el = this.dir.y, sm = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    SURFACE.rays.value = sm(-0.05, 0.0, el) * (1 - sm(0.1, 0.22, el)) * (0.3 + 0.7 * sm(0.15, 0.35, c)) * (1 - sm(0.8, 0.95, c));
    if (lights > 0 && nightLights() && (Math.abs(this.lat - this.glowAt.lat) > 0.02 || Math.abs(this.lon - this.glowAt.lon) > 0.03)) {
      const g = glowAround(this.lat, this.lon, this.u.uTown.value);
      if (g.ok) { this.glowAt = { lat: this.lat, lon: this.lon }; this.skyLit = g.overhead; }
    }
    // the stars: from the end of civil twilight (the sun 6 degrees down) to all of them by astronomical (18 down), the
    // faintest coming out last; gone behind cloud
    const dark = Math.min(1, Math.max(0, (-this.dir.y - 0.105) / 0.204));
    // a town's glow overhead washes out the faint ones: a city centre shows only the brightest few
    // the moon: pale by day, bright by night, gone behind cloud as the sun is; when it's up and full it washes out the
    // faint stars as a town does
    const moonUp = Math.min(1, Math.max(0, (this.u.uMoonDir.value.y + 0.02) / 0.1));
    this.u.uMoonOn.value = this.u.disc.value * (0.3 + 0.7 * Math.min(1, Math.max(0, (0.05 - this.dir.y) / 0.15)));
    const moonLight = moonUp * this.moonLit * this.u.disc.value;
    this.starU.uStars.value = dark * Math.pow(1 - c, 1.5) * (1 - 0.4 * this.skyLit) * (1 - 0.25 * moonLight);
    this.starU.uLimit.value = (1.5 + 4 * dark) - 3.2 * this.skyLit - 1.8 * moonLight;
    if (this.starU.uStars.value > 0.01 && !this.starsAsked) this.loadStars();
    if (this.stars) this.stars.visible = this.starU.uStars.value > 0.01 && this.dome.visible;
  }

  /** The catalogue's stars as points on the dome (unit vectors on the celestial sphere; the turn puts them in the sky). */
  private loadStars(): void {
    this.starsAsked = true;
    void import('../data/stars.json').then(({ default: data }) => {
      const a = data.stars as number[], n = a.length / 4, pos = new Float32Array(n * 3), mag = new Float32Array(n), bv = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const ra = a[i * 4]! * Math.PI / 180, dec = a[i * 4 + 1]! * Math.PI / 180;
        pos[i * 3] = Math.cos(dec) * Math.cos(ra); pos[i * 3 + 1] = Math.cos(dec) * Math.sin(ra); pos[i * 3 + 2] = Math.sin(dec);
        mag[i] = a[i * 4 + 2]!; bv[i] = a[i * 4 + 3]!;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aMag', new THREE.BufferAttribute(mag, 1)); g.setAttribute('aBv', new THREE.BufferAttribute(bv, 1));
      const mat = new THREE.ShaderMaterial({
        uniforms: this.starU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
        vertexShader: `uniform float uLimit; uniform float uPx; attribute float aMag; attribute float aBv; varying float vB; varying float vBv;
          void main(){
            // how bright it looks: the eye squeezes the magnitudes' range, the faintest fading out at the night's limit
            vB = clamp(1.0 - (aMag + 1.0) / 7.5, 0.08, 1.0) * smoothstep(uLimit + 0.2, uLimit - 0.6, aMag); vBv = aBv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            gl_PointSize = (1.3 + 2.2 * vB * vB) * uPx;
          }`,
        fragmentShader: `uniform float uStars; uniform vec3 uBlue; uniform vec3 uWhite; uniform vec3 uRed; varying float vB; varying float vBv;
          void main(){
            float r = length(gl_PointCoord - 0.5), a = smoothstep(0.5, 0.12, r);
            vec3 c = vBv < 0.4 ? mix(uBlue, uWhite, smoothstep(-0.3, 0.4, vBv)) : mix(uWhite, uRed, smoothstep(0.4, 1.6, vBv));
            gl_FragColor = vec4(c * vB * a * uStars, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      });
      this.stars = new THREE.Points(g, mat);
      this.stars.matrixAutoUpdate = false; this.stars.frustumCulled = false; this.stars.renderOrder = -9.5;
      // (their size in the device's pixels, as the renderer draws them)
      this.stars.onBeforeRender = renderer => { this.starU.uPx.value = renderer.getPixelRatio(); };
      this.dome.add(this.stars); this.turnStars(); this.recolour();
    });
  }

  /** Turn the stars with the sky: the celestial sphere (x to the equinox, z to the pole) into the game's axes (x east, y
   *  up, z south) by the local sidereal angle and the latitude, on the dome a little inside its radius. */
  private turnStars(): void {
    if (!this.stars) return;
    const L = siderealAngle(this.date, this.utc, this.lon), p = this.lat * Math.PI / 180;
    const cL = Math.cos(L), sL = Math.sin(L), cp = Math.cos(p), sp = Math.sin(p), r = DOME * 0.95;
    this.turn.set(
      -sL * r, cL * r, 0, 0,
      cL * cp * r, sL * cp * r, sp * r, 0,
      cL * sp * r, sL * sp * r, -cp * r, 0,
      0, 0, 0, 1);
    this.stars.matrix.copy(this.turn); this.stars.matrixWorldNeedsUpdate = true;
  }


  /** Shown or not: deep in a tunnel, where the world is hidden too, the dome and the clouds go and the tunnel's dark
   *  background shows through the windows (they're drawn without fog, so they'd otherwise fill a window with daylight). */
  set shown(v: boolean) { this.dome.visible = v; this.clouds.visible = v; }

  /** Follow the camera; the clouds drift east a few metres a second. */
  update(camera: THREE.Camera, dt: number): void {
    this.dome.position.copy(camera.position);
    SURFACE.rayOff.value = (SURFACE.rayOff.value + dt * 0.004) % 1000;
    this.drift = (this.drift + dt * 5) % CLOUD_SPREAD;
    const half = CLOUD_SPREAD / 2;
    for (let i = 0; i < this.puffs.length; i++) {
      const pf = this.puffs[i]!;
      let x = pf.x + this.drift; if (x > half) x -= CLOUD_SPREAD;
      this.p.set(camera.position.x + x, pf.y, camera.position.z + pf.z); this.s.set(pf.w, 1, pf.d);
      this.m.compose(this.p, this.q, this.s); this.clouds.setMatrixAt(i, this.m);
    }
    this.clouds.instanceMatrix.needsUpdate = true;
  }
}
