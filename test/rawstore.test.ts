// The shared store of fetched source data (tools/rawstore.mjs): a float raster's bytes go in split into planes and
// gzipped, and come back exactly; a text file the same, without the planes; each mirrored folder under data/raw/ has its
// key under raw/ by its source's id and version (a region's folder name kept in it), and a folder that isn't mirrored
// (Copernicus's tiles, the country extracts, an extract's square cuts, the canopy map and its squares, DGM1) has none; every source names an open licence that lets it be passed
// on, and its largest file is under the bucket's 2 MB; each has a share of the budget, the EA's and OSM's the biggest;
// the attribution names every one.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const TOOL = '../tools/rawstore.mjs';
const rs: any = await import(TOOL);

test('a float raster comes back exactly, smaller than plain gzip', async () => {
  const { gzipSync } = await import('node:zlib');
  const f = Float32Array.from({ length: 250000 }, (_, i) => 40 + Math.sin(i / 300) * 5 + (i % 7) * 0.013), b = Buffer.from(f.buffer);
  const p = rs.pack('dtm/fine-1-2.f32', b);
  assert.equal(Buffer.compare(rs.unpack('dtm/fine-1-2.f32', p), b), 0);
  assert.ok(p.length < gzipSync(b, { level: 9 }).length * 0.7, `${p.length}`);
  const t = Buffer.from(JSON.stringify({ elements: [{ type: 'node', id: 1 }] }));
  assert.equal(Buffer.compare(rs.unpack('osm/a.json', rs.pack('osm/a.json', t)), t), 0);
});

test('keys by source, version and tile; unmirrored folders have none', () => {
  assert.equal(rs.storeKey('dtm/fine-383500-389500.f32').key, 'raw/ea-lidar-dtm-1m/v1/fine-383500-389500.f32.gz');
  assert.equal(rs.storeKey('dsm-last/fine-1-2.f32').key, 'raw/ea-lidar-dsm-last-1m/v1/fine-1-2.f32.gz');
  assert.equal(rs.storeKey('osm-route/-2.15800_53.40500_-2.15700_53.40560.json').key, 'raw/osm/v1/osm-route/-2.15800_53.40500_-2.15700_53.40560.json.gz');
  assert.equal(rs.storeKey('bounds-channel/3_4.json').key, 'raw/osm-overpass-bounds/v1/bounds-channel/3_4.json.gz');
  // (the store refuses a ~ in a key: a name with one has it as a !)
  assert.equal(rs.storeKey('osm-line/a~b.json').key, 'raw/osm/v1/osm-line/a!b.json.gz');
  // not kept: what's re-derivable (an extract's square cuts, the canopy's squares) or served freely (the canopy map, DGM1)
  assert.equal(rs.storeKey('osm-channel-extract/3_4~ab12cd34.opl'), null);
  assert.equal(rs.storeKey('canopy-manchester/3_-5.u8.gz'), null);
  assert.equal(rs.storeKey('canopy/0313131.head'), null);
  assert.equal(rs.storeKey('bayern-dgm1/650_5480.tif'), null);
  assert.equal(rs.storeKey('copernicus/Copernicus_DSM_COG_10_N53_00_W003_00_DEM.tif'), null);
  assert.equal(rs.storeKey('pbf/france-latest.osm.pbf'), null);
  assert.equal(rs.storeKey('dtm'), null);
});

test('every source is open-licensed, small enough for the bucket, and in the attribution', () => {
  const text = rs.attribution();
  for (const s of rs.SOURCES) {
    assert.match(s.licence, /^(Open Government Licence v3\.0|CC BY 4\.0|ODbL 1\.0)$/, s.id);
    assert.ok(s.maxKB * 1024 < 2097152, s.id);
    assert.ok(text.includes(`raw/${s.id}/`) && text.includes(s.licence), s.id);
  }
  assert.ok(rs.BUDGET_MB <= 300);
  // the whole bucket's lines: reported past 600 MB, raw/ held past 750 (the project's storage is 1 GB in all)
  assert.ok(rs.REPORT_MB === 600 && rs.HOLD_MB === 750);
  // each source its own share, the shares within the budget, the EA's and OSM's the biggest
  const cap = (id: string) => rs.SOURCES.find((x: any) => x.id === id).capMB;
  assert.ok(rs.SOURCES.every((x: any) => x.capMB > 0) && rs.SOURCES.reduce((a: number, x: any) => a + x.capMB, 0) <= rs.BUDGET_MB);
  assert.ok(cap('ea-lidar-dtm-1m') >= 40 && cap('osm') >= 40);
  // the sources no longer kept are cleared to nothing, and still credited while their files are there
  for (const r of rs.RETIRED) assert.ok(r.capMB === 0 && text.includes(`raw/${r.id}/`) && text.includes(r.licence), r.id);
});
