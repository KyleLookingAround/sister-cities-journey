// The culture packs (src/sim/packs.ts, src/data/packs/): every pack is well formed and finds its place, a place's
// chain runs from its country to its most specific pack, tags come from the packs, the map, the date and the weather,
// the most specific level weighs most and replaces by id, every choice is the same for the same key, and the content
// keeps to the rules (no unfilled slots, made-up bands, nothing for a poster to name that shouldn't be). node:test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  chainAt, contextAt, dateTags, decalFor, kitFor, mapTags, matchFor, newspaperFor, poolOf, pickFrom, shopFor, snippetsFor,
  soundFor, weatherTags, metroStyleAt, genreOf, crewFor, travelFor, busyness, type Packs, type Spot,
} from '../src/sim/packs.ts';
import { dressHalls } from '../src/sim/stops.ts';
import { net, routeOf } from './net.ts';

const root = fileURLToPath(new URL('../src/data/packs/', import.meta.url));
function load(): { packs: Packs; spots: Record<string, Spot[]> } {
  const packs: Packs = {}, spots: Record<string, Spot[]> = {};
  const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (f.endsWith('.json')) {
    const rel = relative(root, p).replace(/\\/g, '/').replace(/\.json$/, ''), j = JSON.parse(readFileSync(p, 'utf8'));
    if (rel.startsWith('spots/')) spots[rel.slice(6)] = j.spots; else packs[rel] = j;
  } } };
  walk(root);
  return { packs, spots };
}
const { packs, spots } = load();
const DATE = '2026-11-28';   // the route's Saturday
const at = (id: string) => ({ lat: net.places[id]!.lat, lon: net.places[id]!.lon });
const ctxOf = (id: string, o: { date?: string; extra?: string[] } = {}) => contextAt(packs, spots[net.places[id]!.region] ?? [], at(id), { place: id, date: o.date ?? DATE, weather: { kind: 'drizzle', temp: 5 }, extra: o.extra ?? [] });

test('packs: every pack is well formed, sits under its parent, and keeps to the content rules', () => {
  for (const [path, p] of Object.entries(packs)) {
    assert.ok(p.name && p.where && Array.isArray(p.items), `${path} has a name, a where and items`);
    if (path.includes('/')) assert.ok(packs[path.slice(0, path.lastIndexOf('/'))], `${path}'s parent pack exists`);
    for (const it of p.items) {
      assert.ok(typeof it.kind === 'string', `${path}: an item without a kind`);
      for (const t of [it.title, it.text, it.name, ...(it.lines ?? []), ...(it.headlines ?? [])]) if (t) {
        for (const slot of t.match(/\{(\w+)\}/g) ?? []) {
          const s = slot.slice(1, -1);
          // a slot a pack can't fill must come with the tag that brings the map's names for it
          if (!['band', 'venue', 'place', 'day', 'date', 'phrase', 'name', 'club', 'writer', 'crew', 'dest'].includes(s)) assert.ok(it.tags?.includes(s), `${path}: {${s}} needs the tag ${s}`);
        }
        assert.doesNotMatch(t, /claude|anthropic/i);
      }
      for (const c of [...(it.palette ?? []), ...(it.colours ?? []), ...(it.palettes ?? []).flat()]) assert.match(c, /^#[0-9a-f]{6}$/i, `${path}: colour ${c}`);
      // what's drawn by reference says what it nods to
      if (['poster-style', 'crew', 'travel', 'motif', 'billboard'].includes(it.kind)) assert.ok(it.note, `${path}: a ${it.kind} item says what it is in its note`);
    }
  }
});

test('packs: each place finds its chain, country to local', () => {
  assert.deepEqual(chainAt(packs, at('stockport'), 'stockport'), ['gb', 'gb/north-west', 'gb/north-west/greater-manchester', 'gb/north-west/greater-manchester/stockport']);
  assert.deepEqual(chainAt(packs, at('piccadilly'), 'piccadilly').at(-1), 'gb/north-west/greater-manchester/manchester-city-centre');
  assert.deepEqual(chainAt(packs, at('levenshulme'), 'levenshulme').at(-1), 'gb/north-west/greater-manchester/levenshulme-heaton-chapel');
  assert.deepEqual(chainAt(packs, at('heaton-chapel')).at(-1), 'gb/north-west/greater-manchester/levenshulme-heaton-chapel');
  // Ardwick has no local pack: the city region's
  assert.deepEqual(chainAt(packs, at('ardwick'), 'ardwick').at(-1), 'gb/north-west/greater-manchester');
  assert.deepEqual(chainAt(packs, at('heilbronn-hbf'), 'heilbronn-hbf'), ['de', 'de/baden-wuerttemberg', 'de/baden-wuerttemberg/heilbronn']);
  assert.deepEqual(chainAt(packs, { lat: 43.344, lon: 3.216 }), ['fr', 'fr/occitanie']);  // Béziers: Occitanie's pack
  assert.deepEqual(chainAt(packs, { lat: 50.72, lon: 1.61 }), ['fr', 'fr/hauts-de-france']);  // Boulogne, inside Britain's old box
  assert.deepEqual(chainAt(packs, { lat: 48.88, lon: 2.355 }), ['fr', 'fr/ile-de-france']);   // Paris Gare du Nord: France's, and Île-de-France's best time
  assert.deepEqual(chainAt(packs, { lat: 51.5, lon: -0.12 }), ['gb']);                // London: the country's only
  assert.deepEqual(chainAt(packs, { lat: 56.82, lon: -5.1 }), ['gb', 'gb/scotland']);  // Fort William
  assert.deepEqual(chainAt(packs, { lat: 51.476, lon: -3.18 }), ['gb', 'gb/wales']);   // Cardiff
  assert.deepEqual(chainAt(packs, { lat: 54.89, lon: -2.93 }).at(-1), 'gb/north-west'); // Carlisle stays English
  assert.deepEqual(chainAt(packs, { lat: 53.19, lon: -2.89 }).at(-1), 'gb/north-west'); // Chester too
  assert.deepEqual(chainAt(packs, { lat: 40.4, lon: -3.7 }), []);                     // Madrid: no pack yet
});

test('packs: tags from the packs, the map, the date and the weather', () => {
  const s = ctxOf('stockport');
  for (const t of ['uk', 'north', 'manchester', 'stockport', 'hats', 'autumn', 'christmas', 'saturday', 'rain', 'cold']) assert.ok(s.tags.has(t), `Stockport has ${t}`);
  assert.equal(s.lang, 'en-GB');
  assert.equal(ctxOf('heilbronn-hbf').lang, 'de-DE');
  // the map: a stadium's tag within its reach, not beyond
  const ground: Spot[] = [{ tag: 'football', name: 'Somewhere Park', lat: 53.4, lon: -2.2 }];
  assert.ok(mapTags(ground, { lat: 53.405, lon: -2.2 }).tags.has('football'));
  assert.equal(mapTags(ground, { lat: 53.45, lon: -2.2 }).tags.has('football'), false);
  assert.deepEqual(mapTags(ground, { lat: 53.401, lon: -2.2 }).names.football, ['Somewhere Park']);
  // the date and the weather
  assert.ok(dateTags('2026-11-05').includes('bonfire'));
  assert.ok(!dateTags('2026-07-05').includes('christmas'));
  assert.ok(dateTags('2026-12-20').includes('christmas'));
  assert.deepEqual(weatherTags({ kind: 'clear', temp: 12 }), ['dry']);
  assert.ok(weatherTags({ kind: 'rain', temp: 2 }).includes('cold'));
});

test('packs: the map spots for each region exist and tag the places near them', () => {
  for (const r of Object.keys(net.regions)) assert.ok((spots[r] ?? []).length > 50, `${r} has spots`);
  // Piccadilly is near the canals and the universities' edge; Heilbronn by the Neckar
  assert.ok(ctxOf('piccadilly').tags.has('canal'), 'a canal near Piccadilly');
  assert.ok(ctxOf('heilbronn-hbf').tags.has('river'), 'the Neckar near Heilbronn Hbf');
});

test('packs: the most specific level weighs most, an id deeper down replaces, and tags filter', () => {
  const s = ctxOf('stockport'), murals = poolOf(packs, s, 'mural');
  const hat = murals.find(m => m.item.motif === 'hat' && !m.item.text), heart = murals.find(m => m.item.motif === 'heart');
  assert.ok(hat && heart && hat.w > heart.w * 10, 'a Stockport hat outweighs the country\'s heart');
  // the city region's bee mural (id mural:bee) is there once; the city centre's own replaces it there
  assert.equal(murals.filter(m => m.item.id === 'mural:bee').length, 1);
  const c = ctxOf('piccadilly'), bee = poolOf(packs, c, 'mural').filter(m => m.item.id === 'mural:bee');
  assert.equal(bee.length, 1); assert.equal(bee[0]!.depth, 3);
  // a Christmas poster in late November, none in July
  assert.ok(poolOf(packs, s, 'poster').some(p => p.item.tags?.includes('christmas')));
  assert.ok(!poolOf(packs, ctxOf('stockport', { date: '2026-07-11' }), 'poster').some(p => p.item.tags?.includes('christmas')));
  // Heilbronn draws German, never English
  assert.ok(poolOf(packs, ctxOf('heilbronn-hbf'), 'snippet').every(p => !/\b(the|is|our)\b/i.test(p.item.text ?? '')));
});

test('packs: the same key gives the same choice; different keys vary', () => {
  const s = ctxOf('levenshulme', { extra: ['cutting'] });
  assert.deepEqual(decalFor(packs, s, 'cutting', 'k:1'), decalFor(packs, s, 'cutting', 'k:1'));
  const seen = new Set<string>(); let on = 0;
  for (let i = 0; i < 400; i++) { const d = decalFor(packs, s, 'cutting', `cut:${i}`); if (d) { on++; seen.add(d.id); } }
  assert.ok(on > 120 && on < 300, `about two fifths of a cutting's slots painted (${on})`);
  assert.ok(seen.size > 15, `variety (${seen.size})`);
  assert.deepEqual(pickFrom(poolOf(packs, s, 'band'), 'x'), pickFrom(poolOf(packs, s, 'band'), 'x'));
});

test('packs: posters fill every slot; hoardings mostly carry posters', () => {
  for (const id of ['stockport', 'piccadilly', 'levenshulme', 'heilbronn-hbf', 'neckarsulm']) {
    const c = ctxOf(id, { extra: ['station'] });
    let posters = 0;
    for (let i = 0; i < 200; i++) {
      const d = decalFor(packs, c, 'hoarding', `${id}:h:${i}`); if (!d) continue;
      if (d.kind === 'poster') posters++;
      for (const l of d.lines) assert.doesNotMatch(l, /\{\w+\}/, `${id}: an unfilled slot in "${l}"`);
      assert.ok(d.size[0] > 0 && d.size[1] > 0);
    }
    assert.ok(posters > 120, `${id}: posters on the hoardings (${posters})`);
  }
});

test('packs: newspapers, snippets, shops, sounds and match days', () => {
  const s = ctxOf('stockport'), h = ctxOf('heilbronn-hbf');
  const paper = newspaperFor(packs, s, 'seed:1'); assert.ok(paper && paper.masthead && paper.headline);
  assert.deepEqual(newspaperFor(packs, s, 'seed:1'), paper);
  const sn = snippetsFor(packs, s, 'seed:1', 4); assert.equal(sn.length, 4); assert.equal(new Set(sn.map(x => x.text)).size, 4);
  const de = snippetsFor(packs, h, 'seed:1', 3); assert.ok(de.every(x => x.gloss), 'German snippets carry a gloss for the language hook');
  const shop = shopFor(packs, s, 'shop:1'); assert.ok(shop && shop.name && shop.palette.length === 2);
  assert.equal(soundFor(packs, s, 'chime')?.name, 'national-rail');
  assert.equal(soundFor(packs, h, 'chime')?.name, 'db-gong');
  assert.equal(soundFor(packs, contextAt(packs, [], { lat: 43.344, lon: 3.216 }, { date: DATE }), 'chime')?.name, 'sncf');
  // match days: Saturdays in the season only, the colours a club's
  const weekday = ctxOf('piccadilly', { date: '2026-11-25' });
  assert.equal(matchFor(packs, weekday), null); assert.equal(kitFor(packs, weekday, 'k'), null);
  let some = 0;
  for (let w = 0; w < 12; w++) {
    const d = new Date(Date.UTC(2026, 8, 5 + w * 7)).toISOString().slice(0, 10), m = matchFor(packs, ctxOf('piccadilly', { date: d }));
    if (m) { some++; assert.ok(m.colours.length >= 2 && /^\d\d:\d\d$/.test(m.kickoff)); }
  }
  assert.ok(some >= 3 && some <= 12, `home matches over a dozen Saturdays (${some})`);
  assert.equal(matchFor(packs, ctxOf('piccadilly', { date: '2026-07-04' })), null, 'none in the close season');
});

test('packs: a wall near a ground wears its club\'s colours', () => {
  const near: Spot[] = [{ tag: 'football', name: 'Edgeley Park', lat: 53.399, lon: -2.172 }];
  const c = contextAt(packs, near, { lat: 53.401, lon: -2.17 }, { date: DATE, extra: ['bridge'] });
  let club = null;
  for (let i = 0; i < 400 && !club; i++) { const d = decalFor(packs, c, 'bridge', `b:${i}`); if (d?.style === 'club') club = d; }
  assert.ok(club, 'some bridge near the ground is painted in club colours');
  assert.deepEqual(club!.lines, ['COUNTY']);
});

test('packs: rain comes from the weather, not the region: a dry day draws nothing about rain', () => {
  const dry = contextAt(packs, spots.manchester ?? [], at('stockport'), { place: 'stockport', date: DATE, weather: { kind: 'clear', temp: 9 } });
  assert.ok(!dry.tags.has('rain'));
  for (const kind of ['snippet', 'phrase', 'poster']) assert.ok(poolOf(packs, dry, kind).every(p => !p.item.tags?.includes('rain')), kind);
});

test('packs: a metro\'s stations take the network\'s style, the deepest pack winning field by field', () => {
  const paris = metroStyleAt(packs, at('chatelet')), nbg = metroStyleAt(packs, at('plarrer')), mcr = metroStyleAt(packs, at('piccadilly'));
  assert.equal(paris.tiles, 'bevel'); assert.equal(paris.frame, true);
  assert.equal(nbg.tiles, 'panel'); assert.equal(mcr.tiles, 'flat');
  const r = dressHalls(routeOf('paris-gare-du-nord', 'chatelet'), (lat, lon) => metroStyleAt(packs, { lat, lon }));
  const leg = r.legs.find(l => l.kind === 'rail' && l.mode === 'metro');
  assert.ok(leg && leg.kind === 'rail' && leg.hall?.tiles === 'bevel', 'the Métro\'s leg is dressed in Paris\'s tiles');
});

test('packs: posters have a genre and a style by country; travel posters name somewhere else on the network', () => {
  assert.equal(genreOf({ kind: 'poster', title: 'Christmas market' }), 'market');
  assert.equal(genreOf({ kind: 'poster', title: 'Zirkus Fantasio' }), 'circus');
  assert.equal(genreOf({ kind: 'poster', style: 'gig', title: '{band}' }), 'gig');
  assert.equal(genreOf({ kind: 'notice', title: 'No smoking' }), 'notice');
  const styles = (id: string) => { const s = new Set<string>(); for (let k = 0; k < 200; k++) { const d = decalFor(packs, ctxOf(id, { extra: ['station'] }), 'hoarding', `hoard:${k}`); if (d?.design) s.add(d.design.style); } return s; };
  const gb = styles('stockport'), de = styles('furth-bayern-hauptbahnhof'), ch = styles('thusis');
  assert.ok([...gb].some(s => s.startsWith('gb-')) && ![...gb].some(s => s.startsWith('de-')), `Stockport's posters are British: ${[...gb]}`);
  assert.ok([...de].some(s => s.startsWith('de-')), `Fürth's are German: ${[...de]}`);
  assert.ok(ch.has('ch-swiss'), `Thusis's are Swiss: ${[...ch]}`);
  for (let k = 0; k < 40; k++) { const t = travelFor(packs, ctxOf('stockport'), `t${k}`); assert.ok(t && t.name !== 'Stockport', `a travel poster at Stockport is for elsewhere (${t?.name})`); }
});

test('packs: crews hold their patch, so the same names repeat along a line', () => {
  const c = ctxOf('levenshulme'), names = new Map<string, number>();
  for (let k = 0; k < 120; k++) { const w = crewFor(packs, c, `wall:${k}`); assert.ok(w); names.set(w.name, (names.get(w.name) ?? 0) + 1); }
  const top = Math.max(...names.values());
  assert.ok(top > 60, `one crew holds most of a patch: ${JSON.stringify([...names])}`);
});

test('packs: paint is thicker by terraces and students than in a quiet place, and changes with the quarter', () => {
  const busy = { ...ctxOf('levenshulme'), tags: new Set(['terrace', 'student']) }, quiet = { ...ctxOf('levenshulme'), tags: new Set<string>() };
  assert.ok(busyness(packs, busy) > 1.3 && busyness(packs, quiet) < 0.7);
  const a = ctxOf('levenshulme', { date: '2026-11-28' }), b = ctxOf('levenshulme', { date: '2027-03-06' });
  let changed = 0, same = 0;
  for (let k = 0; k < 300; k++) { const x = decalFor(packs, a, 'cutting', `wall:${k}`), y = decalFor(packs, b, 'cutting', `wall:${k}`); if (!x || !y) continue; if (JSON.stringify(x) === JSON.stringify(y)) same++; else changed++; }
  assert.ok(changed > 0 && same > changed, `most walls stay, some change: ${same} same, ${changed} changed`);
});
