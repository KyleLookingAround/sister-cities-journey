// The shared store of fetched source data (tools/rawstore.mjs): a float raster's bytes go in split into planes and
// gzipped, and come back exactly; a text file the same, without the planes; each mirrored folder under data/raw/ has its
// key under raw/ by its source's id and version (a region's folder name kept in it), and a folder that isn't mirrored
// (Copernicus's 30 MB tiles, the country extracts) has none; every source names an open licence that lets it be passed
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
  assert.equal(rs.storeKey('canopy-manchester/3_-5.u8.gz').key, 'raw/meta-wri-chm-squares/v1/canopy-manchester/3_-5.u8.gz.gz');
  assert.equal(rs.storeKey('canopy/0313131.head').key, 'raw/meta-wri-chm/v1/0313131.head.gz');
  assert.equal(rs.storeKey('osm-channel-extract/3_4~ab12cd34.opl').source.id, 'osm');
  // (the store refuses a ~ in a key: an extract's square cut has its ~ as a !)
  assert.equal(rs.storeKey('osm-channel-extract/3_4~ab12cd34.opl').key, 'raw/osm/v1/osm-channel-extract/3_4!ab12cd34.opl.gz');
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
  assert.ok(rs.BUDGET_MB <= 400);
  // each source its own share, the shares within the budget, the EA's and OSM's the biggest
  const cap = (id: string) => rs.SOURCES.find((x: any) => x.id === id).capMB;
  assert.ok(rs.SOURCES.every((x: any) => x.capMB > 0) && rs.SOURCES.reduce((a: number, x: any) => a + x.capMB, 0) <= rs.BUDGET_MB);
  assert.ok(cap('ea-lidar-dtm-1m') >= cap('meta-wri-chm-squares') && cap('osm') >= cap('meta-wri-chm-squares'));
});
