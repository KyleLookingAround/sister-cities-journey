#!/usr/bin/env node
// A git merge driver for the JSON files many branches edit at once (.gitattributes: the culture packs and the network's
// index), so concurrent additions merge cleanly instead of clashing:
//   1. git's own line merge first (git merge-file); if that's clean and still valid JSON it stands, formatting and all;
//   2. otherwise a three-way merge of the parsed data: objects by key, lists of objects that all have an `id` by id
//      (each item merged in turn; an item added on both sides keeps ours' place, theirs' new ones after the item they
//      followed), other lists as sets when their items are unique (additions on both sides kept, removals honoured),
//      and a value changed differently on both sides is a real conflict: then the file is left with git's conflict
//      markers and the merge stops, as without the driver. The merged data is printed with the file's own indent.
//   3. the network's index (src/data/network/network.json): its junctions are worked out again from the merged
//      corridors (tools/line/network.mjs), since each side's were worked out without the other's lines.
// Registered per clone by the session-start hook (.claude/hooks/session-start.sh), or by hand:
//   git config merge.json-by-id.name "JSON three-way merge by key and id"
//   git config merge.json-by-id.driver "node tools/json-merge.mjs %O %A %B %P"
// As a tool: node tools/json-merge.mjs <base> <ours> <theirs> [path]   writes the merge into <ours>; exit 1 on conflict.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const MISSING = Symbol('missing');
class Conflict extends Error {}

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const same = (a, b) => a === b || (a !== MISSING && b !== MISSING && JSON.stringify(a) === JSON.stringify(b));
const byId = (...lists) => lists.every(l => l === MISSING || (Array.isArray(l) && l.every(x => isObj(x) && typeof x.id === 'string') && new Set(l.map(x => x.id)).size === l.length));
const keyOf = x => JSON.stringify(x);
const unique = l => new Set(l.map(keyOf)).size === l.length;

// ours' order, with theirs' new keys after the key they followed in theirs
function order(oursKeys, theirsKeys) {
  const out = [...oursKeys], have = new Set(out);
  theirsKeys.forEach((k, i) => {
    if (have.has(k)) return;
    let at = out.length;
    for (let j = i - 1; j >= 0; j--) { const p = out.indexOf(theirsKeys[j]); if (p >= 0) { at = p + 1; break; } }
    if (i === 0) at = 0;
    out.splice(at, 0, k); have.add(k);
  });
  return out;
}

/** The three-way merge of parsed JSON; MISSING for a value that isn't there. Throws Conflict. */
export function merge3(base, ours, theirs, path = '') {
  if (same(ours, theirs)) return ours;
  if (same(base, ours)) return theirs;
  if (same(base, theirs)) return ours;
  if (ours === MISSING || theirs === MISSING) throw new Conflict(`${path || '/'}: removed on one side, changed on the other`);
  if (isObj(ours) && isObj(theirs) && (base === MISSING || isObj(base))) {
    const b = base === MISSING ? {} : base, out = {};
    for (const k of order(Object.keys(ours), Object.keys(theirs))) {
      const v = merge3(k in b ? b[k] : MISSING, k in ours ? ours[k] : MISSING, k in theirs ? theirs[k] : MISSING, `${path}/${k}`);
      if (v !== MISSING) out[k] = v;
    }
    return out;
  }
  if (Array.isArray(ours) && Array.isArray(theirs) && (base === MISSING || Array.isArray(base))) {
    const b = base === MISSING ? [] : base;
    if (byId(b, ours, theirs) && (ours.length || theirs.length)) {
      const bm = new Map(b.map(x => [x.id, x])), om = new Map(ours.map(x => [x.id, x])), tm = new Map(theirs.map(x => [x.id, x]));
      const out = [];
      for (const id of order(ours.map(x => x.id), theirs.map(x => x.id))) {
        const v = merge3(bm.get(id) ?? MISSING, om.get(id) ?? MISSING, tm.get(id) ?? MISSING, `${path}[id=${id}]`);
        if (v !== MISSING) out.push(v);
      }
      return out;
    }
    // a list of numbers is a position or a shape: no sensible merge of two different edits
    if (![b, ours, theirs].some(l => l.some(x => typeof x === 'number')) && unique(b) && unique(ours) && unique(theirs)) {
      const bk = new Set(b.map(keyOf)), ok = new Set(ours.map(keyOf)), tk = new Set(theirs.map(keyOf));
      const keep = x => !(bk.has(keyOf(x)) && (!ok.has(keyOf(x)) || !tk.has(keyOf(x))));
      return order(ours.filter(keep).map(keyOf), theirs.filter(keep).map(keyOf)).map(k => JSON.parse(k));
    }
  }
  throw new Conflict(`${path || '/'}: changed differently on both sides`);
}

const indentOf = text => (text.match(/^[[{]\r?\n([ \t]+)\S/) || [, 2])[1];

/** Merges the three texts; returns { text, clean, how }. */
export async function mergeTexts(baseText, oursText, theirsText, path = '') {
  const network = /(^|\/)src\/data\/network\/network\.json$/.test(path);
  const finish = async (data, text) => {
    if (network && existsSync(join(root, 'tools/line/network.mjs')) && isObj(data) && data.corridors) {
      const { junctionsOf } = await import(pathToFileURL(join(root, 'tools/line/network.mjs')).href);
      const j = junctionsOf(data);
      if (!same(j, data.junctions)) { data.junctions = j; text = null; }
    }
    return text ?? JSON.stringify(data, null, indentOf(oursText)) + (oursText.endsWith('\n') ? '\n' : '');
  };
  const line = lineMerge(baseText, oursText, theirsText);
  if (line.clean) { try { const d = JSON.parse(line.text); return { text: await finish(d, line.text), clean: true, how: 'lines' }; } catch { /* not JSON: merge the data */ } }
  const parse = t => { try { return t.trim() ? JSON.parse(t) : MISSING; } catch { return null; } };
  const [b, o, t] = [parse(baseText), parse(oursText), parse(theirsText)];
  if (o === null || t === null || o === MISSING || t === MISSING || b === null) return { text: line.text, clean: false, how: 'not JSON on one side' };
  try { return { text: await finish(merge3(b, o, t)), clean: true, how: 'data' }; }
  catch (e) { if (e instanceof Conflict) return { text: line.text, clean: false, how: e.message }; throw e; }
}

// git merge-file on three texts, through temporary copies (it edits its first file)
function lineMerge(baseText, oursText, theirsText) {
  const dir = join(process.env.TMPDIR || '/tmp', `json-merge-${process.pid}-${Date.now()}`);
  spawnSync('mkdir', ['-p', dir]);
  const [o, b, t] = ['ours', 'base', 'theirs'].map(n => join(dir, n));
  writeFileSync(o, oursText); writeFileSync(b, baseText); writeFileSync(t, theirsText);
  const r = spawnSync('git', ['merge-file', '-L', 'ours', '-L', 'base', '-L', 'theirs', o, b, t]);
  const text = readFileSync(o, 'utf8');
  spawnSync('rm', ['-rf', dir]);
  return { text, clean: r.status === 0 };
}

if (process.argv[1] && relative(process.argv[1], fileURLToPath(import.meta.url)) === '') {
  const [baseF, oursF, theirsF, path = oursF] = process.argv.slice(2);
  if (!theirsF) { console.error('usage: node tools/json-merge.mjs <base> <ours> <theirs> [path]'); process.exit(2); }
  const rd = f => existsSync(f) ? readFileSync(f, 'utf8') : '';
  const r = await mergeTexts(rd(baseF), rd(oursF), rd(theirsF), path);
  writeFileSync(oursF, r.text);
  if (!r.clean) console.error(`json-merge: ${path}: ${r.how}; left with conflict markers`);
  else if (r.how !== 'lines') console.error(`json-merge: ${path}: merged by ${r.how === 'data' ? 'key and id' : r.how}`);
  process.exit(r.clean ? 0 : 1);
}
