// Street lamps along OSM's streets near the line (the world squares' street lines, src/render/world/tiles.ts): a column
// with its arm reaching over the road every LAMP_STEP m, staggered side to side on a wide road, one side of a narrow one;
// none on a footpath or right by the track. One instanced mesh a square for the columns (their heads glow warm through
// the scene's NIGHT, warm rather than white, with a soft halo round each from src/render/materials.ts) and one for the
// pools of light they throw on the road, shown only after dark: a smooth falloff worked out per pixel, so a pool is a
// soft wash of light that fades to nothing, never a flat disc or a polygon. Where each stands is
// a guess along the real street (OSM maps few lamps here): a stand-in, as docs/DATA.md says.
import * as THREE from 'three';
import { mapColor } from '../palette.ts';
import { AIR, NIGHT } from '../scene.ts';
import { halos } from '../materials.ts';
import type { Cover } from './tiles.ts';

const LAMP_STEP = 34;      // m between lamps along a street
const MIN_WIDTH = 4;       // m: narrower is a path or a lane, left unlit
const LINE_CLEAR = 14;     // m: none this near the line
const HEIGHT = 7;          // m: a column's height
const POOL = 8;            // m: the radius of the light on the road
const LAMP_FAR = 600;      // m: by day, a square's columns aren't drawn from further off than this

export interface LampGround { heightAt(x: number, z: number): number; rail: { distance(x: number, z: number): number } }

/** A lamp column along +x from its foot: the column, the arm out over the road (+x), the lantern under its end (glow 1). */
function columnGeometry(): THREE.BufferGeometry {
  const pos: number[] = [], glow: number[] = [], idx: number[] = [];
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, gl: number) => {
    const b = pos.length / 3;
    for (const [x, y, z] of [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]) { pos.push(x!, y!, z!); glow.push(gl); }
    for (const f of [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6], [1, 2, 6, 5], [0, 4, 7, 3]]) idx.push(b + f[0]!, b + f[1]!, b + f[2]!, b + f[0]!, b + f[2]!, b + f[3]!);
  };
  box(-0.09, 0.09, 0, HEIGHT, -0.09, 0.09, 0);               // the column
  box(0, 1.3, HEIGHT - 0.12, HEIGHT, -0.05, 0.05, 0);         // the arm
  box(0.9, 1.7, HEIGHT - 0.38, HEIGHT - 0.06, -0.22, 0.22, 1); // the lantern
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('glow', new THREE.Float32BufferAttribute(glow, 1));
  g.setIndex(idx); const flat = g.toNonIndexed(); flat.computeVertexNormals(); return flat;
}

/** The lamps' shared geometry and materials; `build` makes a square's meshes. */
export class Lamps {
  private column = columnGeometry();
  /** The pool: a square over the road under the lantern; its light falls off smoothly from the middle (in the shader). */
  private pool = (() => { const g = new THREE.PlaneGeometry(POOL * 2, POOL * 2); g.rotateX(-Math.PI / 2); return g; })();
  readonly columnMat: THREE.MeshLambertMaterial;
  readonly poolMat: THREE.ShaderMaterial;
  constructor(private reach: number) {
    this.columnMat = new THREE.MeshLambertMaterial({ color: mapColor('street-lamp', '#5a5f63') });
    const uGlow = { value: mapColor('street-lamp-glow', '#ffb85c') };
    this.columnMat.onBeforeCompile = s => {
      s.uniforms.uGlow = uGlow; s.uniforms.uNight = NIGHT;
      s.vertexShader = 'attribute float glow;\nvarying float vGlow;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;');
      s.fragmentShader = 'varying float vGlow;\nuniform vec3 uGlow;\nuniform float uNight;\n' + s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += uGlow * vGlow * (0.05 + uNight * 1.6);');
    };
    this.columnMat.customProgramCacheKey = () => 'street-lamp';
    // the pool: an inverse-square-ish falloff (bright under the lamp, a long soft tail), fading to nothing by POOL
    this.poolMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      uniforms: { uGlow: uGlow, uNight: NIGHT, uAir: AIR },
      vertexShader: `uniform vec3 uAir; varying vec2 vP; varying float vF; void main(){ vP = position.xz / ${POOL.toFixed(1)}; vec4 c = modelViewMatrix * instanceMatrix * vec4(position, 1.0); vF = 1.0 - smoothstep(uAir.x, uAir.y, -c.z); gl_Position = projectionMatrix * c; }`,
      fragmentShader: `uniform vec3 uGlow; uniform float uNight; varying vec2 vP; varying float vF;
        void main(){ float r2 = dot(vP, vP); float a = (1.0 / (1.0 + 9.0 * r2) - 0.1) / 0.9 * (1.0 - smoothstep(0.55, 1.0, r2));
          if (a <= 0.002) discard; gl_FragColor = vec4(uGlow * a * 0.32 * uNight * vF, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
  }

  /** A square's lamps (and their pools), or null where it has no lit street near the line. */
  build(cover: Cover[], h: LampGround): THREE.InstancedMesh[] | null {
    const at: number[] = [];   // x, y, z, yaw (the arm's way)
    for (const c of cover) {
      if (c.cls !== 'r' || c.w < MIN_WIDTH) continue;
      const p = c.pts, off = c.w / 2 + 0.6, wide = c.w >= 7;
      let carry = LAMP_STEP * 0.5, n = 0;
      for (let k = 2; k < p.length; k += 2) {
        const ax = p[k - 2]!, az = p[k - 1]!, ex = p[k]! - ax, ez = p[k + 1]! - az, L = Math.hypot(ex, ez); if (L < 0.1) continue;
        const ux = ex / L, uz = ez / L;
        for (let s = carry; s < L; s += LAMP_STEP, n++) {
          const side = wide && n % 2 ? -1 : 1, x = ax + ux * s - uz * off * side, z = az + uz * s + ux * off * side;
          const d = h.rail.distance(x, z); if (d < LINE_CLEAR || d > this.reach) continue;
          // the arm reaches back over the road: towards (uz, -ux) * side
          at.push(x, h.heightAt(x, z), z, Math.atan2(-ux * side, uz * side));
        }
        carry = (carry - L) % LAMP_STEP; if (carry < 0) carry += LAMP_STEP;
      }
    }
    const n = at.length / 4; if (!n) return null;
    const cols = new THREE.InstancedMesh(this.column, this.columnMat, n), pools = new THREE.InstancedMesh(this.pool, this.poolMat, n);
    cols.name = 'street-lamps'; pools.name = 'lamp-pools';
    for (let k = 0; k < n; k++) {
      const x = at[k * 4]!, y = at[k * 4 + 1]!, z = at[k * 4 + 2]!, yaw = at[k * 4 + 3]!;
      Q.setFromAxisAngle(UP, yaw); V.set(x, y - 0.2, z); M.compose(V, Q, ONE); cols.setMatrixAt(k, M);
      // the pool under the lantern, out over the road
      V.set(x + Math.cos(yaw) * 1.3, y + 0.12, z - Math.sin(yaw) * 1.3); M.compose(V, Q, ONE); pools.setMatrixAt(k, M);
    }
    for (const m of [cols, pools]) { m.matrixAutoUpdate = false; m.computeBoundingSphere(); }
    pools.visible = false; pools.renderOrder = 2;
    // a halo round each lantern, under the end of its arm
    const heads = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) { const x = at[k * 4]!, y = at[k * 4 + 1]!, z = at[k * 4 + 2]!, yaw = at[k * 4 + 3]!; heads.set([x + Math.cos(yaw) * 1.3, y + HEIGHT - 0.45, z - Math.sin(yaw) * 1.3], k * 3); }
    const glow = halos(heads, 2.6);
    return glow ? [cols, pools, glow] : [cols, pools];
  }
  /** After dark, the pools on; by day a square's columns only within LAMP_FAR (`dist`, m from the camera to the
   *  square), being a few pixels thin beyond, while after dark their lanterns glow from any distance. Call now and
   *  then (cheap). */
  night(meshes: Iterable<THREE.Object3D>, dist = 0): void {
    const on = NIGHT.value > 0.05;
    for (const m of meshes) if (m.name === 'lamp-pools' || m.name === 'halos') m.visible = on; else if (m.name === 'street-lamps') m.visible = on || dist < LAMP_FAR;
  }
}
const Q = new THREE.Quaternion(), V = new THREE.Vector3(), M = new THREE.Matrix4(), ONE = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0);
