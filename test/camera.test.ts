import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEG, Flick, clampZoom, deviceLook, glide, glideDistance, limitMove, limitsFor, pinchZoom, radPerPx, seatYaw, snapPart, springBack, stick, wheelFactor, zoomShift, wrap, ZOOM_EYES, zoomRange } from '../src/render/view/look.ts';

const L = () => ({ yawMin: 0, yawMax: 0, pitchMin: 0, pitchMax: 0 });

test('a full-width swipe turns a sensible amount on a small phone and a big desktop', () => {
  const phone = radPerPx({ width: 320, vfov: 82 - 16 * 0.5, aspect: 0.5, coarse: true, sens: 1 }) * 320 / DEG;
  const desk = radPerPx({ width: 1440, vfov: 60, aspect: 1.6, coarse: false, sens: 1 }) * 1440 / DEG;
  for (const d of [phone, desk]) assert.ok(d >= 89.9 && d <= 170.1, String(d));
  assert.ok(radPerPx({ width: 320, vfov: 70, aspect: 0.5, coarse: true, sens: 2 }) > radPerPx({ width: 320, vfov: 70, aspect: 0.5, coarse: true, sens: 1 }));
});
test('the same swipe fraction turns the same on a 1x and a 3x screen', () => {
  const a = radPerPx({ width: 390, vfov: 70, aspect: 0.46, coarse: true, sens: 1, dpr: 1 }), b = radPerPx({ width: 390, vfov: 70, aspect: 0.46, coarse: true, sens: 1, dpr: 3 });
  assert.equal(a, b);
});
test('a flick glides to a stop, and a held finger does not fling', () => {
  const f = new Flick(); f.add(0.02, 0, 0.016, 1000); f.add(0.02, 0, 0.016, 1016); f.release(1030);
  assert.ok(f.yaw > 0.5);
  let v = f.yaw, t = 0; while (v && t < 10) { v = glide(v, 1 / 60); t += 1 / 60; }
  assert.ok(t > 0.3 && t < 5, String(t));
  const g = new Flick(); g.add(0.02, 0, 0.016, 1000); g.release(1400); assert.equal(g.yaw, 0);
  const w = new Flick(); w.add(5, 0, 0.001, 1); w.release(2); assert.ok(Math.hypot(w.yaw, w.pitch) <= 7.0001);
  assert.ok(glideDistance(2) > 0.5);
});
test('seat limits depend on the seat, and never let the eyes into the seat back', () => {
  const win = seatYaw(1, true, L()), aisle = seatYaw(1, false, L());
  assert.ok(win.yawMax > aisle.yawMax, 'a window seat turns further to the glass');
  assert.ok(aisle.yawMin < win.yawMin, 'an aisle seat turns further across the aisle');
  const right = seatYaw(-1, true, L()); assert.equal(right.yawMin, -win.yawMax); assert.equal(right.yawMax, -win.yawMin);
  for (const s of [win, aisle, right]) assert.ok(s.yawMax < 160 * DEG && s.yawMin > -160 * DEG);
  const up0 = limitsFor(true, 1, true, 0, L()).pitchMax, up1 = limitsFor(true, 1, true, 100 * DEG, L()).pitchMax;
  assert.ok(up1 < up0, 'less up at the window');
  assert.ok(limitsFor(false, 1, true, 0, L()).yawMax > 10, 'standing: all the way round');
});
test('a limit left behind eases back and is never snapped to', () => {
  assert.equal(limitMove(2, 0.1, -1, 1), 2);
  assert.ok(limitMove(2, -0.1, -1, 1) < 2);
  assert.equal(limitMove(0.95, 0.2, -1, 1), 1);
  const s = springBack(2, -1, 1, 1 / 60); assert.ok(s < 0 && s > -0.5);
  assert.equal(springBack(0, -1, 1, 1 / 60), 0);
});
test('a snap in the body is eased out, a walk and a teleport are not', () => {
  assert.equal(snapPart(0.02, 1 / 60, 30, 2.5), 0);
  assert.ok(snapPart(1.2, 1 / 60, 30, 2.5) > 0.5);
  assert.equal(snapPart(6, 1 / 60, 30, 2.5), 0);
  assert.ok(snapPart(-1, 1 / 60, 30, 2.5) < 0);
});
test('zoom is limited, and pinch and wheel go the right way', () => {
  assert.equal(clampZoom(99), ZOOM_EYES[1]); assert.equal(clampZoom(0), ZOOM_EYES[0]);
  assert.ok(pinchZoom(1, 100, 200) === 2 && pinchZoom(1, 100, 50) === 0.5 && pinchZoom(1, 3, 100) === 1);
  assert.ok(wheelFactor(-100, 0, false) > 1 && wheelFactor(100, 0, false) < 1);
  assert.ok(wheelFactor(-3, 1, true) > wheelFactor(-3, 1, false));
});
test('zooming about a point keeps it still, and about the middle moves nothing', () => {
  const o = { x: 0, y: 0 };
  zoomShift(0, 0, 50, 25, 52, 1.5, o); assert.deepEqual(o, { x: 0, y: 0 });
  zoomShift(1, 0, 50, 25, 52, 1.5, o);
  const t = Math.tan(26 * DEG), edge50 = t * 1.5 * 50, edge25 = t * 1.5 * 25;
  assert.ok(Math.abs(edge50 - o.x - edge25) < 1e-9);
});
test('sticks have a dead zone, a curve and full deflection', () => {
  assert.equal(stick(0.1), 0); assert.equal(stick(-0.1), 0);
  assert.ok(stick(0.5) > 0 && stick(0.5) < 0.4); assert.ok(Math.abs(stick(1) - 1) < 1e-9); assert.ok(stick(-1) < 0);
});
test('the phone\'s tilt gives the way its back points', () => {
  const o = { yaw: 0, pitch: 0 };
  deviceLook(0, 90, 0, o); assert.ok(Math.abs(o.yaw) < 1e-9 && Math.abs(o.pitch) < 1e-9, 'upright, facing north');
  deviceLook(90, 90, 0, o); assert.ok(Math.abs(o.yaw - 90 * DEG) < 1e-9, 'turned a quarter to the left: west');
  deviceLook(0, 120, 0, o); assert.ok(o.pitch > 20 * DEG, 'tipped back looks up');
  deviceLook(0, 0, 0, o); assert.ok(Math.abs(o.pitch + 90 * DEG) < 1e-9, 'flat: the camera looks down');
  assert.ok(Math.abs(Math.abs(wrap(3 * Math.PI)) - Math.PI) < 1e-9);
});

test("the zoom range ends where the field of view does, so winding back out works at once", () => {
  for (const aspect of [0.5, 0.46, 1, 1.6]) {
    const [lo, hi] = zoomRange(aspect), base = aspect < 1 ? 82 - 16 * aspect : 60;
    assert.ok(Math.abs(base / hi - 30) < 1e-9 && Math.abs(base / lo - 85) < 1e-9);
    assert.ok(clampZoom(10, [lo, hi]) === hi && clampZoom(0.01, [lo, hi]) === lo);
  }
});
