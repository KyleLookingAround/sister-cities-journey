// A journey's own address (src/app/share.ts): it round-trips the time of day and the seed, `at` beats `when`, and an
// address asking for something the game doesn't offer asks for nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shareUrl, whenAsked, seedAsked } from '../src/app/share.ts';

test('a journey address carries the places, the time of day and the seed', () => {
  const u = shareUrl('https://x.test/', { from: 'stockport', to: 'piccadilly', when: 'dusk', seed: 4294967297 });
  assert.equal(u, 'https://x.test/?from=stockport&to=piccadilly&when=dusk&seed=1');
  const q = u.slice(u.indexOf('?'));
  assert.equal(whenAsked(q), 'dusk'); assert.equal(seedAsked(q), 1);
});
test('an exact start clock beats the time of day', () => {
  const u = shareUrl('/', { from: 'a', to: 'b', when: 'night', at: '25:10' });
  assert.ok(u.includes('at=25%3A10') && !u.includes('when='));
});
test('an address asking for what the game does not offer asks for nothing', () => {
  assert.equal(whenAsked('?when=teatime'), null); assert.equal(seedAsked('?seed=-3'), null); assert.equal(seedAsked('?seed=abc'), null);
});
