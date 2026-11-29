// Double-deck units (src/sim/units.ts): which trains have two decks (the units registry, else by name), the spec built
// for the deck asked for, the seats on it, and the walk up the stair to a seat at that deck's eye height. node:test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unitFor, seatsOf, rideCar, DEFAULT_SEAT, EYE_SEAT, EYE_STAND, DECK } from '../src/sim/units.ts';
import { Journey, blankSnapshot } from '../src/sim/journey.ts';
import type { RailLegDef } from '../src/sim/types.ts';
import { routeOf } from './net.ts';

test('decks: single-deck units keep one deck, the doors at the floor, no stairs', () => {
  for (const unit of ['Class 323', 'Class 390 Pendolino', 'Class 221 Super Voyager', 'Régiolis']) {
    const u = unitFor({ unit, cars: 0, operator: '' });
    assert.equal(u.decks, 1, unit); assert.equal(u.entry, u.floor, unit); assert.equal(u.stairs.length, 0, unit);
    assert.equal(u.windowRows.length, 1, unit);
    assert.ok(seatsOf(u, rideCar(u)).every(s => s.deck === 0), unit);
  }
});

test('decks: a double-deck unit by the registry or by name, built for the deck asked for (upstairs by default)', () => {
  assert.equal(DEFAULT_SEAT.deck, 'upper');
  for (const unit of ['Stadler KISS', 'IC2000', 'TGV Duplex', 'OUIGO', 'Regio 2N', 'Twindexx Vario', 'VIRM']) assert.equal(unitFor({ unit, cars: 0, operator: '' }).decks, 2, unit);
  const up = unitFor({ unit: 'TGV inOui', cars: 8, operator: 'SNCF Voyageurs', decks: 2 }), down = unitFor({ unit: 'TGV inOui', cars: 8, operator: 'SNCF Voyageurs', decks: 2 }, 'lower');
  assert.equal(up.decks, 2); assert.equal(up.deck, 1); assert.equal(down.deck, 0);
  assert.equal(up.floor, DECK.floors[1]); assert.equal(down.floor, DECK.floors[0]);
  // the vestibule between the decks, the body about 4.3 m tall, a row of windows a deck
  assert.ok(down.floor < up.entry && up.entry < up.floor);
  const crown = up.cant + 0.48; assert.ok(crown > 4.1 && crown < 4.5, `crown ${crown}`);
  assert.equal(up.windowRows.length, 2); assert.deepEqual(up.windowRows, down.windowRows);
  // a stair from each vestibule to the saloon, the doors in the vestibules beyond them
  assert.equal(up.stairs.length, 2);
  for (const st of up.stairs) { assert.ok(Math.abs(st.to) < Math.abs(st.from)); assert.ok(up.doors.some(d => Math.abs(d) > Math.abs(st.from))); }
  // the seats: on the deck asked for, all within the saloon between the stairs
  const s1 = Math.min(...up.stairs.map(st => Math.abs(st.to)));
  for (const [u, deck] of [[up, 1], [down, 0]] as const) {
    const seats = seatsOf(u, rideCar(u));
    assert.ok(seats.length >= 40, `${seats.length} seats`);
    assert.ok(seats.every(s => s.deck === deck && Math.abs(s.u) < s1));
  }
  // a single-deck service stays single-deck whatever the deck asked
  assert.equal(unitFor({ unit: 'Class 323', cars: 3, operator: 'Northern' }, 'lower').decks, 1);
});

test('decks: the network gives the Béziers TGV two decks from its units registry, and the walk climbs to the seat', () => {
  const route = routeOf('beziers', 'agde', 0.25);
  const leg = route.legs.find((l): l is RailLegDef => l.kind === 'rail')!;
  const tgv = leg.services?.find(r => /TGV/.test(r.service?.unit ?? ''));
  assert.ok(tgv, 'a TGV over Béziers to Agde');
  assert.equal(tgv.service!.decks, 2);
  for (const deck of ['upper', 'lower'] as const) {
    const j: Journey = new Journey(route, 3, { run: tgv.id, seat: { deck } });
    assert.equal(j.unit.decks, 2); assert.equal(j.unit.deck, deck === 'upper' ? 1 : 0);
    const snap = blankSnapshot(), vest = j.unit.entry - j.unit.floor;
    // seated: the eye at the seated height over this deck's floor
    j.at(j.tSeated + 1, snap);
    assert.equal(snap.pax.where, 'train'); assert.ok(Math.abs(snap.pax.h - EYE_SEAT) < 1e-6, `seated h ${snap.pax.h}`);
    // on the way in, standing in the vestibule at its floor's height, then on the deck
    let sawVest = false, sawDeck = false;
    for (let t = 0; t < j.tSeated; t += 0.1) {
      j.at(t, snap);
      if (snap.pax.where !== 'train' || !snap.pax.walking) continue;
      if (Math.abs(snap.pax.h - (EYE_STAND + vest)) < 0.03) sawVest = true;
      if (Math.abs(snap.pax.h - EYE_STAND) < 0.03) sawDeck = true;
      assert.ok(snap.pax.h <= Math.max(EYE_STAND, EYE_STAND + vest) + 0.05, `h ${snap.pax.h} at ${t}`);
    }
    assert.ok(sawVest && sawDeck, `${deck}: vestibule ${sawVest}, deck ${sawDeck}`);
  }
});
