// The real surroundings: every building from OpenStreetMap where it stands, at its real height, with its real roof, the
// trees the LIDAR shows, hedges, and the ground's cover (parks, fields, water, yards, streets), from the kilometre squares
// tools/osm-to-world.mjs writes into src/data/world/. Adapted from The Commute's: everything stands where it's surveyed,
// on the real ground (src/render/terrain.ts), nothing moved round the line.
// - A square is fetched as the train comes near (src/render/world.ts says which), placed once the fine ground under it
//   is in, and dropped once far behind. Each building stands on the lowest ground along its walls.
// - Left out: anything within RAIL_CLEAR of the line (the station's own sheds and canopies are the line's to draw, and
//   nothing may stand on the track).
// - Drawn in CHUNK m chunks, each kind of building as src/render/world/dress.ts draws it: near the train each chunk in
//   full (walls, roofs, chimney stacks and pots, bay windows, the hedges; its cells' trees in full with their trunks,
//   one set of meshes a chunk, the roundest crowns on High only within TREE_FINE); further off one mesh a square for
//   the chunks not in full, the buildings within LINE_NEAR of the line still with their real roofs (what's seen from
//   the train), the rest as blocks, and one set of far trees a square: every tree within FAR_TREES_ALL (on Low only in
//   the chunks in full), only the big ones beyond. Few draw calls, each frustum culled by its own bounds.
// - The skyline: every square, fetched in the background, gives its tall buildings as plain blocks, kept for the horizon
//   (Manchester's towers seen from the line) while the square itself isn't in.
// - The ground's cover is painted into texture layers the terrain's material mixes in (coverPatch).
// The tiles' format is src/render/world/tiles.ts; the façades (windows, doors, curtain walls) src/render/world/facade.ts.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mapColor } from './palette.ts';
import type { Heights } from './terrain.ts';
import skipJson from '../data/world/skip.json';
import { toXZ } from '../sim/geo.ts';
import type { LatLon } from '../sim/types.ts';
import type { BuildStyle } from '../sim/packs.ts';
import { clumps, soften, weathered } from './materials.ts';
import { FILL, UNEXPOSE } from './scene.ts';
import { foliageAt, type Foliage } from '../sim/foliage.ts';
import { fieldPaint, groundColours, landLookup } from './land.ts';
import type { FieldKind } from '../sim/land.ts';
import { corners, decodeWorld, riseOf, SQUARE, type Cover, type Hedge, type Piece, type WorldSquare } from './world/tiles.ts';
import { facadeMaterial } from './world/facade.ts';
import { Builder } from './world/builder.ts';
import { BRITISH, drawChimney, drawPiece, hash, palette, type HouseStyle, type Placed } from './world/dress.ts';
import { Lamps } from './world/lamps.ts';
import { crownOf, lobedCrown, pickSpecies, pineCrown, SHAPES, SP, tieredCone, TREES_GB, type TreeStyle } from './trees.ts';
import { inside } from './canopy-rule.ts';
import { underLine } from './world/under.ts';
import { bridgeKind, drawBridge } from './world/bridges.ts';
import { deckLevel, drawPier, inRing as inPierRing, pierRing } from './world/piers.ts';
import { CrossingKit, crossingKit, registerKit } from './junctions.ts';
import { BOUNDS_GB, RAIL_FENCE, RAIL_NEAR, cutGaps, gatesToBounds, resolveKind, ruleBounds, type BoundStyle } from './world/bounds.ts';

export { corners, decodeWorld, riseOf, SQUARE };
export type { Cover, Hedge, Piece, WorldSquare };

const CHUNK = 500, CELL = CHUNK / 2;
const TREE_REACH = { high: 220, low: 220 };   // m from the camera: trees drawn in full, by cell
const TREE_FINE = 100;    // m: on High the near crowns are rounder within this
const RAIL_CLEAR = 8;     // m: nothing stands within this of the line (one track's middle; the others lie within it)
const TREE_CLEAR = 5;     // m: no trunk stands within this of the line
const CROWN_CLEAR = 3.4;  // m: no crown reaches within this of the line (the train's half width and a little); a wider crown is trimmed to fit
const SMALL = 150;        // m²: on Low, a building smaller than this (a house, a garage) beyond LINE_NEAR is left out far off
const TALL = 18;          // m: a building this tall (walls) or more stands in the skyline
const LINE_NEAR = 420;    // m: buildings this near the line keep their real roofs far off (on Low too)
const BOUND_REACH = { high: 360, low: 160 };   // m from the line: fences, walls and gardens drawn this near (by rule and mapped)
/** The kinds of boundary a chunk draws (BoundKind, src/render/world/bounds.ts), by their place here; on Low only the
 *  solid ones (no posts). */
const BOUND_KINDS = 'dsbnrpjlfciktyv', BOUND_LOW = 'dsbnrpjik';
const BAYS_NEAR = 20;      // m from the line: a close-board fence this near is drawn bay by bay with its posts (on High)
const BOUND = 8;          // numbers a placed boundary segment: x, z at each end, ground y at each end, height, kind
const LAMP_REACH = { high: 320, low: 220 };   // m from the line: street lamps along the streets this near
const BIG_TREE = 4;       // m spread: only clumps this wide or wider are drawn far off (on Low beyond the near chunks)
const FAR_TREES_MID = 650;  // m from the camera to a chunk's edge: beyond FAR_TREES_ALL only clumps BIG_TREE wide, beyond this only those three times as wide
const LOW_FULL = 420;       // m: on Low the chunks drawn in full (src/render/world.ts REACH.low.near), whose small trees are drawn
const FAR_TREES_END = 2000; // m from the camera to a chunk's edge: beyond it a tree is a pixel or two across and isn't drawn
const FAR_TREES_ALL = 350; // m from the camera to a chunk's edge: on High every far tree within it, only the big ones beyond
const CONIFER = 0.14;     // the share of trees that are conifers in the lowlands where no style pack says (neither the LIDAR nor the canopy map tells them apart)
/** The share of conifers by the ground's height above the datum, by rule everywhere: the region's lowland share (its
 *  style pack's `trees.conifer`) to 600 m, rising to 0.85 by 1,400 m (the spruce and larch of the montane and subalpine
 *  belts, in the Alps or anywhere as high). */
const coniferShare = (y: number, low = CONIFER): number => low + (Math.max(low, 0.85) - low) * Math.min(1, Math.max(0, (y - 600) / 800));
const WALL_STEP = 8;      // metres between the ground's heights read along a wall

/** A chunk of a square: its pieces, chimneys (x, ground, z, height, half width each), trees (TREE numbers each) and
 * hedges (HEDGE numbers each), its far meshes, and its meshes in full while the train's near. */
interface Chunk {
  x: number; z: number; list: Placed[]; chimneys: number[]; cells: TreeCell[]; hedges: number[]; bounds: number[]; vines: number[]; far: THREE.BufferGeometry | null; full: THREE.Object3D[] | null;
  /** Its cells' trees in full (those in reach), and what they were made for. */
  nearTrees: THREE.Object3D[]; nearKey: string;
}
/** A quarter of a chunk, CELL m across from (x, z): its trees, and their meshes in full while the train's near. */
interface TreeCell { x: number; z: number; trees: number[]; full: boolean; fine: boolean }
/** A square: its chunks, its lamps, and its far trees (the list for the whole square, made again when its chunks'
 *  cells or distance bands change: farKey says what it was made for; drawn with its FAR_GROUP's, farTreeGroups). */
interface Square { key: string; chunks: Chunk[]; lamps: THREE.InstancedMesh[]; under: THREE.Mesh[]; bridges: THREE.BufferGeometry | null; crossings: CrossingKit | null; farList: number[]; farKey: string; farBuildings: THREE.Mesh | null; farBKey: string }
/** Squares a side whose far trees are one set of meshes (2 km across: a few draw calls for the far trees in view,
 *  each set still small enough for the frustum to cull those behind). */
const FAR_GROUP = 2;
const farGroupOf = (key: string) => { const [i, j] = key.split('_').map(Number) as [number, number]; return `${Math.floor(i / FAR_GROUP)}_${Math.floor(j / FAR_GROUP)}`; };
/** The trees as placed: x, ground y, z, height, spread, lightness, species (SP, src/render/trees.ts; plus STANDARD for a
 *  tree standing in a hedge). */
const TREE = 7;
const STANDARD = 16;      // added to a tree's species: it stands in a hedge, its crown starting clear above it
const WATER_TREE = 18;    // m from mapped water: a broadleaf this near is a willow more often than not
const UNDER = 10;         // m spread: a clump this wide (a wood) has an understorey shrub at its edge, near and on High
/** The hedges as placed: x, z at each end, ground y at each end, height. */
const HEDGE = 7, HEDGE_STEP = 10, HEDGE_WIDTH = 1.3;
/** On Low the hedges as longer boxes, only so far from the line, and in the chunk's boundary mesh (no draw of their own):
 *  a phone's fields hedged as a desktop's are, for a few triangles. */
const HEDGE_STEP_LOW = 25, HEDGE_REACH_LOW = 250;
/** A vineyard's rows (VINE numbers each: x, z at each end, ground y at each end), on Low only within so many m of the line. */
const VINE = 6, VINE_REACH_LOW = 120;

/** The real buildings, trees, hedges and cover, as the page draws them. */
export class BuildingsLayer {
  /** The passenger's line runs on the roads (a bus or a tram): the map's road bridges it runs along are drawn. */
  onRoads = false;
  readonly group = new THREE.Group();
  readonly material = weathered(facadeMaterial());
  /** Leafy crowns, smooth and lit from above: a little darker underneath (crownMaterial). */
  /** How far the small far trees are drawn (FAR_TREES_ALL; on Low, as far as the chunks are drawn in full): fadeCrowns. */
  private fadeAll = { value: FAR_TREES_ALL };
  private leaves = fadeCrowns(weathered(soften(clumps(crownMaterial()), 0.5, 0.25)), this.fadeAll);
  private hedgeMat = weathered(soften(clumps(new THREE.MeshLambertMaterial({ vertexColors: true }), 1.6, 0.22), 0.3, 0.2));
  /** A bare tree's crown: its branches near (branchGeometry), and round them a soft haze of twigs, see-through at its
   * edge and denser and darker to its middle (twigMaterial); far off only the haze, a soft blob. */
  // the twigs' haze stays out of the weather: snow lies on the branches (their material is weathered), and a bare crown
  // in snow stays a warm grey-brown haze rather than going white over its whole face
  private twigs = fadeCrowns(twigMaterial(), this.fadeAll);
  private branch = weathered(new THREE.MeshLambertMaterial({ color: mapColor('branch', '#4e443d') }));
  private branches = branchGeometry();
  private haze = smooth(new THREE.IcosahedronGeometry(1, 0), 0.06); private hazeFar = smooth(new THREE.OctahedronGeometry(1.1, 0), 0.04);
  private bark = new THREE.MeshLambertMaterial({ color: mapColor('trunk', '#5e4636') });
  /** The broadleaves' and pines' crowns: a clump of lobes (src/render/trees.ts), finer near on High, a few faces
   *  far off; the spruces' and larches' in tiers. Every species is a scale and colour of these. Each costs what the
   *  single ball it replaced did: 80 faces near (four lobes of 20), 320 near on High, 16 far off (two of 8). */
  private crown = lobedCrown(3, 0, 7); private crownFine = this.crown; private plain = lobedCrown(1, 0, 11, true);
  private cone = tieredCone(8); private coneFar = tieredCone(5, true);
  /** A Scots pine's crown: flattened lobes stacked up the top of its trunk, sky between them (pineCrown). */
  private pine = pineCrown(false);
  private larchBare = mapColor('leaf-bare', '#7d7168').clone().lerp(mapColor('trunk', '#56473b'), 0.5);
  private trunk = (() => { const g = new THREE.CylinderGeometry(0.22, 0.32, 1, 5, 1, true); g.translate(0, 0.5, 0); return g; })();
  private leafA = mapColor('leaf', '#646f45'); private leafHedge = mapColor('leaf-hedge', '#3f5a36'); private leafEver = mapColor('leaf-ever', '#2e4632');
  private leafBare = mapColor('leaf-bare', '#7d7168'); private leafBronze = mapColor('leaf-bronze', '#88714f'); private leafRust = mapColor('leaf-rust', '#7d5a40');
  private vineLeaf = mapColor('vine-leaf', '#5e7a38'); private vineStake = mapColor('vine-stake', '#6b5d4c');
  private leafGold = mapColor('leaf-gold', '#9c8640'); private leafSpring = mapColor('leaf-spring', '#7a9446'); private leafSummer = mapColor('leaf-summer', '#4f6a36'); private leafMix = new THREE.Color();
  private col = palette();
  private squares = new Map<string, Square>();
  private skyline = new Map<string, THREE.Mesh | null>();
  private cover: Cover2 | null;
  private covers = new Map<string, Cover[]>();
  /** Where the train was when the near cover was last chosen (a far layer is given up by the square farthest from it). */
  private coverAt: [number, number] = [0, 0];
  private hedgeLines = new Map<string, Hedge[]>();
  /** Each square's building footprints (x, z rings), for the contact shade painted into the cover round them. */
  private footprints = new Map<string, number[][]>();
  /** The piers known so far (every square a pier touches carries it), by where it starts: its outline and, once worked
   *  out on the ground, its deck's level (src/render/world/piers.ts). */
  private piers = new Map<string, { ring: number[]; deck: number; owner?: string }>();
  private keySet: Set<string> | null = null;
  /** What was read and what was left out, for the checks. */
  readonly counts = { pieces: 0, left: 0, trees: 0, treesLeft: 0 };
  /** The street lamps (one mesh a square for the columns, one for their pools of light at night). */
  private lamps: Lamps;
  /** m from the camera that trees are drawn in full. */
  private treeReach: number;

  /** Points inside buildings the line draws itself (src/data/world/skip.json): a piece holding one isn't drawn. */
  private skip: [number, number][];
  /** The region's house details at a point (from its style pack, src/sim/packs.ts BuildStyle), by 5 km square; Britain's
   *  where no packs are given. */
  private houseStyles = new Map<string, HouseStyle>();
  private houseAt(x: number, z: number): HouseStyle {
    if (!this.styleAt) return BRITISH;
    const k = `${Math.floor(x / 5000)}_${Math.floor(z / 5000)}`; let st = this.houseStyles.get(k);
    if (!st) { const b = this.styleAt(x, z); st = { stacks: b.chimneys === 'stacks', bays: !!b.bays }; this.houseStyles.set(k, st); }
    return st;
  }
  /** The leaves where a tree stands (src/sim/foliage.ts): by the date, its latitude and its height. */
  private lat0 = 53.4;
  /** The land at a point (src/render/land.ts): the region's grass and its fields this month, by 5 km square. */
  private landAt: ReturnType<typeof landLookup>;
  private foliage(z: number, y: number): Foliage { return foliageAt(this.date, this.lat0 - z / 111320, y); }
  /** The region's trees at a point (its style pack's `trees`: the lowland share of conifers and of broadleaves that keep
   *  their leaves in winter, and each one's mix of species), by 5 km square. */
  private treeStyles = new Map<string, TreeStyle>();
  private treeAt(x: number, z: number): TreeStyle {
    const k = `${Math.floor(x / 5000)}_${Math.floor(z / 5000)}`; let st = this.treeStyles.get(k);
    if (!st) { const t = this.styleAt?.(x, z).trees; st = { conifer: t?.conifer ?? CONIFER, evergreen: t?.evergreen ?? 0, broad: t?.broad ?? TREES_GB.broad, conifers: t?.conifers ?? TREES_GB.conifers }; this.treeStyles.set(k, st); }
    return st;
  }
  constructor(private h: Heights, readonly keys: string[], terrainMaterial: THREE.MeshLambertMaterial | null, private low: boolean, origin: LatLon = { lat: 53.40545, lon: -2.163044 }, private styleAt?: (x: number, z: number) => BuildStyle, private date = '2026-11-28') {
    this.lat0 = origin.lat;
    this.landAt = landLookup(origin, date, styleAt);
    this.group.name = 'buildings';
    this.treeReach = low ? TREE_REACH.low : TREE_REACH.high;
    this.fadeAll.value = low ? LOW_FULL : FAR_TREES_ALL;
    // on High a near crown is rounder (a finer sphere), so its outline isn't a polygon against the sky
    if (!low) this.crownFine = lobedCrown(3, 1, 7);
    // on Low a bare tree's limbs are three-sided: a winter of bare trees costs little more than one in leaf
    else this.branches = branchGeometry(3);
    this.lamps = new Lamps(low ? LAMP_REACH.low : LAMP_REACH.high);
    this.skip = skipJson.skip.map(k => { const p = toXZ(k.lat, k.lon, origin); return [p.x, p.z] as [number, number]; });

    this.cover = terrainMaterial && typeof document !== 'undefined' && keys.length ? coverPatch(terrainMaterial, [...keys].sort()) : null;
  }
  /** More points inside buildings the line draws itself (the named landmarks drawn by shape on this journey's legs,
   *  src/render/landmark-shapes.ts): given before any square comes in. */
  skipAlso(points: { x: number; z: number }[]): void { for (const p of points) this.skip.push([p.x, p.z]); }
  has(key: string): boolean { return this.squares.has(key); }
  get loaded(): number { return this.squares.size; }

  /** A square's text, placed and drawn (its far meshes; the near chunks come with near()); its decoded square, for
   *  whatever else dresses it (src/render/decals.ts), or null if it was in already. */
  add(key: string, text: string | WorldSquare): WorldSquare | null {
    if (this.squares.has(key)) return null;
    const sq = typeof text === 'string' ? decodeWorld(key, text) : text;
    if (!this.skyline.has(key)) this.addSkyline(key, sq);
    const by = new Map<string, Chunk>(), chunk = (x: number, z: number) => {
      const a = Math.floor(x / CHUNK), b = Math.floor(z / CHUNK), k = `${a},${b}`;
      let c = by.get(k);
      if (!c) {
        const cells: TreeCell[] = []; for (let q = 0; q < 4; q++) cells.push({ x: a * CHUNK + (q % 2) * CELL, z: b * CHUNK + (q >> 1) * CELL, trees: [], full: false, fine: false });
        c = { x: (a + 0.5) * CHUNK, z: (b + 0.5) * CHUNK, list: [], chimneys: [], cells, hedges: [], bounds: [], vines: [], far: null, full: null, nearTrees: [], nearKey: '' }; by.set(k, c);
      }
      return c;
    };
    // the boundaries: OSM's mapped fences and walls (hedges with the hedges), and by rule the field edges nothing
    // follows and the gardens of the houses near the line (src/render/world/bounds.ts), with their sheds
    const reach = this.low ? BOUND_REACH.low : BOUND_REACH.high, bstyle = (x: number, z: number) => this.boundsAt(x, z);
    const rule = ruleBounds(sq, { styleAt: bstyle, heightAt: (x, z) => this.h.heightAt(x, z), near: (x, z) => this.h.rail.distance(x, z) < reach, rail: (x, z) => this.h.rail.distance(x, z) });
    const hedgeList: Hedge[] = [...sq.hedges], walls: { kind: string; h: number; pts: Float32Array }[] = [];
    // where the buildings are (25 m cells), to tell a garden's or a street's wall from one out in the fields
    const built = new Set<string>(); for (const q of sq.pieces) built.add(`${Math.floor(q.x / 25)},${Math.floor(q.z / 25)}`);
    const nearBuilt = (x: number, z: number) => { const a = Math.floor(x / 25), c = Math.floor(z / 25); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (built.has(`${a + i},${c + j}`)) return true; return false; };
    for (const b of [...(sq.bounds ?? []), ...rule.bounds]) {
      // a fence or wall of no stated kind by its place, never a bright continuous wall where it isn't one: beside the
      // line the railway's (a mesh fence, a concrete wall); out in the fields, away from any building, a fence is wire
      // and a wall stone (dry-stone on the uplands); among houses the region's usual (a garden's close-board, its brick)
      const mx = (b.pts[0]! + b.pts[b.pts.length - 2]!) / 2, mz = (b.pts[1]! + b.pts[b.pts.length - 1]!) / 2, st = bstyle(b.pts[0]!, b.pts[1]!);
      const generic = b.kind === 'g' || b.kind === 'w', byLine = generic && this.h.rail.distance(mx, mz) < RAIL_NEAR, open = generic && !byLine && !nearBuilt(mx, mz);
      const kind = byLine ? (b.kind === 'g' ? RAIL_FENCE : 'k')
        : open ? (b.kind === 'g' ? 'f' : st.upland?.wall && this.h.heightAt(mx, mz) >= st.upland.from ? st.upland.wall : 's')
        : resolveKind(b.kind, st, b.kind === 'w' ? this.h.heightAt(b.pts[0]!, b.pts[1]!) : undefined);
      if (kind === 'h' || kind === 'e') hedgeList.push({ h: b.h, pts: b.pts }); else walls.push({ kind, h: b.h, pts: b.pts });
    }
    // the gates and stiles on them (G lines), each in its own gap (a stile's only in a hedge: it crosses a fence or wall)
    if (sq.gates?.length) {
      const near = sq.gates.filter(g => this.h.rail.distance(g.x, g.z) < reach), { bounds: gb, gaps } = gatesToBounds(near, bstyle), walled = gaps.filter(g => !g.hedgeOnly);
      if (gaps.length) {
        const hs = hedgeList.splice(0); for (const d of hs) for (const pts of cutGaps(d.pts, gaps)) hedgeList.push({ h: d.h, pts });
        const ws = walls.splice(0); for (const w of ws) for (const pts of cutGaps(w.pts, walled)) walls.push({ kind: w.kind, h: w.h, pts });
      }
      for (const g of gb) walls.push(g);
    }
    for (const c of sq.coast ?? []) if (c.kind === 'p' || c.kind === 'q') { const k = `${Math.round(c.pts[0]!)},${Math.round(c.pts[1]!)}`; if (!this.piers.has(k)) this.piers.set(k, { ring: pierRing(c), deck: NaN }); }
    for (const q of this.placeBuildings([...sq.pieces, ...rule.sheds])) chunk(q.p.x, q.p.z).list.push(q);
    for (let k = 0; k < sq.chimneys.length; k += 4) {
      const x = sq.chimneys[k]!, z = sq.chimneys[k + 1]!;
      if (this.h.rail.distance(x, z) < RAIL_CLEAR + 4) continue;
      chunk(x, z).chimneys.push(x, this.h.heightAt(x, z), z, sq.chimneys[k + 2]!, sq.chimneys[k + 3]!);
    }
    // (a square's own trees measured where its header says so: the LIDAR's, a German state's nDOM or a canopy height
    // map's crowns; the rest, and the rule's, by rule: sized in clumps, placeTrees)
    const measured = /LIDAR|nDOM|canopy height/.test(String(sq.head.src ?? ''));
    const trees = this.placeTrees(rule.trees.length ? Float32Array.from([...sq.trees, ...rule.trees]) : sq.trees, sq.cover, hedgeList, measured ? sq.trees.length / 4 : 0);
    for (let k = 0; k < trees.length; k += TREE) {
      const c = chunk(trees[k]!, trees[k + 2]!), a = trees[k]! < c.x ? 0 : 1, b = trees[k + 2]! < c.z ? 0 : 1;
      c.cells[b * 2 + a]!.trees.push(...trees.slice(k, k + TREE));
    }
    // a vineyard's rows (ruleBounds), on their ground, on Low only the nearer
    for (let k = 0; k < rule.vines.length; k += 4) {
      const ax = rule.vines[k]!, az = rule.vines[k + 1]!, bx = rule.vines[k + 2]!, bz = rule.vines[k + 3]!;
      if (this.low && this.h.rail.distance((ax + bx) / 2, (az + bz) / 2) > VINE_REACH_LOW) continue;
      chunk((ax + bx) / 2, (az + bz) / 2).vines.push(ax, az, bx, bz, this.h.heightAt(ax, az), this.h.heightAt(bx, bz));
    }
    { const bs = this.placeBounds(walls, reach); for (let k = 0; k < bs.length; k += BOUND) chunk((bs[k]! + bs[k + 2]!) / 2, (bs[k + 1]! + bs[k + 3]!) / 2).bounds.push(...bs.slice(k, k + BOUND)); }
    { const hedges = this.placeHedges(hedgeList, this.low ? HEDGE_STEP_LOW : HEDGE_STEP, this.low ? HEDGE_REACH_LOW : Infinity); for (let k = 0; k < hedges.length; k += HEDGE) chunk((hedges[k]! + hedges[k + 2]!) / 2, (hedges[k + 1]! + hedges[k + 3]!) / 2).hedges.push(...hedges.slice(k, k + HEDGE)); }
    const chunks = [...by.values()];
    for (const c of chunks) {
      // far off: those by the line with their roofs, the rest as blocks (on Low, not the small ones)
      const shown = c.list.filter(q => q.near || q.p.w * q.p.d >= SMALL || q.p.h >= 9 || !this.low);
      if (shown.length || c.chimneys.length) c.far = this.mesh(shown, 'far', 'buildings-far', c.chimneys).geometry;
    }
    const lamps = this.lamps.build(sq.cover, this.h) ?? [];
    for (const m of lamps) this.group.add(m);
    const under = underLine(sq.cover, this.h, this.styleAt?.((Number(key.split('_')[0]) + 0.5) * SQUARE, (Number(key.split('_')[1]) + 0.5) * SQUARE)?.roads); for (const m of under) this.group.add(m);
    const square: Square = { key, chunks, lamps, under, bridges: this.bridgeMesh(sq, key), crossings: this.crossingKit(sq), farList: [], farKey: '', farBuildings: null, farBKey: '' };
    this.squares.set(key, square);
    this.farTrees(square, Infinity, Infinity); this.drawFarTrees(); this.farBuildings(square);
    if (square.crossings) this.group.add(square.crossings.group);
    const sky = this.skyline.get(key); if (sky) sky.visible = false;
    this.hedgeLines.set(key, sq.hedges);
    // the waterways mapped only as lines (W lines) painted as water, under the streets
    // the buildings' footprints, for the soft shade the cover paints round their feet
    this.footprints.set(key, sq.pieces.filter(p => !p.lift).map(corners));
    this.paint(key, sq.waterways?.length || sq.coast?.length ? [...sq.cover, ...(sq.waterways ?? []).map(w => ({ cls: '~', w: w.w, pts: w.pts })), ...(sq.coast ?? []).map(c => ({ cls: 'K' + c.kind, w: c.w, pts: c.pts }))] : sq.cover);
    return sq;
  }
  /** A square's roads on bridges (src/render/world/bridges.ts), one geometry merged into the square's far buildings
   *  (no draw call of its own): each in its region's style, none over the railway (the line draws its own overbridges). */
  private bridgeMesh(sq: WorldSquare, key: string): THREE.BufferGeometry | null {
    const piers = (sq.coast ?? []).filter(c => c.kind === 'p' || c.kind === 'q');
    if (!sq.bridges?.length && !sq.others?.length && !piers.length) return null;
    const b = new Builder(), h = this.h, skip = (x: number, z: number) => h.rail.distance(x, z) < 15;
    // the piers this square owns: each square it touches knows it, and the first of those the line has (by key) draws it,
    // so a pier reaching out into a square the line hasn't got (North Pier's sea end) is still drawn from the shore's
    for (const c of piers) {
      const pier = this.pierOf(c); if (!pier) continue;
      if ((pier.owner ??= this.pierOwner(pier.ring)) === key) drawPier(b, pier.ring, pier.deck, (x, z) => h.heightAt(x, z));
    }
    for (const br of sq.bridges ?? []) drawBridge(b, br, (x, z) => h.heightAt(x, z), bridgeKind(br.w, this.styleAt?.(br.pts[0]!, br.pts[1]!).bridges), skip, 'road', this.onRoads);
    for (const br of sq.others ?? []) { const st = this.styleAt?.(br.pts[0]!, br.pts[1]!).bridges; drawBridge(b, br, (x, z) => h.heightAt(x, z), br.kind === 'w' ? st?.water ?? 'stone' : st?.rail ?? 'steel', skip, br.kind === 'w' ? 'water' : 'ballast'); }
    return b.empty ? null : b.geometry();
  }
  /** A square's level crossings by rule (a skeleton line's map streets where they cross the track, src/render/junctions.ts):
   *  only where the rail is at the ground's level a little way off each side (else it's a bridge the map didn't mark). */
  private crossingKit(sq: WorldSquare): CrossingKit | null {
    if (!sq.crossings?.length) return null;
    const h = this.h, list = sq.crossings.filter(c => {
      const rail = h.rail.level(c.x, c.z);
      return [-24, 24].every(d => Math.abs(h.heightAt(c.x + c.rx * d, c.z + c.rz * d) - rail) < 3);
    }).map(c => ({ x: c.x, z: c.z, rx: c.rx, rz: c.rz, width: Math.max(3, Math.min(14, c.w)), ...crossingKit(undefined, this.styleAt?.(c.x, c.z).crossing) }));
    if (!list.length) return null;
    const kit = new CrossingKit(); registerKit(kit);
    // a skeleton line's one or two tracks: the deck 5.5 m each side of the line, more at a skew
    kit.build(list, () => [-5.5, 5.5], (x, z) => h.rail.level(x, z), (x, z) => h.heightAt(x, z));
    return kit;
  }
  /** Take a square away (its skyline stays). */
  drop(key: string): void {
    const sq = this.squares.get(key); if (!sq) return;
    for (const c of sq.chunks) { c.far?.dispose(); for (const m of [...(c.full ?? []), ...c.nearTrees]) this.dispose(m); }
    for (const m of [...sq.lamps, ...sq.under]) this.dispose(m);
    this.farDirty.add(farGroupOf(key));
    sq.bridges?.dispose();
    if (sq.crossings) { this.group.remove(sq.crossings.group); sq.crossings.group.traverse(o => { if (o instanceof THREE.Mesh) o.geometry.dispose(); }); }
    if (sq.farBuildings) this.dispose(sq.farBuildings);
    this.squares.delete(key);
    this.drawFarTrees();
    const sky = this.skyline.get(key); if (sky) sky.visible = true;
  }
  /** Only the skyline of a square (its tall buildings as plain blocks), from its text, without placing the rest. */
  addSkyline(key: string, sq: WorldSquare): void {
    if (this.skyline.has(key)) return;
    const b = new Builder(), h = this.h;
    for (const p of sq.pieces) {
      if (p.h + p.lift < TALL) continue;
      const cs = corners(p);
      if (this.skip.some(([x, z]) => inRing(cs, x, z))) continue; let lo = Infinity; for (let k = 0; k < cs.length; k += 2) lo = Math.min(lo, h.baseAt(cs[k]!, cs[k + 1]!));
      const [wall, top] = this.colours(p);
      drawPiece(b, { p, cs, y0: lo - 1, base: lo, y1: lo + p.lift + p.h, near: false }, wall, top, 0, this.col);
    }
    if (b.empty) { this.skyline.set(key, null); return; }
    const m = new THREE.Mesh(b.geometry(), this.material); m.name = 'skyline'; m.matrixAutoUpdate = false; m.visible = !this.squares.has(key);
    this.group.add(m); this.skyline.set(key, m);
  }
  hasSkyline(key: string): boolean { return this.skyline.has(key); }
  /** Forget a square's skyline (far behind on a long line); fetched again if it's ever wanted. */
  /** Every square and skyline dropped, and what the layer itself holds freed: its shared geometries and materials and
   *  the ground cover's layers (the world's dispose, at a seam). */
  disposeAll(): void {
    for (const k of [...this.squares.keys()]) this.drop(k);
    for (const k of [...this.skyline.keys()]) this.dropSkyline(k);
    const C = this.cover; if (C) { C.nearTex.dispose(); C.farTex.dispose(); C.index.dispose(); this.cover = null; }
    for (const v of Object.values(this)) if (v instanceof THREE.BufferGeometry || v instanceof THREE.Material || v instanceof THREE.Texture) v.dispose();
  }
  dropSkyline(key: string): void {
    const m = this.skyline.get(key); if (m === undefined || this.squares.has(key)) return;
    if (m) { this.group.remove(m); m.geometry.dispose(); }
    this.skyline.delete(key);
  }
  /** The squares whose skylines are kept. */
  get skylines(): IterableIterator<string> { return this.skyline.keys(); }

  /** Each loaded chunk's buildings in full within `reach` m of (x, z), far off further; each cell's trees in full within
   * the trees' own (shorter) reach, the chunk's other trees in one plainer mesh, made again as cells come and go; at most
   * `budget` chunks or cells built a call. */
  near(x: number, z: number, reach: number, budget = 2, until = Infinity): void {
    let built = 0;
    for (const sq of this.squares.values()) for (const c of sq.chunks) {
      const d = Math.hypot(c.x - x, c.z - z) - CHUNK * 0.7;
      if (d < reach && !c.full) {
        if (built >= budget) continue;
        built++;
        c.full = [];
        if (c.list.length || c.chimneys.length) c.full.push(this.mesh(c.list, 'full', 'buildings', c.chimneys));
        if (!this.low) { const hg = this.hedgeMesh(c.hedges); if (hg) c.full.push(hg); }
        const bd = this.boundsMesh(c.bounds, this.low ? c.hedges : [], c.vines); if (bd) c.full.push(bd);
        for (const m of c.full) this.group.add(m);
      } else if (d > reach + 250 && c.full) { for (const m of c.full) this.dispose(m); c.full = null; }
      // the trees in full: each cell in or out by its distance, on High its crowns roundest within TREE_FINE (a little
      // slack either way, so a cell doesn't flicker between); the chunk's near trees made again when that changes
      let key = '';
      for (const t of c.cells) {
        const dt = Math.hypot(Math.max(t.x - x, 0, x - t.x - CELL), Math.max(t.z - z, 0, z - t.z - CELL));
        if (dt < this.treeReach && t.trees.length) t.full = true; else if (dt > this.treeReach + 150) t.full = false;
        t.fine = t.full && !this.low && dt < TREE_FINE + (t.fine ? 25 : -25);
        key += t.full ? (t.fine ? 'f' : 'n') : '-';
      }
      if (key !== c.nearKey && (built < budget * 2 || !key.replace(/-/g, ''))) {
        built++; c.nearKey = key;
        for (const m of c.nearTrees) this.dispose(m);
        // the plain cells' trees first, then the fine cells' (only their broadleaf crowns differ: a mesh of their own)
        const list: number[] = [];
        for (const t of c.cells) if (t.full && !t.fine) for (const v of t.trees) list.push(v);
        const fineFrom = list.length / TREE;
        for (const t of c.cells) if (t.full && t.fine) for (const v of t.trees) list.push(v);
        c.nearTrees = this.treeMeshes(list, false, fineFrom);
        for (const m of c.nearTrees) this.group.add(m);
      }
    }
    for (const sq of this.squares.values()) { this.farTrees(sq, x, z); this.farBuildings(sq); }
    this.drawFarTrees();
    this.nearCover(x, z, 3, until);
    for (const sq of this.squares.values()) {
      const [i, j] = sq.key.split('_').map(Number) as [number, number];
      this.lamps.night(sq.lamps, Math.hypot(Math.max(i * SQUARE - x, 0, x - (i + 1) * SQUARE), Math.max(j * SQUARE - z, 0, z - (j + 1) * SQUARE)));
    }
  }
  /** A square's far buildings, in one mesh: its chunks' far geometry (kept), for the chunks not drawn in full. */
  private farBuildings(sq: Square): void {
    let key = ''; for (const c of sq.chunks) key += c.full ? '1' : '0';
    if (key === sq.farBKey) return;
    sq.farBKey = key;
    if (sq.farBuildings) this.dispose(sq.farBuildings);
    const geos = [...sq.chunks.flatMap(c => (!c.full && c.far ? [c.far] : [])), ...(sq.bridges ? [sq.bridges] : [])];
    sq.farBuildings = null;
    if (!geos.length) return;
    const geo = geos.length === 1 ? geos[0]!.clone() : mergeGeometries(geos);
    if (!geo) return;
    geo.computeBoundingSphere();
    const m = new THREE.Mesh(geo, this.material); m.name = 'buildings-far'; m.receiveShadow = true; m.matrixAutoUpdate = false;
    this.group.add(m); sq.farBuildings = m;
  }
  /** The far trees' meshes, one set a FAR_GROUP of squares, made again for the groups a square of changed in. */
  private farTreeGroups = new Map<string, THREE.Object3D[]>();
  private farDirty = new Set<string>();
  private drawFarTrees(): void {
    if (!this.farDirty.size) return;
    for (const g of this.farDirty) {
      for (const m of this.farTreeGroups.get(g) ?? []) this.dispose(m);
      const list: number[] = [];
      for (const sq of this.squares.values()) if (farGroupOf(sq.key) === g) for (const v of sq.farList) list.push(v);
      if (!list.length) { this.farTreeGroups.delete(g); continue; }
      const ms = this.treeMeshes(list, true); for (const m of ms) this.group.add(m);
      this.farTreeGroups.set(g, ms);
    }
    this.farDirty.clear();
  }
  /** A square's far trees (its list, drawn with its group's: drawFarTrees): those of its chunks' cells not drawn in
   *  full; every one in a chunk within the far trees' reach of (x, z) (on Low only in a chunk drawn in full), only the
   *  big ones beyond. */
  private farTrees(sq: Square, x: number, z: number): void {
    const allIn = (c: Chunk) => (this.low ? !!c.full : Math.hypot(c.x - x, c.z - z) - CHUNK * 0.7 < FAR_TREES_ALL);
    const bigOf = (c: Chunk) => { const d = Math.hypot(c.x - x, c.z - z) - CHUNK * 0.7; return d < FAR_TREES_MID ? BIG_TREE : d < FAR_TREES_END ? BIG_TREE * 3 : Infinity; };
    let key = '';
    for (const c of sq.chunks) key += c.nearKey.replace(/f/g, 'n') + (allIn(c) ? 'a' : bigOf(c) === BIG_TREE ? 'b' : bigOf(c) === Infinity ? 'd' : 'c');
    if (key === sq.farKey) return;
    sq.farKey = key;
    // one list for the square: every tree of the chunks within reach, the big ones of the rest
    const list: number[] = [];
    for (const c of sq.chunks) {
      const every = allIn(c), big = bigOf(c);
      c.cells.forEach((t, q) => {
        if ((c.nearKey[q] ?? '-') !== '-') return;
        for (let k = 0; k < t.trees.length; k += TREE) if (every || crownSize(t.trees, k).rr >= big) for (let j = 0; j < TREE; j++) list.push(t.trees[k + j]!);
      });
    }
    sq.farList = list; this.farDirty.add(farGroupOf(sq.key));
  }

  private dispose(m: THREE.Object3D): void {
    this.group.remove(m);
    if (m instanceof THREE.InstancedMesh) m.dispose(); else if (m instanceof THREE.Mesh) m.geometry.dispose();
  }

  /** The square that draws a pier: of the squares its outline touches (its corners and every 20 m along its edges),
   *  the first the line has by key. */
  private pierOwner(ring: number[]): string {
    const set = this.keySet ??= new Set(this.keys), touched = new Set<string>();
    for (let k = 0; k < ring.length; k += 2) {
      const q = (k + 2) % ring.length, ex = ring[q]! - ring[k]!, ez = ring[q + 1]! - ring[k + 1]!, m = Math.max(1, Math.ceil(Math.hypot(ex, ez) / 20));
      for (let j = 0; j < m; j++) touched.add(`${Math.floor((ring[k]! + ex * j / m) / SQUARE)}_${Math.floor((ring[k + 1]! + ez * j / m) / SQUARE)}`);
    }
    return [...touched].filter(t => set.has(t)).sort()[0] ?? '';
  }
  /** A square's pier (K p or K q), its deck's level worked out on the ground the first time it's asked for. */
  private pierOf(c: { kind: string; w: number; pts: Float32Array }): { ring: number[]; deck: number; owner?: string } | null {
    const k = `${Math.round(c.pts[0]!)},${Math.round(c.pts[1]!)}`; let p = this.piers.get(k);
    if (!p) { p = { ring: pierRing(c), deck: NaN }; this.piers.set(k, p); }
    if (p.ring.length < 6) return null;
    if (p.deck !== p.deck) p.deck = deckLevel(p.ring, (x, z) => this.h.heightAt(x, z));
    return p;
  }
  /** The deck's level under (x, z) if a known pier is there, else NaN. */
  private deckUnder(x: number, z: number): number {
    for (const p of this.piers.values()) {
      if (!inPierRing(p.ring, x, z)) continue;
      if (p.deck !== p.deck) p.deck = deckLevel(p.ring, (a, b) => this.h.heightAt(a, b));
      return p.deck;
    }
    return NaN;
  }
  /** A square's pieces, kept off the line, on their ground. */
  private placeBuildings(pieces: Piece[]): Placed[] {
    const h = this.h, out: Placed[] = [];
    for (const q0 of pieces) {
      // a piece raised off the ground (a building part with a minimum height) with nothing under it reaching up to it
      // stands on the ground instead of floating: the part under it isn't mapped (a roof on posts keeps its posts)
      // (held by any piece under its middle or a corner: a skyway between two buildings stands on them)
      const held = (): boolean => { const qc = corners(q0); return pieces.some(o => { if (o === q0 || o.lift + o.h < q0.lift - 1.5) return false; const oc = corners(o); if (inRing(oc, q0.x, q0.z)) return true; for (let k = 0; k < qc.length; k += 2) if (inRing(oc, qc[k]!, qc[k + 1]!)) return true; return false; }); };
      const q = q0.lift > LIFT_ALONE && q0.kind !== 'v' && !held() ? { ...q0, lift: 0 } : q0;
      const cs = corners(q), R = Math.hypot(q.w, q.d) / 2;
      if (this.skip.some(([x, z]) => Math.hypot(x - q.x, z - q.z) < R && inRing(cs, x, z))) { this.counts.left++; continue; }
      if (h.rail.distance(q.x, q.z) < R + RAIL_CLEAR && this.onLine(q, cs) && !this.depotShed(q, cs)) { this.counts.left++; continue; }
      let lo = Infinity, sum = 0;
      for (let k = 0; k < cs.length; k += 2) {
        const y = h.heightAt(cs[k]!, cs[k + 1]!); lo = Math.min(lo, y); sum += y;
        // and along each wall every WALL_STEP, so a big one over a dip reaches the ground
        const k2 = (k + 2) % cs.length, ex = cs[k2]! - cs[k]!, ez = cs[k2 + 1]! - cs[k + 1]!, n = Math.floor(Math.hypot(ex, ez) / WALL_STEP);
        for (let j = 1; j <= n; j++) lo = Math.min(lo, h.heightAt(cs[k]! + ex * j / (n + 1), cs[k + 1]! + ez * j / (n + 1)));
      }
      // a building on a pier stands on its deck (src/render/world/piers.ts), not on the beach under it
      const on = this.deckUnder(q.x, q.z);
      // (a pier's pavilions are low and painted: one whose height the map doesn't state (flags 1, guessed, or 2, the LIDAR's
      // surface, which over a pier meets its rides and frames as much as its roofs) stands PIER_HOUSE m at most, and brick
      // is white render whatever the height's source)
      if (on === on) {
        const stated = (q.flags & 3) === 0, wall = q.wall === 'b' || q.wall === 'd' ? 'r' : q.wall, p2 = { ...q, h: stated ? q.h : Math.min(q.h, PIER_HOUSE), wall };
        out.push({ p: p2, cs, y0: on - 0.3, base: on, y1: on + p2.lift + p2.h, near: h.rail.distance(q.x, q.z) < LINE_NEAR }); continue;
      }
      const base = (sum / (cs.length / 2) + h.heightAt(q.x, q.z)) / 2;
      out.push({ p: q, cs, y0: lo - 0.6, base, y1: base + q.lift + q.h, near: h.rail.distance(q.x, q.z) < LINE_NEAR });
    }
    this.counts.pieces += out.length;
    return out;
  }
  /** The depots on the journey's legs (OSM's railway land and depots, the corridors' depot features) and the tracks the
   *  trains run on (each leg's runs and the running lines beside them): a building inside a depot that stands clear of
   *  every running track is its shed over the sidings (Longsight's), kept though it stands over rails. */
  private depots: { poly: number[]; box: [number, number, number, number] }[] = [];
  private running: Float32Array[] = [];
  setDepots(depots: { x: number; z: number }[][], running: { x: number; z: number }[][]): void {
    this.depots = depots.filter(d => d.length > 2).map(d => ({ poly: d.flatMap(p => [p.x, p.z]), box: [Math.min(...d.map(p => p.x)), Math.min(...d.map(p => p.z)), Math.max(...d.map(p => p.x)), Math.max(...d.map(p => p.z))] }));
    this.running = running.filter(r => r.length > 1).map(r => new Float32Array(r.flatMap(p => [p.x, p.z])));
  }
  private depotShed(q: Piece, cs: number[]): boolean {
    const d = this.depots.find(d => q.x >= d.box[0] && q.x <= d.box[2] && q.z >= d.box[1] && q.z <= d.box[3] && inRing(d.poly, q.x, q.z));
    if (!d) return false;
    const near = (x: number, z: number) => {
      for (const r of this.running) for (let k = 2; k < r.length; k += 2) {
        const ax = r[k - 2]!, az = r[k - 1]!, ex = r[k]! - ax, ez = r[k + 1]! - az, L = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L));
        if (Math.hypot(ax + ex * t - x, az + ez * t - z) < RAIL_CLEAR) return true;
      }
      return false;
    };
    if (near(q.x, q.z)) return false;
    for (let k = 0; k < cs.length; k += 2) {
      const k2 = (k + 2) % cs.length, ex = cs[k2]! - cs[k]!, ez = cs[k2 + 1]! - cs[k + 1]!, n = Math.max(1, Math.ceil(Math.hypot(ex, ez) / 6));
      for (let j = 0; j < n; j++) if (near(cs[k]! + ex * j / n, cs[k + 1]! + ez * j / n)) return false;
    }
    return true;
  }
  /** Whether a piece's footprint comes within RAIL_CLEAR of the line: its middle, corners, and points along its walls. */
  private onLine(q: Piece, cs: number[]): boolean {
    const r = this.h.rail;
    if (r.distance(q.x, q.z) < RAIL_CLEAR) return true;
    for (let k = 0; k < cs.length; k += 2) {
      const k2 = (k + 2) % cs.length, ex = cs[k2]! - cs[k]!, ez = cs[k2 + 1]! - cs[k + 1]!, n = Math.max(1, Math.ceil(Math.hypot(ex, ez) / 4));
      for (let j = 0; j < n; j++) if (r.distance(cs[k]! + ex * j / n, cs[k + 1]! + ez * j / n) < RAIL_CLEAR) return true;
    }
    // the line through the middle of a big one
    return inRing(cs, ...this.nearestOnLine(q.x, q.z));
  }
  private nearestOnLine(x: number, z: number): [number, number] {
    // a step towards the line from (x, z), by the distance's gradient: close enough to tell if the line crosses the piece
    const r = this.h.rail, d = r.distance(x, z), e = 1, gx = (r.distance(x + e, z) - r.distance(x - e, z)) / 2, gz = (r.distance(x, z + e) - r.distance(x, z - e)) / 2, g = Math.hypot(gx, gz) || 1;
    return [x - gx / g * d, z - gz / g * d];
  }
  /** A square's trees, off the line, on their ground (TREE numbers each). */
  private placeTrees(trees: Float32Array, cover: Cover[] = [], hedges: Hedge[] = [], ruleFrom = 0): number[] {
    const h = this.h, all: number[] = [];
    // where the hedges run, in 4 m cells: a lone broadleaf standing on one is a hedgerow standard (oak or ash most often,
    // its crown starting clear above the hedge)
    const hedged = new Set<string>(), HC = 4;
    for (const hd of hedges) for (let q = 2; q < hd.pts.length; q += 2) {
      const ax = hd.pts[q - 2]!, az = hd.pts[q - 1]!, bx = hd.pts[q]!, bz = hd.pts[q + 1]!, n = Math.ceil(Math.hypot(bx - ax, bz - az) / HC);
      for (let t = 0; t <= n; t++) hedged.add(`${Math.floor((ax + (bx - ax) * t / n) / HC)},${Math.floor((az + (bz - az) * t / n) / HC)}`);
    }
    // where the mapped water is, in 8 m cells widened to WATER_TREE: a broadleaf there is more often a willow
    const wet = new Set<string>(), WC = 8, wr = Math.ceil(WATER_TREE / WC);
    for (const c of cover) if (c.cls === 'a') for (let q = 0; q < c.pts.length; q += 2) {
      const a0 = Math.floor(c.pts[q]! / WC), b0 = Math.floor(c.pts[q + 1]! / WC);
      for (let da = -wr; da <= wr; da++) for (let db = -wr; db <= wr; db++) wet.add(`${a0 + da},${b0 + db}`);
    }
    // and where the streets run, in the same cells: a broadleaf along one is a poplar more often where the region plants
    // them (rows along the roads and the rivers of France)
    const road = new Set<string>();
    for (const c of cover) if (c.cls === 'r') for (let q = 2; q < c.pts.length; q += 2) {
      const ax = c.pts[q - 2]!, az = c.pts[q - 1]!, bx = c.pts[q]!, bz = c.pts[q + 1]!, n = Math.ceil(Math.hypot(bx - ax, bz - az) / WC);
      for (let t = 0; t <= n; t++) road.add(`${Math.floor((ax + (bx - ax) * t / n) / WC)},${Math.floor((az + (bz - az) * t / n) / WC)}`);
    }
    // the mapped orchards: a tree in one is a fruit tree, the oak's low round crown at an orchard's size (src/render/
    // canopy-rule.ts plants their rows where the map has no trees)
    const orchards = cover.filter(c => c.cls === 'O' && c.w === 0).map(c => { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (let q = 0; q < c.pts.length; q += 2) { x0 = Math.min(x0, c.pts[q]!); x1 = Math.max(x1, c.pts[q]!); z0 = Math.min(z0, c.pts[q + 1]!); z1 = Math.max(z1, c.pts[q + 1]!); } return { r: c.pts, x0, x1, z0, z1 }; });
    const inOrchard = (x: number, z: number) => orchards.some(o => x >= o.x0 && x <= o.x1 && z >= o.z0 && z <= o.z1 && inside(o.r, x, z));
    const species = (x: number, y: number, z: number): number => {
      if (orchards.length && inOrchard(x, z)) return SP.oak;
      const st = this.treeAt(x, z);
      if (hash(x * 1.3, z) < coniferShare(y, st.conifer)) return pickSpecies(st.conifers, hash(z * 1.7, x * 0.9), 'spruce');
      if (hash(z * 0.61, x * 0.29) < st.evergreen) return SP.holm;
      if (wet.has(`${Math.floor(x / WC)},${Math.floor(z / WC)}`) && hash(x * 0.83, z * 1.9) < 0.55) return SP.willow;
      const cell = `${Math.floor(x / WC)},${Math.floor(z / WC)}`;
      if ((st.broad.poplar ?? 0) >= 1 && (road.has(cell) || wet.has(cell)) && hash(z * 2.9, x * 0.31) < 0.5) return SP.poplar;
      return pickSpecies(st.broad, hash(x * 2.3, z * 0.7), 'oak');
    };
    for (let k = 0; k < trees.length; k += 4) {
      const x = trees[k]!, z = trees[k + 1]!;
      // a tree by rule sized in clumps (a stand's older and younger patches, about a fifth either way over some 60 m);
      // a measured one keeps its height, its spread a little more or less
      const f = k / 4 >= ruleFrom ? 0.8 + 0.4 * clump(x, z) : 1;
      const ht = trees[k + 2]! * f, r = trees[k + 3]! * (k / 4 >= ruleFrom ? f : 0.92 + 0.16 * hash(z * 0.43, x * 0.77));
      // the spread is the crown's radius (tools/osm-to-world.mjs), drawn up to 1.15 times as wide: trim a lineside crown
      // so it stops short of the train rather than hanging through the window, and leave out one too near to keep
      const d = h.rail.distance(x, z), fit = Math.min(r, (d - CROWN_CLEAR) / 1.15);
      if (d < TREE_CLEAR || fit < 1.5) { this.counts.treesLeft++; continue; }
      const y = h.heightAt(x, z);
      let sp = species(x, y, z);
      const standard = r < UNDER && ht >= 7 && hedged.has(`${Math.floor(x / HC)},${Math.floor(z / HC)}`) && !SHAPES[sp]!.cone;
      if (standard && sp !== SP.pine && sp !== SP.holm) { const u = hash(x * 3.1, z * 0.9); sp = u < 0.55 ? SP.oak : u < 0.85 ? SP.ash : sp; }
      all.push(x, y, z, ht, fit, 0.82 + hash(z, x) * 0.3, sp + (standard ? STANDARD : 0));
      // a wood's clump has an understorey at its edge: a shrub or young tree under the canopy (hazel, holly, a sapling)
      if (!this.low && r >= UNDER) {
        const a = hash(z * 0.37, x * 0.71) * 6.283, ux = x + Math.cos(a) * r * 0.78, uz = z + Math.sin(a) * r * 0.78, du = h.rail.distance(ux, uz);
        if (du > TREE_CLEAR + 2) all.push(ux, h.heightAt(ux, uz), uz, 3 + hash(ux, uz) * 3, 1.8 + hash(uz, ux) * 1.2, 0.75 + hash(uz * 0.3, ux) * 0.2, sp === SP.spruce || sp === SP.pine ? sp : this.treeAt(ux, uz).evergreen > 0 && hash(ux * 0.4, uz) < 0.3 ? SP.holm : SP.ash);
      }
    }
    this.counts.trees += all.length / TREE;
    return all;
  }
  /** A square's hedges, in boxes of `step` m at most on their ground, off the line and within `reach` of it (HEDGE
   *  numbers each). */
  private placeHedges(hedges: Hedge[], step = HEDGE_STEP, reach = Infinity): number[] {
    const h = this.h, all: number[] = [];
    for (const { h: ht, pts } of hedges) for (let q = 2; q < pts.length; q += 2) {
      const ax = pts[q - 2]!, az = pts[q - 1]!, bx = pts[q]!, bz = pts[q + 1]!, n = Math.ceil(Math.hypot(bx - ax, bz - az) / step);
      for (let k = 0; k < n; k++) {
        const x0 = ax + (bx - ax) * k / n, z0 = az + (bz - az) * k / n, x1 = ax + (bx - ax) * (k + 1) / n, z1 = az + (bz - az) * (k + 1) / n, d = h.rail.distance((x0 + x1) / 2, (z0 + z1) / 2);
        if (d < TREE_CLEAR || d > reach) continue;
        all.push(x0, z0, x1, z1, h.heightAt(x0, z0), h.heightAt(x1, z1), ht);
      }
    }
    return all;
  }

  /** A square's fences and walls, in lengths of HEDGE_STEP m at most on their ground, off the line and within `reach` of
   *  it (on Low only the solid kinds) (BOUND numbers each). */
  private placeBounds(list: { kind: string; h: number; pts: Float32Array }[], reach: number): number[] {
    const h = this.h, all: number[] = [], kinds = this.low ? BOUND_LOW : BOUND_KINDS;
    for (const { kind, h: ht, pts } of list) {
      const code = kinds.indexOf(kind); if (code < 0) continue;
      for (let q = 2; q < pts.length; q += 2) {
        const ax = pts[q - 2]!, az = pts[q - 1]!, bx = pts[q]!, bz = pts[q + 1]!, n = Math.ceil(Math.hypot(bx - ax, bz - az) / HEDGE_STEP);
        for (let k = 0; k < n; k++) {
          const x0 = ax + (bx - ax) * k / n, z0 = az + (bz - az) * k / n, x1 = ax + (bx - ax) * (k + 1) / n, z1 = az + (bz - az) * (k + 1) / n, d = h.rail.distance((x0 + x1) / 2, (z0 + z1) / 2);
          if (d < TREE_CLEAR || d > reach) continue;
          // a close-board fence by the line is the railway's or a garden's back fence: 2 m at most
          all.push(x0, z0, x1, z1, h.heightAt(x0, z0), h.heightAt(x1, z1), kind === 'p' && d < RAIL_NEAR ? Math.min(ht, 2) : ht, BOUND_KINDS.indexOf(kind));
        }
      }
    }
    return all;
  }
  /** A chunk's fences and walls in one mesh: walls as low slabs with a lighter coping, close-board, laths, mesh and
   *  railings as thin panels, post-and-rail and post-and-wire as posts with their rails or strands. */
  private boundsMesh(list: number[], hedges: number[] = [], vines: number[] = []): THREE.Mesh | null {
    if (!list.length && !hedges.length && !vines.length) return null;
    const b = new Builder(), C = this.boundCol;
    this.hedgePrisms(b, hedges);
    this.vineRows(b, vines);
    // a slab raked along the ground: from a0 to a1 at its start and b0 to b1 at its end (a fence on a slope follows it)
    const slab = (ax: number, az: number, bx: number, bz: number, w: number, a0: number, a1: number, b0: number, b1: number, c: THREE.Color, top: THREE.Color | null) => {
      const L = Math.hypot(bx - ax, bz - az) || 1, dx = (bx - ax) / L, dz = (bz - az) / L, nx = -dz * w / 2, nz = dx * w / 2;
      const p = [b.v(ax + nx, a0, az + nz, c), b.v(bx + nx, b0, bz + nz, c), b.v(bx + nx, b1, bz + nz, c), b.v(ax + nx, a1, az + nz, c),
        b.v(ax - nx, a0, az - nz, c), b.v(bx - nx, b0, bz - nz, c), b.v(bx - nx, b1, bz - nz, c), b.v(ax - nx, a1, az - nz, c)];
      b.quad(p[0]!, p[1]!, p[2]!, p[3]!, nx, 0, nz); b.quad(p[4]!, p[5]!, p[6]!, p[7]!, -nx, 0, -nz);
      b.quad(p[1]!, p[5]!, p[6]!, p[2]!, dx, 0, dz); b.quad(p[0]!, p[4]!, p[7]!, p[3]!, -dx, 0, -dz);
      const t = top ?? c, q = [b.v(ax + nx, a1, az + nz, t), b.v(bx + nx, b1, bz + nz, t), b.v(bx - nx, b1, bz - nz, t), b.v(ax - nx, a1, az - nz, t)];
      b.quad(q[0]!, q[1]!, q[2]!, q[3]!, 0, 1, 0);
    };
    // a wall narrowing as it rises (w0 wide at its foot, w1 at its top), coloured c0 at the foot to c1 at the top; its top
    // left open (a cope sits on it)
    const battered = (ax: number, az: number, bx: number, bz: number, w0: number, w1: number, a0: number, a1: number, b0: number, b1: number, c0: THREE.Color, c1: THREE.Color) => {
      const L = Math.hypot(bx - ax, bz - az) || 1, dx = (bx - ax) / L, dz = (bz - az) / L, ux = -dz, uz = dx, f = w0 / 2, t = w1 / 2, lean = (w0 - w1) / 2 / Math.max(0.1, a1 - a0);
      for (const s of [1, -1]) {
        const p = [b.v(ax + ux * f * s, a0, az + uz * f * s, c0), b.v(bx + ux * f * s, b0, bz + uz * f * s, c0), b.v(bx + ux * t * s, b1, bz + uz * t * s, c1), b.v(ax + ux * t * s, a1, az + uz * t * s, c1)];
        b.quad(p[0]!, p[1]!, p[2]!, p[3]!, ux * s, lean, uz * s);
      }
      // its ends (tri faces each the way it's told, so the order round the end doesn't matter)
      for (const [x, z, y0, y1, s] of [[bx, bz, b0, b1, 1], [ax, az, a0, a1, -1]] as const)
        b.quad(b.v(x + ux * f, y0, z + uz * f, c0), b.v(x - ux * f, y0, z - uz * f, c0), b.v(x - ux * t, y1, z - uz * t, c1), b.v(x + ux * t, y1, z + uz * t, c1), dx * s, 0, dz * s);
    };
    for (let k = 0; k < list.length; k += BOUND) {
      const ax = list[k]!, az = list[k + 1]!, bx = list[k + 2]!, bz = list[k + 3]!, ya = list[k + 4]!, yb = list[k + 5]!, ht = list[k + 6]!, kind = BOUND_KINDS[list[k + 7]!]!;
      const L = Math.hypot(bx - ax, bz - az), yaw = Math.atan2(bz - az, bx - ax);
      // a panel from just under the ground to its height above it, at each end
      const full = (w: number, c: THREE.Color, top: THREE.Color | null, from = -0.3) => slab(ax, az, bx, bz, w, ya + from, ya + ht, yb + from, yb + ht, c, top);
      const tint = 0.9 + hash(ax * 0.13, az * 0.17) * 0.2;
      switch (kind) {
        case 'd': {
          // battered (0.7 m at the foot, 0.45 under the cope), darker at its foot where it's damp, and a row of upright
          // cope stones on top, darker still, their line rising and falling a little from length to length
          const cope = Math.min(0.28, ht * 0.25), ja = (hash(ax * 0.31, az * 0.29) - 0.5) * 0.12, jb = (hash(bx * 0.31, bz * 0.29) - 0.5) * 0.12;
          battered(ax, az, bx, bz, 0.7, 0.45, ya - 0.3, ya + ht - cope, yb - 0.3, yb + ht - cope, FOOT.copy(C.dry).multiplyScalar(tint * 0.72), WALL.copy(C.dry).multiplyScalar(tint));
          slab(ax, az, bx, bz, 0.4, ya + ht - cope, ya + ht + ja, yb + ht - cope, yb + ht + jb, TOP.copy(C.dry).multiplyScalar(tint * 0.78), COPING.copy(C.dry).multiplyScalar(tint * 0.7));
          break;
        }
        case 's': case 'r': full(0.45, WALL.copy(C.stone).multiplyScalar(tint), C.coping); break;
        case 'b': full(0.3, WALL.copy(C.brick).multiplyScalar(tint), C.coping); break;
        case 'n': full(0.3, WALL.copy(C.render).multiplyScalar(tint), C.coping); break;
        case 'k': full(0.3, WALL.copy(C.concrete).multiplyScalar(tint * 0.85), C.coping); break;
        case 'p': {
          // close-board: on High and within BAYS_NEAR of the line bay by bay (2.4 m, each board's tone wandering a little)
          // with a darker post between, else one panel; its top darker either way (the capping rail), so a long run has a
          // rhythm at 20 to 100 m
          const n = this.low || this.h.rail.distance((ax + bx) / 2, (az + bz) / 2) > BAYS_NEAR ? 1 : Math.max(1, Math.round(L / 2.4));
          for (let q = 0; q < n; q++) {
            const t0 = q / n, t1 = (q + 1) / n, x0 = ax + (bx - ax) * t0, z0 = az + (bz - az) * t0, x1 = ax + (bx - ax) * t1, z1 = az + (bz - az) * t1, y0 = ya + (yb - ya) * t0, y1 = ya + (yb - ya) * t1;
            slab(x0, z0, x1, z1, 0.07, y0 - 0.3, y0 + ht, y1 - 0.3, y1 + ht, WALL.copy(C.wood).multiplyScalar(tint * (0.92 + hash(x0 * 0.7, z0 * 1.3) * 0.16)), TOP.copy(C.wood).multiplyScalar(0.72));
            if (!this.low && q) b.box(x0, z0, y0 - 0.3, y0 + ht + 0.04, 0.1, 0.1, yaw, TOP.copy(C.wood).multiplyScalar(0.72), null);
          }
          break;
        }
        case 'j': full(0.05, WALL.copy(C.lath).multiplyScalar(tint), null, 0.1); break;
        case 'c': full(0.03, C.mesh, null); break;
        case 'i': full(0.04, C.railing, null); break;
        case 't': {
          // a five-bar field gate: its two posts, five rails and the diagonal brace, galvanised grey
          for (const [x, z, y] of [[ax, az, ya], [bx, bz, yb]] as const) b.box(x, z, y - 0.3, y + ht + 0.15, 0.16, 0.16, yaw, C.post, null);
          for (let r = 0; r < 5; r++) { const f = 0.2 + r * (0.8 / 4); slab(ax, az, bx, bz, 0.05, ya + ht * f - 0.05, ya + ht * f, yb + ht * f - 0.05, yb + ht * f, C.gate, null); }
          const ux = (bx - ax) / (L || 1), uz = (bz - az) / (L || 1), nx = -uz * 0.025, nz = ux * 0.025, c = C.gate, y0 = ya + ht * 0.2, y1 = yb + ht;
          const p0 = b.v(ax + nx, y0, az + nz, c), p1 = b.v(bx + nx, y1, bz + nz, c), p2 = b.v(bx + nx, y1 - 0.06, bz + nz, c), p3 = b.v(ax + nx, y0 + 0.06, az + nz, c);
          b.quad(p0, p1, p2, p3, nx, 0, nz); b.quad(p3, p2, p1, p0, -nx, 0, -nz);
          break;
        }
        case 'y': {
          // a stile: its two posts and top rail, and a step either side of the boundary it crosses
          const ux = (bx - ax) / (L || 1), uz = (bz - az) / (L || 1), mx = (ax + bx) / 2, mz = (az + bz) / 2, my = (ya + yb) / 2;
          for (const [x, z, y] of [[ax, az, ya], [bx, bz, yb]] as const) b.box(x, z, y - 0.3, y + ht + 0.1, 0.12, 0.12, yaw, C.post, null);
          slab(ax, az, bx, bz, 0.08, ya + ht * 0.82, ya + ht * 0.82 + 0.09, yb + ht * 0.82, yb + ht * 0.82 + 0.09, C.post, null);
          for (const s of [1, -1]) b.box(mx - uz * 0.32 * s, mz + ux * 0.32 * s, my + 0.32, my + 0.4, L * 0.8, 0.24, yaw, TOP.copy(C.wood).multiplyScalar(0.85), null);
          break;
        }
        case 'v': {
          // a kissing gate: posts at its ends, a gate in the middle, and on one side a pen of rails it swings within
          const ux = (bx - ax) / (L || 1), uz = (bz - az) / (L || 1), nx = -uz * 1.0, nz = ux * 1.0, my = (ya + yb) / 2;
          const pen: [number, number][] = [[ax, az], [ax + nx + ux * 0.2, az + nz + uz * 0.2], [bx + nx - ux * 0.2, bz + nz - uz * 0.2], [bx, bz]];
          for (const [x, z] of pen) b.box(x, z, my - 0.3, my + ht + 0.1, 0.12, 0.12, yaw, C.post, null);
          for (let q = 1; q < pen.length; q++) for (const f of [0.45, 0.95]) slab(pen[q - 1]![0], pen[q - 1]![1], pen[q]![0], pen[q]![1], 0.06, my + ht * f - 0.08, my + ht * f, my + ht * f - 0.08, my + ht * f, C.gate, null);
          const gx = (ax + bx) / 2 + nx * 0.5, gz = (az + bz) / 2 + nz * 0.5;
          for (const f of [0.3, 0.6, 0.9]) b.box(gx, gz, my + ht * f - 0.06, my + ht * f, 0.05, 1.0, yaw, C.gate, null);
          break;
        }
        case 'l': case 'f': {
          // posts, and the rails (a post-and-rail fence) or strands of wire between them
          const step = kind === 'l' ? 2.5 : 3.5, n = Math.max(1, Math.round(L / step));
          for (let q = 0; q < n; q++) { const t = q / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t, y = ya + (yb - ya) * t; b.box(x, z, y - 0.3, y + ht + 0.05, 0.11, 0.11, yaw, C.post, null); }
          const c = kind === 'l' ? C.post : C.wire, w = kind === 'l' ? 0.07 : 0.025, th = kind === 'l' ? 0.1 : 0.03;
          for (const f of kind === 'l' ? [0.45, 0.92] : [0.55, 0.95]) slab(ax, az, bx, bz, w, ya + ht * f - th, ya + ht * f, yb + ht * f - th, yb + ht * f, c, null);
          break;
        }
      }
    }
    if (b.empty) return null;
    const m = new THREE.Mesh(b.geometry(), this.material); m.name = 'bounds'; m.matrixAutoUpdate = false; return m;
  }
  /** The region's boundaries at a point (its style pack's `bounds`, lowland Britain's where no packs are given), by 5 km
   *  square. */
  private boundStyles = new Map<string, BoundStyle>();
  private boundsAt(x: number, z: number): BoundStyle {
    const k = `${Math.floor(x / 5000)}_${Math.floor(z / 5000)}`; let st = this.boundStyles.get(k);
    if (!st) { const b = this.styleAt?.(x, z); st = { ...(b?.bounds ?? BOUNDS_GB), ...(b?.fields?.treeEvery ? { treeEvery: b.fields.treeEvery } : {}) }; this.boundStyles.set(k, st); }
    return st;
  }
  private boundCol = {
    dry: mapColor('bound-drystone', '#8b877c'), stone: mapColor('bound-stone', '#a99c84'), brick: mapColor('bld-brick', '#a4553d'), render: mapColor('bld-render', '#e6dfcf'), concrete: mapColor('bld-concrete', '#b9b4aa'),
    coping: mapColor('bound-coping', '#c4bdae'), wood: mapColor('bound-wood', '#75583c'), lath: mapColor('bound-lath', '#a2865f'), post: mapColor('bound-post', '#6a5640'),
    wire: mapColor('bound-wire', '#5c5f63'), gate: mapColor('bound-wire', '#5c5f63').clone().lerp(mapColor('bound-coping', '#c4bdae'), 0.5), mesh: mapColor('bound-mesh', '#6c766f'), railing: mapColor('bound-railing', '#26292c'),
  };

  /** Instanced crowns (broadleaves and conifers) and, near, trunks for a list of trees: in full, or plainer far off
   * (on High the roundest broadleaf crowns for the trees from `fineFrom` on). The broadleaves bare, budding, green or turned for the date and where each stands (src/sim/foliage.ts), the conifers dark. */
  private treeMeshes(list: number[], far: boolean, fineFrom = Infinity): THREE.InstancedMesh[] {
    const n = list.length / TREE, out: THREE.InstancedMesh[] = [];
    const broad: number[] = [], bare: number[] = [], conif: number[] = [], pines: number[] = [];
    for (let k = 0; k < n; k++) {
      const x = list[k * TREE]!, z = list[k * TREE + 2]!, sh = SHAPES[list[k * TREE + 6]! & 15]!;
      // far off a pine is one of the broadleaves' plain crowns, flattened (its own lobes can't be told apart there)
      // a deciduous tree out of leaf (a broadleaf, or a larch in winter: not a solid cone) is its branches in a haze
      const leafless = sh.drops && hash(x * 0.37, z * 0.53) >= this.foliage(z, list[k * TREE + 1]!).leaf;
      (leafless ? bare : sh.cone ? conif : sh.top && !far ? pines : broad).push(k);
    }
    const crowns = (pick: number[], geo: THREE.BufferGeometry, _conifer: boolean, mat: THREE.Material = this.leaves, colour = true) => {
      if (!pick.length) return;
      const im = new THREE.InstancedMesh(geo, mat, pick.length); im.name = far ? 'trees-far' : 'trees';
      pick.forEach((k, j) => {
        const b = k * TREE, x = list[b]!, z = list[b + 2]!, ht = list[b + 3]!, w = hash(z * 0.7, x * 1.1), sp = list[b + 6]! & 15;
        // each species its own crown: its depth and width for the tree's height and spread, a little more or less each
        // and its age: a young tree (under about 12 m) narrower for its height than a grown one
        // varied more tree by tree than species by species (about a quarter either way); a broadleaf standing alone shows
        // its trunk, its crown starting 1.5 to 3 m up, while a wood's clumps come fuller down
        // (a crown leaning a little and squashed or drawn out a little, tree by tree, the far ones alike)
        const { ch, rr } = crownSize(list, b);
        V.set(x, list[b + 1]! + ht - ch / 2, z); E.set((hash(x, z * 1.3) - 0.5) * 0.16, w * 6.28, (hash(z, x * 1.3) - 0.5) * 0.16); Q2.setFromEuler(E);
        S.set(rr, ch / 2, rr * (0.82 + hash(x, z * 0.3) * 0.36));
        M4.compose(V, Q2, S); im.setMatrixAt(j, M4);
        if (colour) im.setColorAt(j, WALL.copy(this.treeColour(sp, x, z, list[b + 1]!)).multiplyScalar(list[b + 5]!));
      });
      im.receiveShadow = true; im.matrixAutoUpdate = false; im.computeBoundingSphere(); out.push(im);
      if (mat === this.twigs) im.renderOrder = 1;
    };
    if (far || fineFrom >= n || this.crownFine === this.crown) crowns(broad, far ? this.plain : this.crown, false);
    else { crowns(broad.filter(k => k < fineFrom), this.crown, false); crowns(broad.filter(k => k >= fineFrom), this.crownFine, false); }
    if (!far) crowns(bare, this.branches, false, this.branch, false);
    crowns(bare, far ? this.hazeFar : this.haze, false, this.twigs);
    crowns(conif, far ? this.coneFar : this.cone, true);
    crowns(pines, this.pine, true);
    if (!far && n) {
      const tr = new THREE.InstancedMesh(this.trunk, this.bark, n); tr.name = 'trunks';
      for (let k = 0; k < n; k++) {
        const b = k * TREE, ht = list[b + 3]!, r = list[b + 4]!, sp = list[b + 6]! & 15, sh = SHAPES[sp]!, { ch } = crownOf(sp, ht, r);
        // a trunk up into the crown (a pine's long and bare to its crown at the top, a birch's and poplar's slender)
        const girth = (0.7 + r * 0.08) * (sp === SP.birch || sp === SP.poplar ? 0.6 : 1) * (0.7 + 0.3 * Math.min(1, ht / 12));
        V.set(list[b]!, list[b + 1]! - 0.3, list[b + 2]!); S.set(girth, Math.max(1.5, ht - ch * (sh.cone ? 0.9 : sh.top ? 0.3 : 0.55)), girth); M4.compose(V, Q, S); tr.setMatrixAt(k, M4);
      }
      tr.matrixAutoUpdate = false; tr.computeBoundingSphere(); out.push(tr);
    }
    return out;
  }
  /** A tree's colour by its species on the journey's date: a broadleaf's (and a larch's) by the season, holm oak and
   *  olive a grey-green all year, a pine's blue-green, a spruce's dark. */
  private treeColour(sp: number, x: number, z: number, y: number): THREE.Color {
    const g = this.crownGreens(x, z);
    if (sp === SP.spruce) return g.spruce;
    if (sp === SP.pine) return g.pine;
    if (sp === SP.holm) return g.holm;
    // late in the autumn the early droppers (birch, ash, poplar, larch) are bare while oak and beech hold their bronze
    // (src/sim/foliage.ts `held`)
    if (sp === SP.birch || sp === SP.ash || sp === SP.poplar || sp === SP.larch) { const f = this.foliage(z, y); if (f.held > 0.6 && hash(x * 0.29, z * 0.61) < f.held) return sp === SP.larch ? this.larchBare : this.leafBare; }
    const c = this.autumn(x, z, y);
    // a bare larch a warm grey-brown, between the bare twigs and the bark
    return sp === SP.larch && c === this.leafBare ? this.larchBare : c;
  }
  /** The greens of the crowns at a point, from the region's grass there (src/render/land.ts, docs/ART.md: trees and
   *  ground read as one picture), by 5 km square: a broadleaf in leaf about 0.72 of the grass's brightness and no more
   *  saturated (a little cooler in the north), a duller one once the autumn has begun, a spruce 0.45 of the grass and
   *  bluer, a pine darker still (its flat lobes face the sun: about half the grass as seen) and bluer, holm oak and olive a grey-green, fresh spring leaf near the grass itself. */
  private greens = new Map<string, { summer: THREE.Color; dull: THREE.Color; fresh: THREE.Color; spruce: THREE.Color; pine: THREE.Color; holm: THREE.Color }>();
  private crownGreens(x: number, z: number) {
    const k = `${Math.floor(x / 5000)}_${Math.floor(z / 5000)}`; let g = this.greens.get(k);
    if (!g) {
      // from the region's growing grass, not its winter or burnt state: an evergreen's boughs don't go straw in January,
      // and a summer crown only a little dusty where the grass is burnt
      const land = this.landAt(x, z), grass = groundColours({ ...land, fresh: 0, dormant: 0, dry: land.dry * 0.35 }).grass, north = Math.max(0, Math.min(1, (this.lat0 - z / 111320 - 50) / 8));
      const summer = grass.clone().multiplyScalar(0.72).offsetHSL(0.012 * north, -0.04, 0);
      // a conifer by the grass's lightness and saturation, both cut, and its hue turned bluer: a winter conifer sits dark and
      // quiet against snow or straw whatever the grass's own green
      const gh = { h: 0, s: 0, l: 0 }; grass.getHSL(gh);
      const conifer = (l: number, sat: number, blue: number) => new THREE.Color().setHSL(gh.h + blue, gh.s * sat, gh.l * l);
      g = { summer, dull: summer.clone().offsetHSL(-0.01, -0.06, 0.01), fresh: grass.clone().multiplyScalar(0.95).lerp(this.leafSpring, 0.35),
        spruce: conifer(0.45, 0.55, 0.06), pine: conifer(0.38, 0.45, 0.05),
        holm: grass.clone().multiplyScalar(0.7).offsetHSL(0, -0.18, 0.01) };
      this.greens.set(k, g);
    }
    return g;
  }
  /** A broadleaf's colour for the season where it stands (src/sim/foliage.ts): bare twigs; or in leaf, turned bronze,
   *  rust or gold by the share turned, else green, fresher just after leaf-out. */
  private autumn(x: number, z: number, y: number): THREE.Color {
    const f = this.foliage(z, y), w = hash(x * 0.37, z * 0.53);
    if (w >= f.leaf) return this.leafBare;
    // (the gold and rust go first: what's left late in the autumn is the held bronze, src/sim/foliage.ts `held`)
    if (hash(z * 0.91, x * 0.47) < f.turn) { const t = hash(x * 0.13, z * 0.71); return t < 0.45 + 0.55 * f.held ? this.leafBronze : t < 0.75 + 0.25 * f.held ? this.leafRust : this.leafGold; }
    // summer's deep green, duller once the autumn has begun, fresher just after leaf-out (from the grass where it stands)
    const g = this.crownGreens(x, z);
    return this.leafMix.copy(f.turn > 0.05 ? g.dull : g.summer).lerp(g.fresh, f.fresh * 0.8);
  }
  private hedgeMesh(list: number[]): THREE.Mesh | null {
    if (!list.length) return null;
    const b = new Builder(); this.hedgePrisms(b, list);
    const m = new THREE.Mesh(b.geometry(), this.hedgeMat); m.name = 'hedges'; m.matrixAutoUpdate = false; return m;
  }
  /** A vineyard's rows into a builder: each a low hedge of leaves on its wires (its two sides and top, no ends: they're
   *  seen along their length or not at all), green in leaf, gold and rust as it turns, and out of leaf only the stakes'
   *  low, thin, grey-brown line. */
  private vineRows(b: Builder, list: number[]): void {
    for (let k = 0; k < list.length; k += VINE) {
      const ax = list[k]!, az = list[k + 1]!, bx = list[k + 2]!, bz = list[k + 3]!, ya = list[k + 4]!, yb = list[k + 5]!;
      const f = this.foliage(az, ya), u = hash(ax * 0.07, az * 0.05), leafy = u < f.leaf, turned = leafy && hash(az * 0.11, ax * 0.03) < f.turn;
      const w = (leafy ? 0.55 : 0.16) / 2, ht = leafy ? 1.35 : 1.0;
      const c = WALL.copy(!leafy ? this.vineStake : turned ? (u < 0.5 ? this.leafGold : this.leafRust) : this.vineLeaf).multiplyScalar(0.88 + hash(az, ax) * 0.18);
      const L = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / L * w, nz = (bx - ax) / L * w;
      const p = [b.v(ax + nx, ya - 0.1, az + nz, c), b.v(bx + nx, yb - 0.1, bz + nz, c), b.v(bx + nx, yb + ht, bz + nz, c), b.v(ax + nx, ya + ht, az + nz, c),
        b.v(ax - nx, ya - 0.1, az - nz, c), b.v(bx - nx, yb - 0.1, bz - nz, c), b.v(bx - nx, yb + ht, bz - nz, c), b.v(ax - nx, ya + ht, az - nz, c)];
      b.quad(p[0]!, p[1]!, p[2]!, p[3]!, nx, 0, nz); b.quad(p[5]!, p[4]!, p[7]!, p[6]!, -nx, 0, -nz); b.quad(p[3]!, p[2]!, p[6]!, p[7]!, 0, 1, 0);
    }
  }
  /** The hedges' boxes into a builder, each its season's colour. */
  private hedgePrisms(b: Builder, list: number[]): void {
    const w = HEDGE_WIDTH / 2;
    for (let k = 0; k < list.length; k += HEDGE) {
      const ax = list[k]!, az = list[k + 1]!, bx = list[k + 2]!, bz = list[k + 3]!, L = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / L * w, nz = (bx - ax) / L * w;
      const ya = list[k + 4]!, yb = list[k + 5]!;
      // privet, holly and laurel stay green; hawthorn and beech go with the season (src/sim/foliage.ts)
      // its kind and season by the stretch it's in (60 m), so a hedge's boxes agree along it; out of leaf a little darker
      // on Low, which has no foliage texture to read as twigs
      const gx = Math.floor((ax + bx) / 120), gz = Math.floor((az + bz) / 120);
      const f = this.foliage(az, ya), ever = hash(gx * 0.11, gz * 0.13) < 0.4, u = hash(gz * 0.3, gx * 0.7), bare = !ever && u >= f.leaf;
      const c = WALL.copy(ever ? this.leafHedge : bare ? this.leafBare : u < f.turn ? this.leafBronze : this.leafMix.copy(this.leafHedge).lerp(this.leafSpring, f.fresh * 0.6)).multiplyScalar((0.85 + hash(az, ax) * 0.2) * (bare && this.low ? 0.72 : 1));
      b.prism([ax + nx, az + nz, bx + nx, bz + nz, bx - nx, bz - nz, ax - nx, az - nz], Math.min(ya, yb) - 0.3, (ya + yb) / 2 + list[k + 6]!, c, c);
    }
  }
  /** A mesh of pieces, in full or as blocks. */
  /** A building's wall and roof colours: each its own brick, render or stone, a little warmer or cooler, richer or
   * duller, lighter or darker. (Shared colours: copy before keeping.) */
  private colours(p: Piece): [THREE.Color, THREE.Color] {
    const k = hash(p.x, p.z) * 0.16 - 0.08, kh = hash(p.z, p.x) * 0.03 - 0.015, ks = hash(p.x + 7, p.z) * 0.14 - 0.07;
    // a rendered wall may be painted, in the region's colours (its style pack's `colour.paint` share)
    const pt = p.wall === 'r' ? this.paintAt(p.x, p.z) : null, hp = hash(p.x * 0.7 + 3, p.z * 0.9);
    const wall = pt && pt.colours.length && hp < pt.share ? pt.colours[Math.floor(hash(p.z * 1.3, p.x * 0.3) * pt.colours.length)]! : this.col.wall[p.wall] ?? this.col.wall.b!;
    return [WALL.copy(wall).offsetHSL(kh, ks, k), TOP.copy(this.col.top[p.top] ?? this.col.top.f!).offsetHSL(0, ks * 0.3, k * 0.6)];
  }
  /** The region's painted walls at a point (its style pack's colour.paint and paints), by 5 km square. */
  private paints = new Map<string, { share: number; colours: THREE.Color[] } | null>();
  private paintAt(x: number, z: number): { share: number; colours: THREE.Color[] } | null {
    const k = `${Math.floor(x / 5000)}_${Math.floor(z / 5000)}`;
    if (!this.paints.has(k)) { const c = this.styleAt?.(x, z).colour; this.paints.set(k, c?.paint && c.paints?.length ? { share: c.paint, colours: c.paints.map(h => new THREE.Color(h)) } : null); }
    return this.paints.get(k) ?? null;
  }
  /** A mesh of pieces and chimneys: in full, or far off (by the line with their roofs, else as blocks). */
  private mesh(list: Placed[], lod: 'full' | 'far', name: string, chimneys: number[]): THREE.Mesh {
    const b = new Builder();
    for (const q of list) {
      const [wall, top] = this.colours(q.p);
      drawPiece(b, q, wall, top, lod === 'full' ? 2 : q.near ? 1 : 0, this.col, this.houseAt(q.p.x, q.p.z));
    }
    for (let k = 0; k < chimneys.length; k += 5) drawChimney(b, chimneys[k]!, chimneys[k + 2]!, chimneys[k + 1]!, chimneys[k + 3]!, chimneys[k + 4]!, WALL.copy(this.col.wall.d!).offsetHSL(0, 0, hash(chimneys[k]!, 3) * 0.08 - 0.04));
    const m = new THREE.Mesh(b.geometry(), this.material); m.name = name; m.receiveShadow = true; m.castShadow = lod === 'full' && !this.low; m.matrixAutoUpdate = false;
    return m;
  }

  // ---- the ground's cover ----
  /** Paint a square's cover as it comes in: its far layer, and its near layer if it has one. */
  private paint(key: string, list: Cover[]): void {
    const C = this.cover; if (!C || !C.has(key)) return;
    this.covers.set(key, list);
    // its far layer: its own, a free one, or the one of a square gone from the world (else the farthest from the train)
    let far = C.far.get(key);
    if (far === undefined) {
      far = C.farOwner.indexOf(null);
      if (far < 0) {
        const [x, z] = this.coverAt, cost = (k: string) => { const [i, j] = k.split('_').map(Number) as [number, number]; return (this.squares.has(k) ? 0 : 1e9) + Math.hypot((i + 0.5) * SQUARE - x, (j + 0.5) * SQUARE - z); };
        let worst = 0, d = -1; C.farOwner.forEach((k, l) => { const c = k ? cost(k) : 0; if (c > d) { d = c; worst = l; } });
        const old = C.farOwner[worst]; if (old) { C.far.delete(old); C.mark(old, 'far', -1); }
        far = worst;
      }
      C.farOwner[far] = key; C.far.set(key, far);
    }
    // the far layer painted at its own size, its patterns judged at its own pixels (shrinking the near layer's fine
    // stripes to it made a moiré: a lattice of false lines across the far fields and water)
    const small = this.drawCover(key, list, FAR_PX); if (!small) return;
    (C.farTex.image.data as Uint8Array).set(small.data, far * FAR_PX * FAR_PX * 4);
    // only this layer sent again (not the whole array)
    C.farTex.addLayerUpdate(far); C.farTex.needsUpdate = true; C.mark(key, 'far', far);
    const near = C.nearOf.get(key);
    if (near !== undefined) { const big = this.drawCover(key, list); if (big) this.toNear(key, near, big); }
  }
  /** The squares nearest the train get a near layer, the farthest of those that have one giving it up; up to `budget`
   * painted a call. */
  private nearCover(x: number, z: number, budget = 3, until = Infinity): void {
    const C = this.cover; if (!C) return;
    this.coverAt = [x, z];
    const dist = (k: string) => { const [i, j] = k.split('_').map(Number) as [number, number]; return Math.hypot((i + 0.5) * SQUARE - x, (j + 0.5) * SQUARE - z); };
    const want = [...this.covers.keys()].filter(k => this.squares.has(k)).map(k => [k, dist(k)] as const).filter(([, d]) => d < COVER_REACH).sort((a, b) => a[1] - b[1]).slice(0, COVER_NEAR).map(([k]) => k);
    const wanted = new Set(want);
    for (const key of want) {
      if (C.nearOf.has(key)) continue;
      let layer = C.owner.indexOf(null);
      if (layer < 0) {
        let worst = -1, d = -1;
        C.owner.forEach((k, l) => { if (k && !wanted.has(k)) { const dk = dist(k); if (dk > d) { d = dk; worst = l; } } });
        if (worst < 0) break;
        const old = C.owner[worst]!; C.nearOf.delete(old); C.mark(old, 'near', -1); layer = worst;
      }
      const big = this.drawCover(key, this.covers.get(key)!); if (!big) break;
      C.owner[layer] = key; C.nearOf.set(key, layer); this.toNear(key, layer, big);
      // (up to `budget` a call, and after the first only while there's time this frame, `until`)
      if (--budget <= 0 || performance.now() > until) break;
    }
  }
  private toNear(key: string, layer: number, img: ImageData): void {
    const C = this.cover!;
    (C.nearTex.image.data as Uint8Array).set(img.data, layer * COVER_PX * COVER_PX * 4);
    C.nearTex.addLayerUpdate(layer); C.nearTex.needsUpdate = true; C.mark(key, 'near', layer);
  }
  /** A square's cover drawn at COVER_PX across: each area, then each street. */
  private drawCover(key: string, list: Cover[], px = COVER_PX): ImageData | null {
    const C = this.cover!, g = (px === COVER_PX ? C.canvas : C.small).getContext('2d', { willReadFrequently: true }); if (!g) return null;
    const [i, j] = key.split('_').map(Number) as [number, number], X = i * SQUARE, Z = j * SQUARE, k = px / SQUARE;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, px, px); g.setTransform(k, 0, 0, k, -X * k, -Z * k);
    g.lineCap = 'round'; g.lineJoin = 'round';
    const trace = (pts: Float32Array) => { g.beginPath(); for (let q = 0; q < pts.length; q += 2) { const x = pts[q]!, z = pts[q + 1]!; if (q) g.lineTo(x, z); else g.moveTo(x, z); } };
    const k2 = k;
    // the areas, the big first; water with a bank of reeds and scrub round it, every area with a darker edge. Fields
    // differ one from the next by a rule (a hash of where each is): a green ley, pale grazing, stubble or ploughland,
    // with the drills or the mower's stripes across them at the field's own angle; parks and pitches get stripes too
    // the land here (src/render/land.ts): the region's grass and what its fields hold this month
    // (at the square's own height: a valley 1,000 m up has its own climate, dormant after the frosts while the lowlands
    // are still green)
    const cx0 = (i + 0.5) * SQUARE, cz0 = (j + 0.5) * SQUARE;
    const land = this.landAt(cx0, cz0, this.h.heightAt(cx0, cz0)), grass = groundColours(land).grass;
    // the local stone (pack `build.stone`): Devon's red cliffs and red sand, where the region has its own
    const stone = this.styleAt?.(cx0, cz0).stone;
    const sandC = stone?.sand ? '#' + mapColor(stone.sand, C.colours.n!).getHexString() : C.colours.n!;
    const rockC = stone?.rock ? '#' + mapColor(stone.rock, C.colours.rock!).getHexString() : C.colours.rock!;
    for (const c of list) {
      if (c.cls === 'r') continue;
      // the sea (tools/line/coast.mjs: closed from OSM's coastline) the water's colour, open to the sky, no reed bank; an
      // island cut back out of it to the bare ground; sand, shingle and beaches over its edge
      if (c.cls === 'l') { trace(c.pts); g.closePath(); g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000'; g.fill(); g.globalCompositeOperation = 'source-over'; continue; }
      // (the sea's edge carried 1.5 m landward, so no seam of bare ground opens between it and a beach drawn over it)
      if (c.cls === 'u' || c.cls === 'n') { trace(c.pts); g.closePath(); g.fillStyle = c.cls === 'n' ? sandC : C.colours.u!; g.fill(); if (c.cls === 'u') { g.strokeStyle = C.colours.u!; g.lineWidth = 3; g.stroke(); } continue; }
      const colour = C.colours[c.cls]; if (!colour) continue;
      trace(c.pts); g.closePath();
      // water: a bank of reeds and scrub round it, then a margin of wet mud and stones at the water's edge (the fill
      // covers the inner half of each)
      if (c.cls === 'a') { g.strokeStyle = C.colours.k!; g.lineWidth = 7; g.stroke(); g.strokeStyle = C.colours.shore!; g.lineWidth = 3; g.stroke(); }
      const field = c.cls === 'f' || c.cls === 'e' || c.cls === 'V' || c.cls === 'O' || c.cls === 'M', h1 = hash(Math.round(c.pts[0]! * 3), Math.round(c.pts[1]! * 3)), h2 = hash(Math.round(c.pts[1]! * 7), Math.round(c.pts[0]! * 5));
      // a field the map says the use of (vineyard, orchard, meadow) is that; any other by the region's and the month's rule
      const paint = field ? fieldPaint(land, grass, h1, h2, MAPPED_FIELD[c.cls]) : null;
      g.fillStyle = paint ? paint.fill : colour; g.fill();
      // a lake's or a river's shallows (docs/ART.md, Water): a band a few metres in from its edge in the water's key two
      // levels greener (the shader keeps it water, paler by how far off the key), clipped to the water
      if (c.cls === 'a') { g.save(); g.clip(); g.strokeStyle = C.colours.shallowLake!; g.lineWidth = 7; g.stroke(); g.restore(); trace(c.pts); g.closePath(); }
      // grass, scrub and woods a shade lighter or darker one from the next (wetter, drier, shadier)
      if (c.cls === 'p' || c.cls === 's' || c.cls === 'w' || c.cls === 'g' || c.cls === 'H') { g.fillStyle = h1 < 0.5 ? `rgba(0,0,0,${((0.5 - h1) * 0.2).toFixed(3)})` : `rgba(255,250,210,${((h1 - 0.5) * 0.14).toFixed(3)})`; g.fill(); }
      if (field || c.cls === 'p' || c.cls === 'h') {
        g.save(); g.clip();
        let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
        for (let q = 0; q < c.pts.length; q += 2) { x0 = Math.min(x0, c.pts[q]!); x1 = Math.max(x1, c.pts[q]!); z0 = Math.min(z0, c.pts[q + 1]!); z1 = Math.max(z1, c.pts[q + 1]!); }
        const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, r = Math.hypot(x1 - x0, z1 - z0) / 2 + 2, a = h2 * Math.PI, ca = Math.cos(a), sa = Math.sin(a);
        // the drills, furrows, rows or mowing stripes across it at the field's own angle; never closer than 4 px (a pattern
        // finer than that beats against the cover's pixels into broad false stripes, a moiré), so fine rows are drawn as
        // every second or third row, the right number of them, and the rest left to the tone
        const fine = paint ? paint.pitch : 9, pitch = fine * Math.ceil(4 / k2 / fine - 1e-6);
        g.lineWidth = pitch * (paint ? paint.width : 0.5); g.strokeStyle = paint ? paint.ink : 'rgba(255,255,230,0.07)';
        g.beginPath();
        for (let o = -r; o <= r; o += pitch) { g.moveTo(cx + ca * -r - sa * o, cz + sa * -r + ca * o); g.lineTo(cx + ca * r - sa * o, cz + sa * r + ca * o); }
        g.stroke();
        // tramlines: the sprayer's wheel tracks, pairs of pale lines 24 m apart across a crop
        if (paint?.tramlines) {
          g.strokeStyle = 'rgba(120,100,60,0.22)'; g.lineWidth = Math.max(0.5, 0.9 / k2); g.beginPath();
          for (let o = -r + h1 * 24; o <= r; o += 24) for (const d of [-0.9, 0.9]) { g.moveTo(cx + ca * -r - sa * (o + d), cz + sa * -r + ca * (o + d)); g.lineTo(cx + ca * r - sa * (o + d), cz + sa * r + ca * (o + d)); }
          g.stroke();
        }
        // an orchard's trees in rows
        if (paint?.dots && paint.dots.every * k2 >= 4) {
          const e = paint.dots.every; g.fillStyle = paint.dots.ink; g.beginPath();
          for (let o = -r; o <= r; o += e) for (let t = -r; t <= r; t += e) { const x = cx + ca * t - sa * o, z = cz + sa * t + ca * o; g.moveTo(x + paint.dots.r, z); g.arc(x, z, paint.dots.r, 0, Math.PI * 2); }
          g.fill();
        }
        // a darker, rougher headland round a field's edge where the tractor turns
        if (paint?.headland) { trace(c.pts); g.closePath(); g.strokeStyle = 'rgba(30,40,20,0.14)'; g.lineWidth = 9; g.stroke(); }
        g.restore();
      }
      // its edge: the outline traced again (the stripes above left their own lines as the canvas's path, and restore()
      // doesn't put the path back, so stroking it unclipped drew every field's stripes across the whole square)
      trace(c.pts); g.closePath();
      g.strokeStyle = c.cls === 'a' ? 'rgba(20,30,20,0.45)' : 'rgba(0,0,0,0.2)'; g.lineWidth = c.cls === 'a' ? 1.2 : 2; g.stroke();
    }
    // the waterways mapped only as lines: a bank of reeds and scrub, then the water, a stream at least 1.5 m across
    const waters = list.filter(c => c.cls === '~');
    for (const [style, extra] of [[C.colours.k!, 3], [C.colours.shore!, 1.2], [C.colours.a!, 0]] as const) {
      g.strokeStyle = style;
      for (const c of waters) { trace(c.pts); g.lineWidth = Math.max(1.5, c.w) + extra; g.stroke(); }
    }
    // the coast's lines: a sea wall's or a breakwater's stone at its width, a cliff's face a band of rock
    for (const c of list) {
      if (c.cls[0] !== 'K' || c.cls === 'Kp' || c.cls === 'Kq') continue;   // (piers are built, not painted)
      trace(c.pts); g.strokeStyle = c.cls === 'Kc' ? rockC : C.colours.stone!; g.lineWidth = Math.max(1.5, c.w); g.stroke();
    }
    // the sea's edge (docs/ART.md, Water): shallow water a few metres out from the beaches and the sea walls, and a line
    // of foam where the sea meets them, clipped to the sea so only its side is painted; the beaches painted again over
    // it. The shallows are the water's own key colour a few levels greener (so the shader still takes them as water and
    // tints them paler by how far off the key they are, src/render/buildings.ts coverPatch)
    const seas = list.filter(c => c.cls === 'u'), shores = list.filter(c => c.cls === 'n' || c.cls === 'Kw' || c.cls === 'Kb');
    if (seas.length && shores.length) {
      g.save(); g.beginPath();
      for (const c of seas) { for (let q = 0; q < c.pts.length; q += 2) { if (q) g.lineTo(c.pts[q]!, c.pts[q + 1]!); else g.moveTo(c.pts[q]!, c.pts[q + 1]!); } g.closePath(); }
      g.clip();
      for (const [style, wd] of [[C.colours.shallow!, 20], ['rgba(230,236,236,0.28)', 8], [C.colours.foam!, 3.6]] as const) {
        g.strokeStyle = style;
        for (const c of shores) { trace(c.pts); if (c.cls === 'n') g.closePath(); g.lineWidth = wd + (c.cls === 'n' ? 0 : Math.max(1.5, c.w)); g.stroke(); }
      }
      g.restore();
      for (const c of shores) if (c.cls === 'n') { trace(c.pts); g.closePath(); g.fillStyle = sandC; g.fill(); }
      for (const c of shores) if (c.cls !== 'n') { trace(c.pts); g.strokeStyle = C.colours.stone!; g.lineWidth = Math.max(1.5, c.w); g.stroke(); }
    }
    // the shade at the buildings' feet (docs/ART.md, Coherence): a soft dark band a metre or two round each footprint,
    // where the walls keep the sky's light off the ground, so a building sits in the ground instead of on it
    const feet = this.footprints.get(key) ?? [];
    for (const [alpha, wd] of [[0.1, 4.2], [0.13, 2.2]] as const) {
      g.strokeStyle = `rgba(0,0,0,${alpha})`; g.lineWidth = wd; g.beginPath();
      for (const cs of feet) { for (let q = 0; q < cs.length; q += 2) { if (q) g.lineTo(cs[q]!, cs[q + 1]!); else g.moveTo(cs[q]!, cs[q + 1]!); } g.closePath(); }
      g.stroke();
    }
    // the hedgerows along field edges (OSM's barrier=hedge and the LIDAR's growth by fields, src/render/world/tiles.ts),
    // painted so they read as lines across the far fields where no hedge is modelled: a soft shadow, then the hedge
    const hedges = this.hedgeLines.get(key) ?? [];
    for (const [style, extra] of [['rgba(0,0,0,0.18)', 2.2], [C.colours.hedgerow!, 0]] as const) {
      g.strokeStyle = style;
      for (const hd of hedges) { trace(hd.pts); g.lineWidth = 2.4 + Math.min(1.5, hd.h * 0.3) + extra; g.stroke(); }
    }
    // the streets, in layers so junctions join: a dark edge, the pavements (in a town; out of it a worn grass verge),
    // the carriageways, then the markings. Each street's line smoothed first (the map's corners cut twice, Chaikin's
    // way), so a bend reads as a curve, not a polygon's kinks
    const streets = list.filter(c => c.cls === 'r').map(c => ({ ...c, pts: smoothLine(c.pts) }));
    // a town where its streets are dense: more than TOWN_STREETS km of them in the square's km²
    let len = 0; for (const c of streets) for (let q = 2; q < c.pts.length; q += 2) len += Math.hypot(c.pts[q]! - c.pts[q - 2]!, c.pts[q + 1]! - c.pts[q - 1]!);
    const town = len / 1000 > TOWN_STREETS, rs = this.styleAt?.(X + SQUARE / 2, Z + SQUARE / 2)?.roads ?? ROADS_GB;
    const layers: [string, number][] = [['rgba(0,0,0,0.16)', 4.3], [town ? C.colours.v! : 'rgba(120,112,90,0.55)', town ? 3.5 : 1.6], [C.colours.r!, 0]];
    for (const [style, extra] of layers) {
      g.strokeStyle = style;
      for (const c of streets) { trace(c.pts); g.lineWidth = c.w + extra; g.stroke(); }
    }
    g.strokeStyle = C.colours.m!; g.lineWidth = Math.max(0.35, 0.7 / k2 / 2);
    for (const c of streets) {
      if (c.w >= 16) {
        // a dual carriageway or motorway: edge lines, the lanes' dashes each side, the central reservation
        g.setLineDash([]); g.globalAlpha = 0.85;
        for (const o of [-(c.w / 2 - 0.9), c.w / 2 - 0.9]) { trace(offset(c.pts, o)); g.stroke(); }
        g.setLineDash([3, 6]); g.globalAlpha = 0.7;
        for (const o of [-c.w / 4 - 0.4, c.w / 4 + 0.4]) { trace(offset(c.pts, o)); g.stroke(); }
        g.setLineDash([]); g.globalAlpha = 1; g.strokeStyle = C.colours.k!; const lw = g.lineWidth; g.lineWidth = 1.6; trace(c.pts); g.stroke(); g.lineWidth = lw; g.strokeStyle = C.colours.m!;
      } else if (c.w >= 10 || (!town && c.w >= 8 && !c.ow)) {
        // a two-way road's centre line by the country's dashes (a one-way street has none); out of town a main road's
        // edges lined too
        if (!c.ow) { g.setLineDash(rs.centre); g.globalAlpha = 0.75; trace(c.pts); g.stroke(); }
        if (rs.edge && !town && c.w >= 10) { g.setLineDash([]); g.globalAlpha = 0.6; for (const o of [-(c.w / 2 - 0.5), c.w / 2 - 0.5]) { trace(offset(c.pts, o)); g.stroke(); } }
      }
    }
    g.setLineDash([]); g.globalAlpha = 1;
    g.setTransform(1, 0, 0, 1, 0, 0);
    return g.getImageData(0, 0, px, px);
  }

  /** Every placed piece in the loaded squares (the checks and tests). */
  placed(): Placed[] { return [...this.squares.values()].flatMap(s => s.chunks.flatMap(c => c.list)); }
}

/** A line cut at its corners twice (Chaikin): each segment's quarter points in place of its corners, the ends kept, so
 *  the map's few points on a bend draw as a curve. */
function smoothLine(pts: Float32Array, times = 2): Float32Array {
  let p = pts;
  for (let t = 0; t < times && p.length >= 6; t++) {
    const n = p.length / 2, out = new Float32Array((n - 2) * 4 + 4);
    out[0] = p[0]!; out[1] = p[1]!; let o = 2;
    for (let q = 0; q < n - 1; q++) {
      const ax = p[q * 2]!, az = p[q * 2 + 1]!, bx = p[q * 2 + 2]!, bz = p[q * 2 + 3]!;
      if (q > 0) { out[o++] = ax * 0.75 + bx * 0.25; out[o++] = az * 0.75 + bz * 0.25; }
      if (q < n - 2) { out[o++] = ax * 0.25 + bx * 0.75; out[o++] = az * 0.25 + bz * 0.75; }
    }
    out[o++] = p[(n - 1) * 2]!; out[o++] = p[(n - 1) * 2 + 1]!;
    p = out.subarray(0, o);
  }
  return p;
}
/** km of streets in a square's km² above which it's a town (pavements; below, grass verges): a suburb has 15 to 20. */
const TOWN_STREETS = 6;
/** Britain's road markings, where no pack says (BuildStyle.roads). */
const ROADS_GB = { centre: [4, 8] as [number, number], edge: true };
/** A line of x, z pairs moved o m to its right (each point along the average of its segments' normals). */
function offset(pts: Float32Array, o: number): Float32Array {
  const n = pts.length / 2, out = new Float32Array(pts.length);
  for (let q = 0; q < n; q++) {
    const a = Math.max(0, q - 1), b = Math.min(n - 1, q + 1), dx = pts[b * 2]! - pts[a * 2]!, dz = pts[b * 2 + 1]! - pts[a * 2 + 1]!, L = Math.hypot(dx, dz) || 1;
    out[q * 2] = pts[q * 2]! - dz / L * o; out[q * 2 + 1] = pts[q * 2 + 1]! + dx / L * o;
  }
  return out;
}

/** Whether (x, z) is inside a ring of x, z pairs. */
function inRing(cs: number[], x: number, z: number): boolean {
  let k = false;
  for (let a = 0, b = cs.length - 2; a < cs.length; b = a, a += 2) { const ax = cs[a]!, az = cs[a + 1]!, bx = cs[b]!, bz = cs[b + 1]!; if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) k = !k; }
  return k;
}

// ---- the ground's cover, in the terrain's material ----
/** The cover classes that are a field the map says the use of (src/render/land.ts). */
const MAPPED_FIELD: Record<string, FieldKind> = { V: 'vines', O: 'orchard', M: 'meadow' };
/** A near square's cover is painted this many pixels across (1 m each: sharp looking down off the viaduct), a far one's
 * FAR_PX (4 m each, mipmapped and filtered at a slant, so far fields and hedgerows stay crisp without shimmering). */
const COVER_PX = 1024, FAR_PX = 256;
/** m: the most a pier's pavilion stands whose height the map doesn't give (one or two storeys). */
const PIER_HOUSE = 6;
/** m: a piece raised more than this with nothing under it is stood on the ground (placeBuildings). */
const LIFT_ALONE = 2.5;
/** How many squares have their cover at COVER_PX at once (the nearest, within COVER_REACH of the train). */
const COVER_NEAR = 6, COVER_REACH = 1600;
/** How many squares have a far layer at once, whatever the route's length: a layer is 256 KB (a third more mipmapped),
 * so a long route's every square (thousands from Plymouth to Inverness) was more than a GPU holds in one array and the
 * world wasn't built; and the index keeps a layer's number in a byte. A square gives its layer up when it has gone from
 * the world, else the farthest from the train. */
const COVER_FAR = 96;
interface Cover2 {
  nearTex: THREE.DataArrayTexture; farTex: THREE.DataArrayTexture; index: THREE.DataTexture; far: Map<string, number>; farOwner: (string | null)[]; has: (key: string) => boolean; nearOf: Map<string, number>; owner: (string | null)[];
  mark: (key: string, tier: 'near' | 'far', layer: number) => void; canvas: HTMLCanvasElement; small: HTMLCanvasElement; colours: Record<string, string>;
}
/** Give the terrain's material the ground's cover: two texture arrays (every square's far layer, and COVER_NEAR near
 * layers), and a small index texture saying which layers each square has (red the near layer, green the far, blue once
 * its far layer is painted, alpha while it has a near one); the cover's colour mixed into the ground's where it's painted. */
function coverPatch(mat: THREE.MeshLambertMaterial, keys: string[]): Cover2 {
  const n = keys.length, layers = (px: number, k: number) => {
    const t = new THREE.DataArrayTexture(new Uint8Array(px * px * 4 * k), px, px, k);
    // painted in sRGB, read back linear like every other colour
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
  };
  const nearTex = layers(COVER_PX, COVER_NEAR), farTex = layers(FAR_PX, Math.min(n, COVER_FAR));
  // (both mipmapped and filtered across a glancing angle: a near square's metre texels are far under a pixel at the
  // edge of its reach, and without them the fields' rows shimmer into false stripes as the train moves)
  farTex.generateMipmaps = true; farTex.minFilter = THREE.LinearMipmapLinearFilter; farTex.anisotropy = 4;
  nearTex.generateMipmaps = true; nearTex.minFilter = THREE.LinearMipmapLinearFilter; nearTex.anisotropy = 8;
  const ij = keys.map(k => k.split('_').map(Number) as [number, number]);
  const i0 = Math.min(...ij.map(p => p[0])), j0 = Math.min(...ij.map(p => p[1])), w = Math.max(...ij.map(p => p[0])) - i0 + 1, h = Math.max(...ij.map(p => p[1])) - j0 + 1;
  const idx = new Uint8Array(w * h * 4), far = new Map<string, number>(), cell = new Map<string, number>();
  ij.forEach(([i, j], k) => { cell.set(keys[k]!, ((j - j0) * w + (i - i0)) * 4); });
  const index = new THREE.DataTexture(idx, w, h); index.needsUpdate = true;
  const mark = (key: string, tier: 'near' | 'far', layer: number) => {
    const a = cell.get(key); if (a === undefined) return;
    if (tier === 'far') { idx[a + 1] = Math.max(0, layer); idx[a + 2] = layer < 0 ? 0 : 255; } else { idx[a] = Math.max(0, layer); idx[a + 3] = layer < 0 ? 0 : 255; }
    index.needsUpdate = true;
  };
  const key = (name: string, fallback: string) => ({ value: mapColor(name, fallback).clone().convertLinearToSRGB() });
  const uniforms = {
    uCover: { value: nearTex }, uCoverFar: { value: farTex }, uCoverIdx: { value: index }, uCoverGrid: { value: new THREE.Vector4(i0, j0, w, h) },
    uKeyWater: key('cover-water', '#3c5464'), uKeyYard: key('cover-yard', '#6d6b65'), uKeyCar: key('cover-car', '#5a5a57'), uKeyRoad: key('cover-street', '#4a4a48'), uKeyPave: key('cover-pave', '#7a7871'),
    uWater: { value: mapColor('cover-water', '#3c5464') }, uWaterSky: { value: mapColor('water-sky', '#7d93a8') }, uFillW: FILL, uUnexpose: UNEXPOSE, uShallow: { value: mapColor('water-shallow', '#5f7e78') },
  };
  const prev = mat.onBeforeCompile.bind(mat), prevKey = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (shader, r) => {
    prev(shader, r);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = 'varying vec2 vCoverXZ;\n' + shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvCoverXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    shader.fragmentShader = `varying vec2 vCoverXZ;
uniform highp sampler2DArray uCover; uniform highp sampler2DArray uCoverFar; uniform sampler2D uCoverIdx; uniform vec4 uCoverGrid;
float gShallow = 0.0;
uniform vec3 uWater; uniform vec3 uShallow; uniform vec3 uFillW; uniform float uUnexpose; uniform vec3 uKeyWater; uniform vec3 uKeyYard; uniform vec3 uKeyCar; uniform vec3 uKeyRoad; uniform vec3 uKeyPave; uniform vec3 uWaterSky;
float cKey(vec3 a, vec3 b) { return 1.0 - smoothstep(0.025, 0.07, distance(a, b)); }
float cHash(vec2 p) { vec3 p3 = fract(vec3(mod(p, 4096.0).xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float cNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(cHash(i), cHash(i + vec2(1.0, 0.0)), f.x), mix(cHash(i + vec2(0.0, 1.0)), cHash(i + vec2(1.0, 1.0)), f.x), f.y); }
` + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
{
  vec2 sq = floor(vCoverXZ / ${SQUARE.toFixed(1)}) - uCoverGrid.xy;
  if (sq.x >= 0.0 && sq.y >= 0.0 && sq.x < uCoverGrid.z && sq.y < uCoverGrid.w) {
    vec4 at = texture2D(uCoverIdx, (sq + 0.5) / uCoverGrid.zw);
    if (at.b > 0.5) {
      vec2 uv = fract(vCoverXZ / ${SQUARE.toFixed(1)});
      // soft edges (docs/ART.md, Coherence): where the cover is read from wanders by a metre or so, so every edge it
      // paints (a verge into a road, a field's into the next, sand into the sea) is ragged as the real one is, not a
      // ruled line; eased out far off, where a texel is a pixel or less, and kept inside the square
      { float cfw = length(fwidth(vCoverXZ));
        vec2 wob = (vec2(cNoise(vCoverXZ / 3.3), cNoise(vCoverXZ / 3.1 + 7.7)) - 0.5) * 2.2 + (vec2(cNoise(vCoverXZ / 0.9 + 3.1), cNoise(vCoverXZ / 0.8 + 9.3)) - 0.5) * 0.7 * (1.0 - smoothstep(0.15, 0.4, cfw));
        uv = clamp(uv + wob * (1.0 - smoothstep(0.6, 1.6, cfw)) / ${SQUARE.toFixed(1)}, ${(0.5 / COVER_PX).toFixed(5)}, ${(1 - 0.5 / COVER_PX).toFixed(5)}); }
      vec4 cov = at.a > 0.5 ? texture(uCover, vec3(uv, floor(at.r * 255.0 + 0.5))) : texture(uCoverFar, vec3(uv, floor(at.g * 255.0 + 0.5)));
      // close up a texel is many pixels: sharpen the cover's edge against the grass there (a kerb, a field's edge)
      // instead of a metre-wide blur, eased back to the texture's own softness once a texel is under a pixel
      { float tw = length(fwidth(vCoverXZ)) * ${(COVER_PX / SQUARE).toFixed(3)}, k = clamp(tw * 0.5, 0.06, 0.5);
        cov.a = mix(smoothstep(0.5 - k, 0.5 + k, cov.a), cov.a, smoothstep(0.6, 1.2, tw)); }
      diffuseColor.rgb = mix(diffuseColor.rgb, cov.rgb, cov.a * 0.92); gCover = cov.a;
      // what the cover is, by its colour (soft at the edges, where the colours blend): each paved kind its own texture
      vec3 c = pow(cov.rgb, vec3(1.0 / 2.2));
      float wW = cKey(c, uKeyWater) * cov.a, wY = cKey(c, uKeyYard) * cov.a, wC = cKey(c, uKeyCar) * cov.a, wR = cKey(c, uKeyRoad) * cov.a, wP = cKey(c, uKeyPave) * cov.a;
      vec2 p = vCoverXZ; float fw = length(fwidth(p)), nearF = 1.0 - smoothstep(0.6, 3.0, fw);
      // yards: a patchwork of concrete and tarmac, and the joints between slabs
      vec2 sl = abs(fract(p / 4.0) - 0.5);
      float joint = smoothstep(0.44, 0.49, max(sl.x, sl.y)) * (1.0 - smoothstep(0.15, 0.5, fw));
      // (each noise eased out before a pixel covers a fifth of its cell: no lattice far off)
      diffuseColor.rgb *= 1.0 + wY * (cNoise(p / 9.0) - 0.5) * 0.35 * (1.0 - smoothstep(1.8, 4.5, fw)) - wY * joint * 0.12;
      // car parks and roads: tarmac, patched and stained
      diffuseColor.rgb *= 1.0 + (wC + wR) * (cNoise(p / 3.0) - 0.5) * 0.22 * (1.0 - smoothstep(0.6, 1.5, fw)) + wC * (cNoise(p / 11.0) - 0.5) * 0.2 * (1.0 - smoothstep(2.2, 5.5, fw));
      // paving: slabs a touch lighter and darker
      diffuseColor.rgb *= 1.0 + wP * (cNoise(p / 1.2) - 0.5) * 0.18 * (1.0 - smoothstep(0.24, 0.6, fw));
      // water: a dark body that takes little light (the sky in it, below, does the work)
      // (the shallows, painted a few levels greener than the key: paler and greener, the bed showing through)
      gShallow = clamp((c.g - uKeyWater.g) * 50.0, 0.0, 1.0) * wW;
      diffuseColor.rgb = mix(diffuseColor.rgb, mix(uWater * 0.42, uShallow, gShallow * 0.7), wW);
      gWater = wW; gPaved = clamp(wY + wC + wR + wP, 0.0, 1.0);
    }
  }
#ifdef USE_COLOR
  // the sea beyond the squares: the ground's own vertices in the water's colour (src/render/terrain.ts, from the base's
  // sea), water as the cover's is, where no square's cover is painted
  if (gCover < 0.01) {
    float wV = cKey(pow(max(vColor.rgb, vec3(0.0)), vec3(1.0 / 2.2)), uKeyWater);
    if (wV > 0.0) { diffuseColor.rgb = mix(diffuseColor.rgb, uWater * 0.42, wV); gWater = max(gWater, wV); }
  }
#endif
}`).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
if (gWater > 0.01) {
  // the sky in the water (docs/ART.md, Water): Schlick's fresnel for water (2% looking straight down, nearly all at a
  // glance), so from high it's dark and from the bank it mirrors the horizon; the reflection is the sky as it is now
  // (the horizon's colour, which the fog follows through the day and the night, and the sky's fill overhead), broken
  // by ripples that tilt it towards the darker sky above and lighter horizon, faded with distance to a steady sheen
  vec3 up = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), toEye = normalize(vViewPosition);
  float fwW = length(fwidth(vCoverXZ));
  // (gone before its finest ripples, 1.6 a metre, are under two pixels: no moiré far off)
  float ripple = mix(cNoise(vCoverXZ * vec2(0.35, 1.4)) * 0.6 + cNoise(vCoverXZ * vec2(1.6, 0.5)) * 0.4, 0.5, smoothstep(0.12, 0.35, fwW));
  float cosT = clamp(dot(up, toEye) + (ripple - 0.5) * 0.18, 0.0, 1.0);
  // (water isn't a mirror: its waves tilt it towards the higher, bluer sky and cap what it reflects even at a glance)
  float fres = min(0.6, 0.02 + 0.98 * pow(1.0 - cosT, 5.0));
#ifdef USE_FOG
  vec3 horizonC = fogColor;
#else
  vec3 horizonC = uWaterSky;
#endif
  // (the sky the reflected ray meets: the horizon's colour at a glance, the fill higher up; the horizon's colour is the
  // background's, which isn't exposed, so it's taken back out of the exposure: a river never outshines its sky)
  vec3 skyC = mix(horizonC * uUnexpose, uFillW * 0.4, smoothstep(0.0, 0.4, cosT + 0.1));
  // a slow swell: the reflection brighter and darker in long patches, eased out before a pixel covers a fifth of them
  float swell = mix(cNoise(vCoverXZ * vec2(0.012, 0.03)) * 0.6 + cNoise(vCoverXZ * vec2(0.05, 0.025) + 4.0) * 0.4, 0.5, smoothstep(4.0, 10.0, fwW));
  totalEmissiveRadiance += skyC * gWater * fres * 0.9 * (0.82 + 0.36 * swell) * (1.0 - 0.5 * gShallow);
}`);
  };
  mat.customProgramCacheKey = () => prevKey() + '|cover';
  mat.needsUpdate = true;
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = COVER_PX;
  const small = document.createElement('canvas'); small.width = small.height = FAR_PX;
  const hex = (c: THREE.Color) => '#' + c.getHexString();
  const colours: Record<string, string> = {
    p: hex(mapColor('cover-park', '#5b7e44')), h: hex(mapColor('cover-pitch', '#628b48')), f: hex(mapColor('cover-field', '#76884b')), w: hex(mapColor('cover-wood', '#36553a')),
    s: hex(mapColor('cover-scrub', '#5c7142')), a: hex(mapColor('cover-water', '#3c5464')), y: hex(mapColor('cover-yard', '#827f77')), c: hex(mapColor('cover-car', '#6c6b67')),
    b: hex(mapColor('cover-bare', '#6b6c56')), e: hex(mapColor('cover-field', '#76884b')),
    V: hex(mapColor('soil-dry', '#a48d6c')), O: hex(mapColor('cover-park', '#5b7e44')), M: hex(mapColor('field-meadow', '#7f8a4e')), H: hex(mapColor('moor-heather', '#6a5650')),
    shore: hex(mapColor('cover-shore', '#5a5444')),
    shallow: (() => { const w = mapColor('cover-water', '#3c5464'), r = Math.round(w.clone().convertLinearToSRGB().r * 255) + 2, gg = Math.round(w.clone().convertLinearToSRGB().g * 255) + 5, b = Math.round(w.clone().convertLinearToSRGB().b * 255) + 2; return `rgb(${r},${gg},${b})`; })(),
    // (a lake's and a river's: the key only two levels greener, so their shallows are a hint, not the sea's pale band)
    shallowLake: (() => { const w = mapColor('cover-water', '#3c5464').clone().convertLinearToSRGB(); return `rgb(${Math.round(w.r * 255)},${Math.round(w.g * 255) + 2},${Math.round(w.b * 255)})`; })(),
    foam: hex(mapColor('foam', '#e6ecec')),
    hedgerow: hex(mapColor('hedgerow', '#34482c')), g: hex(mapColor('cover-allot', '#557940')), r: hex(mapColor('cover-street', '#555552')), v: hex(mapColor('cover-pave', '#8a877f')), k: hex(mapColor('cover-bank', '#3c4a33')), m: hex(mapColor('cover-marking', '#d8d6cc')),
    u: hex(mapColor('cover-water', '#3c5464')), n: hex(mapColor('cover-sand', '#c2b28a')), stone: hex(mapColor('cover-seawall', '#a39c8c')), rock: hex(mapColor('cover-rock', '#77705f')),
  };
  return { nearTex, farTex, index, far, farOwner: new Array<string | null>(Math.min(n, COVER_FAR)).fill(null), has: k => cell.has(k), nearOf: new Map(), owner: new Array<string | null>(COVER_NEAR).fill(null), mark, canvas, small, colours };
}

const E = new THREE.Euler(), Q2 = new THREE.Quaternion();
/** A placed tree's crown (at `b` in a list of TREE numbers): its depth and radius. Each species its own for the tree's
 *  height and spread, varied more tree by tree than species by species (about a quarter either way), a young tree (under
 *  about 12 m) narrower for its height than a grown one, and a little taller or squatter tree by tree; a broadleaf
 *  standing alone shows its trunk, its crown starting 1.5 to 3 m up (a hedgerow standard's 3.5 to 5, clear of its hedge),
 *  while a wood's clumps come fuller down. The far trees' distance bands go by this radius too (farTrees, fadeCrowns). */
function crownSize(list: ArrayLike<number>, b: number): { ch: number; rr: number } {
  const x = list[b]!, z = list[b + 2]!, ht = list[b + 3]!, r = list[b + 4]!, sp = list[b + 6]! & 15, standard = list[b + 6]! >= STANDARD;
  const u = 0.8 + hash(x * 0.9, z) * 0.45, c0 = crownOf(sp, ht, r), sh0 = SHAPES[sp]!, clear = standard ? 3.5 + hash(z * 1.7, x) * 1.5 : sh0.cone || r >= UNDER ? 0.5 : 1.5 + hash(z * 1.7, x) * 1.5;
  const tall = 0.88 + hash(z * 0.53, x * 0.21) * 0.24;
  return { ch: Math.min(c0.ch * (0.9 + u * 0.12) * tall, Math.max(1, ht - clear)), rr: c0.rr * u * (0.78 + 0.22 * Math.min(1, ht / 12)) };
}
/** Crowns that dissolve in over the last fifth of their distance band rather than appear at once: a far tree's band by
 *  its crown's radius (small ones to `all`, those BIG_TREE wide to FAR_TREES_MID, three times that to FAR_TREES_END, as
 *  farTrees chooses them), so a chunk's trees come into a band already faded out. A screen-door dither (discard, no
 *  blending): no sorting, no overdraw; near trees are well inside every band. */
function fadeCrowns<T extends THREE.Material>(mat: T, all: { value: number }): T {
  const before = mat.onBeforeCompile.bind(mat), key = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (shader, r) => {
    before(shader, r);
    shader.uniforms.uFadeAll = all;
    shader.vertexShader = 'uniform float uFadeAll;\nvarying float vTreeFade;\n' + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
vTreeFade = 1.0;
#ifdef USE_INSTANCING
{
  vec3 tp = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float tr = length(instanceMatrix[0].xyz), band = tr < ${BIG_TREE.toFixed(1)} ? uFadeAll : tr < ${(BIG_TREE * 3).toFixed(1)} ? ${FAR_TREES_MID.toFixed(1)} : ${FAR_TREES_END.toFixed(1)};
  vTreeFade = 1.0 - smoothstep(0.8 * band, band, distance(tp.xz, cameraPosition.xz));
}
#endif`);
    shader.fragmentShader = 'varying float vTreeFade;\n' + shader.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
if (vTreeFade < 0.999 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) > vTreeFade) discard;`);
  };
  mat.customProgramCacheKey = () => key() + '|fade';
  return mat;
}
/** A smooth noise of a point, 0 to 1, varying over some 60 m: the clumps trees by rule are sized in. */
function clump(x: number, z: number): number {
  const gx = x / 60, gz = z / 60, ix = Math.floor(gx), iz = Math.floor(gz), fx = gx - ix, fz = gz - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1);
  return a + (b - a) * sx + (c - a + (d - c - b + a) * sx) * sz;
}
/** Leafy crowns: smooth, lit from above, darker underneath and in towards the trunk. */
function crownMaterial(): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  mat.onBeforeCompile = shader => {
    shader.vertexShader = 'varying float vCrownY;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvCrownY = position.y;');
    shader.fragmentShader = 'varying float vCrownY;\n' + shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= mix(0.62, 1.06, smoothstep(-0.9, 0.8, vCrownY));');
  };
  mat.customProgramCacheKey = () => 'crown';
  return mat;
}
/** A bare crown's haze of twigs: see-through at its rim, denser and darker to its middle, no pattern to shimmer. */
function twigMaterial(): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, depthWrite: false });
  mat.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  float facing = abs(dot(normal, normalize(vViewPosition)));
  diffuseColor.a = 0.6 * smoothstep(0.05, 0.85, facing);
  diffuseColor.rgb *= mix(1.05, 0.72, facing);
}`);
  };
  mat.customProgramCacheKey = () => 'twigs';
  return mat;
}
/** A bare tree's branches, in a crown's unit sphere: the trunk carried up, six limbs out and up, and a shorter one off
 * each; tapered, four-sided, open-ended. */
function branchGeometry(sides = 4): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], up = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion(), dir = new THREE.Vector3();
  const limb = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, r0: number, r1: number) => {
    dir.set(x1 - x0, y1 - y0, z1 - z0); const L = dir.length(); dir.normalize();
    const g = new THREE.CylinderGeometry(r1, r0, L, sides, 1, true); g.translate(0, L / 2, 0); q.setFromUnitVectors(up, dir); g.applyQuaternion(q); g.translate(x0, y0, z0);
    parts.push(g.toNonIndexed());
  };
  limb(0, -1.1, 0, 0, 0.55, 0, 0.09, 0.03);
  for (let k = 0; k < 6; k++) {
    const a = k / 6 * Math.PI * 2 + hash(k, 3) * 0.6, y0 = -0.75 + k * 0.12, out = 0.78 + hash(k, 5) * 0.15, y1 = 0.1 + hash(k, 7) * 0.55;
    const x1 = Math.cos(a) * out, z1 = Math.sin(a) * out;
    limb(0, y0, 0, x1, y1, z1, 0.055, 0.012);
    const mx = x1 * 0.5, my = (y0 + y1) / 2, mz = z1 * 0.5, b = a + (hash(k, 9) - 0.5) * 1.6;
    limb(mx, my, mz, mx + Math.cos(b) * 0.4, my + 0.4, mz + Math.sin(b) * 0.4, 0.025, 0.008);
  }
  const g = mergeGeometries(parts)!; g.computeVertexNormals(); return g;
}
/** A crown's geometry made a little lumpy, each vertex pushed in or out the same for every copy, with its normals left
 * pointing out from the middle, so it's lit smooth and round. */
function smooth(g: THREE.BufferGeometry, amount: number): THREE.BufferGeometry {
  const p = g.attributes.position as THREE.BufferAttribute, n = new Float32Array(p.count * 3);
  for (let k = 0; k < p.count; k++) {
    const x = p.getX(k), y = p.getY(k), z = p.getZ(k), L = Math.hypot(x, y * 0.8, z) || 1, f = 1 + (hash(Math.round(x * 100), Math.round(z * 100) + Math.round(y * 37)) - 0.5) * 2 * amount;
    n[k * 3] = x / L; n[k * 3 + 1] = y * 0.8 / L; n[k * 3 + 2] = z / L; p.setXYZ(k, x * f, y * f, z * f);
  }
  g.setAttribute('normal', new THREE.BufferAttribute(n, 3)); return g;
}
const WALL = new THREE.Color(), TOP = new THREE.Color(), FOOT = new THREE.Color(), COPING = new THREE.Color(), M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3();
