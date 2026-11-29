#!/usr/bin/env node
// Build a route's rail leg from OpenStreetMap: the actual track the train uses, resampled every 20 m, with its calls,
// the stations it passes, the real line speeds and wires by chainage, every bridge over and under it, the junctions,
// depots and landmarks along it, the stations' platforms (their OSM outlines, and the edge and side the train stops
// at) and buildings, and the neighbouring tracks seen from the window. Adapted from The Commute's
// tools/osm-to-network.mjs (the rail graph and its shortest path) and tools/osm-to-sections.mjs (maxspeed and
// electrified); OSM comes from the main API in small boxes (tools/osm-fetch.mjs: Overpass is blocked here).
//
//    node tools/osm-to-route.mjs            fetches what isn't cached in data/raw/, prints a summary
//    node tools/osm-to-route.mjs --write    and writes src/data/routes/stockport-piccadilly.json
//
// The route's line, stations, landmarks, timetable and announcements are the ROUTE constant below: which OSM tracks
// the train keeps to (railway:track_ref DS, the down slow), which platform it uses at each end, and the things that
// aren't map data (the times, the words), each with a note saying where it came from.
import { register } from 'tsx/esm/api';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fetchBox, boxesAlong, boxAt, merge, GUIDE, root } from './osm-fetch.mjs';

register();
const { Track } = await import('../src/sim/route.ts');
const { toXZ, toLatLon } = await import('../src/sim/geo.ts');

const TODAY = '2026-11-28';
const SRC = `OpenStreetMap contributors (ODbL), main API, ${TODAY}, tools/osm-to-route.mjs`;
const COMMUTE = 'The Commute\'s network data (src/data/network.json), itself from the sources it names';

// ---------------------------------------------------------------------------------------------------------------
// The route: what the tool can't read from the map.
const ROUTE = {
  id: 'stockport-piccadilly', name: 'Stockport to Manchester Piccadilly',
  origin: { lat: 53.40545, lon: -2.163044 }, date: TODAY, start: '09:10',
  leg: { id: 'northern-to-piccadilly', from: 'stockport', to: 'piccadilly' },
  /** How far before the departure platform's south end each run's track starts, so the approach is seen. */
  before: 420,
  /** Where the train stops: its front this far short of Piccadilly's buffers, and in the middle of each through
   *  platform's edge. */
  bufferGap: 10,
  stations: [
    { id: 'stockport', osmName: 'Stockport', radius: 260 },
    { id: 'heaton-chapel', osmName: 'Heaton Chapel', radius: 160 },
    { id: 'levenshulme', osmName: 'Levenshulme', radius: 160 },
    { id: 'ardwick', osmName: 'Ardwick', radius: 140 },
    { id: 'piccadilly', osmName: 'Manchester Piccadilly', radius: 330 },
  ],
  /** Where a platform alteration at Stockport sends each run: the other face of the 3/4 island. */
  alter: { place: 'stockport', swap: { 3: '4', 4: '3' } },
};
/** The trains the passenger can take, the first the default (the leg's own fields). keep: OSM's railway:track_ref the
 *  train keeps to where it can (Network Rail's line names: DS the down slow, DF the down fast); board and alight: the
 *  platform and the track_ref of its line. Times are illustrative (timesNote). */
const NORTHERN_BTP = 'If you see something that doesn\'t look right, text the British Transport Police on 61016, or call 0800 40 50 40. We\'ll sort it. See it. Say it. Sorted.';
const RUNS = [
  {
    id: 'northern-stopper', keep: ['DS'], board: { platform: '4', trackRef: '4' }, alight: { platform: '5', trackRef: '5' }, length: 70,
    service: { operator: 'Northern', headsign: 'Manchester Piccadilly', unit: 'Class 323', cars: 3, lang: 'en-GB',
      note: 'Northern\'s stopper from Crewe or Alderley Edge through Heaton Chapel and Levenshulme, two an hour (Wikipedia, Heaton Chapel and Levenshulme stations, as read for The Commute 14 October 2026). The three-car Class 323 (about 70 m, 23.4 m cars) is from memory: Northern runs its 323s on these stoppers, sometimes doubled to six cars.' },
    calls: ['stockport', 'heaton-chapel', 'levenshulme', 'piccadilly'],
    times: { stockport: { dep: '09:12' }, 'heaton-chapel': { arr: '09:16', dep: '09:16' }, levenshulme: { arr: '09:19', dep: '09:19' }, piccadilly: { arr: '09:27' } },
    announcements: [
      { when: { board: true }, text: 'Welcome aboard this Northern service to Manchester Piccadilly. This train will call at Heaton Chapel, Levenshulme and Manchester Piccadilly.' },
      { when: { approach: 'heaton-chapel' }, text: 'The next station is Heaton Chapel. Please mind the gap between the train and the platform.' },
      { when: { after: 'heaton-chapel', by: 300 }, id: 'see-it-say-it', text: NORTHERN_BTP },
      { when: { approach: 'levenshulme' }, text: 'The next station is Levenshulme. Please mind the gap between the train and the platform.' },
      { when: { approach: 'piccadilly' }, text: 'We will shortly be arriving at Manchester Piccadilly, where this train terminates. Please make sure you take all your belongings with you when you leave the train. Change here for Metrolink tram services. Thank you for travelling with Northern.' },
    ],
    announceNote: 'Northern\'s automated style from memory (the next-station call, "mind the gap", the terminus call with Metrolink); the British Transport Police\'s "See it. Say it. Sorted." campaign and its 61016 text number are real, its exact words here from memory.',
  },
  {
    id: 'avanti-euston', keep: ['DF'], board: { platform: '3', trackRef: '3' }, alight: { platform: '6', trackRef: '6' }, length: 265,
    service: { operator: 'Avanti West Coast', headsign: 'Manchester Piccadilly', unit: 'Class 390 Pendolino', cars: 11, lang: 'en-GB', origin: 'London Euston',
      note: 'Avanti West Coast\'s London Euston to Manchester Piccadilly, three an hour, calling at Stockport\'s platform 3 (Wikipedia, Stockport railway station, as read for The Commute 12 October 2026). The eleven-car Class 390 Pendolino (about 265 m) is from memory; some are nine cars. Its Piccadilly platform, 6, is The Commute\'s choice for the expresses (5 to 9 are the long platforms Avanti and CrossCountry use), not a timetable.' },
    calls: ['stockport', 'piccadilly'],
    times: { stockport: { arr: '09:14', dep: '09:15' }, piccadilly: { arr: '09:24' } },
    announcements: [
      { when: { board: true }, text: 'Welcome aboard this Avanti West Coast service from London Euston to Manchester Piccadilly. Our next and final stop will be Manchester Piccadilly.' },
      { when: { after: 'stockport', by: 1400 }, id: 'see-it-say-it', text: 'If you see anything suspicious on the train or at a station, please speak to a member of staff or text the British Transport Police on 61016. See it. Say it. Sorted.' },
      { when: { approach: 'piccadilly' }, text: 'Ladies and gentlemen, we will shortly be arriving at Manchester Piccadilly, where this train terminates. Please remember to take all your personal belongings with you. On behalf of Avanti West Coast, thank you for travelling with us today.' },
    ],
    announceNote: 'Avanti West Coast\'s style from memory (a train manager\'s "ladies and gentlemen", the terminus call); not a recording.',
  },
  {
    id: 'crosscountry-bristol', keep: ['DF'], board: { platform: '3', trackRef: '3' }, alight: { platform: '7', trackRef: '7' }, length: 116,
    service: { operator: 'CrossCountry', headsign: 'Manchester Piccadilly', unit: 'Class 221 Super Voyager', cars: 5, lang: 'en-GB', origin: 'Bristol Temple Meads',
      note: 'CrossCountry\'s trains from Bristol Temple Meads (some from Bournemouth) to Manchester Piccadilly by Birmingham, calling at Stockport\'s platform 3 (Wikipedia, Stockport railway station, as read for The Commute 12 October 2026). The five-car Class 221 Super Voyager (about 116 m) is from memory; four-car Class 220s run too. Piccadilly\'s platform 7 is The Commute\'s choice for the expresses, not a timetable.' },
    calls: ['stockport', 'piccadilly'],
    times: { stockport: { arr: '09:18', dep: '09:19' }, piccadilly: { arr: '09:29' } },
    announcements: [
      { when: { board: true }, text: 'Welcome aboard this CrossCountry service to Manchester Piccadilly. Our next stop is Manchester Piccadilly, where this train will terminate.' },
      { when: { after: 'stockport', by: 1400 }, id: 'see-it-say-it', text: 'If you see something that doesn\'t look right, speak to staff or text the British Transport Police on 61016. We\'ll sort it. See it. Say it. Sorted.' },
      { when: { approach: 'piccadilly' }, text: 'We are now approaching Manchester Piccadilly, where this train terminates. Please take all your belongings with you, and thank you for travelling with CrossCountry.' },
    ],
    announceNote: 'CrossCountry\'s style from memory; not a recording.',
  },
];
const TIMES_NOTE = 'Illustrative, not a published timetable (none could be fetched here): plausible Saturday-morning departures from Stockport on 28 November 2026, a few minutes apart so the passenger never waits long: the Northern stopper 09:12, Avanti West Coast 09:15, CrossCountry 09:19. Running times from memory: the stopper about 15 minutes to Piccadilly, the expresses about 9 to 10. Check against the real timetable before calling them real.';

/** Landmarks seen from the train: each from its OSM element (its outline's middle, its height tag) where OSM has it,
 *  fetched in a box round `near`; detail fills what OSM lacks, from the source the note gives. */
const LANDMARKS = [
  { id: 'pyramid', name: 'Stockport Pyramid', osm: 'way/32954436', near: [53.4085, -2.1765, 500], worth: true, detail: { shape: 'pyramid', height: 36, colour: 'blue glass' },
    note: 'OSM way 32954436 (old_name The Co-operative Bank; addr:housename Eamar Pyramid; named Royal Nawaab, an events venue, today): its footprint and middle. Its 36 m height is from photos (The Commute\'s landmark note: geograph 2350452, 3116288), not survey; built 1987-92 by Michael Hyde and Associates (same note).' },
  { id: 'plaza', name: 'The Plaza', osm: 'way/274262844', near: [53.40921, -2.16128, 200], detail: { shape: 'block', height: 18, colour: 'cream faience' },
    note: 'OSM way 274262844 (Plaza Theatre, Mersey Square): the 1932 art deco super cinema built into the sandstone cliff (The Commute\'s note: geograph 1974759, 5194359). Height from photos, not survey.' },
  { id: 'st-marys', name: 'St Mary\'s Church', osm: 'way/133668627', near: [53.41123, -2.15551, 200], detail: { shape: 'church', height: 20, colour: 'red sandstone' },
    note: 'OSM way 133668627 (Saint Mary\'s Church, height 20 in OSM): the red sandstone parish church on Stockport\'s Market Place, its tower at the west end (from memory).' },
  { id: 'town-hall', name: 'Stockport Town Hall', osm: 'way/136354479', near: [53.4048, -2.1586, 250], detail: { shape: 'clock tower', height: 40, colour: 'white stone' },
    note: 'OSM way 136354479. The white Edwardian town hall on Wellington Road South with its tall clock tower ("the wedding cake"); the tower\'s 40 m is from memory.' },
  { id: 'hat-works', name: 'Hat Works (Wellington Mill)', osm: 'way/977383978', near: [53.4097, -2.1625, 200], worth: true, detail: { shape: 'mill', height: 26, colour: 'red brick' },
    note: 'OSM way 977383978 (Wellington Mill, Wellington Road South; the Hat Works museum is node 9043881464 inside it): the 1830s brick mill by the viaduct\'s east end. OSM\'s height 41 likely includes the chimney; the mill\'s own height here is from memory.' },
  { id: 'weir-mill', name: 'Weir Mill', osm: 'way/951660317', near: [53.4085, -2.1640, 250], detail: { shape: 'mill', height: 20, colour: 'red brick' },
    note: 'OSM way 951660317 (Weir Mill, wikidata Q7978121), beside the viaduct over the Mersey, being turned into flats (OSM: construction, Weir Mill East). Height from memory.' },
  { id: 'merseyway', name: 'Merseyway', osm: 'way/1465606185', near: [53.4114, -2.16, 250], detail: { shape: 'precinct', height: 10 },
    note: 'OSM way 1465606185 (Merseyway Shopping Centre): the 1960s precinct built on a deck over the River Mersey (The Commute\'s note: geograph 7305032, 8287347).' },
  { id: 'stagecoach-stockport', name: 'Stagecoach Stockport depot', osm: 'way/135693024', near: [53.4085, -2.1640, 250], detail: { shape: 'shed', height: 8 },
    note: 'OSM way 135693024 (Stagecoach Manchester - Stockport Depot, Daw Bank), the bus garage under the viaduct\'s south end.' },
  { id: 'ardwick-depot', name: 'Ardwick depot', osm: 'way/1262317738', near: [53.4700, -2.2080, 300], kind: 'depot', detail: { shape: 'depot', height: 9 },
    note: 'OSM way 1262317738 (Ardwick Train Maintenance Depot, Siemens, wikidata Q16868973): where TransPennine Express\'s units are kept (from memory).' },
  { id: 'etihad', name: 'Etihad Stadium', osm: 'way/26329734', near: [53.4831, -2.2004, 300], detail: { shape: 'stadium', height: 50 },
    note: 'OSM way 26329734. Manchester City\'s ground, glimpsed north-east across Ardwick (from memory: whether it shows between the buildings is not checked); its roof masts\' height from memory.' },
  { id: 'gateway-house', name: 'Gateway House', osm: 'way/27942017', near: [53.4766, -2.2318, 200], detail: { shape: 'block', height: 34 },
    note: 'OSM way 27942017 (Gateway House, the "Lazy S", height 34, 9 levels in OSM): the curving 1960s office block on the station approach.' },
  { id: 'beetham', name: 'Beetham Tower', osm: 'way/29461262', near: [53.475278, -2.250278, 200], skyline: true, worth: true, detail: { shape: 'tower', height: 169 },
    note: 'OSM way 29461262 (Beetham Tower, height 169m in OSM), on Deansgate: the Hilton below, flats above, the glass blade on top.' },
  { id: 'deansgate-south', name: 'Deansgate Square South Tower', osm: 'way/605806360', near: [53.4727, -2.2533, 250], skyline: true, detail: { shape: 'tower', height: 200.5 },
    note: 'OSM way 605806360 (South Tower, height 200.5, 66 levels): Manchester\'s tallest.' },
  { id: 'deansgate-east', name: 'Deansgate Square East Tower', osm: 'way/647012954', near: [53.4731, -2.2521, 200], skyline: true, detail: { shape: 'tower', height: 157.9 }, note: 'OSM way 647012954 (East Tower, height 157.9).' },
  { id: 'deansgate-west', name: 'Deansgate Square West Tower', osm: 'way/605806361', near: [53.4727, -2.2533, 250], skyline: true, detail: { shape: 'tower', height: 140.4 }, note: 'OSM way 605806361 (West Tower, height 140.4).' },
  { id: 'deansgate-north', name: 'Deansgate Square North Tower', osm: 'way/647012955', near: [53.4727, -2.2533, 250], skyline: true, detail: { shape: 'tower', height: 122 }, note: 'OSM way 647012955 (North Tower, height 122).' },
  { id: 'three60', name: 'Three60', osm: 'way/1190223135', near: [53.4727, -2.2533, 250], skyline: true, detail: { shape: 'tower', height: 154 }, note: 'OSM way 1190223135 (Three60, height 154).' },
  { id: 'the-blade', name: 'The Blade', osm: 'way/1190223139', near: [53.4727, -2.2533, 250], skyline: true, detail: { shape: 'tower', height: 154 }, note: 'OSM way 1190223139 (The Blade, height 154).' },
  { id: 'viadux', name: 'Viadux', osm: 'way/1301001892', near: [53.475278, -2.250278, 200], skyline: true, detail: { shape: 'tower', height: 136 }, note: 'OSM way 1301001892 (Viadux, height 136).' },
  { id: 'city-tower', name: 'City Tower', osm: 'way/132090416', near: [53.48028, -2.23833, 200], skyline: true, detail: { shape: 'slab', height: 107 }, note: 'OSM way 132090416 (City Tower, Piccadilly Plaza, height 107).' },
  { id: 'cis-tower', name: 'CIS Tower', osm: 'way/353071410', near: [53.4869, -2.2393, 250], skyline: true, detail: { shape: 'slab', height: 118 },
    note: 'OSM way 353071410 (Co-operative Insurance Tower, 25 levels); its 118 m is from OSM\'s tallest part beside it (way 647038582, height 118). (Way 961936122, also named CIS Tower, is a small substation.)' },
  { id: 'one-angel-square', name: 'One Angel Square', osm: 'way/143947389', near: [53.4869, -2.2393, 250], skyline: true, detail: { shape: 'tower', height: 72.5 }, note: 'OSM way 143947389 (One Angel Square, height 72.5): the Co-op\'s headquarters.' },
];

/** Cuttings and embankments OSM doesn't tag on this line: from The Commute's kits, where it read the Environment
 *  Agency's LIDAR, placed by chainage from the station they're at. */
const EARTHWORKS = [
  { id: 'heaton-chapel-cutting', kind: 'cutting', name: 'Heaton Chapel cutting', at: 'heaton-chapel', from: -180, to: 200, detail: { depth: 7.5, depthNorth: 4.5, walls: 'low brick walls at the foot' },
    note: 'The Commute\'s Heaton Chapel kit note, from the Environment Agency\'s LIDAR: the line runs in a cutting about 7.5 m deep by the Heaton Moor Road bridge and 4 to 5 m at the north end, with low brick walls at its foot. Its length either side of the station is from memory.' },
];

const SECRETS = [
  // Each is noticed one way (src/sim/secrets.ts): see (look at it, its OSM position, aimed height m up, from within range m),
  // hear (words in an announcement), or feature (look out while the train is on that feature). A secret with a feature
  // that is a landmark takes the landmark's position as its see.
  { id: 'edgeley-park', name: 'Edgeley Park', place: 'stockport', see: { lat: 53.399666, lon: -2.166595 }, height: 14, range: 1100,
    text: 'Stockport County, the Hatters, play at Edgeley Park, a few streets south-west of the station; on a match night its floodlights show over the terraces.',
    note: 'Edgeley Park Stadium is OSM way 41405722 (its stands 5 to 13 m high in OSM). OSM maps no floodlight masts there, and whether the ground shows from the platform over the houses is not checked; the nickname and the floodlights are from memory.' },
  { id: 'platform-0', name: 'Platform 0', place: 'stockport', see: { lat: 53.405838, lon: -2.162624 }, height: 1, range: 320,
    text: 'Stockport has a platform 0, a short bay on the far side beyond platform 1. Only a handful of British stations have one.',
    note: 'OSM way 155562377 (ref 0, name Platform 0); the position is the middle of its outline. That only a handful of stations have a platform 0 is from memory. An earlier note put it at the south end for the Buxton trains, which OSM\'s outline does not bear out, so that was dropped.' },
  { id: 'see-it-say-it', name: 'See it. Say it. Sorted.', leg: 'northern-to-piccadilly', hear: 'See it. Say it. Sorted.',
    text: 'The British Transport Police\'s announcement, heard on every train in Britain until locals can recite it.', note: 'From memory: the campaign started in 2016.' },
  { id: 'viaduct-bricks', name: 'Eleven million bricks', leg: 'northern-to-piccadilly', feature: 'stockport-viaduct',
    text: 'Stockport Viaduct took about eleven million bricks, among the largest brick structures in Europe. Widened in the 1880s, it has a seam along its arches where the new half meets the old; L. S. Lowry painted it.',
    note: 'From memory (Wikipedia, Stockport Viaduct, not read here): the brick count, the widening of 1887 to 1889 and the seam under the arches. Found by looking out from the viaduct: the seam is under the deck, so it is not seen from the train.' },
  { id: 'hat-works', name: 'Hat Works', leg: 'northern-to-piccadilly', feature: 'hat-works', height: 12, range: 900,
    text: 'Stockport was a hatting town: Wellington Mill by the viaduct is Hat Works, the UK\'s museum of hatting.', note: 'OSM node 9043881464 (Hat Works, a local museum in Wellington Mill); "the UK\'s only hat museum" is from memory, so it is left at "the UK\'s museum of hatting".' },
  { id: 'plaza', name: 'The Plaza', leg: 'northern-to-piccadilly', feature: 'plaza', height: 10, range: 700,
    text: 'The Plaza on Mersey Square is a 1932 Art Deco super cinema, saved and restored by volunteers, its organ still played before the shows.',
    note: 'OSM way 274262844 (the plaza landmark). The year, the volunteers and the organ are from memory.' },
  { id: 'robinsons', name: 'The Unicorn Brewery', leg: 'northern-to-piccadilly', see: { lat: 53.409928, lon: -2.155024 }, height: 18, range: 1400,
    text: 'Below St Mary\'s, Robinsons still brew at the Unicorn Brewery on Lower Hillgate, as the family has since the 19th century; Old Tom is theirs.',
    note: 'The Unicorn Brewery is OSM way 979542099 (three storeys, 10 m in OSM); the aim is a little above it, for its tower, from memory. OSM maps no chimney at the brewery (the nearest, way 995944389, stands 350 m south-east and is not the brewery\'s), so the secret is the brewery itself. The family\'s years and Old Tom are from memory, and whether it shows from the viaduct over the town centre is not checked.' },
  { id: 'merseyway-river', name: 'The hidden Mersey', leg: 'northern-to-piccadilly', feature: 'merseyway', height: 4, range: 900,
    text: 'The Mersey runs under Merseyway: the shopping precinct was built on a deck over the river in the 1960s.', note: 'OSM tags the Mersey\'s way 566699469 tunnel=yes under the precinct; the date from The Commute\'s note.' },
  { id: 'pyramid-bank', name: 'The Co-op\'s pyramid', leg: 'northern-to-piccadilly', feature: 'pyramid', height: 14, range: 1500,
    text: 'The blue glass pyramid by the M60 was the Co-operative Bank\'s for years; OSM now names it Royal Nawaab, a banqueting venue.', note: 'OSM way 32954436 (old_name The Co-operative Bank, name Royal Nawaab); the bank\'s years there from memory.' },
  { id: 'ardwick-quiet', name: 'Ardwick', place: 'ardwick', see: { lat: 53.471161, lon: -2.213209 }, height: 2, range: 400,
    text: 'Ardwick station sees only a few trains a day and is among the least used stations in Greater Manchester; almost everything runs straight through.', note: 'OSM\'s station position. The rest is from memory (the Office of Rail and Road\'s station usage figures, not read here).' },
  { id: 'platforms-13-14', name: 'Platforms 13 and 14', place: 'piccadilly', see: { lat: 53.476284, lon: -2.228443 }, height: 2, range: 450,
    text: 'Piccadilly\'s through platforms 13 and 14, on the far side from here, are among the busiest in Britain and the bottleneck of the north\'s railway; changing to them is a long walk.',
    note: 'Platforms 13 and 14 are OSM ways 187804328 and 187804327, aimed at the middle of 13\'s outline; the rest is from memory.' },
  { id: 'worker-bee', name: 'The worker bee', place: 'piccadilly', see: { lat: 53.477866, lon: -2.231198 }, height: 3, range: 450,
    text: 'Manchester\'s worker bee, on the city\'s coat of arms since 1842 for its busy mills, is on its bins and bollards; after 2017 it became the sign of the city standing together.',
    note: 'From memory: the arms\' date, the bins and bollards, and the bee after the Manchester Arena attack in May 2017. Not drawn in the world yet: found by looking towards the concourse (the middle of OSM\'s Manchester Piccadilly building) once at Piccadilly.' },
];

// ---------------------------------------------------------------------------------------------------------------
const O = ROUTE.origin;
const xz = (lat, lon) => toXZ(lat, lon, O);
const r6 = v => +v.toFixed(6);
const ll = (x, z) => { const p = toLatLon(x, z, O); return [r6(p.lat), r6(p.lon)]; };
const atLL = p => (([lat, lon]) => ({ lat, lon }))(ll(p.x, p.z));
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// fetch
const lists = [];
for (const b of boxesAlong(GUIDE)) lists.push(await fetchBox(b));
for (const l of LANDMARKS) lists.push(await fetchBox(boxAt(l.near[0], l.near[1], l.near[2]), 'osm-landmarks'));
const els = merge(lists);
const nodes = new Map(), ways = new Map();
for (const e of els) { if (e.type === 'node') nodes.set(e.id, e); else if (e.type === 'way') ways.set(e.id, e); }
const nxz = new Map(); for (const [id, n] of nodes) nxz.set(id, xz(n.lat, n.lon));
const P = id => nxz.get(id);
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const outlineOf = w => w.nodes.map(P).filter(Boolean);
const centroid = pts => ({ x: pts.reduce((a, p) => a + p.x, 0) / pts.length, z: pts.reduce((a, p) => a + p.z, 0) / pts.length });
const ringOf = w => { const pts = outlineOf(w); return pts.length > 3 && w.nodes[0] === w.nodes[w.nodes.length - 1] ? pts.slice(0, -1) : pts; };

// ---- geometry ----
function cross(a, b, c, d) {
  const r = { x: b.x - a.x, z: b.z - a.z }, q = { x: d.x - c.x, z: d.z - c.z }, den = r.x * q.z - r.z * q.x; if (Math.abs(den) < 1e-9) return null;
  const t = ((c.x - a.x) * q.z - (c.z - a.z) * q.x) / den, u = ((c.x - a.x) * r.z - (c.z - a.z) * r.x) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { x: a.x + r.x * t, z: a.z + r.z * t } : null;
}
function inPoly(p, poly) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a.z > p.z) !== (b.z > p.z) && p.x < (b.x - a.x) * (p.z - a.z) / (b.z - a.z) + a.x) c = !c; } return c; }
function toSeg(p, a, b) { const ex = b.x - a.x, ez = b.z - a.z, L2 = ex * ex + ez * ez || 1, u = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.z - a.z) * ez) / L2)); return { x: a.x + ex * u, z: a.z + ez * u }; }

// ---- the rail graph ----
const rail = [...ways.values()].filter(w => w.tags?.railway === 'rail');
function graph(keep) {
  const costOf = w => keep.includes(w.tags['railway:track_ref']) ? 1 : !w.tags.service ? 1.6 : w.tags.service === 'crossover' ? 2.5 : 8;
  const adj = new Map();
  for (const w of rail) for (let i = 1; i < w.nodes.length; i++) {
    const a = w.nodes[i - 1], b = w.nodes[i]; if (!P(a) || !P(b)) continue;
    const c = dist(P(a), P(b)) * costOf(w);
    (adj.get(a) ?? adj.set(a, []).get(a)).push([b, c, w.id]); (adj.get(b) ?? adj.set(b, []).get(b)).push([a, c, w.id]);
  }
  return adj;
}
/** The cheapest path between two rail nodes that a train could run: never turning back on itself (no step bends more
 *  than MAX_TURN from the one before, so a path can't run past a pair of switches and reverse through a crossover onto
 *  the next track), searched over (node, the node before it). Its nodes and the way each step is on. */
const MAX_TURN = 60 * Math.PI / 180;
function shortest(adj, start, goal, turn = MAX_TURN, from = 0) {
  const key = (from, n) => from + '>' + n;
  const D = new Map([[key(from, start), 0]]), prev = new Map(), done = new Set(), heap = [[0, start, from]];
  const push = (d, n, f) => { heap.push([d, n, f]); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  const bend = (a, b, c) => { const ax = P(b).x - P(a).x, az = P(b).z - P(a).z, bx = P(c).x - P(b).x, bz = P(c).z - P(b).z;
    const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz); if (la < 1e-6 || lb < 1e-6) return 0;
    return Math.acos(Math.max(-1, Math.min(1, (ax * bx + az * bz) / (la * lb)))); };
  if (start === goal) return { nodes: [start], ways: [] };
  let end = null;
  while (heap.length) {
    const [d, u, f] = pop(), ku = key(f, u); if (done.has(ku)) continue; done.add(ku); if (u === goal) { end = ku; break; }
    for (const [v, c, wid] of adj.get(u) ?? []) {
      if (v === f || (f && bend(f, u, v) > turn)) continue;
      const kv = key(u, v), nd = d + c; if (nd < (D.get(kv) ?? Infinity)) { D.set(kv, nd); prev.set(kv, [ku, u, wid]); push(nd, v, u); }
    }
  }
  if (!end) throw new Error(`no rail path ${start} -> ${goal}`);
  const nodes = [goal], wayIds = []; let k = end;
  while (prev.has(k)) { const [pk, pu, wid] = prev.get(k); nodes.push(pu); wayIds.push(wid); k = pk; }
  return { nodes: nodes.reverse(), ways: wayIds.reverse() };
}

// ---- stations and platforms ----
const stationNodes = [...nodes.values()].filter(n => n.tags?.railway === 'station');
const place = {};
for (const s of ROUTE.stations) {
  const n = stationNodes.find(n => n.tags.name === s.osmName); if (!n) throw new Error(`no station ${s.osmName}`);
  place[s.id] = { ...s, node: n, p: P(n.id) };
}
const platformWays = [...ways.values()].filter(w => w.tags?.railway === 'platform' && !w.tags.tram && !w.tags.bus);
const platRef = w => w.tags.ref ?? (w.tags.name ?? '').replace(/^Platform\s*/i, '');
const platformsAt = pl => platformWays.filter(w => { const pts = outlineOf(w); return pts.length && dist(centroid(pts), pl.p) < pl.radius; });
/** The nearest point of any rail way to p, and that way. */
function nearestRail(p, filter = () => true) {
  let bd = Infinity, best = null;
  for (const r of rail) { if (!filter(r)) continue; for (let i = 1; i < r.nodes.length; i++) { const a = P(r.nodes[i - 1]), b = P(r.nodes[i]); if (!a || !b) continue; const q = toSeg(p, a, b), d = dist(p, q); if (d < bd) { bd = d; best = { q, d, w: r, a, b }; } } }
  return best;
}
/** A platform's outline in game metres: OSM's area; or, for a platform OSM draws as a line (Heaton Chapel's), its
 *  edge put 1.68 m from its track's centre and 4.8 m deep beyond (The Commute's Heaton Chapel kit: side platforms 1.68 m
 *  outside the slow lines, 4.8 m wide, from photos), since the line's place across the platform isn't known. */
function platformOutline(w) {
  const pts = outlineOf(w), closed = w.nodes[0] === w.nodes[w.nodes.length - 1] && pts.length > 3;
  if (closed) return { ring: pts.slice(0, -1), closed };
  const r = nearestRail(centroid(pts), x => !x.tags.service);
  const inner = [], outer = [];
  for (const p of pts) { const q = nearestRail(p, x => x === r.w).q, d = dist(p, q) || 1, nx = (p.x - q.x) / d, nz = (p.z - q.z) / d;
    inner.push({ x: q.x + nx * 1.68, z: q.z + nz * 1.68 }); outer.push({ x: q.x + nx * 6.48, z: q.z + nz * 6.48 }); }
  return { ring: [...inner, ...outer.reverse()], closed };
}
/** The running line with this track_ref nearest a platform's middle. */
function trackBy(ref, near) {
  let best = null, bd = Infinity;
  for (const w of rail) { if (w.tags['railway:track_ref'] !== ref || w.tags.service === 'siding') continue;
    for (const id of w.nodes) { const p = P(id); if (!p) continue; const d = dist(p, near); if (d < bd) { bd = d; best = { w, node: id }; } } }
  return best;
}
const platformByRef = (pid, ref) => platformsAt(place[pid]).find(w => platRef(w) === ref);

// ---- one run: its path through the rail graph, resampled every 20 m ----
function buildRun(spec, boardRef) {
  const adj = graph(spec.keep);
  const boardPl = place[ROUTE.leg.from];
  const boardPlat = platformByRef(ROUTE.leg.from, boardRef), alightPlat = platformByRef(ROUTE.leg.to, spec.alight.platform);
  if (!boardPlat || !alightPlat) throw new Error(`${spec.id}: platform ${boardRef} or ${spec.alight.platform} not in OSM`);
  const boardTrack = trackBy(boardRef, centroid(outlineOf(boardPlat))), alightTrack = trackBy(spec.alight.trackRef, centroid(outlineOf(alightPlat)));
  // the buffer end of the arrival line: the dead end of its track_ref's ways farthest from the departure station
  const ends = []; { const seen = new Set(), stack = [alightTrack.w];
    while (stack.length) { const w = stack.pop(); if (seen.has(w.id)) continue; seen.add(w.id);
      for (const id of [w.nodes[0], w.nodes[w.nodes.length - 1]]) { if ((adj.get(id) ?? []).length === 1) ends.push(id); for (const [, , wid] of adj.get(id) ?? []) { const o = ways.get(wid); if (o?.tags['railway:track_ref'] === spec.alight.trackRef) stack.push(o); } } } }
  const bufferNode = ends.sort((a, b) => dist(P(b), boardPl.p) - dist(P(a), boardPl.p))[0];
  let startNode = null; { let bd = Infinity; const g = xz(...GUIDE[0]); for (const w of rail) if (spec.keep.includes(w.tags['railway:track_ref'])) for (const id of w.nodes) { const p = P(id); if (p && dist(p, g) < bd) { bd = dist(p, g); startNode = id; } } }
  // each part carries on the way the one before it ran
  const parts = [shortest(adj, startNode, boardTrack.node)];
  for (const goal of [alightTrack.node, bufferNode]) { const n = parts[parts.length - 1].nodes; parts.push(shortest(adj, n[n.length - 1], goal, MAX_TURN, n.length > 1 ? n[n.length - 2] : 0)); }
  const pathNodes = [], pathWays = [];
  for (const [k, l] of parts.entries()) { pathNodes.push(...(k ? l.nodes.slice(1) : l.nodes)); pathWays.push(...l.ways); }
    const dense = pathNodes.map(P), ds = [0]; for (let i = 1; i < dense.length; i++) ds.push(ds[i - 1] + dist(dense[i - 1], dense[i]));
  const nearestDense = p => { let best = Infinity, bs = 0; for (let i = 1; i < dense.length; i++) { const q = toSeg(p, dense[i - 1], dense[i]), d = dist(p, q); if (d < best) { best = d; bs = ds[i - 1] + dist(dense[i - 1], q); } } return bs; };
  const sStart = Math.min(...outlineOf(boardPlat).map(nearestDense)) - ROUTE.before, sEnd = ds[ds.length - 1];
  const denseAt = s => { let i = 1; while (i < ds.length - 1 && ds[i] < s) i++; const t = (s - ds[i - 1]) / ((ds[i] - ds[i - 1]) || 1); return { x: dense[i - 1].x + (dense[i].x - dense[i - 1].x) * t, z: dense[i - 1].z + (dense[i].z - dense[i - 1].z) * t }; };
  const samples = []; let sl = sStart; for (let s = sStart; s < sEnd - 5; s += 20) { samples.push(denseAt(s)); sl = s; }
  if (sEnd - sl > 20) samples.push(denseAt((sl + sEnd) / 2));   // no step longer than 20 m at the end either
  samples.push(denseAt(sEnd));
  const trackLL = samples.map(p => ll(p.x, p.z)), track = new Track(trackLL, O), L = track.length;
  const segs = [];
  for (let i = 1; i < pathNodes.length; i++) { const s0 = ds[i - 1] - sStart, s1 = ds[i] - sStart; if (s1 <= 0 || s0 >= L) continue;
    segs.push({ s0: Math.max(0, s0), s1: Math.min(L, s1), w: ways.get(pathWays[i - 1]), a: dense[i - 1], b: dense[i], na: pathNodes[i - 1], nb: pathNodes[i] }); }
  const mphOf = v => { if (!v) return null; const m = /^(\d+(?:\.\d+)?)\s*(mph)?/.exec(v.trim()); return m ? (m[2] ? +m[1] : Math.round(+m[1] / 1.609)) : null; };
  const speeds = []; for (const g of segs) { const v = mphOf(g.w.tags.maxspeed); if (v === null) continue; if (!speeds.length) speeds.push([0, v]); else if (speeds[speeds.length - 1][1] !== v) speeds.push([Math.round(g.s0), v]); }
  const electrified = []; for (const g of segs) { const v = !!g.w.tags.electrified && g.w.tags.electrified !== 'no'; if (!electrified.length) electrified.push([0, v]); else if (electrified[electrified.length - 1][1] !== v) electrified.push([Math.round(g.s0), v]); }
  const refs = [...new Set(segs.map(g => g.w.tags['railway:track_ref'] ?? '?'))];
  return { spec, boardRef, boardPlat, alightPlat, boardTrack, alightTrack, pathNodes, pathWays, segs, trackLL, track, L, speeds, electrified, refs,
    sOf: p => track.nearest(p.x, p.z).s, offOf: p => track.nearest(p.x, p.z).offset };
}

const runs = [];
for (const spec of RUNS) {
  runs.push(buildRun(spec, spec.board.platform));
  const other = ROUTE.alter.swap[spec.board.platform];
  if (other) { const r = buildRun(spec, other); r.alt = { of: spec.id, place: ROUTE.alter.place, platform: other }; runs.push(r); }
}
const main = runs[0];
for (const r of runs) console.log(`${r.alt ? r.alt.of + '-p' + r.boardRef : r.spec.id}: ${(r.L / 1000).toFixed(2)} km, ${r.trackLL.length} points, track_refs ${r.refs.join(' ')}`);

// ---- features, along the default run's track ----
const { segs, track, L, sOf, offOf, pathWays } = main;
const crossings = (w) => { const out = [], pts = w.nodes.map(P);
  for (let i = 1; i < pts.length; i++) { const c = pts[i - 1], d = pts[i]; if (!c || !d) continue;
    for (const g of segs) { if (Math.max(c.x, d.x) < Math.min(g.a.x, g.b.x) - 1 || Math.min(c.x, d.x) > Math.max(g.a.x, g.b.x) + 1) continue; const p = cross(g.a, g.b, c, d); if (p) out.push({ p, s: sOf(p), seg: g }); } }
  return out; };
const layer = w => +(w.tags?.layer ?? (w.tags?.bridge ? 1 : w.tags?.tunnel ? -1 : 0));
const bridgeOutlines = [...ways.values()].filter(w => w.tags?.man_made === 'bridge').map(w => ({ w, poly: ringOf(w) }));
const bridgeAt = p => bridgeOutlines.find(b => b.poly.length > 2 && inPoly(p, b.poly))?.w;
const RANK = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'service', 'pedestrian', 'cycleway', 'footway', 'path', 'steps'];
const rank = w => { const h = (w.tags.highway ?? '').replace('_link', ''); const i = RANK.indexOf(h); return i < 0 ? (w.tags.railway ? 3 : 20) : i; };
const label = w => w.tags.ref && w.tags.name ? `${w.tags.name} (${w.tags.ref})` : w.tags.name ?? w.tags.ref ?? (w.tags.railway ? 'a railway' : /footway|path|steps/.test(w.tags.highway ?? '') ? 'a footpath' : 'a road');
const clipLL = (w, r = 60) => w.nodes.map(P).filter(p => p && Math.abs(offOf(p)) < r).map(p => ll(p.x, p.z));
const features = [];
// bridges carrying the train, and what they cross
{
  const runsB = []; let cur = null;
  for (const g of segs) { const b = g.w.tags.bridge; if (b && b !== 'no') { const key = g.w.tags['bridge:name'] ?? b; if (cur && cur.key === key && g.s0 - cur.s1 < 2) { cur.s1 = g.s1; cur.segs.push(g); } else runsB.push(cur = { key, s0: g.s0, s1: g.s1, segs: [g], w: g.w }); } else cur = null; }
  const under = [...ways.values()].filter(w => (w.tags?.highway || w.tags?.waterway || (w.tags?.railway && w.tags.railway !== 'platform')) && !pathWays.includes(w.id) && w.tags.highway !== 'construction' && !w.tags.indoor);
  for (const r of runsB) {
    const beneath = [];
    for (const w of under) { if (w.tags.bridge && layer(w) >= layer(r.w)) continue; if (layer(w) >= layer(r.w) && !w.tags.waterway && !w.tags.tunnel && !w.tags.highway && !w.tags.railway) continue; if (w.tags.railway && layer(w) >= layer(r.w)) continue; for (const c of crossings(w)) if (c.s >= r.s0 - 3 && c.s <= r.s1 + 3) beneath.push({ w, s: c.s, p: c.p }); }
    const names = [...new Set(beneath.sort((a, b) => a.s - b.s).filter(b => !(b.w.tags.footway === 'sidewalk')).map(b => label(b.w)))];
    const named = r.w.tags['bridge:name'];
    const mb = r.segs.map(g => bridgeAt({ x: (g.a.x + g.b.x) / 2, z: (g.a.z + g.b.z) / 2 })).find(Boolean);
    const len = r.s1 - r.s0, isVia = r.w.tags.bridge === 'viaduct' || len > 120;
    const nm = named ?? mb?.tags?.['bridge:name'] ?? mb?.tags?.name ?? (names.length ? (isVia ? `Viaduct over ${names.slice(0, 3).join(', ')}${names.length > 3 ? ' and more' : ''}` : `Bridge over ${names.slice(0, 2).join(' and ')}`) : isVia ? 'Viaduct' : 'Underbridge');
    const id = named ? slug(named) : `under-${Math.round(r.s0)}`;
    const detail = { crosses: names.join('; ') || 'nothing OSM marks', length: Math.round(len), osmBridge: r.w.tags.bridge };
    if (mb?.tags?.ref) detail.ref = mb.tags.ref; if (mb?.tags?.['bridge:structure']) detail.structure = mb.tags['bridge:structure'];
    const f = { id, kind: isVia ? 'viaduct' : 'bridge', name: nm, from: Math.round(r.s0), to: Math.round(r.s1), detail, osm: `way/${r.w.id}`,
      note: `${SRC}: the run of the train's track tagged bridge=${r.w.tags.bridge}${named ? ` (bridge:name ${named})` : ''}; what it crosses from the ways beneath it${mb ? `; its outline is way ${mb.id}` : ''}.` };
    if (mb) f.path = ringOf(mb).map(p => ll(p.x, p.z));
    features.push(f);
    for (const b of beneath) {
      const t = b.w.tags;
      if (!(t.waterway === 'river' || t.waterway === 'canal' || /^(motorway|trunk|primary)$/.test(t.highway ?? ''))) continue;
      const fid = slug(t.ref ?? t.name ?? 'crossing'); if (features.some(f => f.id === fid)) continue;
      features.push({ id: fid, kind: t.waterway ? 'river' : 'road', name: t.ref && t.name ? `${t.name} (${t.ref})` : t.name ?? t.ref, from: Math.round(b.s), to: Math.round(b.s), at: atLL(b.p),
        worth: t.waterway === 'river' || t.highway === 'motorway' || undefined, detail: { under: nm, ...(t.highway ? { highway: t.highway } : { waterway: t.waterway }) }, path: clipLL(b.w, 300), osm: `way/${b.w.id}`,
        note: `${SRC}: way ${b.w.id} (${t.waterway ?? t.highway}) where it passes under ${nm}.` });
    }
  }
  const v = features.find(f => f.name === 'Stockport Viaduct');
  if (v) {
    Object.assign(v.detail, { arches: 27, height: 34, built: '1839-40', widened: '1887-89, on its west side, to four tracks', material: 'red brick' });
    v.worth = true;
    v.note += ` Its 27 arches and 34 m over the Mersey, its building in 1839-40 by George Watson Buck and its widening on the west side in 1887-89: ${COMMUTE} (geograph 1073460, 8038086; Commons: Category:Stockport Viaduct).`;
  }
}
// bridges over the train: bridged ways above its track, grouped where they cross within 20 m of each other
{
  const cs = [];
  for (const w of ways.values()) {
    const t = w.tags; if (!t || !(t.highway || t.railway || t.waterway) || pathWays.includes(w.id) || t.railway === 'platform' || t.indoor) continue;
    if (!(t.bridge && t.bridge !== 'no')) continue;
    for (const c of crossings(w)) { if (c.s < 1 || c.s > L - 1) continue; if (c.seg.w.tags.bridge && layer(c.seg.w) >= layer(w)) continue; cs.push({ ...c, w }); }
  }
  cs.sort((a, b) => a.s - b.s);
  const groups = []; for (const c of cs) { const g = groups[groups.length - 1]; if (g && c.s - g.s1 < 20) { g.s1 = c.s; g.cs.push(c); } else groups.push({ s0: c.s, s1: c.s, cs: [c] }); }
  for (const g of groups) {
    const byRank = g.cs.slice().sort((a, b) => rank(a.w) - rank(b.w)), top = byRank[0].w;
    const mb = g.cs.map(c => bridgeAt(c.p)).find(Boolean);
    const roads = [...new Set(byRank.map(c => label(c.w)))];
    const name = mb?.tags?.['bridge:name'] ?? (top.tags.name ? `${top.tags.name} bridge` : top.tags.railway ? 'Railway bridge' : rank(top) >= 9 ? 'Footbridge' : 'Road bridge');
    const widths = g.cs.map(c => +(c.w.tags.width ?? (rank(c.w) >= 9 ? 3 : 8)));
    const half = Math.max(...widths) / 2, mid = (g.s0 + g.s1) / 2;
    const f = { id: `over-${Math.round(mid)}`, kind: 'overbridge', name, from: Math.round(g.s0 - half), to: Math.round(g.s1 + half),
      detail: { carries: roads.join('; '), deck: Math.round(g.s1 - g.s0 + 2 * half), highway: top.tags.highway ?? top.tags.railway ?? '', ...(mb?.tags?.ref ? { ref: mb.tags.ref } : {}), ...(mb?.tags?.['bridge:structure'] ? { structure: mb.tags['bridge:structure'] } : {}) },
      path: clipLL(top, 40), osm: `way/${top.id}`,
      note: `${SRC}: ${g.cs.length} bridged way${g.cs.length > 1 ? 's' : ''} over the train's track (${[...new Set(g.cs.map(c => c.w.id))].join(', ')})${mb ? `, in the bridge outline way ${mb.id}` : ''}; its depth along the line from their widths (OSM's width, or 8 m a road and 3 m a path where it has none).` };
    if (mb) f.outline = ringOf(mb).map(p => ll(p.x, p.z));
    features.push(f);
  }
}
// tunnels on the train's track (OSM tags a wide overbridge so), with what runs over them
{
  let cur = null; const rs = [];
  for (const g of segs) { if (g.w.tags.tunnel === 'yes') { if (cur && g.s0 - cur.s1 < 2) cur.s1 = g.s1; else rs.push(cur = { s0: g.s0, s1: g.s1, w: g.w }); } else cur = null; }
  for (const r of rs) {
    const over = []; for (const w of ways.values()) if ((w.tags?.highway || w.tags?.building) && !w.tags.tunnel && !w.tags.indoor) for (const c of crossings(w)) if (c.s > r.s0 - 2 && c.s < r.s1 + 2) over.push(w);
    const names = [...new Set(over.sort((a, b) => rank(a) - rank(b)).map(w => w.tags.building ? (w.tags.name ?? 'a building') : label(w)))];
    features.push({ id: `tunnel-${Math.round(r.s0)}`, kind: 'tunnel', name: names.length ? `Under ${names[0]}` : 'Covered way', from: Math.round(r.s0), to: Math.round(r.s1), detail: { over: names.join('; '), length: Math.round(r.s1 - r.s0) }, osm: `way/${r.w.id}`,
      note: `${SRC}: the train's track is tagged tunnel=yes here (way ${r.w.id}); what is over it from the ways that cross it.` });
  }
}
// junctions near the track
{
  const seen = new Map();
  for (const n of nodes.values()) { const t = n.tags; if (!t || t.highway || !/Junction/.test(t.name ?? '')) continue;
    const p = P(n.id), q = track.nearest(p.x, p.z); if (Math.abs(q.offset) > 60 || q.s <= 0 || q.s >= L) continue;
    const prev = seen.get(t.name); if (!prev || Math.abs(q.offset) < Math.abs(prev.off)) seen.set(t.name, { n, s: q.s, off: q.offset }); }
  for (const [name, j] of seen) features.push({ id: slug(name), kind: 'junction', name, from: Math.round(j.s), to: Math.round(j.s), at: { lat: r6(j.n.lat), lon: r6(j.n.lon) }, osm: `node/${j.n.id}`, note: `${SRC}: node ${j.n.id} (railway=${j.n.tags.railway ?? '-'}).` });
}
// depots and named sidings within reach of the window
{
  for (const w of ways.values()) { const t = w.tags; if (!t?.name || /Junction/.test(t.name) || !(t.landuse === 'railway' || t.railway === 'yard' || t.railway === 'depot')) continue; if (LANDMARKS.some(l => l.osm === `way/${w.id}`)) continue;
    const pts = ringOf(w); if (pts.length < 3) continue; const c = centroid(pts), q = track.nearest(c.x, c.z); if (Math.abs(q.offset) > 300 || q.s <= 0 || q.s >= L) continue;
    const ss = pts.map(sOf); features.push({ id: slug(t.name), kind: 'depot', name: t.name, from: Math.round(Math.min(...ss)), to: Math.round(Math.max(...ss)), at: atLL(c), path: pts.map(p => ll(p.x, p.z)), osm: `way/${w.id}`, note: `${SRC}: way ${w.id} (${t.landuse ? 'landuse=' + t.landuse : 'railway=' + t.railway}).` }); }
  const named = new Map();
  for (const w of rail) { const t = w.tags; if (!t.service || !t.name || pathWays.includes(w.id) || !/Sidings|Depot|Shed/.test(t.name)) continue; const pts = outlineOf(w); if (!pts.length) continue; const c = centroid(pts), q = track.nearest(c.x, c.z); if (Math.abs(q.offset) > 150 || q.s <= 0 || q.s >= L) continue; const g = named.get(t.name) ?? named.set(t.name, { ss: [], ids: [], c }).get(t.name); g.ss.push(...pts.map(sOf)); g.ids.push(w.id); }
  for (const [name, g] of named) { const id = slug(name); if (features.some(f => f.id === id)) continue; features.push({ id, kind: 'depot', name, from: Math.round(Math.max(0, Math.min(...g.ss))), to: Math.round(Math.min(L, Math.max(...g.ss))), at: atLL(g.c), osm: `way/${g.ids[0]}`, note: `${SRC}: the sidings OSM names ${name} (ways ${g.ids.slice(0, 6).join(', ')}${g.ids.length > 6 ? ', ...' : ''}).` }); }
}
// landmarks
for (const l of LANDMARKS) {
  const [type, id] = l.osm.split('/'); const e = type === 'way' ? ways.get(+id) : nodes.get(+id);
  let pts = e ? (type === 'way' ? ringOf(e) : [P(e.id)]) : null; if (pts && !pts.length) pts = null;
  if (!pts) { console.warn(`landmark ${l.id}: ${l.osm} not in the fetched data, at its fallback point`); pts = [xz(l.near[0], l.near[1])]; }
  const c = centroid(pts), s = Math.round(sOf(c));
  const detail = { ...l.detail }; if (l.skyline) detail.skyline = 'yes';
  const f = { id: l.id, kind: l.kind ?? 'landmark', name: l.name, from: s, to: s, at: atLL(c), detail, osm: l.osm, note: l.note };
  if (l.worth) f.worth = true; if (pts.length > 2) f.path = pts.map(p => ll(p.x, p.z));
  features.push(f);
}

// ---- places: platforms (edge towards their own track), structures, walking paths ----
const places = {};
for (const s of ROUTE.stations) {
  const pl = place[s.id];
  const def = { name: pl.node.tags.name, lat: r6(pl.node.lat), lon: r6(pl.node.lon), lang: 'en-GB', osm: `node/${pl.node.id}`, platforms: [], structures: [] };
  for (const w of platformsAt(pl)) {
    const t = w.tags; if (outlineOf(w).length < 2) continue;
    const { ring, closed } = platformOutline(w);
    const id = platRef(w) || `w${w.id}`;
    const pd = { id, outline: ring.map(p => ll(p.x, p.z)), osm: `way/${w.id}` };
    if (t['abandoned:railway'] || t.disused) pd.abandoned = true;
    for (const k of ['shelter', 'bench', 'lit', 'covered']) if (t[k] === 'yes') pd[k] = true;
    if (t.tactile_paving === 'yes') pd.tactile = true;
    // the edge: the outline's points within 1.2 m of the nearest to its own track (the nearest rail way)
    const r = nearestRail(centroid(ring));
    const dRail = p => { let bd = Infinity; for (let i = 1; i < r.w.nodes.length; i++) { const a = P(r.w.nodes[i - 1]), b = P(r.w.nodes[i]); if (a && b) bd = Math.min(bd, dist(p, toSeg(p, a, b))); } return bd; };
    const ds = ring.map(dRail), m = Math.min(...ds);
    if (m < 3.5) {
      const near = ring.filter((p, i) => ds[i] < m + 1.2).sort((a, b) => sOf(a) - sOf(b));
      pd.edge = near.map(p => ll(p.x, p.z));
      // which side of a train on that track running the way the leg runs: the platform's middle against the track
      const c = centroid(near), q = track.nearest(c.x, c.z), rq = nearestRail(c, x => x === r.w).q;
      const tp = track.at(q.s); pd.side = (tp.dx * (c.z - rq.z) - tp.dz * (c.x - rq.x)) > 0 ? 'right' : 'left';
      if (r.w.tags['railway:track_ref']) pd.track = r.w.tags['railway:track_ref'];
    }
    pd.note = `${SRC}: way ${w.id}${closed ? '' : ' (a line in OSM: its edge put 1.68 m from its track\'s centre and 4.8 m deep, from The Commute\'s Heaton Chapel kit)'}${pd.edge ? `; the edge is its outline's points within 1.2 m of the nearest to its own track (way ${r.w.id}${r.w.tags['railway:track_ref'] ? ', track_ref ' + r.w.tags['railway:track_ref'] : ''}), the side worked out from the track` : ''}.`;
    def.platforms.push(pd);
  }
  for (const w of ways.values()) {
    const t = w.tags; if (!t) continue; const pts = outlineOf(w); if (pts.length < 2 || dist(centroid(pts), pl.p) > pl.radius) continue;
    let kind = null;
    if (t.building === 'roof') kind = t['roof:shape'] === 'round' || +(t.height ?? 0) > 15 ? 'shed' : 'canopy';
    else if (t.building === 'train_station' || (t.building && /Station|Ticket/i.test(t.name ?? ''))) kind = 'building';
    else if (t.railway === 'signal_box') kind = 'signalbox';
    else if ((t.highway === 'footway' || t.highway === 'steps') && t.bridge === 'yes' && !t.footway) {
      if (!rail.some(r => { const rp = r.nodes.map(P); for (let i = 1; i < rp.length; i++) for (let k = 1; k < pts.length; k++) if (rp[i - 1] && rp[i] && cross(rp[i - 1], rp[i], pts[k - 1], pts[k])) return true; return false; })) continue;
      kind = 'footbridge';
    }
    if (!kind) continue;
    const st = { kind, osm: `way/${w.id}`, outline: (kind === 'footbridge' ? pts : ringOf(w)).map(p => ll(p.x, p.z)) };
    if (t.name) st.name = t.name; if (t.height) st.height = parseFloat(t.height); if (t.min_height) st.minHeight = parseFloat(t.min_height);
    if (t['building:levels']) st.levels = +t['building:levels']; if (t['roof:shape']) st.roof = t['roof:shape']; if (t['roof:height']) st.roofHeight = parseFloat(t['roof:height']);
    if (t.layer) st.layer = +t.layer; if (t.width) st.width = parseFloat(t.width); if (t['roof:material'] || t['building:material']) st.material = t['roof:material'] ?? t['building:material'];
    st.note = `${SRC}: way ${w.id} (${Object.entries(t).filter(([k]) => /^(building|roof:shape|height|railway|highway|bridge|layer)$/.test(k)).map(([k, v]) => `${k}=${v}`).join(', ')}).`;
    def.structures.push(st);
  }
  if (s.id === 'heaton-chapel') def.note = 'Platforms from OSM. From The Commute\'s kit note (photos: geograph 7949299, 4005063 and others): the line runs in a brick-walled cutting; the Heaton Moor Road bridge at the south end is dark brick on segmental arches; there is no footbridge (passengers cross on the road bridge); a two-storey Victorian brick booking office at road level; curved-roofed canopies on blue posts.';
  if (s.id === 'stockport') def.note = 'Platforms 0 to 4 from OSM: west to east, 4 and 3 the two faces of the west island, 2 and 1 the east island, 0 the bay at the south end (The Commute\'s layout note agrees). The stopper boards at 4, on the island\'s west face; the expresses at 3, its east face. The subway under the platforms, with stairs and lifts up to each island, is OSM\'s (the footway at layer -1, way 227381642).';
  if (s.id === 'piccadilly') def.note = 'Platforms 1 to 14 and the train shed (two round glass roofs, 22 m high: OSM ways 137862300 and 137862338) from OSM; 13 and 14 are the through platforms on the south side. Which platform each train uses here is The Commute\'s choice (its platformNote: 5 to 9 the long platforms used by long-distance trains), not a timetable.';
  if (!def.structures.length) delete def.structures;
  places[s.id] = def;
}

// walking paths between Stockport's platforms, for a platform alteration: across the island where two platforms are
// its faces, else through OSM's footways, steps and the subway
{
  const pl = place.stockport, plats = platformsAt(pl).filter(w => /^[0-4](;[0-4])?$/.test(platRef(w)));
  const foot = [...ways.values()].filter(w => w.tags && /footway|steps|corridor|pedestrian|path/.test(w.tags.highway ?? '') && outlineOf(w).some(p => dist(p, pl.p) < 200));
  const fadj = new Map(), fnode = new Map();
  for (const w of foot) for (let i = 1; i < w.nodes.length; i++) { const a = w.nodes[i - 1], b = w.nodes[i]; if (!P(a) || !P(b)) continue; const c = dist(P(a), P(b)) * (w.tags.highway === 'steps' ? 1.5 : 1); (fadj.get(a) ?? fadj.set(a, []).get(a)).push([b, c, w.id]); (fadj.get(b) ?? fadj.set(b, []).get(b)).push([a, c, w.id]); }
  // heights above the platform surface: platforms and the station's level 1 at 0, the subway (layer -1 / level 0)
  // below them: 4.5 m from memory (a flight of about 26 steps; OSM has no step_count here)
  const SUB = -4.5;
  const levelOf = w => w.tags.layer === '-1' || w.tags.tunnel === 'yes' || w.tags.level === '0' ? SUB : 0;
  const paths = [];
  const ringsBy = new Map(plats.map(w => [platRef(w), platformOutline(w).ring]));
  const edgeMid = ref => { const p = places.stockport.platforms.find(q => q.id === ref); const e = (p.edge ?? p.outline).map(([lat, lon]) => xz(lat, lon)); return centroid(e); };
  const gap = (A, B) => Math.min(...A.map(a => Math.min(...B.map((b, i) => dist(a, toSeg(a, b, B[(i + 1) % B.length]))))));
  const refs = [...ringsBy.keys()].sort();
  for (const a of refs) for (const b of refs) {
    if (a >= b) continue;
    const A = ringsBy.get(a), B = ringsBy.get(b);
    let pts, steps = [], note;
    if (gap(A, B) < 1.5) {
      // straight across: from the middle of one edge to the nearest point of the other
      const pa = edgeMid(a), eb = places.stockport.platforms.find(q => q.id === b); const E = (eb.edge ?? eb.outline).map(([lat, lon]) => xz(lat, lon));
      let pb = E[0]; for (let i = 1; i < E.length; i++) { const q = toSeg(pa, E[i - 1], E[i]); if (dist(pa, q) < dist(pa, pb)) pb = q; }
      pts = [[...ll(pa.x, pa.z), 0], [...ll(pb.x, pb.z), 0]];
      note = `Platforms ${a} and ${b} are the two faces of one island (their OSM outlines touch): a flat walk straight across it, from the middle of one edge to the nearest point of the other.`;
    } else {
      // footway nodes on each platform: inside or within 3 m of its outline
      // only nodes at platform level: none of their ways in the subway
      const subNode = id => (fadj.get(id) ?? []).some(([, , wid]) => { const w = ways.get(wid); return levelOf(w) === SUB && w.tags.highway !== 'steps'; });
      const on = R => [...fadj.keys()].filter(id => !subNode(id) && (inPoly(P(id), R) || gap([P(id)], R) < 3));
      const sa = on(A), sb = on(B); if (!sa.length || !sb.length) continue;
      let best = null;
      for (const x of sa) { const r = (() => { try { return shortest(fadj, x, sb[0], Math.PI); } catch { return null; } })(); if (!r) continue;
        // trim to the last node on A and the first on B
        let i0 = 0; for (let i = 0; i < r.nodes.length; i++) if (sa.includes(r.nodes[i])) i0 = i;
        let i1 = r.nodes.length - 1; for (let i = i0; i < r.nodes.length; i++) if (sb.includes(r.nodes[i])) { i1 = i; break; }
        const len = r.nodes.slice(i0, i1 + 1).reduce((acc, n, i, arr) => i ? acc + dist(P(arr[i - 1]), P(n)) : 0, 0);
        if (!best || len < best.len) best = { len, nodes: r.nodes.slice(i0, i1 + 1), ways: r.ways.slice(i0, i1) }; }
      if (!best) continue;
      // in the subway, on a landing between flights (half way down), or at platform level
      const hs = best.nodes.map((n, i) => { const ws = (fadj.get(n) ?? []).map(([, , id]) => ways.get(id)); if (ws.some(w => levelOf(w) === SUB && w.tags.highway !== 'steps')) return SUB; return i > 0 && i < best.nodes.length - 1 && ws.every(w => w.tags.highway === 'steps') ? SUB / 2 : 0; });
      // a node where steps meet the subway is down; steps between two levels climb
      pts = best.nodes.map((n, i) => { const p = P(n); return [...ll(p.x, p.z), hs[i]]; });
      best.ways.forEach((id, i) => { const w = ways.get(id); if (w.tags.highway === 'steps') steps.push(i); });
      note = `${SRC}: the shortest way on foot through the station's footways (${[...new Set(best.ways)].join(', ')}), down the stairs into the subway under the platforms and up again; heights are above the platform surface, the subway's ${SUB} m from memory. A step-free way by the lifts (OSM nodes 7740976908 and 7740976907) is not drawn.`;
    }
    paths.push({ from: a, to: b, points: pts, ...(steps.length ? { steps } : {}), note });
  }
  places.stockport.paths = paths;
}

// ---- each run's calls, passes, announcements, and where the features fall on its track ----
function callsOf(r) {
  const out = [], callAt = {};
  for (const pid of r.spec.calls) {
    const t = r.spec.times[pid] ?? {};
    let at, platform;
    if (pid === ROUTE.leg.to) { at = Math.round(r.L - ROUTE.bufferGap - r.spec.length / 2); platform = r.spec.alight.platform; }
    else {
      // the platform beside this run's track: its edge's points within 3.5 m of the track
      const want = pid === ROUTE.leg.from ? r.boardRef : null;
      const cand = places[pid].platforms.filter(p => p.edge && !p.abandoned && (!want || p.id === want)).map(p => { const e = p.edge.map(([lat, lon]) => xz(lat, lon)); const q = e.map(x => r.track.nearest(x.x, x.z)); return { p, q }; }).filter(c => Math.min(...c.q.map(q => Math.abs(q.offset))) < 3.5);
      if (!cand.length) throw new Error(`${r.spec.id}: no platform beside the track at ${pid}`);
      const ss = cand[0].q.map(q => q.s); at = Math.round((Math.min(...ss) + Math.max(...ss)) / 2); platform = cand[0].p.id;
    }
    callAt[pid] = at; out.push({ place: pid, at, platform, ...t });
  }
  const passes = ROUTE.stations.filter(s => !r.spec.calls.includes(s.id)).map(s => ({ place: s.id, at: Math.round(r.sOf(place[s.id].p)) }));
  const announcements = r.spec.announcements.map(a => { const o = { when: a.when.after ? { at: callAt[a.when.after] + a.when.by } : a.when, lang: 'en-GB', text: a.text }; if (a.id) o.id = a.id; return o; });
  return { calls: out, passes, announcements, callAt };
}
// earthworks need the stations' chainage on the default run
const mainCalls = callsOf(main);
for (const e of EARTHWORKS) { const c = mainCalls.callAt[e.at] ?? 0; features.push({ id: e.id, kind: e.kind, name: e.name, from: Math.max(0, Math.round(c + e.from)), to: Math.min(Math.round(L), Math.round(c + e.to)), detail: e.detail, note: e.note }); }
features.sort((a, b) => a.from - b.from || a.to - b.to);
/** Where each feature falls on another run's track: a point feature by its own position, a stretch by its ends'
 *  places on the default track. */
function featureAt(r) {
  const o = {};
  for (const f of features) {
    if (f.from === f.to && f.at) { const p = xz(f.at.lat, f.at.lon), s = Math.round(r.sOf(p)); o[f.id] = [s, s]; continue; }
    const a = track.at(f.from), b = track.at(f.to);
    o[f.id] = [Math.round(r.sOf(a)), Math.round(r.sOf(b))];
  }
  return o;
}

// ---- signals: OSM's railway=signal nodes on the rail ways within 40 m of the default run's track ----
const signals = [];
{
  const wayOf = new Map(); for (const w of rail) w.nodes.forEach((id, i) => { if (!wayOf.has(id)) wayOf.set(id, { w, i }); });
  for (const n of nodes.values()) {
    const t = n.tags; if (t?.railway !== 'signal' || !wayOf.has(n.id)) continue;
    const p = P(n.id), q = track.nearest(p.x, p.z); if (Math.abs(q.offset) > 40 || q.s < 0 || q.s > L) continue;
    const { w, i } = wayOf.get(n.id), a = P(w.nodes[Math.max(0, i - 1)]), b = P(w.nodes[Math.min(w.nodes.length - 1, i + 1)]);
    const tp = track.at(q.s), along = (b.x - a.x) * tp.dx + (b.z - a.z) * tp.dz;
    // which way it faces: OSM's direction is along the way; 'with' faces a train running the leg's way
    const fwd = (t['railway:signal:direction'] ?? 'forward') !== 'backward';
    const faces = (along >= 0) === fwd ? 'with' : 'against';
    const states = (t['railway:signal:main:states'] ?? '').split(';').filter(Boolean).length;
    const sg = { at: { lat: r6(n.lat), lon: r6(n.lon) }, s: Math.round(q.s), faces, position: t['railway:signal:position'] ?? 'left', aspects: states || 4, osm: `node/${n.id}` };
    if (t.ref) sg.ref = t.ref; if (t['railway:signal:route:design']) sg.route = t['railway:signal:route:design'];
    if (t['railway:signal:main:form'] && t['railway:signal:main:form'] !== 'light') sg.form = t['railway:signal:main:form'];
    signals.push(sg);
  }
  signals.sort((a, b) => a.s - b.s);
}

// ---- the neighbouring tracks seen from the window: every OSM rail way within 60 m of any run's track, less the
// segments a run runs on (the renderer draws those from the runs' tracks) ----
const lines = [];
{
  const onRun = new Set(); for (const r of runs) for (let i = 1; i < r.pathNodes.length; i++) { onRun.add(`${r.pathNodes[i - 1]},${r.pathNodes[i]}`); onRun.add(`${r.pathNodes[i]},${r.pathNodes[i - 1]}`); }
  for (const w of rail) {
    let run = [];
    const flush = () => { if (run.length > 1) { const o = { points: run.map(p => ll(p.x, p.z)), osm: `way/${w.id}` }; const t = w.tags;
      if (t['railway:track_ref']) o.ref = t['railway:track_ref']; if (t.name) o.name = t.name; if (t.service) o.service = t.service;
      o.electrified = !!t.electrified && t.electrified !== 'no'; if (t.bridge && t.bridge !== 'no') o.bridge = true; if (t.tunnel === 'yes') o.tunnel = true; if (t.covered === 'yes') o.covered = true; lines.push(o); } run = []; };
    for (let i = 0; i < w.nodes.length; i++) {
      const p = P(w.nodes[i]); if (!p) { flush(); continue; }
      if (i > 0 && onRun.has(`${w.nodes[i - 1]},${w.nodes[i]}`)) { flush(); run.push(p); continue; }
      const q = track.nearest(p.x, p.z); if (Math.abs(q.offset) < 60 && q.s > -1 && q.s < L + 1) run.push(p); else { if (run.length && i > 0) run.push(p); flush(); }
    }
    flush();
  }
}

// ---- assemble ----
const trackNote = r => `${SRC}: the shortest path through OSM's rail ways keeping to railway:track_ref ${r.spec.keep.join('/')} where it can (track_refs used: ${r.refs.join(', ')}), from ${ROUTE.before} m before the south end of Stockport's platform ${r.boardRef} (OSM way ${r.boardPlat.id}) along its line (track_ref ${r.boardRef}, way ${r.boardTrack.w.id}) to the buffer stops of Piccadilly's platform ${r.spec.alight.platform} (way ${r.alightPlat.id}; its line way ${r.alightTrack.w.id}), resampled every 20 m. Chainage 0 is its first point.`;
const speedNote = `${SRC}: maxspeed of the OSM ways the track runs on, in mph, each from where it starts (a way without one holds the speed before it): the line's permitted speeds, not what a train reaches between close stations.`;
const callNote = r => `Stopping points: the middle of the platform edge beside the track at Stockport and the through stations, and ${ROUTE.bufferGap} m plus half the ${r.spec.length} m train short of Piccadilly's buffers (the unit's length from memory).`;
const runId = r => r.alt ? `${r.alt.of}-p${r.alt.platform}` : r.spec.id;
const serviceOf = r => r.alt ? { ...r.spec.service, note: `${r.spec.service.note} Here after a platform alteration at Stockport, from platform ${r.boardRef}.` } : r.spec.service;
const services = runs.map((r, i) => {
  const c = i ? callsOf(r) : mainCalls;
  if (!i) return { id: runId(r), service: serviceOf(r) };
  const o = { id: runId(r), service: serviceOf(r) };
  if (r.alt) o.alt = r.alt;
  Object.assign(o, { track: r.trackLL, speeds: r.speeds, electrified: r.electrified, calls: c.calls, passes: c.passes, announcements: c.announcements, featureAt: featureAt(r),
    notes: { track: trackNote(r), speeds: speedNote, calls: callNote(r), times: TIMES_NOTE, announcements: r.spec.announceNote } });
  return o;
});
const leg = {
  kind: 'rail', id: ROUTE.leg.id, from: ROUTE.leg.from, to: ROUTE.leg.to, service: serviceOf(main),
  track: main.trackLL, speeds: main.speeds, electrified: main.electrified, calls: mainCalls.calls, passes: mainCalls.passes, features, announcements: mainCalls.announcements,
  services, lines, signals,
  notes: {
    signals: `${SRC}: railway=signal nodes on the rail ways within 40 m of the default run's track: where each stands, its ref, its position (left, right, or bridge for a gantry), and whether it faces a train running the leg's way (with) or the other (against), from OSM's railway:signal:direction against the way's direction.`,
    track: trackNote(main), speeds: speedNote,
    electrified: `${SRC}: electrified=contact_line on the ways the track runs on (25 kV overhead; frequency 50 in OSM).`,
    calls: callNote(main), times: TIMES_NOTE, announcements: main.spec.announceNote,
    services: 'The trains the passenger can take, the first the leg\'s own fields (the Northern stopper). Every other run has its own track, measured from its own first point, and featureAt gives where each of the leg\'s features falls on it; a run with alt is the same train after a platform alteration at Stockport (src/sim/route.ts, runOf).',
    lines: `${SRC}: every railway=rail way within 60 m of the default run's track, clipped there, less the segments any run runs on: the other lines of the four-track railway, the junctions, the sidings and depots.`,
  },
  note: 'From Stockport over Stockport Viaduct, through Heaton Chapel and Levenshulme, past Ardwick, into Manchester Piccadilly: the Northern stopper by default, or an express. Which side each landmark is on is worked out from its position and the track (src/sim/route.ts, sideOf).',
};
const secrets = SECRETS.map(s => { const o = { ...s }; if (s.id === 'see-it-say-it') o.at = mainCalls.announcements.find(a => a.id === 'see-it-say-it').when.at; if (s.feature) { const f = features.find(f => f.id === s.feature); if (f) { o.at = f.from; if (f.at) { o.see = o.see ?? f.at; delete o.feature; } } else { console.warn(`secret ${s.id}: no feature ${s.feature}`); delete o.feature; } } return o; });
const out = {
  id: ROUTE.id, name: ROUTE.name, origin: O, date: ROUTE.date, start: ROUTE.start,
  note: `Built by tools/osm-to-route.mjs from OpenStreetMap (${SRC}; © OpenStreetMap contributors, ODbL). Each place, platform, structure and feature has a note saying where it came from; anything from memory says so.`,
  places, legs: [leg], secrets,
};

// summary
for (const [i, r] of runs.entries()) { const c = i ? callsOf(r) : mainCalls; console.log(`${runId(r)}: ${c.calls.map(x => `${x.place} ${x.at} p${x.platform}`).join(', ')}; passes ${c.passes.map(p => `${p.place} ${p.at}`).join(', ')}; speeds ${r.speeds.map(([s, v]) => `${s}:${v}`).join(' ')}`); }
for (const f of features) console.log(`  ${String(f.from).padStart(5)}-${String(f.to).padEnd(5)} ${f.kind.padEnd(10)} ${f.name}${f.detail?.crosses ? ' | ' + f.detail.crosses.slice(0, 80) : f.detail?.carries ? ' | ' + f.detail.carries.slice(0, 80) : ''}`);
for (const [id, p] of Object.entries(places)) console.log(`  ${id}: platforms ${(p.platforms ?? []).map(q => q.id + (q.side ? `(${q.side}${q.track ? ' ' + q.track : ''})` : '')).join(' ')}; structures ${(p.structures ?? []).map(s => s.kind).join(' ')}`);
for (const p of places.stockport.paths) console.log(`  path ${p.from}->${p.to}: ${JSON.stringify(p.points)}, steps ${p.steps ?? '-'}`);
console.log(`signals: ${signals.length} (${signals.filter(x => x.faces === 'with').length} facing the train)`);
console.log(`lines: ${lines.length} runs, ${lines.reduce((a, l) => a + l.points.length, 0)} points`);

if (process.argv.includes('--write')) {
  const file = join(root, 'src/data/routes', ROUTE.id + '.json');
  const text = JSON.stringify(out, null, 1).replace(/\[\s+(-?[\d.]+),\s+(-?[\d.]+)(?:,\s+(-?[\d.]+))?\s+\]/g, (m, a, b, c) => c !== undefined ? `[${a}, ${b}, ${c}]` : `[${a}, ${b}]`);
  JSON.parse(text); writeFileSync(file, text + '\n');
  console.log(`wrote ${file} (${(text.length / 1024).toFixed(0)} kB)`);
}
