// Riding with others (src/sim/shared.ts): the shared departures follow real UTC time, everyone in one gets the same
// seed and clock, a slot whose trains have all gone hands on to the next; presence survives the wire and rejects what
// it shouldn't trust; the seats other players hold are left free. node:test, no browser.
import { test } from 'node:test';
import { INVITE, nameOk as nameOk_, decodePresence as decode_, encodePresence as encode_ } from '../src/sim/shared.ts';
import assert from 'node:assert/strict';
import { planDay } from '../src/sim/day.ts';
import { Journey, secs } from '../src/sim/journey.ts';
import { GATHER, KEEPALIVE, PHRASES, SLOT_MIN, carChannel, catchable, channelName, copyFull, hopBack, matchSlot, DAILY_EVERY, dailyChannel, partyChannel, partyTime, presenceDue, decodePresence, encodePresence, hopSlots, joinSlot, lerpSpot, party, seatsTaken, sharedClock, slotAt, type Presence } from '../src/sim/shared.ts';
import type { RouteDef } from '../src/sim/types.ts';
import { stockport } from './net.ts';
import { DEFAULT_AVATAR, avatarOf, packAvatar, unpackAvatar } from '../src/sim/avatar.ts';

const route = stockport();
const at = (iso: string) => Date.parse(iso);
const plan = (seed: number) => planDay(route, seed).plans;

test('shared: departures every few minutes of real UTC, the same seed and clock for everyone in one', () => {
  const a = slotAt(route.id, at('2026-11-28T09:12:30Z')), b = slotAt(route.id, at('2026-11-28T09:13:59Z'));
  assert.equal(a.index, b.index);
  assert.equal(a.name, '2026-11-28:09:12');
  assert.equal(channelName(route.id, a), 'tt:stockport-piccadilly:2026-11-28:09:12');
  const c = slotAt(route.id, at('2026-11-28T09:14:00Z'));
  assert.equal(c.index, a.index + 1);
  // every departure on a day is the same morning; the next day's differs
  assert.equal(c.seed, a.seed);
  assert.notEqual(slotAt(route.id, at('2026-11-29T09:12:30Z')).seed, a.seed);
  assert.equal(c.startsMs - a.startsMs, SLOT_MIN * 60000);
  // the clock: the route's start less GATHER at the slot's start, then true pace
  assert.equal(sharedClock(route, a, a.startsMs), secs(route.start) - GATHER);
  assert.equal(sharedClock(route, a, a.startsMs + 90000), secs(route.start) - GATHER + 90);
});

test('shared: a slot whose trains have all gone hands on to the next', () => {
  const base = slotAt(route.id, at('2026-11-28T10:00:00Z'));
  const early = joinSlot(route, base.startsMs + 1000, plan);
  assert.equal(early.slot.index, base.index);
  assert.ok(early.plans.some(p => catchable(p, sharedClock(route, base, base.startsMs + 1000))));
  const late = joinSlot(route, base.startsMs + SLOT_MIN * 60000 - 1000, plan);
  const clockLate = sharedClock(route, base, base.startsMs + SLOT_MIN * 60000 - 1000);
  if (plan(base.seed).some(p => catchable(p, clockLate))) assert.equal(late.slot.index, base.index);
  else assert.equal(late.slot.index, base.index + 1);
  // whoever joins gets the same morning: the same trains, the same delays
  assert.deepEqual(joinSlot(route, base.startsMs + 5000, plan).plans.map(p => [p.state.id, p.state.delay, p.arrives]), early.plans.map(p => [p.state.id, p.state.delay, p.arrives]));
});

test('shared: presence survives the wire, compactly', () => {
  const cases: Presence[] = [
    { name: 'Kyle_99', run: 'northern-stopper', seat: 12, wave: 3, say: 0, lead: '', spot: { kind: 'seat', car: 1, seat: 12 }, look: packAvatar(DEFAULT_AVATAR) },
    { name: 'abc', run: 'avanti-euston', seat: -1, wave: 0, say: 2, lead: 'Kyle_99', spot: { kind: 'foot', x: -123.4, z: 56.7, yaw: Math.PI / 2 }, look: 0 },
    { name: 'a-b-c', run: 'x', seat: 4, wave: 65535, say: 5, lead: '', spot: { kind: 'aboard', u: 10.3, v: -0.6, yaw: Math.PI }, look: 2047 & ~(3 << 9) | (2 << 9) },
    { name: 'zzz', run: '', seat: -1, wave: 1, say: 0, lead: '', spot: { kind: 'away' }, look: 9 },
  ];
  for (const p of cases) {
    const wire = encodePresence(p), back = decodePresence(JSON.parse(JSON.stringify(wire)));
    assert.ok(back, JSON.stringify(wire));
    assert.equal(back.name, p.name); assert.equal(back.run, p.run); assert.equal(back.seat, p.seat); assert.equal(back.spot.kind, p.spot.kind); assert.equal(back.look, p.look);
    if (p.spot.kind === 'foot' && back.spot.kind === 'foot') { assert.ok(Math.abs(back.spot.x - p.spot.x) < 0.06); assert.ok(Math.abs(back.spot.yaw - p.spot.yaw) < 0.01); }
    if (p.spot.kind === 'seat' && back.spot.kind === 'seat') assert.deepEqual(back.spot, p.spot);
    assert.ok(JSON.stringify(wire).length < 64, JSON.stringify(wire));
  }
});

test('shared: what comes over the wire is never trusted', () => {
  const good = encodePresence({ name: 'abc', run: 'r', seat: 1, wave: 0, say: 0, lead: '', spot: { kind: 'seat', car: 1, seat: 1 }, look: 0 });
  for (const bad of [null, 'x', [], [1, ...good.slice(1)], [2, '<b>hi</b>', 'r', 1, 0, 0, '', 1, 1, 1], [2, 'ab', 'r', 1, 0, 0, '', 1, 1, 1], [2, 'abc', 'r', 1.5, 0, 0, '', 1, 1, 1], [2, 'abc', 'r', 1, 0, 0, '<x>', 1, 1, 1],
    [2, 'abc', 'r', 1, 0, 0, '', 1, 1], [2, 'abc', 'r', 1, 0, 0, '', 9], [2, 'abc', 'r', 1, 0, 0, '', 3, 1e9, 0, 0], [2, 'abc', 'x'.repeat(65), 1, 0, 0, '', 0], [2, 'abc', 'r', 1, 0, 99, '', 1, 1, 1]])
    assert.equal(decodePresence(bad), null, JSON.stringify(bad));
});

test('shared: a version 2 presence (no look) is still read, and a bad look is refused', () => {
  const v2 = decodePresence([2, 'abc', 'r', 1, 0, 0, '', 1, 1, 1]);
  assert.ok(v2); assert.equal(v2.look, -1);
  const v3 = encodePresence({ name: 'abc', run: 'r', seat: 1, wave: 0, say: 0, lead: '', spot: { kind: 'seat', car: 1, seat: 1 }, look: 5 });
  assert.equal(v3[0], 3); assert.equal(v3[v3.length - 1], 5);
  for (const bad of [[3, 'abc', 'r', 1, 0, 0, '', 1, 1, 1], [3, 'abc', 'r', 1, 0, 0, '', 1, 1, 1, 99999], [3, 'abc', 'r', 1, 0, 0, '', 1, 1, 1, 7 << 9], [3, 'abc', 'r', 1, 0, 0, '', 1, 1, 1, 1.5], [3, 'abc', 'r', 1, 0, 0, '', 1, 1, 1, 'x']])
    assert.equal(decodePresence(bad), null, JSON.stringify(bad));
  // a look survives its own packing
  const l = { coat: 7, hat: 3, scarf: true, accent: 2, glasses: true, bag: 1 }, out = { coat: 0, hat: 0, scarf: false, accent: 0, glasses: false, bag: 0 };
  assert.ok(unpackAvatar(packAvatar(l), out)); assert.deepEqual(out, l);
  assert.deepEqual(avatarOf({ coat: 99, hat: 'x', glasses: 1 }), DEFAULT_AVATAR);
});

test('shared: between two updates, positions ease and facing turns the short way', () => {
  const m = lerpSpot({ kind: 'foot', x: 0, z: 0, yaw: 0.1 }, { kind: 'foot', x: 10, z: -4, yaw: 2 * Math.PI - 0.1 }, 0.5);
  assert.equal(m.kind, 'foot');
  if (m.kind === 'foot') { assert.equal(m.x, 5); assert.equal(m.z, -2); assert.ok(Math.abs(m.yaw) < 1e-9); }
  const sit = lerpSpot({ kind: 'aboard', u: 0, v: 0, yaw: 0 }, { kind: 'seat', car: 1, seat: 3 }, 0.5);
  assert.equal(sit.kind, 'aboard');
});

test('shared: seats other players hold are left free, and solo is unchanged', () => {
  const others: Presence[] = [
    { name: 'aaa', run: 'northern-stopper', seat: 50, wave: 0, say: 0, lead: '', spot: { kind: 'seat', car: 1, seat: 50 }, look: -1 },
    { name: 'bbb', run: 'avanti-euston', seat: 7, wave: 0, say: 0, lead: 'Ccc', spot: { kind: 'away' }, look: -1 },
  ];
  const avoid = seatsTaken(others, 'northern-stopper');
  assert.deepEqual(avoid, [50]);
  assert.deepEqual(party(others, 'ccc'), ['bbb']);
  assert.deepEqual(party(others, 'aaa'), []);
  const solo = new Journey(route, 1, { run: 'northern-stopper' }), shared = new Journey(route, 1, { run: 'northern-stopper', avoid: [solo.seat] });
  assert.notEqual(shared.seat, solo.seat);
  // nobody the crowd seats takes it (those off at the first call have gone before anyone boards), and the player is in the crowd's list
  const npcs = (j: Journey) => j.passengers.trips.filter(t => t.role === 'npc' && t.car === j.car && (t.from >= 0 || t.to > 0));
  assert.ok(npcs(shared).every(t => t.seat !== solo.seat));
  assert.ok(shared.passengers.trips.some(t => t.role === 'player' && t.car === shared.car && t.seat === solo.seat));
  // the trains themselves don't change
  assert.deepEqual(shared.stops.map(s => [s.arr, s.dep]), solo.stops.map(s => [s.arr, s.dep]));
  // and an empty list is exactly solo
  const who = (j: Journey) => j.passengers.trips.map(t => [t.role, t.from, t.to, t.car, t.seat, t.show, t.hide]);
  assert.deepEqual(who(new Journey(route, 1, { run: 'northern-stopper', avoid: [] })), who(solo));
});

test('shared: joining a player seats you as near them as the car allows', () => {
  const lead = new Journey(route, 1, { run: 'northern-stopper' });
  const near = new Journey(route, 1, { run: 'northern-stopper', avoid: [lead.seat], near: lead.seat });
  const a = lead.seats[lead.seat]!, b = near.seats[near.seat]!;
  assert.notEqual(near.seat, lead.seat);
  const best = Math.min(...lead.seats.map((s, i) => (i === lead.seat || near.passengers.takenOnArrival(near.car, i) ? Infinity : Math.hypot(s.u - a.u, s.v - a.v))));
  assert.ok(Math.abs(Math.hypot(b.u - a.u, b.v - a.v) - best) < 1e-9);
  assert.ok(near.passengers.trips.filter(t => t.role === 'npc' && t.car === near.car && (t.from >= 0 || t.to > 0)).every(t => t.seat !== lead.seat && t.seat !== near.seat));
});

test('shared: skip hops back whole departures, never past the last stop', () => {
  const p = SLOT_MIN * 60;
  assert.equal(hopSlots(100, 100, 900), 0);
  assert.equal(hopSlots(100, 101, 900), 1);
  assert.equal(hopSlots(100, 100 + p + 1, 900), 2);
  assert.equal(hopSlots(100, 100 + 5 * p, 100 + 2 * p + 10), 2);
  assert.equal(hopSlots(800, 850, 820), 0);
  // the departure n back, n slots later, is at exactly the journey time a hop lands on
  const s0 = slotAt(route.id, at('2026-11-28T10:00:00Z')), now = s0.startsMs + 30000;
  const back = slotAt(route.id, s0.startsMs - 3 * p * 1000);
  assert.equal(sharedClock(route, back, now) - sharedClock(route, s0, now), 3 * p);
});

test('shared: the Daily journey leaves every DAILY_EVERY slots, so its players gather, and skips by whole departures', () => {
  const p = SLOT_MIN * 60, base = slotAt(route.id, at('2026-11-28T10:00:00Z'));
  assert.equal(base.index % DAILY_EVERY, 0, '10:00 is a daily departure');
  // anyone joining between two daily departures is put on one of them, the same for all
  for (const m of [1000, 3 * 60000, 7 * 60000, 9.9 * 60000]) {
    const j = joinSlot(route, base.startsMs + m, plan, DAILY_EVERY);
    assert.equal(j.slot.index % DAILY_EVERY, 0, `+${m} ms`);
    assert.ok(j.slot.index === base.index || j.slot.index === base.index + DAILY_EVERY);
  }
  assert.equal(joinSlot(route, base.startsMs + 1000, plan, DAILY_EVERY).slot.index, base.index);
  // a skip hops back a whole number of daily departures, never past the last stop
  const hop = hopBack(route.id, base, 100, 100 + 3 * p, 1e9, DAILY_EVERY);
  assert.equal(base.index - hop.index, DAILY_EVERY);
  assert.equal(hopBack(route.id, base, 100, 100 + 3 * p, 100 + 4 * p, DAILY_EVERY), base, 'no whole departure fits');
  assert.equal(dailyChannel('2026-11-29'), 'tt:daily:2026-11-29');
});

test('shared: a skip never hops into another day, whose morning differs', () => {
  const p = SLOT_MIN * 60, s = slotAt(route.id, at('2026-11-28T00:03:00Z'));   // the second departure of the day
  assert.equal(hopBack(route.id, s, 100, 100 + 5 * p, 1e9).index, s.index - 1);
  const noon = slotAt(route.id, at('2026-11-28T12:00:00Z'));
  assert.equal(hopBack(route.id, noon, 100, 100 + 5 * p, 1e9).index, noon.index - 5);
  assert.equal(hopBack(route.id, noon, 100, 100, 1e9), noon);
});

test('shared: a party back from its own clock rejoins the public departure nearest where it had got to', () => {
  const s0 = slotAt(route.id, at('2026-11-28T10:00:00Z')), now = s0.startsMs + 45000;
  const here = sharedClock(route, s0, now);
  assert.equal(matchSlot(route, s0, here, now).index, s0.index);
  // seven minutes further on than its own departure: the one that left three or four departures earlier
  const m = matchSlot(route, s0, here + 7 * 60, now);
  assert.ok(Math.abs(sharedClock(route, m, now) - (here + 7 * 60)) <= SLOT_MIN * 30);
  assert.ok(m.index < s0.index);
});

test('shared: a party on its own clock runs on from what the lead last said', () => {
  const c = { t: 100, rate: 4, atMs: 10000 };
  assert.equal(partyTime(c, 10000, 999), 100);
  assert.equal(partyTime(c, 12500, 999), 110);
  assert.equal(partyTime(c, 1e9, 500), 500);
  assert.equal(partyTime(c, 5000, 999), 100);   // a clock behind the lead's message never runs backwards
  assert.equal(partyChannel('abcd1234'), 'tt:party:abcd1234');
});

test('shared: a full train opens another copy; channels per departure and per car', () => {
  assert.equal(copyFull(0, 60), false);
  assert.equal(copyFull(57, 60), false);
  assert.equal(copyFull(58, 60), true);
  assert.equal(copyFull(1, 2), true);
  const s = slotAt(route.id, at('2026-11-28T09:12:30Z'));
  assert.equal(channelName(route.id, s, 1), 'tt:stockport-piccadilly:2026-11-28:09:12:c1');
  assert.equal(carChannel(route.id, s, 0, 'northern-stopper', 1), 'tt:stockport-piccadilly:2026-11-28:09:12:northern-stopper:1');
});

test('shared: presence goes on a change, at most once a second when still, and now and then anyway', () => {
  assert.equal(presenceDue(false, false, 1), false);
  assert.equal(presenceDue(true, false, 0.3), true);
  assert.equal(presenceDue(true, true, 0.5), false);
  assert.equal(presenceDue(true, true, 1), true);
  assert.equal(presenceDue(false, true, KEEPALIVE), true);
  assert.equal(PHRASES[0], 'waves');
});

test('a friend\'s name is checked where it is typed and wherever it would be shown; an invite\'s token is 24 characters', () => {
  assert.ok(nameOk_('Sam') && nameOk_('tt_check_a') && nameOk_('Priya-2'));
  for (const bad of ['ab', 'x'.repeat(21), 'has space', '<b>', 'adm1n', 'Sh1t_head', '']) assert.equal(nameOk_(bad), false, bad);
  const p = { name: 'Sam', run: 'r1', seat: 3, wave: 0, say: 0, lead: '', spot: { kind: 'away' as const }, look: -1 };
  assert.equal(decode_(encode_(p))?.name, 'Sam');
  assert.equal(decode_(encode_({ ...p, name: 'official_Sam' })), null);
  assert.ok(INVITE.test('a1'.repeat(12)) && !INVITE.test('a1'.repeat(6)) && !INVITE.test('A'.repeat(24)));
});
