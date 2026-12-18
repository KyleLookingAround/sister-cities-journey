// How the journey pages and their pictures name a sight (tools/pages/names.mjs): an unnamed bridge's caption says what
// it is, never "crossing Bridge"; a hero is called by its display name where its entry gives one, while the map's name
// still finds it; and a lower-case map name starts with a capital.
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error: a plain Node module of the pages' tools, without types
import { captionName, heroTarget, shownName, target } from '../tools/pages/names.mjs';

const journey = (structures: object[]) => ({ from: { name: 'München Hauptbahnhof' }, to: { name: 'Roma Termini' }, distanceKm: 1067, stops: [{ km: 0 }, { km: 1067 }], sights: [], structures });

test('an unnamed bridge is captioned as a bridge, not by its kind as a name', () => {
  const t = target(journey([{ name: 'Bridge', kind: 'viaduct', km: 500, length: 5223 }]));
  assert.match(t.alt, /crossing a bridge, 500 km from München Hauptbahnhof/);
  assert.doesNotMatch(t.alt, /crossing Bridge/);
  for (const name of ['Bridge', 'Viadotto', 'Galleria', 'Unnamed', ' ']) assert.equal(shownName({ name, kind: 'viaduct' }), null, name);
  assert.equal(captionName({ name: 'Galleria', kind: 'tunnel' }), 'a tunnel');
  assert.equal(captionName({ name: 'Viaduct', kind: 'viaduct' }), 'a viaduct');
});

test('a hero is called by its display name, found by the map\'s', () => {
  const j = journey([{ name: 'linea ponte vecchio', kind: 'viaduct', km: 1020, length: 3488 }]);
  const t = heroTarget(j, 'linea ponte vecchio', 'the lagoon viaduct into Venezia');
  assert.equal(t.sight, 'linea ponte vecchio');
  assert.match(t.alt, /^The train crossing the lagoon viaduct into Venezia, 1020 km/);
  assert.match(heroTarget(j, 'linea ponte vecchio').alt, /crossing Linea ponte vecchio/);
  assert.equal(shownName({ name: 'linea ponte vecchio', kind: 'viaduct', label: 'the lagoon viaduct into Venezia' }), 'the lagoon viaduct into Venezia');
  assert.equal(shownName({ name: 'linea ponte vecchio', kind: 'viaduct', label: 'the lagoon viaduct into Venezia' }, 'de'), 'Linea ponte vecchio');
});

test('a tunnel hero is framed by its kind: from alongside, as the train goes in at its mouth', () => {
  const t = heroTarget(journey([{ name: 'Galleria La Fornace', kind: 'tunnel', km: 923.9, length: 1591 }]), 'Galleria La Fornace');
  assert.equal(t.mouth, true);
  assert.equal(t.view.preset, 'alongside');
  assert.ok(t.view.dist < 70 && t.dt > 0, 'nearer than the usual 70 m, just after the front reaches the mouth');
  assert.match(t.alt, /^The train going into Galleria La Fornace, 924 km/);
  // (a viaduct isn't: it keeps the usual view, at its middle)
  assert.equal(heroTarget(journey([{ name: 'linea ponte vecchio', kind: 'viaduct', km: 1020, length: 3488 }]), 'linea ponte vecchio').mouth, undefined);
});
