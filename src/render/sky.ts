// The sky: where the sun is for the route's date, clock and place (the NOAA approximation, good to a fraction of a
// degree), a dome that follows the camera with a zenith-to-horizon gradient and a warm glow round the sun, its small
// soft disc and corona (warmer low down),
// and a layer of soft clouds drifting overhead. Late November, mid-morning in Stockport: a low sun in the south-south-
// east, about ten degrees up. Drawn, so nothing here changes the journey. Colours from the --map-* tokens.
import * as THREE from 'three';
import { mapColor } from './palette.ts';

const DOME = 8000;           // inside the camera's far plane (9000), beyond the fog's far edge
const CLOUD_Y = 1100, CLOUD_SPREAD = 14000, CLOUDS = 46;

/** The UK's clocks: GMT, or BST (an hour on) from the last Sunday of March to the last Sunday of October. */
function ukOffsetHours(y: number, m: number, d: number): number {
  const lastSun = (month: number) => { const last = new Date(Date.UTC(y, month + 1, 0)); return last.getUTCDate() - last.getUTCDay(); };
  const md = m * 100 + d, start = 2 * 100 + lastSun(2), end = 9 * 100 + lastSun(9);
  return md >= start && md < end ? 1 : 0;
}

/** The sun's direction (unit vector, x east, y up, z south) for an ISO date, local clock seconds and a place. */
export function sunDirection(date: string, clock: number, lat: number, lon: number, out = new THREE.Vector3()): THREE.Vector3 {
  const [y = 2026, mo = 1, d = 1] = date.split('-').map(Number);
  const utcH = clock / 3600 - ukOffsetHours(y, mo - 1, d);
  const n = Math.floor((Date.UTC(y, mo - 1, d) - Date.UTC(y, 0, 0)) / 86400000);
  const g = (2 * Math.PI / 365) * (n - 1 + (utcH - 12) / 24);
  const eqt = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const tst = utcH * 60 + eqt + 4 * lon, ha = (tst / 4 - 180) * Math.PI / 180, phi = lat * Math.PI / 180;
  const cosZ = Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(ha);
  const el = Math.asin(Math.max(-1, Math.min(1, cosZ)));
  const az = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(phi) - Math.tan(decl) * Math.cos(phi)) + Math.PI;   // from north, clockwise
  return out.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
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
  private u: { zenith: { value: THREE.Color }; horizon: { value: THREE.Color }; glow: { value: THREE.Color }; sun: { value: THREE.Color }; sunDir: { value: THREE.Vector3 }; disc: { value: number } };
  /** The clear day's colours, and the weather's cloud cover (setCloud), greying the sky and hiding the sun. */
  private base!: { zenith: THREE.Color; horizon: THREE.Color; glow: THREE.Color };
  private cloud = 0;
  private puffs: { x: number; y: number; z: number; w: number; d: number }[] = [];
  private drift = 0; private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private p = new THREE.Vector3(); private s = new THREE.Vector3();
  private cloudMat: THREE.MeshBasicMaterial;

  constructor(scene: THREE.Scene, private date: string, private lat: number, private lon: number) {
    this.u = { zenith: { value: mapColor('sky-zenith', '#5f8fd0').clone() }, horizon: { value: mapColor('sky-horizon', '#d9e3ea').clone() },
      glow: { value: mapColor('sky-glow', '#ffe2b0').clone() }, sun: { value: mapColor('sun', '#fff4dc').clone() }, sunDir: { value: this.dir }, disc: { value: 1 } };
    this.base = { zenith: this.u.zenith.value.clone(), horizon: this.u.horizon.value.clone(), glow: this.u.glow.value.clone() };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u, side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 zenith; uniform vec3 horizon; uniform vec3 glow; uniform vec3 sun; uniform vec3 sunDir; uniform float disc; varying vec3 vDir;
        void main(){
          vec3 d = normalize(vDir); float h = d.y;
          vec3 col = mix(horizon, zenith, pow(clamp(h, 0.0, 1.0), 0.55));
          col = mix(col, horizon * 0.82, clamp(-h * 6.0, 0.0, 1.0));
          float s = max(dot(d, sunDir), 0.0);
          // a broad warm brightening of the sky towards the sun, kept gentle so it doesn't blow out to a white circle
          col += glow * (pow(s, 6.0) * 0.14 + pow(s, 40.0) * 0.1) * (1.0 - 0.5 * clamp(h, 0.0, 1.0));
          // the sun: a small disc a little over its real half a degree across, a soft edge, and a corona fading out over
          // a few degrees round it, warmer the lower it is; bright, but not the blown-out white circle a 3x disc was
          col += sun * (pow(s, 2200.0) * 0.45 + pow(s, 300.0) * 0.12) * disc;
          col = mix(col, sun * 1.4, smoothstep(0.99988, 0.99994, s) * disc);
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
    sunDirection(this.date, clock, this.lat, this.lon, this.dir);
    this.daylight = Math.max(0, Math.min(1, (this.dir.y + 0.08) / 0.25));
    this.recolour();
  }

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
    this.u.glow.value.copy(this.base.glow).lerp(dg, Math.min(1, night + dusk)).multiplyScalar(1 - c * 0.85);
    this.u.disc.value = 1 - Math.min(1, Math.max(0, (c - 0.35) / 0.4));
    // the sun's own colour: warmer as it nears the horizon (through more air), white-gold high up
    const low = 1 - Math.min(1, Math.max(0, this.dir.y / 0.35));
    this.u.sun.value.copy(mapColor('sun', '#fff4dc')).lerp(dg, low * low * 0.45);
    this.cloudMat.opacity = 0.5 + 0.45 * c;
    this.cloudMat.color.copy(mapColor('cloud', '#ffffff')).lerp(mapColor('cloud-grey', '#a9b0b8'), c * 0.8).lerp(dg, dusk * 0.35).multiplyScalar(0.12 + 0.88 * Math.min(1, dl * 1.4));
    this.clouds.count = Math.round(this.puffs.length * (0.3 + 0.7 * c));
  }

  /** Follow the camera; the clouds drift east a few metres a second. */
  update(camera: THREE.Camera, dt: number): void {
    this.dome.position.copy(camera.position);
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
