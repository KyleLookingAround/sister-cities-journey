// The stations as the start screen's picker finds them (docs/DESIGN.md, Choosing a journey): every place a train
// calls at, with its region, its country (from the operators of the trains that call there) and where its trains
// go (their headsigns), searched by name whatever the accents or case, in its own language and any other names its
// data gives. Pure: the network's index goes in, plain data comes out. Built once per page; a search walks the
// folded names only, so thousands of stations stay quick on a phone.
import type { NetworkDef, TransitMode } from './types.ts';

/** A station, as the picker lists it. */
export interface Station {
  id: string; name: string; alt: string[];
  region: string; regionName: string;
  /** ISO 3166-1 alpha-2, from the operators calling there (the most of them); '' where none says. */
  country: string;
  /** Where its trains go, the most frequent first (each pattern's headsign, where it isn't the last call). */
  to: string[];
  /** Built in detail, or only in outline: in a skeleton region (tier 0, or bare), drawn by rule round its lines
   *  (docs/decisions/ADR-2026-11-29-tiers.md). */
  detail: boolean;
  /** The city lines calling there (a tram's, a metro's: docs/DESIGN.md, Trams and metros), and whether it's only a
   *  stop of theirs (kind `stop`), not a railway station. */
  modes: TransitMode[]; stop: boolean;
  /** The folded words of its names, and of its region, for the search. */
  words: string[]; near: string[];
}

/** A name folded for searching: no accents, lower case, ß as ss, punctuation as spaces. */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/ß/g, 'ss').replace(/æ/g, 'ae').replace(/ø/g, 'o').replace(/œ/g, 'oe')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** Every place a train calls at, in the network's order. */
export function stationIndex(net: NetworkDef): Station[] {
  const country = new Map<string, Map<string, number>>(), heads = new Map<string, Map<string, number>>(), called = new Set<string>(), modes = new Map<string, Set<TransitMode>>();
  const bump = (m: Map<string, Map<string, number>>, id: string, k: string) => { const c = m.get(id) ?? new Map<string, number>(); c.set(k, (c.get(k) ?? 0) + 1); m.set(id, c); };
  for (const p of net.patterns) {
    const cc = net.operators[p.service.operator]?.country ?? '', mode = net.corridors[p.corridor]?.mode;
    p.calls.forEach((c, i) => {
      called.add(c.place);
      if (mode) { const m = modes.get(c.place) ?? new Set(); m.add(mode); modes.set(c.place, m); }
      if (cc) bump(country, c.place, cc);
      const head = p.service.headsign;
      if (i < p.calls.length - 1 && head && head !== net.places[c.place]?.name) bump(heads, c.place, head);
    });
  }
  // built in detail or outline: a skeleton region (tier 0, or bare: no tiles) is drawn by rule round its lines
  // (docs/decisions/ADR-2026-11-29-tiers.md)
  const outline = (region: string) => { const r = net.regions[region]; return !!r && (r.tier === 0 || !!r.bare); };
  const top = (m?: Map<string, number>) => [...(m ?? new Map<string, number>()).entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([k]) => k);
  const out: Station[] = [];
  for (const [id, p] of Object.entries(net.places)) {
    if (!called.has(id)) continue;
    const listed = p.area ?? p.region, regionName = net.regions[listed]?.name ?? listed, alt = p.alt ?? [];
    out.push({ id, name: p.name, alt, region: listed, regionName, country: top(country.get(id))[0] ?? '', to: top(heads.get(id)), detail: !outline(p.region),
      modes: [...(modes.get(id) ?? [])].sort(), stop: p.kind === 'stop',
      words: [p.name, ...alt].flatMap(n => fold(n).split(' ')).filter(Boolean), near: fold(regionName).split(' ').filter(Boolean) });
  }
  return out;
}

/** How well a station matches a search (lower is better), or -1 for no match: every word asked must start a word
 *  of its names (0 when the first starts its first word, else 1), or the whole search sit inside a name (2), or the
 *  words start words of its names, region or country (3, with `place` the folded country name). */
export function matchScore(s: Station, query: string, place = ''): number {
  const q = fold(query); if (!q) return 0;
  const toks = q.split(' '), starts = (pool: string[]) => toks.every(t => pool.some(w => w.startsWith(t)));
  if (starts(s.words)) return s.words[0]!.startsWith(toks[0]!) ? 0 : 1;
  if ([s.name, ...s.alt].some(n => fold(n).includes(q))) return 2;
  if (starts([...s.words, ...s.near, ...(place ? place.split(' ') : [])])) return 3;
  return -1;
}

/** The stations matching a search, best first, then by name. */
export function search(list: Station[], query: string, countryName: (cc: string) => string = cc => cc): Station[] {
  const scored: [Station, number][] = [];
  for (const s of list) { const k = matchScore(s, query, fold(countryName(s.country))); if (k >= 0) scored.push([s, k]); }
  return scored.sort((a, b) => a[1] - b[1] || a[0].name.localeCompare(b[0].name)).map(([s]) => s);
}

/** The stations grouped by country, then region, each group's stations by name; the groups by name, with the
 *  country and region given first. */
export function grouped(list: Station[], countryName: (cc: string) => string, first?: { country: string; region: string }): { country: string; regions: { region: string; name: string; stations: Station[] }[] }[] {
  const by = new Map<string, Map<string, Station[]>>();
  for (const s of list) { const c = by.get(s.country) ?? new Map<string, Station[]>(); c.set(s.region, [...(c.get(s.region) ?? []), s]); by.set(s.country, c); }
  const order = <T>(xs: T[], key: (x: T) => string, name: (x: T) => string, lead?: string) => xs.sort((a, b) => Number(key(b) === lead) - Number(key(a) === lead) || name(a).localeCompare(name(b)));
  return order([...by.entries()], ([c]) => c, ([c]) => countryName(c), first?.country).map(([country, regions]) => ({
    country,
    regions: order([...regions.entries()], ([r]) => r, ([, ss]) => ss[0]!.regionName, first?.region)
      .map(([region, ss]) => ({ region, name: ss[0]!.regionName, stations: ss.slice().sort((a, b) => a.name.localeCompare(b.name)) })),
  }));
}
