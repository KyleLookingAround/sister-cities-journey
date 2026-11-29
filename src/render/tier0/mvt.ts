// A small Mapbox Vector Tile reader (the MVT 2.1 spec: a protocol buffer of layers, each with its features' tags and
// geometry as command-encoded integers), enough for the OpenFreeMap tiles round skeleton lines (src/render/tier0/osm.ts):
// the layers asked for, each feature's type (1 point, 2 line, 3 polygon), its tags and its geometry as rings or lines
// of tile coordinates (0 to the layer's extent, y down). No dependency.

export interface MvtFeature { type: number; tags: Record<string, string | number | boolean>; geom: number[][] }
export interface MvtLayer { name: string; extent: number; features: MvtFeature[] }

/** A protocol buffer reader over bytes. */
class Pbf {
  pos = 0;
  constructor(readonly buf: Uint8Array, readonly end = buf.length) {}
  varint(): number {
    let v = 0, shift = 0, b: number;
    do { b = this.buf[this.pos++]!; v += (b & 0x7f) * 2 ** shift; shift += 7; } while (b & 0x80 && shift < 64);
    return v;
  }
  svarint(): number { const v = this.varint(); return v % 2 === 1 ? (v + 1) / -2 : v / 2; }
  bytes(): Uint8Array { const n = this.varint(), s = this.buf.subarray(this.pos, this.pos + n); this.pos += n; return s; }
  skip(wire: number): void {
    if (wire === 0) this.varint(); else if (wire === 1) this.pos += 8; else if (wire === 2) { const n = this.varint(); this.pos += n; } else if (wire === 5) this.pos += 4;
    else throw new Error(`mvt: wire type ${wire}`);
  }
}
const UTF8 = new TextDecoder();

/** A value message: a string, a number or a boolean. */
function value(p: Pbf): string | number | boolean {
  const n = p.varint(), end = p.pos + n; let v: string | number | boolean = '';
  while (p.pos < end) {
    const tag = p.varint(), f = tag >> 3, w = tag & 7;
    if (f === 1) v = UTF8.decode(p.bytes());
    else if (f === 2) { v = new DataView(p.buf.buffer, p.buf.byteOffset + p.pos, 4).getFloat32(0, true); p.pos += 4; }
    else if (f === 3) { v = new DataView(p.buf.buffer, p.buf.byteOffset + p.pos, 8).getFloat64(0, true); p.pos += 8; }
    else if (f === 4 || f === 5) v = p.varint();
    else if (f === 6) v = p.svarint();
    else if (f === 7) v = !!p.varint();
    else p.skip(w);
  }
  return v;
}

/** Geometry commands to rings or lines (a point's are single-point lists). */
function geometry(cmds: number[]): number[][] {
  const out: number[][] = []; let x = 0, y = 0, cur: number[] | null = null;
  for (let i = 0; i < cmds.length;) {
    const c = cmds[i++]!, id = c & 7, n = c >> 3;
    if (id === 7) { if (cur && cur.length >= 2) cur.push(cur[0]!, cur[1]!); continue; }
    for (let k = 0; k < n; k++) {
      const dx = cmds[i++]!, dy = cmds[i++]!; x += (dx >> 1) ^ -(dx & 1); y += (dy >> 1) ^ -(dy & 1);
      if (id === 1) { cur = [x, y]; out.push(cur); } else cur?.push(x, y);
    }
  }
  return out;
}

/** The named layers of a tile (all of them if `want` is empty). */
export function readTile(bytes: Uint8Array, want: readonly string[] = []): MvtLayer[] {
  const p = new Pbf(bytes), layers: MvtLayer[] = [];
  while (p.pos < p.end) {
    const tag = p.varint();
    if (tag >> 3 !== 3 || (tag & 7) !== 2) { p.skip(tag & 7); continue; }
    const len = p.varint(), end = p.pos + len;
    let name = '', extent = 4096; const keys: string[] = [], vals: (string | number | boolean)[] = [], raw: { type: number; tags: number[]; geom: number[] }[] = [];
    while (p.pos < end) {
      const t = p.varint(), f = t >> 3, w = t & 7;
      if (f === 1) name = UTF8.decode(p.bytes());
      else if (f === 3) keys.push(UTF8.decode(p.bytes()));
      else if (f === 4) vals.push(value(p));
      else if (f === 5) extent = p.varint();
      else if (f === 2) {
        const fn = p.varint(), fe = p.pos + fn, feat = { type: 0, tags: [] as number[], geom: [] as number[] };
        while (p.pos < fe) {
          const ft = p.varint(), ff = ft >> 3, fw = ft & 7;
          if ((ff === 2 || ff === 4) && fw === 2) { const pn = p.varint(), pe = p.pos + pn, arr = ff === 2 ? feat.tags : feat.geom; while (p.pos < pe) arr.push(p.varint()); }
          else if (ff === 3) feat.type = p.varint();
          else p.skip(fw);
        }
        raw.push(feat);
      } else p.skip(w);
    }
    p.pos = end;
    if (want.length && !want.includes(name)) continue;
    layers.push({ name, extent, features: raw.map(r => {
      const tags: MvtFeature['tags'] = {};
      for (let k = 0; k + 1 < r.tags.length; k += 2) tags[keys[r.tags[k]!]!] = vals[r.tags[k + 1]!]!;
      return { type: r.type, tags, geom: geometry(r.geom) };
    }) });
  }
  return layers;
}
