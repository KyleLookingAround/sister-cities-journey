// The first-load watch (tools/bundle.mjs): fine under its ceiling, a warning past +5 per cent on the coordinator
// branch's last green run, a failure past the ceiling whatever the base.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const TOOL = '../tools/bundle.mjs';
const b: any = await import(TOOL);

test('the first load is judged against its base and its ceiling', () => {
  const kb = 1024;
  assert.equal(b.judge(1000 * kb, 1000 * kb, 1400).state, 'ok');
  assert.equal(b.judge(1040 * kb, 1000 * kb, 1400).state, 'ok', '+4%: fine');
  assert.equal(b.judge(1060 * kb, 1000 * kb, 1400).state, 'warn', '+6%: a warning');
  assert.equal(b.judge(1500 * kb, 1480 * kb, 1400).state, 'fail', 'over the ceiling: a failure, however little it grew');
  assert.equal(b.judge(1000 * kb, null, 1400).state, 'ok', 'no base: the ceiling alone');
  assert.ok(b.CEILING_KB >= 1000 && b.CEILING_KB <= 2000, `ceiling ${b.CEILING_KB} KB`);
});
