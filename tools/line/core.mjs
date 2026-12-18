// The route builder's core (tools/build-line.mjs): from OpenStreetMap's elements round a line and the stations it
// runs through, everything the network needs for one direction of it, by rules that apply everywhere
// (docs/decisions/ADR-2026-11-29-network-as-data.md; the rules are tools/de-heilbronn-route.mjs's and
// tools/osm-to-tracks.mjs's, generalised):
//   - the track: the cheapest way through OSM's rail graph from station to station, never turning more than 60 degrees
//     at a node (so not out of one leg of a switch and back down the other), dearer on sidings and crossovers, and dearer
//     on the track whose neighbour is on the wrong side for the country's running side (left in Britain and France,
//     right in Germany), carried on straight beyond each end so the approach and the line ahead are seen; every 20 m;
//   - line speeds (maxspeed, km/h unless it says mph, stored in mph), wires (electrified), bridges under and over the
//     line, tunnels, junctions, depots, rivers and main roads crossed, signals, the neighbouring tracks, and landmarks
//     by rule (a building or place OSM links to Wikidata that stands out: a church, a tower, a castle, a stadium);
//   - each station's platforms (railway=platform; numbered by ref, else its track's railway:track_ref, else in order
//     across the line), canopies, buildings and footbridges, and its walkable areas (its platforms, the footbridges);
//   - the tracks near the line and through each station (TrackNetDef);
//   - the trains: from the route=train relations OSM has over the line (operator, name, ref, where they run from and to,
//     the stations they stop at), else by the line's type; run times from the line speeds and the unit's acceleration.
// Pure: the same elements and spec give the same output (test/builder.test.ts).
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { crossingFeature } from './junctions.mjs';
import { churchDetail, isChurch } from './church.mjs';
import { overTracks as shedOver, shedKind } from './sheds.mjs';
/** Whether (x, z) is inside a ring of {x, z} points. */
const inRingXZ = (ring, x, z) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i], b = ring[j]; if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) c = !c; } return c; };

const r6 = v => +v.toFixed(6), r7 = v => +v.toFixed(7);
export const slug = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
/** FNV-1a, for picking by rule (minutes past the hour). */
export const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

/** What differs by country: the side trains run on, the language, the money, and what a line's trains are called when OSM
 *  doesn't say (operators, units, from memory: each says so in its note). The units here are the skeleton's by the line's
 *  type (tools/build-network.mjs); a built line's train takes `unitFor`, below, which never falls back to them. A unit with `decks: 2` is double-deck (a TGV
 *  inOui is a Duplex set on most lines, Switzerland's regional KISS), written so to the network's units registry. */
export const COUNTRIES = {
  GB: { running: 'left', lang: 'en-GB', currency: '£', fare: { base: 2.4, perKm: 0.31 },
    operator: 'Northern', staff: 'conductor',
    units: { electric: { unit: 'Class 323', cars: 3, vmax: 100, accel: 0.9 }, diesel: { unit: 'Class 195', cars: 2, vmax: 100, accel: 0.75 }, fast: { unit: 'Class 390 Pendolino', cars: 9, vmax: 125, accel: 0.5 } } },
  FR: { running: 'left', lang: 'fr-FR', currency: '€', fare: { base: 1.6, perKm: 0.11 },
    operator: 'TER', staff: 'contrôleur',
    units: { electric: { unit: 'Régiolis', cars: 4, vmax: 100, accel: 0.8 }, diesel: { unit: 'X 73500', cars: 1, vmax: 87, accel: 0.6 }, fast: { unit: 'TGV inOui', cars: 8, vmax: 186, accel: 0.4, decks: 2 } } },
  BE: { running: 'left', lang: 'fr-BE', currency: '€', fare: { base: 1.8, perKm: 0.15 },
    operator: 'SNCB', staff: 'accompagnateur',
    units: { electric: { unit: 'AM08 Desiro', cars: 3, vmax: 100, accel: 0.9 }, diesel: { unit: 'AM08 Desiro', cars: 3, vmax: 100, accel: 0.9 }, fast: { unit: 'High-speed train', cars: 8, vmax: 186, accel: 0.4 } } },
  DE: { running: 'right', lang: 'de-DE', currency: '€', fare: { base: 1.9, perKm: 0.23 },
    operator: 'DB Regio', staff: 'Zugbegleiter',
    units: { electric: { unit: 'Stadler FLIRT 3', cars: 5, vmax: 100, accel: 0.9 }, diesel: { unit: 'Alstom Coradia LINT', cars: 2, vmax: 75, accel: 0.7 }, fast: { unit: 'ICE 4', cars: 12, vmax: 155, accel: 0.4 } } },
  // Switzerland runs on the left like France; German announcements by rule (the language of the Albula line's trains;
  // a French or Italian region's line wants its own); a standard-gauge regional is a double-deck KISS, a metre-gauge
  // line's train the Rhaetian Railway's Capricorn (from memory)
  CH: { running: 'left', lang: 'de-CH', currency: 'CHF ', fare: { base: 3.0, perKm: 0.31 },
    operator: 'SBB', staff: 'Zugbegleiter',
    units: { electric: { unit: 'Stadler KISS', cars: 4, vmax: 100, accel: 0.9, decks: 2 }, diesel: { unit: 'Stadler GTW', cars: 2, vmax: 75, accel: 0.7 }, fast: { unit: 'SBB Giruno', cars: 11, vmax: 155, accel: 0.45 },
      narrow: { unit: 'Stadler Capricorn', cars: 4, vmax: 62, accel: 0.9 } } },
  // the skeleton's countries beyond the built lines' (tools/build-network.mjs): the running side, the language, the
  // money, and the trains by the line's type, from memory of what runs on such lines in 2026 (not checked line by line)
  NL: { running: 'right', lang: 'nl-NL', currency: '€', fare: { base: 1.1, perKm: 0.2 },
    operator: 'NS', staff: 'conducteur',
    units: { electric: { unit: 'NS Sprinter Nieuwe Generatie', cars: 4, vmax: 100, accel: 1.0 }, diesel: { unit: 'Stadler GTW', cars: 2, vmax: 75, accel: 0.7 }, fast: { unit: 'NS ICNG', cars: 8, vmax: 124, accel: 0.6 } } },
  LU: { running: 'left', lang: 'fr-LU', currency: '€', fare: { base: 0, perKm: 0 },
    operator: 'CFL', staff: 'accompagnateur',
    units: { electric: { unit: 'CFL Coradia Stream', cars: 3, vmax: 100, accel: 0.9, decks: 2 }, diesel: { unit: 'CFL Coradia Stream', cars: 3, vmax: 100, accel: 0.9, decks: 2 }, fast: { unit: 'CFL Coradia Stream', cars: 3, vmax: 100, accel: 0.9, decks: 2 } } },
  IT: { running: 'left', lang: 'it-IT', currency: '€', fare: { base: 1.5, perKm: 0.08 },
    operator: 'Trenitalia', staff: 'capotreno',
    units: { electric: { unit: 'Hitachi Rock', cars: 5, vmax: 100, accel: 0.9, decks: 2 }, diesel: { unit: 'Alstom Coradia Minuetto', cars: 3, vmax: 80, accel: 0.7 }, fast: { unit: 'Frecciarossa 1000', cars: 8, vmax: 186, accel: 0.45 }, long: { unit: 'Intercity carriages', cars: 9, vmax: 100, accel: 0.4 } } },
  ES: { running: 'left', lang: 'es-ES', currency: '€', fare: { base: 1.5, perKm: 0.09 },
    operator: 'Renfe', staff: 'interventor',
    units: { electric: { unit: 'Renfe Civia', cars: 4, vmax: 75, accel: 0.9 }, diesel: { unit: 'Renfe 599', cars: 3, vmax: 100, accel: 0.7 }, fast: { unit: 'Renfe AVE S-112', cars: 12, vmax: 186, accel: 0.45 }, long: { unit: 'Renfe Alvia', cars: 12, vmax: 155, accel: 0.45 } } },
  DK: { running: 'left', lang: 'da-DK', currency: 'kr ', fare: { base: 14, perKm: 1.5 },
    operator: 'DSB', staff: 'togfører',
    units: { electric: { unit: 'DSB IC3', cars: 3, vmax: 100, accel: 0.8 }, diesel: { unit: 'Alstom Coradia LINT', cars: 2, vmax: 75, accel: 0.7 }, fast: { unit: 'DSB IC3', cars: 3, vmax: 112, accel: 0.7 } } },
  PT: { running: 'left', lang: 'pt-PT', currency: '€', fare: { base: 1.5, perKm: 0.08 },
    operator: 'CP', staff: 'revisor',
    units: { electric: { unit: 'CP 3400 UTE', cars: 3, vmax: 75, accel: 0.9 }, diesel: { unit: 'CP 0450 UDD', cars: 2, vmax: 75, accel: 0.7 }, fast: { unit: 'CP Alfa Pendular', cars: 6, vmax: 137, accel: 0.5 }, long: { unit: 'CP Intercidades', cars: 6, vmax: 100, accel: 0.4 } } },
  CZ: { running: 'right', lang: 'cs-CZ', currency: 'Kč ', fare: { base: 20, perKm: 1.4 },
    operator: 'České dráhy', staff: 'průvodčí',
    units: { electric: { unit: 'ČD RegioPanter', cars: 3, vmax: 100, accel: 0.9 }, diesel: { unit: 'ČD RegioShark', cars: 1, vmax: 75, accel: 0.7 }, fast: { unit: 'ČD Railjet', cars: 7, vmax: 143, accel: 0.45 }, long: { unit: 'ČD InterJet', cars: 3, vmax: 100, accel: 0.8 } } },
  PL: { running: 'right', lang: 'pl-PL', currency: 'zł ', fare: { base: 3, perKm: 0.2 },
    operator: 'Polregio', staff: 'konduktor',
    units: { electric: { unit: 'PESA Elf', cars: 3, vmax: 100, accel: 0.9 }, diesel: { unit: 'PESA Link', cars: 2, vmax: 75, accel: 0.7 }, fast: { unit: 'PKP Pendolino ED250', cars: 7, vmax: 155, accel: 0.45 }, long: { unit: 'PKP Intercity carriages', cars: 8, vmax: 100, accel: 0.4 } } },
  SE: { running: 'left', lang: 'sv-SE', currency: 'kr ', fare: { base: 30, perKm: 1.2 },
    operator: 'SJ', staff: 'tågvärd',
    units: { electric: { unit: 'Alstom Coradia Nordic', cars: 4, vmax: 100, accel: 0.9 }, diesel: { unit: 'Itino', cars: 2, vmax: 87, accel: 0.7 }, fast: { unit: 'SJ X2000', cars: 6, vmax: 124, accel: 0.4 }, long: { unit: 'SJ Regina', cars: 3, vmax: 112, accel: 0.6 } } },
  NO: { running: 'left', lang: 'nb-NO', currency: 'kr ', fare: { base: 40, perKm: 1.4 },
    operator: 'Vy', staff: 'konduktør',
    units: { electric: { unit: 'Stadler FLIRT (Type 75)', cars: 5, vmax: 100, accel: 0.9 }, diesel: { unit: 'Type 93', cars: 2, vmax: 87, accel: 0.7 }, fast: { unit: 'Type 73', cars: 4, vmax: 130, accel: 0.6 }, long: { unit: 'Type 73', cars: 4, vmax: 130, accel: 0.6 } } },
  IE: { running: 'left', lang: 'en-IE', currency: '€', fare: { base: 2.5, perKm: 0.15 },
    operator: 'Iarnród Éireann', staff: 'conductor',
    units: { electric: { unit: 'DART 8500 Class', cars: 4, vmax: 62, accel: 0.9 }, diesel: { unit: '22000 Class', cars: 3, vmax: 100, accel: 0.6 }, fast: { unit: '22000 Class', cars: 5, vmax: 100, accel: 0.6 }, long: { unit: '22000 Class', cars: 5, vmax: 100, accel: 0.6 } } },
  FI: { running: 'left', lang: 'fi-FI', currency: '€', fare: { base: 3, perKm: 0.1 },
    operator: 'VR', staff: 'konduktööri',
    units: { electric: { unit: 'Sm5 FLIRT', cars: 4, vmax: 100, accel: 0.9 }, diesel: { unit: 'Dm12', cars: 1, vmax: 75, accel: 0.6 }, fast: { unit: 'Sm3 Pendolino', cars: 6, vmax: 137, accel: 0.45 }, long: { unit: 'InterCity double-deck carriages', cars: 6, vmax: 124, accel: 0.4, decks: 2 } } },
  SK: { running: 'right', lang: 'sk-SK', currency: '€', fare: { base: 1.5, perKm: 0.06 },
    operator: 'ZSSK', staff: 'sprievodca',
    units: { electric: { unit: 'Škoda 671', cars: 3, vmax: 100, accel: 0.8 }, diesel: { unit: 'Stadler GTW', cars: 2, vmax: 75, accel: 0.7 }, fast: { unit: 'Railjet', cars: 7, vmax: 143, accel: 0.45 }, long: { unit: 'ZSSK InterCity carriages', cars: 6, vmax: 100, accel: 0.4 } } },
  // Austria: ÖBB's lines are signalled for the left on most double track (from memory; railway:preferred_direction
  // overrides where tagged)
  AT: { running: 'left', lang: 'de-AT', currency: '€', fare: { base: 1.8, perKm: 0.16 },
    operator: 'ÖBB', staff: 'Zugbegleiter',
    units: { electric: { unit: 'Siemens Desiro ML Cityjet', cars: 3, vmax: 100, accel: 0.9 }, diesel: { unit: 'Siemens Desiro Classic', cars: 2, vmax: 75, accel: 0.7 }, fast: { unit: 'ÖBB Railjet', cars: 7, vmax: 143, accel: 0.45 } } },
};
/** The units the builder can name, by class: cars, top speed (mph) and acceleration (m/s²), from memory of each fleet
 *  in 2026 (not drawings or data sheets). OSM's route tags and the lines' own exceptions name a unit by its class here. */
export const CLASSES = {
  '150': { unit: 'Class 150 Sprinter', cars: 2, vmax: 75, accel: 0.6 }, '153': { unit: 'Class 153', cars: 1, vmax: 75, accel: 0.6 },
  '156': { unit: 'Class 156 Super Sprinter', cars: 2, vmax: 75, accel: 0.6 }, '158': { unit: 'Class 158', cars: 2, vmax: 90, accel: 0.6 },
  '165': { unit: 'Class 165 Networker Turbo', cars: 2, vmax: 90, accel: 0.7 }, '166': { unit: 'Class 166 Networker Turbo', cars: 3, vmax: 90, accel: 0.7 },
  '170': { unit: 'Class 170 Turbostar', cars: 3, vmax: 100, accel: 0.7 }, '171': { unit: 'Class 171 Turbostar', cars: 2, vmax: 100, accel: 0.7 }, '175': { unit: 'Class 175 Coradia', cars: 3, vmax: 100, accel: 0.7 },
  '180': { unit: 'Class 180 Adelante', cars: 5, vmax: 125, accel: 0.6 }, '185': { unit: 'Class 185', cars: 3, vmax: 100, accel: 0.7 },
  '195': { unit: 'Class 195', cars: 2, vmax: 100, accel: 0.75 }, '196': { unit: 'Class 196', cars: 3, vmax: 100, accel: 0.75 },
  '197': { unit: 'Class 197', cars: 2, vmax: 100, accel: 0.8 }, '220': { unit: 'Class 220 Voyager', cars: 4, vmax: 125, accel: 0.6 },
  '221': { unit: 'Class 221 Super Voyager', cars: 5, vmax: 125, accel: 0.6 }, '222': { unit: 'Class 222 Meridian', cars: 5, vmax: 125, accel: 0.6 },
  '319': { unit: 'Class 319', cars: 4, vmax: 100, accel: 0.7 }, '323': { unit: 'Class 323', cars: 3, vmax: 100, accel: 0.9 },
  '331': { unit: 'Class 331', cars: 3, vmax: 100, accel: 0.85 }, '333': { unit: 'Class 333', cars: 4, vmax: 100, accel: 0.8 },
  '345': { unit: 'Class 345 Aventra', cars: 9, vmax: 90, accel: 1.0 }, '350': { unit: 'Class 350 Desiro', cars: 4, vmax: 110, accel: 0.8 },
  '360': { unit: 'Class 360 Desiro', cars: 4, vmax: 110, accel: 0.8 }, '377': { unit: 'Class 377 Electrostar', cars: 8, vmax: 100, accel: 0.7 },
  '385': { unit: 'Class 385', cars: 7, vmax: 100, accel: 0.8 }, '387': { unit: 'Class 387 Electrostar', cars: 4, vmax: 110, accel: 0.75 },
  '374': { unit: 'Class 374 e320', cars: 16, vmax: 186, accel: 0.45, power: 20 },   // (power: the sim's, src/sim/units.ts)
  '390': { unit: 'Class 390 Pendolino', cars: 9, vmax: 125, accel: 0.5 }, '397': { unit: 'Class 397 Civity', cars: 5, vmax: 125, accel: 0.6 },
  '700': { unit: 'Class 700 Desiro City', cars: 12, vmax: 100, accel: 0.75 }, '730': { unit: 'Class 730 Aventra', cars: 5, vmax: 90, accel: 0.9 },
  '777': { unit: 'Class 777', cars: 4, vmax: 75, accel: 1.1 }, '800': { unit: 'Class 800 Azuma', cars: 9, vmax: 125, accel: 0.55 },
  '802': { unit: 'Class 802 IET', cars: 5, vmax: 125, accel: 0.55 }, '803': { unit: 'Class 803', cars: 5, vmax: 125, accel: 0.55 },
};
/** The trains an operator runs (from memory of the fleets in 2026, not checked line by line): its usual unit; `regional`
 *  for its stopping and semi-fast services where those are another (and `regionalDiesel` off the wires), `diesel` off
 *  the wires. Where one operator's line runs something else, the line's own data says so (a line's `units`, below). The
 *  view draws a Pendolino, a Voyager, a Class 331 and a Class 323 as themselves, and the rest by their kind. */
export const OPERATOR_UNITS = {
  // London to Paris and Brussels: the e320s (Siemens Velaro); the e300s and the ex-Thalys sets run some, not drawn
  'Eurostar': CLASSES['374'],
  'Avanti West Coast': { unit: 'Class 390 Pendolino', cars: 9, vmax: 125, accel: 0.5, diesel: CLASSES['221'] },
  'CrossCountry': { unit: 'Class 220 Voyager', cars: 4, vmax: 125, accel: 0.6 },
  'TransPennine Express': { unit: 'Class 802 Nova 1', cars: 5, vmax: 125, accel: 0.6, regional: CLASSES['185'] },
  'East Midlands Railway': { unit: 'Class 222 Meridian', cars: 5, vmax: 125, accel: 0.6, regional: CLASSES['158'] },
  'London Northwestern Railway': { unit: 'Class 350 Desiro', cars: 4, vmax: 110, accel: 0.8 },
  'West Midlands Railway': { unit: 'Class 730 Aventra', cars: 5, vmax: 90, accel: 0.9, diesel: CLASSES['170'] },
  'Transport for Wales': { unit: 'Class 197', cars: 2, vmax: 100, accel: 0.8 },
  'LNER': { unit: 'Class 800 Azuma', cars: 9, vmax: 125, accel: 0.55 },
  'London North Eastern Railway': { unit: 'Class 800 Azuma', cars: 9, vmax: 125, accel: 0.55 },
  'Grand Central': { unit: 'Class 180 Adelante', cars: 5, vmax: 125, accel: 0.6 },
  'Merseyrail': { unit: 'Class 777', cars: 4, vmax: 75, accel: 1.1 },
  'Southern': { unit: 'Class 377 Electrostar', cars: 8, vmax: 100, accel: 0.7, diesel: CLASSES['171'] },
  'Thameslink': { unit: 'Class 700 Desiro City', cars: 12, vmax: 100, accel: 0.75 },
  'Elizabeth line': { unit: 'Class 345 Aventra', cars: 9, vmax: 90, accel: 1.0 },
  'ScotRail': { unit: 'Class 385', cars: 7, vmax: 100, accel: 0.8, diesel: CLASSES['156'] },
  'Lumo': { unit: 'Class 803', cars: 5, vmax: 125, accel: 0.55 },
  // Northern: its electrics mostly 331s (Leeds, Blackpool, Liverpool), its diesels mostly 195s; Manchester's south lines'
  // 323s and the Settle and Carlisle's 158s are those lines' own (their data's `units`)
  'Northern': { unit: 'Class 331', cars: 3, vmax: 100, accel: 0.85, diesel: CLASSES['195'] },
  // (a sleeper: CAF's Mark 5 coaches, hauled by a Class 92 under the wires and a Class 73/9 off them: `diesel` for an
  // unwired line; a stand-in body in the view until the berth's model, from memory)
  'Caledonian Sleeper': { sleeper: true, unit: 'Mark 5 sleeper coaches (Class 92)', cars: 8, vmax: 100, accel: 0.3, diesel: { unit: 'Mark 5 sleeper coaches (Class 73/9)', cars: 6, vmax: 80, accel: 0.3 } },
  // (an operator with intercity and local trains: `regional` for its stopping and semi-fast services.) Its intercity
  // trains, London Paddington to Bristol, Cardiff, the Cotswolds and Herefordshire and the West of England to Penzance,
  // are Hitachi IETs, Class 800s and 802s (802s west of Exeter, bi-mode for the unwired lines), five or nine cars: from
  // memory of the fleet in 2026, as GWR's and public fleet lists show it, not checked line by line. A train the skeleton
  // judges an intercity is one here (routeKind), so London to Penzance takes this, not the 150s of its locals.
  'Great Western Railway': { unit: 'Class 802 IET', cars: 5, vmax: 125, accel: 0.55, regional: CLASSES['387'], regionalDiesel: { unit: 'Class 150 Sprinter', cars: 2, vmax: 75, accel: 0.6 } },
  // beyond Britain, where an operator runs one kind of train on its lines: the Rhaetian Railway's Capricorn on the
  // Albula, SNCF's TGV inOui (mostly Duplex sets) and OUIGO's Duplexes
  'RhB': { unit: 'Stadler Capricorn', cars: 4, vmax: 62, accel: 0.9, metre: true },
  'SNCF Voyageurs': { unit: 'TGV inOui', cars: 8, vmax: 186, accel: 0.4, decks: 2 },
  'OUIGO': { unit: 'TGV inOui', cars: 8, vmax: 186, accel: 0.4, decks: 2 },
};
/** The labelled stand-ins where nothing names a train's unit (OSM's tags, the line's data or its operator's row): a
 *  generic body of the train's kind, its note saying so; never a particular class it wasn't given. */
export const GENERIC = {
  electric: { unit: 'Electric unit', cars: 4, vmax: 100, accel: 0.8, generic: true },
  diesel: { unit: 'Diesel unit', cars: 2, vmax: 75, accel: 0.6, generic: true },
  long: { unit: 'Intercity train', cars: 7, vmax: 125, accel: 0.55, generic: true },
  narrow: { unit: 'Metre-gauge unit', cars: 3, vmax: 56, accel: 0.8, generic: true },
  fast: { unit: 'High-speed train', cars: 8, vmax: 186, accel: 0.45, power: 20, generic: true },
};
/** A unit OSM's route tags name (`rolling_stock`, `train`): the first class the table knows. */
export function unitFromTags(t) {
  for (const v of [t?.rolling_stock, t?.train]) for (const m of String(v ?? '').matchAll(/(\d{3})(?!\d)/g)) if (CLASSES[m[1]]) return CLASSES[m[1]];
  return null;
}
const plain = u => { const { regional: _r, regionalDiesel: _rd, diesel: _d, sleeper: _s, metre: _m, ...rest } = u; return rest; };
/** The unit a train is, and where that comes from (`from`, `why`), in order: OSM's route tags; the line's own data (a
 *  line's `units`: [{ operator?, kind?, relation?, class | unit, cars?, any?, note }], each with its source); a high-speed line's
 *  generic high-speed train for a fast service; the operator's row (OPERATOR_UNITS); else the labelled generic stand-in
 *  of its kind. `lines` the data of the lines it runs on, in order; `highSpeed` its line at 155 mph or more. */
export function unitFor({ op, kind, wired, gauge = 1435, tags, relation, lines = [], highSpeed = false }) {
  const t = unitFromTags(tags);
  if (t) return { ...t, from: 'osm', why: `OSM's route relation names it (${tags.rolling_stock ? `rolling_stock=${tags.rolling_stock}` : `train=${tags.train}`}).` };
  const fits = x => !(x.operator && x.operator !== op || x.kind && x.kind !== kind || x.relation && x.relation !== relation);
  const same = (x, y) => (x.class ?? x.unit) === (y.class ?? y.unit);
  for (const l of lines) for (const x of l?.units ?? []) {
    // (a train over several lines takes a line's unit where every line it runs on gives the same, or where the line's
    // says `any`: every train over it is that unit, as the Settle and Carlisle's 158s are the whole way to Leeds)
    if (!fits(x) || !x.any && !lines.every(m => (m?.units ?? []).some(y => fits(y) && same(x, y)))) continue;
    const u = x.class ? CLASSES[x.class] : { unit: x.unit, cars: x.cars ?? 3, vmax: x.vmax ?? 100, accel: x.accel ?? 0.8 };
    if (u) return { ...u, ...(x.cars ? { cars: x.cars } : {}), from: 'line', why: `The line's own unit (data/lines/${l.id}.json): ${x.note}` };
  }
  const row = OPERATOR_UNITS[op];
  // (a fast service on a high-speed line takes its operator's row only where that is a high-speed train itself)
  if (kind === 'fast' && highSpeed && !(row?.vmax >= 140)) return { ...GENERIC.fast, from: 'generic', why: 'The generic high-speed train (src/sim/units.ts), by rule for a fast service on a high-speed line whose operator has no high-speed unit of its own here.' };
  if (row) {
    const u = kind === 'regional' ? (wired ? row.regional ?? row : row.regionalDiesel ?? row.diesel ?? row.regional ?? row) : wired ? row : row.diesel ?? row;
    // (a metre-gauge line takes only a metre-gauge operator's row)
    if (gauge >= 1435 || row.metre) return { ...plain(u), from: 'operator', why: `The unit from memory of what ${op} runs${kind === 'regional' && u !== row ? ' on its regional services' : ''}${!wired ? ' off the wires' : ''}, not checked for this line.` };
  }
  const g = gauge < 1435 ? GENERIC.narrow : kind === 'fast' || kind === 'long' ? GENERIC.long : wired ? GENERIC.electric : GENERIC.diesel;
  return { ...g, from: 'generic', why: `No unit known for ${op ?? 'its operator'} here (no OSM tag, line data or operator row): the generic ${g.unit.toLowerCase()}, a stand-in, not a particular class.` };
}
/** Whether a route is a sleeper: its operator's row says so (OPERATOR_UNITS `sleeper`), or OSM's tags (service=night,
 *  or a name or brand that says sleeper or night train). It runs once a night each way and sells no short ride
 *  (`minRide`), and src/sim/sleepers.ts times it: never a relation's hourly default. */
export const isSleeper = (t, op) => !!OPERATOR_UNITS[op]?.sleeper || /night/.test(t?.service ?? '') || /sleeper|night ?train|nightjet|train de nuit|treno notte|nachtzug/i.test(`${t?.name ?? ''} ${t?.brand ?? ''}`);
/** A sleeper's one run a night (src/sim/sleepers.ts moves it to its real evening time): the hour, and the least a
 *  passenger rides it, minutes (the skeleton's). */
export const SLEEPER_RUN = { hour: 21, minRide: 120 };
/** What a train calls itself on board: its route's ref where that is its name, a word (the Jacobite, North Clyde) or,
 *  outside Britain, a line's designation (RE 10, S1, IR38); else its brand or operator. A ref is mostly a timetable code
 *  (VT E, XC, TP NW, BMH–MAN, SN1, a French train's number), and Britain's announcements name the operator. */
export const isRefName = ref => /^[A-Z][a-z]+( [A-Z][a-z]+)*$/.test(ref ?? '');
export const isLineRef = ref => /^[A-Z]{1,3} ?\d{1,3}[a-z]?$/.test(ref ?? '');
export const nameOnBoard = (ref, op, cc, brand) => ref && (isRefName(ref) || cc !== 'GB' && isLineRef(ref)) && !(op ?? '').startsWith(ref) ? ref : (isRefName(brand) ? brand : op);
/** A route relation's kind of train: fast (high-speed), long (intercity) or regional. */
export const kindOfRoute = t => /high_speed/.test(t.service ?? '') || t.highspeed === 'yes' || /TGV|ICE|inOui|Pendolino|Avanti|Eurostar|Thalys/i.test(`${t.name} ${t.brand} ${t.operator} ${t.network}`) ? 'fast'
  : /long_distance|night|international/.test(t.service ?? '') || /Intercity|Intercités|IC\b|EC\b|CrossCountry|Cross Country|TransPennine|LNER|London North Eastern|Azuma|Grand Central/i.test(`${t.name} ${t.brand} ${t.operator}`) ? 'long' : 'regional';
/** The skeleton's kind for each OSM route relation it has (tools/build-network.mjs: OSM's service tag, then the train's
 *  name or brand, then over 150 km with stops 20 km apart on average; each pattern's note names its relation), by id:
 *  'intercity', 'fast' or 'regional'. The built lines take its verdict rather than judging again from less. */
export function skeletonKinds(root) {
  const dir = join(root, 'src/data/network/skeleton/lines'), out = new Map();
  if (!existsSync(dir)) return out;
  for (const f of readdirSync(dir)) for (const p of JSON.parse(readFileSync(join(dir, f), 'utf8')).patterns ?? []) {
    const m = /route relation (\d+)/.exec(p.note ?? ''); if (m && !out.has(+m[1])) out.set(+m[1], p.kind);
  }
  return out;
}
/** A route relation's kind: OSM's tags first (kindOfRoute: its service tag, then its name, brand and operator), then,
 *  for a train they leave regional, the skeleton's verdict on the same relation (`sk`, skeletonKinds), which counts its
 *  whole run and its stops: an intercity there (GWR's London Paddington to Penzance) is one here. Never from distance
 *  alone (DB Regio's Lindau to München, Trenitalia's Sicilian regionali and GWR's Cardiff to Exeter run far, and are
 *  regional), never down from what the tags give, and a TER stays regional. */
export const routeKind = (t, sk) => {
  const k = kindOfRoute(t), ter = /^TER\b/.test(t.network ?? '') || /^TER\b/.test(t.name ?? '');
  return k === 'regional' && !ter && sk === 'intercity' ? 'long' : k;
};
/** Whether a train made an intercity by the skeleton's verdict (routeKind) is one on board (the sim's train rule draws the
 *  service's kind): only where its unit is its operator's own intercity row, a 125 mph train (GWR's 802s to Penzance);
 *  one with a regional unit stays a regional train however far it runs (the 156s to Mallaig, LNWR's 350s, Thameslink's
 *  700s, East Midlands' 158s to Norwich). */
export const intercityOnBoard = (op, u) => u.from === 'operator' && u.unit === OPERATOR_UNITS[op]?.unit && OPERATOR_UNITS[op].vmax >= 125;
/** (the old name: the operator's row else the generic stand-in, as unitFor without the tags or the line's data) */
export const unitOf = (country, op, kind, wired) => unitFor({ op, kind, wired })
/** A station's name as a train's front says it: without "railway station" and the like round it. */
export const headsignOf = n => (n ?? '').replace(/\s*\((platform|bay|stand)[^)]*\)$/i, '').replace(/\s+(railway\s+|train\s+)?station$/i, '').replace(/^(gare de |gare d'|bahnhof )/i, '').trim();
/** Operators OSM still names by an old franchise, as they are now (from memory). */
export const OPERATOR_NOW = { 'Eurostar International Ltd': 'Eurostar', 'Eurostar International': 'Eurostar', 'Northern Rail': 'Northern', 'Arriva Trains North': 'Northern', 'Northern Trains': 'Northern', 'First North Western': 'Northern', 'Arriva Rail North': 'Northern', 'Virgin Trains': 'Avanti West Coast', 'SNCF': 'TER', 'SNCF Voyageurs': 'TER', 'TER Occitanie': 'TER', 'liO': 'TER', 'DB': 'DB Regio', 'Deutsche Bahn': 'DB Regio', 'Rhätische Bahn': 'RhB', 'Rhaetian Railway': 'RhB', 'Matterhorn Gotthard Bahn': 'MGB', 'Schweizerische Bundesbahnen': 'SBB', 'SBB CFF FFS': 'SBB', 'Österreichische Bundesbahnen': 'ÖBB',
  // Britain's old franchise and variant names as the operators are now (from memory, 2026)
  'First Great Western': 'Great Western Railway', 'Great Western Railways': 'Great Western Railway', 'Abellio Greater Anglia': 'Greater Anglia', 'National Express East Anglia': 'Greater Anglia',
  'Thameslink Railway': 'Thameslink', 'Greater Thameslink Railway': 'Thameslink', 'Govia Thameslink Railway': 'Thameslink', 'First Capital Connect': 'Thameslink',
  // the Elizabeth line's operators, by name and by company (GTS Rail Operations since 2025, MTR before; TfL Rail its old name)
  'GTS Rail Operations': 'Elizabeth line', 'MTR Elizabeth line': 'Elizabeth line', 'TfL Rail': 'Elizabeth line',
  'Trafnidiaeth Cymru': 'Transport for Wales', 'Arriva Trains Wales': 'Transport for Wales', 'Southern Railway': 'Southern', 'London Midland': 'West Midlands Railway', 'West Midlands Trains': 'West Midlands Railway',
  'Virgin Trains East Coast': 'LNER', 'London North Eastern Railway': 'LNER', 'East Coast': 'LNER', 'Transpennine Express': 'TransPennine Express', 'First TransPennine Express': 'TransPennine Express', 'North TransPennine': 'TransPennine Express',
  'Arriva CrossCountry': 'CrossCountry', 'Cross Country': 'CrossCountry', 'East Midlands': 'East Midlands Railway', 'East Midlands Trains': 'East Midlands Railway', 'Island Line Trains': 'South Western Railway', 'South West Trains': 'South Western Railway',
  'Abellio ScotRail': 'ScotRail', 'First ScotRail': 'ScotRail', 'Serco Caledonian Sleeper': 'Caledonian Sleeper', 'NI Railways': 'Translink', 'Northern Ireland Railways': 'Translink', 'Merseyrail Electrics': 'Merseyrail', 'c2c Rail': 'c2c',
  'Chiltern': 'Chiltern Railways', 'Southeastern Railway': 'Southeastern', 'South Eastern Railway': 'Southeastern', 'South Eastern': 'Southeastern', 'Heathrow Express': 'Heathrow Express', 'Gatwick Express': 'Southern',
  // (and those the route builder met before)
  'Transport for Wales Rail': 'Transport for Wales', 'TransPennine Trains': 'TransPennine Express' };
/** An operator as it is now (OSM's old franchise or other-language names mapped). */
export const operatorNow = o => OPERATOR_NOW[o] ?? o;
/** Whether a corridor's path is wired as the builder takes it: more than nine tenths of its length under the wires
 *  (its `electrified` runs along its track of lat, lon points). */
export function pathWired(path) {
  const t = path?.track ?? [], E = path?.electrified ?? []; if (t.length < 2 || !E.length) return false;
  let L = 0; for (let i = 1; i < t.length; i++) { const [a, b] = [t[i - 1], t[i]], k = Math.cos(a[0] * Math.PI / 180); L += Math.hypot((b[0] - a[0]) * 111320, (b[1] - a[1]) * 111320 * k); }
  let on = 0; E.forEach(([ch, v], i) => { if (v) on += Math.min(L, E[i + 1]?.[0] ?? L) - Math.min(L, ch); });
  return on > L * 0.9;
}
/** A unit's entry in the network's registry: its cars, its decks, and what it is. */
export const unitEntry = u => ({ cars: u.cars, ...(u.decks === 2 ? { decks: 2 } : {}), note: u.generic ? `A generic stand-in (src/sim/units.ts draws the body of its kind), where nothing names the train's unit.` : `A unit named by OSM, a line's data or its operator's row (tools/line/core.mjs unitFor), its cars and speed from memory of the fleet.${u.decks === 2 ? ' A double-deck unit.' : ''}` });

// ---------------------------------------------------------------------------------------------------------------
// Geometry in game metres
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
function toSeg(p, a, b) { const ex = b.x - a.x, ez = b.z - a.z, L2 = ex * ex + ez * ez || 1, u = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.z - a.z) * ez) / L2)); return { x: a.x + ex * u, z: a.z + ez * u, u }; }
function cross(a, b, c, d) {
  const r = { x: b.x - a.x, z: b.z - a.z }, q = { x: d.x - c.x, z: d.z - c.z }, den = r.x * q.z - r.z * q.x; if (Math.abs(den) < 1e-9) return null;
  const t = ((c.x - a.x) * q.z - (c.z - a.z) * q.x) / den, u = ((c.x - a.x) * r.z - (c.z - a.z) * r.x) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { x: a.x + r.x * t, z: a.z + r.z * t } : null;
}
/** Two levels or more below ground (OSM's layer, else its level): a deep-level line and its platforms (the Elizabeth
 *  line's under Paddington, layer -2, its platforms level -5), not the main line's tracks under a station's roof (layer -1,
 *  tagged a tunnel) or a platform a floor down (level -1). A platform is beside only tracks as deep as it. */
export const deep = t => { const v = t?.layer ?? t?.level; return v !== undefined && parseFloat(String(v).split(';')[0]) <= -2; };
function inPoly(p, poly) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a.z > p.z) !== (b.z > p.z) && p.x < (b.x - a.x) * (p.z - a.z) / (b.z - a.z) + a.x) c = !c; } return c; }
const centroid = pts => ({ x: pts.reduce((a, p) => a + p.x, 0) / pts.length, z: pts.reduce((a, p) => a + p.z, 0) / pts.length });

/** A binary heap of [cost, value]. */
class Heap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(c, v) { const a = this.a; a.push([c, v]); let i = a.length - 1; while (i) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
  pop() { const a = this.a, top = a[0], last = a.pop(); if (a.length) { a[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < a.length && a[l][0] < a[m][0]) m = l; if (r < a.length && a[r][0] < a[m][0]) m = r; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } } return top; }
}

// ---------------------------------------------------------------------------------------------------------------
/** OSM's elements indexed in a frame: nodes, ways and relations by id, each node's place in game metres. */
export function indexOsm(els, origin, toXZ) {
  const nodes = new Map(), ways = new Map(), rels = new Map();
  for (const e of els) { if (e.type === 'node') nodes.set(e.id, e); else if (e.type === 'way') ways.set(e.id, e); else if (e.type === 'relation') rels.set(e.id, e); }
  // a platform mapped as a multipolygon (Germany's often are: the relation carries the tags, its outer ways none) is its outer
  // ways joined end to end into a ring, as a way of its own
  for (const r of rels.values()) if (r.tags?.type === 'multipolygon' && (r.tags.railway === 'platform' || r.tags.public_transport === 'platform')) {
    const parts = (r.members ?? []).filter(m => m.type === 'way' && (m.role === 'outer' || !m.role) && ways.get(m.ref)?.nodes?.length > 1).map(m => [...ways.get(m.ref).nodes]);
    let k = 0;
    while (parts.length) {
      let ring = parts.shift(), grew = true;
      while (grew && ring[0] !== ring[ring.length - 1]) {
        grew = false;
        for (let q = 0; q < parts.length; q++) {
          const a = parts[q], h = ring[0], t = ring[ring.length - 1];
          if (a[0] === t) ring = [...ring, ...a.slice(1)]; else if (a[a.length - 1] === t) ring = [...ring, ...[...a].reverse().slice(1)];
          else if (a[a.length - 1] === h) ring = [...a, ...ring.slice(1)]; else if (a[0] === h) ring = [...[...a].reverse(), ...ring.slice(1)];
          else continue;
          parts.splice(q, 1); grew = true; break;
        }
      }
      const id = `r${r.id}${k ? '_' + k : ''}`; k++;
      ways.set(id, { type: 'way', id, nodes: ring, tags: { ...r.tags }, fromRelation: r.id });
    }
  }
  const xy = new Map(); for (const [id, n] of nodes) xy.set(id, toXZ(n.lat, n.lon, origin));
  return { nodes, ways, rels, P: id => xy.get(id), origin, toXZ: (lat, lon) => toXZ(lat, lon, origin) };
}

// standard and narrow gauge alike (the Rhaetian Railway's metre gauge is railway=narrow_gauge); the gauge is kept on the corridor
export const RAILS = new Set(['rail', 'narrow_gauge']);
export const RUNNABLE = t => RAILS.has(t?.railway) && !['abandoned', 'disused', 'razed', 'construction', 'proposed'].includes(t.usage ?? '') && t.service !== 'disused';
const wayCost = (w, members) => (members?.has(w.id) ? 0.7 : 1) * (!w.tags.service ? 1 : w.tags.service === 'crossover' ? 2.5 : w.tags.service === 'spur' ? 4 : 8);

/** The rail graph: each node's neighbours along runnable rail ways, and which side of each segment (as it's drawn,
 *  a to b) another running line lies 2.5 to 7 m off, near parallel: the track a train on the country's side keeps to. */
export function railGraph(O) {
  const { ways, P } = O;
  const rail = [...ways.values()].filter(w => RUNNABLE(w.tags) && w.nodes.every(id => P(id)));
  const segs = [];
  for (const w of rail) for (let i = 1; i < w.nodes.length; i++) segs.push({ w, a: w.nodes[i - 1], b: w.nodes[i], pa: P(w.nodes[i - 1]), pb: P(w.nodes[i]) });
  // a 50 m grid of segments, for the neighbours
  const G = 50, grid = new Map(), key = (i, j) => i * 100003 + j;
  segs.forEach((s, k) => {
    const i0 = Math.floor(Math.min(s.pa.x, s.pb.x) / G), i1 = Math.floor(Math.max(s.pa.x, s.pb.x) / G), j0 = Math.floor(Math.min(s.pa.z, s.pb.z) / G), j1 = Math.floor(Math.max(s.pa.z, s.pb.z) / G);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const l = grid.get(key(i, j)); if (l) l.push(k); else grid.set(key(i, j), [k]); }
  });
  // Britain names its running lines by direction (UF, US, UM up; DF, DS, DM down): where both sides are named, a line
  // of the other direction beside a train says which side it's on more surely than any neighbour does
  const dirOf = w => { const r = w.tags['railway:track_ref'] ?? ''; return /^U[A-Z]*$/.test(r) && r.length <= 3 ? 'U' : /^D[A-Z]*$/.test(r) && r.length <= 3 ? 'D' : null; };
  const sideKey = (a, b) => `${a}>${b}`, side = new Map();
  for (const s of segs) {
    const pref = s.w.tags['railway:preferred_direction'];
    if (s.w.tags.service && !pref) continue;
    const m = { x: (s.pa.x + s.pb.x) / 2, z: (s.pa.z + s.pb.z) / 2 }, ex = s.pb.x - s.pa.x, ez = s.pb.z - s.pa.z, L = Math.hypot(ex, ez) || 1, mine = dirOf(s.w);
    let left = false, right = false, oppLeft = false, oppRight = false;
    for (let i = Math.floor(m.x / G) - 1; i <= Math.floor(m.x / G) + 1; i++) for (let j = Math.floor(m.z / G) - 1; j <= Math.floor(m.z / G) + 1; j++) for (const k of grid.get(key(i, j)) ?? []) {
      const o = segs[k]; if (o.w === s.w || o.w.tags.service) continue;
      const q = toSeg(m, o.pa, o.pb), d = dist(m, q); if (d < 2.5 || d > 16) continue;
      const ox = o.pb.x - o.pa.x, oz = o.pb.z - o.pa.z, cos = Math.abs(ex * ox + ez * oz) / (L * (Math.hypot(ox, oz) || 1)); if (cos < 0.94) continue;
      const onRight = ex * (q.z - m.z) - ez * (q.x - m.x) > 0, other = dirOf(o.w);
      if (d <= 7) { if (onRight) right = true; else left = true; }
      if (mine && other && other !== mine) { if (onRight) oppRight = true; else oppLeft = true; }
    }
    side.set(sideKey(s.a, s.b), { left, right, oppLeft, oppRight, pref });
  }
  const adj = new Map();
  for (const s of segs) {
    const L = dist(s.pa, s.pb);
    (adj.get(s.a) ?? adj.set(s.a, []).get(s.a)).push({ to: s.b, w: s.w, L, fwd: true, side: side.get(sideKey(s.a, s.b)) });
    (adj.get(s.b) ?? adj.set(s.b, []).get(s.b)).push({ to: s.a, w: s.w, L, fwd: false, side: side.get(sideKey(s.a, s.b)) });
  }
  return { adj, rail };
}

/** Whether running along an edge keeps to the wrong side: the neighbouring line is on the running side of the train. */
function wrongSide(e, running) {
  const sd = e.side; if (!sd) return false;
  if (sd.pref === 'forward' || sd.pref === 'backward') return (sd.pref === 'forward') !== e.fwd;
  // as drawn, a to b; travelling backwards swaps left and right
  const sw = (l, r) => e.fwd ? [l, r] : [r, l];
  const [oppL, oppR] = sw(sd.oppLeft, sd.oppRight);
  // the other direction's lines belong on the side away from the running side
  if (oppL !== oppR) return running === 'left' ? oppL : oppR;
  const [left, right] = sw(sd.left, sd.right);
  if (left && right) return false;
  return running === 'left' ? left : right;
}
/** The turn from the way in (a to b) to the way out (b to c) is gentle enough for a train. */
const gentle = (pa, pb, pc, min = 0.5) => { const ux = pb.x - pa.x, uz = pb.z - pa.z, vx = pc.x - pb.x, vz = pc.z - pb.z, d = Math.hypot(ux, uz) * Math.hypot(vx, vz); return d < 1e-9 || (ux * vx + uz * vz) / d > min; };

/** The cheapest way from a start (a set of nodes with their costs, or a [prev, node] state) to any node of a goal set:
 *  Dijkstra over (from, node) states, so a train never turns back through a switch. Returns the nodes and the ways. */
export function shortest(O, graph, start, goal, running, members, turn = 0.5, via = null) {
  const { P } = O, { adj } = graph, D = new Map(), prev = new Map(), heap = new Heap();
  // a state is the edge last run along, and (with `via`, a set of edges) whether the way has run along one of them yet
  // `via` may be a list of sets, run along in order (a whole line's stations at once)
  const vias = !via ? [] : Array.isArray(via) ? via : [via], last = vias.length;
  const sk = (a, b, l = 0) => `${a}>${b}|${l}`;
  const l0 = 0;
  if (Array.isArray(start)) { D.set(sk(start[0], start[1], l0), 0); heap.push(0, [start[0], start[1], l0]); }
  else for (const [n, c] of start) { D.set(sk(-1, n, l0), c); heap.push(c, [-1, n, l0]); }
  let end = null;
  while (heap.size) {
    const [d, [a, b, l]] = heap.pop(), k = sk(a, b, l); if (d > (D.get(k) ?? Infinity)) continue;
    if (a !== -1 && l === last && (goal.edges ? goal.edges.has(`${a}>${b}`) : goal.has(b))) { end = k; break; }
    for (const e of adj.get(b) ?? []) {
      if (e.to === a) continue;
      if (a !== -1 && !gentle(P(a), P(b), P(e.to), turn)) continue;
      const l2 = l < last && vias[l].has(`${b}>${e.to}`) ? l + 1 : l;
      const c = d + e.L * wayCost(e.w, members) * (wrongSide(e, running) ? 3 : 1), k2 = sk(b, e.to, l2);
      if (c < (D.get(k2) ?? Infinity)) { D.set(k2, c); prev.set(k2, [k, e.w.id]); heap.push(c, [b, e.to, l2]); }
    }
  }
  if (!end) return null;
  const nodes = [], wayIds = [];
  for (let k = end; k; ) { const [a, b] = k.split('|')[0].split('>').map(Number); nodes.push(b); const p = prev.get(k); if (!p) { if (a !== -1) nodes.push(a); break; } wayIds.push(p[1]); k = p[0]; }
  nodes.reverse(); wayIds.reverse();
  // the first step from a set start has no way of its own
  while (wayIds.length < nodes.length - 1) wayIds.unshift(wayIds[0]);
  return { nodes, ways: wayIds };
}

/** Carry a path on from its end (or back from its start) for `len` metres: at each node the straightest way on, a
 *  running line before a siding, the country's side before the other. */
function extend(O, graph, path, len, running, back) {
  const { P } = O, nodes = back ? [...path.nodes].reverse() : [...path.nodes], wayIds = back ? [...path.ways].reverse() : [...path.ways];
  let run = 0; const seen = new Set(nodes);
  while (run < len && nodes.length >= 2) {
    const b = nodes[nodes.length - 1], a = nodes[nodes.length - 2];
    let best = null, bc = Infinity;
    for (const e of graph.adj.get(b) ?? []) {
      if (seen.has(e.to) || !gentle(P(a), P(b), P(e.to))) continue;
      const ux = P(b).x - P(a).x, uz = P(b).z - P(a).z, vx = P(e.to).x - P(b).x, vz = P(e.to).z - P(b).z;
      const cos = (ux * vx + uz * vz) / ((Math.hypot(ux, uz) * Math.hypot(vx, vz)) || 1);
      // travelling backwards along the path the train runs the other way: its side is the mirror of ours
      const wrong = e.side ? (back ? wrongSide({ ...e, fwd: !e.fwd }, running === 'left' ? 'right' : 'left') : wrongSide(e, running)) : false;
      const c = (1 - cos) * 4 + (e.w.tags.service ? 3 : 0) + (wrong ? 2 : 0);
      if (c < bc) { bc = c; best = e; }
    }
    if (!best) break;
    nodes.push(best.to); wayIds.push(best.w.id); seen.add(best.to); run += best.L;
  }
  return back ? { nodes: nodes.reverse(), ways: wayIds.reverse() } : { nodes, ways: wayIds };
}

// ---------------------------------------------------------------------------------------------------------------
/** Platforms for passengers (not a tram's, a bus's or a street's). */
const isPlatform = w => (w.tags?.railway === 'platform' || (w.tags?.public_transport === 'platform' && w.tags.train === 'yes')) && !w.tags.tram && !w.tags.bus && !w.tags.light_rail && !w.tags.highway && !w.tags.subway;

/** Where each station is: its OSM station node (by name near where it was asked for, or the node given) and its
 *  platforms within reach. */
export function stationsOf(O, specs) {
  const { nodes, ways, P } = O;
  const cands = [...nodes.values()].filter(n => ['station', 'halt'].includes(n.tags?.railway) || (n.tags?.public_transport === 'station' && n.tags.train === 'yes'));
  const norm = s => slug(s ?? '');
  return specs.map(s => {
    const want = s.at ? { lat: s.at.lat, lon: s.at.lon } : null;
    // a node given only if it's a station (a search can name the bus stop outside, Stratford International Station's)
    let node = s.osm && cands.includes(nodes.get(s.osm)) ? nodes.get(s.osm) : null;
    if (!node) {
      const named = cands.filter(n => norm(n.tags.name) === norm(s.name) || norm(n.tags['name:en']) === norm(s.name) || (s.osmName && n.tags.name === s.osmName));
      const near = (n) => want ? Math.hypot((n.lat - want.lat) * 111320, (n.lon - want.lon) * 111320 * Math.cos(want.lat * Math.PI / 180)) : 0;
      node = named.sort((a, b) => near(a) - near(b))[0] ?? (want ? cands.filter(n => near(n) < 400).sort((a, b) => near(a) - near(b))[0] : null) ?? null;
    }
    if (!node && !want) throw new Error(`no station ${s.name} in OpenStreetMap's data`);
    const at = node ? P(node.id) : O.toXZ(want.lat, want.lon);
    // within reach by its nearest point, not its middle: a long terminus's platforms (Paris Nord's, 400 m) have their
    // middles further off than a short one underground (the RER's 41 to 44, which the Eurostar was laid into)
    const reachOf = w => { const pts = w.nodes.map(P); let m = dist(pts[0], at); for (let i = 1; i < pts.length; i++) m = Math.min(m, dist(at, toSeg(at, pts[i - 1], pts[i]))); return m; };
    const platforms = [...ways.values()].filter(w => isPlatform(w) && w.nodes.length >= 2 && w.nodes.every(id => P(id)) && reachOf(w) < (s.radius ?? 260));
    return { ...s, node, p: at, platforms, lat: node ? node.lat : want.lat, lon: node ? node.lon : want.lon };
  });
}

// ---------------------------------------------------------------------------------------------------------------
/** One direction of a line: its track, corridor, the new places' files, its tracks and its patterns.
 *  ctx: { O (indexOsm), Track, toXZ, toLatLon, spec, country, region, existing (places already in the network, by id,
 *  their files), date, src, otherTracks (point keys already drawn by the region's other corridors' tracks) } */
export function buildDirection(ctx, stations, dir) {
  const { O, Track, toLatLon, spec, country, src } = ctx, { P, ways, nodes, rels, origin } = O;
  const running = country.running;
  const graph = ctx.graph ?? (ctx.graph = railGraph(O));
  const members = ctx.members ?? null;
  const xz = (lat, lon) => ctx.toXZ(lat, lon, origin);
  const ll = (x, z) => { const p = toLatLon(x, z, origin); return [r6(p.lat), r6(p.lon)]; };
  const atLL = p => (([lat, lon]) => ({ lat, lon }))(ll(p.x, p.z));
  const outlineOf = w => w.nodes.map(P).filter(Boolean);
  const ringOf = w => { const pts = outlineOf(w); return pts.length > 3 && w.nodes[0] === w.nodes[w.nodes.length - 1] ? pts.slice(0, -1) : pts; };
  const rail = graph.rail;
  const nearestRail = (p, filter = () => true) => {
    let bd = Infinity, best = null;
    for (const r of rail) { if (!filter(r)) continue; for (let i = 1; i < r.nodes.length; i++) { const a = P(r.nodes[i - 1]), b = P(r.nodes[i]); const q = toSeg(p, a, b), d = dist(p, q); if (d < bd) { bd = d; best = { q, d, w: r }; } } }
    return best;
  };

  // ---- the path: station to station, then on beyond each end ----
  // a station's goal: the stretches of track beside its platforms (so a train calling there runs past one), else the
  // track within reach of it
  const near = st => {
    const pts = st.platforms.length ? centroid(st.platforms.flatMap(outlineOf)) : st.p, m = new Map();
    for (const w of rail) if (!w.tags.service || w.tags.service === 'siding') for (const id of w.nodes) { const d = dist(P(id), pts); if (d < (st.reach ?? 160)) m.set(id, Math.min(m.get(id) ?? Infinity, d)); }
    return m;
  };
  // (a station this run made in the other direction aims for all of OSM's platforms, as when it was made)
  // the platforms where the line's own trains start or end at a station: those OSM's route relations beginning or ending
  // there, and stopping at another of the line's stations, list (a platform member, or a stop node by it). The line's
  // ends aim for these, so a terminus with deeper platforms for trains running through (Paddington's Elizabeth line A
  // and B) isn't where the main path starts because it happens to be nearest; none listed, any platform
  const routes = [...rels.values()].filter(r => r.tags?.type === 'route' && r.members?.length);
  const usedMemo = new Map();
  const platformsUsed = st => {
    if (usedMemo.has(st.id)) return usedMemo.get(st.id);
    const dPlat = (p, w) => { const r = outlineOf(w); let m = Infinity; for (let i = 1; i < r.length; i++) m = Math.min(m, dist(p, toSeg(p, r[i - 1], r[i]))); return m; };
    const at = (r, s) => {
      // its platform members there; where it lists none, the one platform each stop node stands by (within 6 m: a stop
      // position on the track by its edge, not the station's node off in the forecourt; and only the nearest, as a deeper
      // platform can lie under the one it stands by)
      const ids = new Set(s.platforms.map(w => w.id)), hit = new Set(r.members.filter(m => m.type === 'way' && ids.has(m.ref)).map(m => m.ref));
      if (hit.size) return hit;
      for (const m of r.members) if (m.type === 'node' && /stop/.test(m.role ?? '')) {
        const q = P(m.ref); if (!q) continue;
        let best = null, bd = 6; for (const w of s.platforms) { const d = dPlat(q, w); if (d < bd) { bd = d; best = w.id; } }
        if (best !== null) hit.add(best);
      }
      return hit;
    };
    const used = new Set();
    // (a train that starts or ends there: its first or last stop and platform; one running through, as the Elizabeth
    // line's from Abbey Wood through Paddington's deep platforms to Reading, stands elsewhere and isn't the line's end)
    const endsOf = r => { const st_ = r.members.filter(m => /stop|platform/.test(m.role ?? '')), first = st_.slice(0, 2), last = st_.slice(-2); return { members: [...first, ...last] }; };
    // and one running the line's way: from the first station on to another of the line's, or to the last from another
    // (a train from Stockport to Oxford Road is no guide to where one from Stockport to Hazel Grove stands)
    const calls = r => r.members.filter(m => /stop|platform/.test(m.role ?? ''));
    const idx = (r, s) => calls(r).findIndex(m => at({ members: [m] }, s).size);
    const onward = (r, o) => { const i = idx(r, st), j = idx(r, o); return i >= 0 && j >= 0 && (st === stations[0] ? j > i : j < i); };
    for (const r of routes) { const here = at(endsOf(r), st); if (process.env.LINE_DEBUG && here.size) console.log(`debug: ends ${st.id} ${r.id} ${r.tags.name} [${[...here]}] onward ${stations.some(o => o !== st && onward(r, o))} any ${stations.some(o => o !== st && at(r, o).size)}`); if (here.size && stations.some(o => o !== st && onward(r, o))) for (const id of here) used.add(id); }
    usedMemo.set(st.id, used); return used;
  };
  const ends = new Set([stations[0], stations[stations.length - 1]]);
  const ringsAll = st => {
    const used = ends.has(st) ? platformsUsed(st) : null, wanted = id => !used?.size || used.has(id);
    const have = !ctx.madeHere?.has(st.id) && ctx.existing[st.id]?.platforms?.filter(q => q.edge && !q.abandoned);
    const tagged = (r, id) => Object.assign(r, { deep: deep(ways.get(id)?.tags) });
    if (have?.length) { const idOf = q => +String(q.osm ?? '').replace(/^way\//, ''), keep = have.filter(q => wanted(idOf(q))); return (keep.length ? keep : have).map(q => tagged(q.edge.map(([la, lo]) => xz(la, lo)), idOf(q))); }
    const ws = st.platforms.filter(w => wanted(w.id));
    return (ws.length ? ws : st.platforms).map(w => tagged(outlineOf(w), w.id)).filter(r => r.length >= 2);
  };
  const ringsOf = st => ringsAll(st).length;
  const beside = (st, only, byDepth = true) => {
    const edges = new Set(), nodesOf = new Map();
    // a place already in the network: the edges its file has (the faces a train is known to stop at); `only` one of them
    const rings = ringsAll(st).filter((_, i) => only === undefined || i === only);
    const dRing = (p, r) => { let m = Infinity; for (let i = 1; i < r.length; i++) m = Math.min(m, dist(p, toSeg(p, r[i - 1], r[i]))); return m; };
    for (const w of rail) for (let i = 1; i < w.nodes.length; i++) {
      const a = P(w.nodes[i - 1]), b = P(w.nodes[i]), L = dist(a, b), n = Math.max(1, Math.ceil(L / 5)), wDeep = deep(w.tags), level = byDepth ? rings.filter(r => r.deep === wDeep) : rings;
      if (!level.length) continue;
      let hit = 0; for (let k = 0; k <= n && hit < 2; k++) { const q = { x: a.x + (b.x - a.x) * k / n, z: a.z + (b.z - a.z) * k / n }; if (level.some(r => dRing(q, r) < 4.5)) hit++; }
      if (hit < 2) continue;
      edges.add(`${w.nodes[i - 1]}>${w.nodes[i]}`); edges.add(`${w.nodes[i]}>${w.nodes[i - 1]}`);
      nodesOf.set(w.nodes[i - 1], 0); nodesOf.set(w.nodes[i], 0);
    }
    // (a station whose platforms OSM gives no level, under tracks it marks deep: beside them all the same)
    if (!edges.size && byDepth) return beside(st, only, false);
    return edges.size ? { edges, nodes: nodesOf } : null;
  };
  let pathNodes = [], pathWays = [];
  const marks = [];   // the path's length before each leg, to go back to
  const legTo = (k, onlyRing, nearToo = true) => {
    const bg = beside(stations[k + 1], onlyRing), goalNodes = near(stations[k + 1]);
    const goal = bg ? Object.assign(new Set(), { edges: bg.edges }) : new Set(goalNodes.keys());
    if (!bg && !goalNodes.size) throw new Error(`no track near ${stations[k + 1].name}`);
    let start;
    if (k === 0) { const b0 = beside(stations[0]); start = b0 ? b0.nodes : near(stations[0]); if (!start.size) throw new Error(`no track near ${stations[0].name}`); }
    else start = [pathNodes[pathNodes.length - 2], pathNodes[pathNodes.length - 1]];
    let leg = shortest(O, graph, start, goal, running, members);
    // a platform no train can reach from here (a bay facing the other way): the track near the station instead
    if (!leg && bg && onlyRing === undefined && nearToo) leg = shortest(O, graph, start, new Set(goalNodes.keys()), running, members);
    return leg;
  };
  const add = leg => { if (!pathNodes.length) { pathNodes = leg.nodes; pathWays = leg.ways; } else { pathNodes.push(...leg.nodes.slice(2)); pathWays.push(...leg.ways.slice(1)); } };
  for (let k = 0; k + 1 < stations.length; k++) {
    marks[k] = [pathNodes.length, pathWays.length];
    // a platform of the next station first; only failing that (and the turn back below), the track near it
    let leg = legTo(k, undefined, false);
    // the station before was reached by a platform on another line (a junction station, as Cheadle Hulme; Leyland's
    // fast-line platform 4, from which no crossover reaches Euxton Balshaw Lane's slow-line platforms): back to it by
    // each of its platforms in turn, until one goes on to a platform of the next
    const keep = [[...pathNodes], [...pathWays]];
    if (!leg && k > 0) {
      const rings = ringsOf(stations[k]);
      for (let r = 0; r < rings && !leg; r++) {
        pathNodes.length = marks[k - 1][0]; pathWays.length = marks[k - 1][1];
        const back = legTo(k - 1, r); if (!back) continue;
        add(back); leg = legTo(k, undefined, false);
      }
      if (!leg) { pathNodes = [...keep[0]]; pathWays = [...keep[1]]; }
    }
    // still no platform of the next station: the whole line so far at once, through each station's platforms in turn to
    // one of the next's, before settling for the track near it (Tilehurst reached on the fast line, Pangbourne's platforms
    // only on the relief, no crossover between them: the way back to the relief is at Reading or before)
    if (!leg && k > 0 && beside(stations[k + 1])) {
      const edgesOf = st => { const b = beside(st); if (b) return b.edges; const e = new Set(); for (const id of near(st).keys()) for (const x of graph.adj.get(id) ?? []) { e.add(`${id}>${x.to}`); e.add(`${x.to}>${id}`); } return e; };
      const vias = stations.slice(1, k + 1).map(edgesOf), goal = Object.assign(new Set(), { edges: beside(stations[k + 1]).edges });
      const s0 = beside(stations[0])?.nodes ?? near(stations[0]);
      const all = shortest(O, graph, s0, goal, running, members, 0.5, vias);
      if (process.env.LINE_DEBUG) console.log(`debug: to ${stations[k + 1].name}'s platforms, the line at once: ${all ? all.nodes.length + ' nodes' : 'none'}`);
      if (all) { pathNodes = all.nodes; pathWays = all.ways; continue; }
    }
    if (!leg) leg = legTo(k);
    // the station before reached on a track that doesn't go on: the two stretches as one, from the stop before that,
    // through this station's platforms, to the next
    if (!leg && k > 0) {
      pathNodes = [...keep[0]]; pathWays = [...keep[1]];
      const bk = beside(stations[k]), bn = beside(stations[k + 1]), goal = bn ? Object.assign(new Set(), { edges: bn.edges }) : new Set(near(stations[k + 1]).keys());
      const m = marks[k - 1], before = [pathNodes.slice(0, m[0]), pathWays.slice(0, m[1])];
      const start = k - 1 === 0 ? (beside(stations[0])?.nodes ?? near(stations[0])) : [before[0][before[0].length - 2], before[0][before[0].length - 1]];
      const two = bk ? shortest(O, graph, start, goal, running, members, 0.5, bk.edges) : null;
      if (two) { pathNodes = before[0]; pathWays = before[1]; if (!pathNodes.length) { pathNodes = two.nodes; pathWays = two.ways; } else { pathNodes.push(...two.nodes.slice(2)); pathWays.push(...two.ways.slice(1)); } continue; }
    }
    // a crossover OSM draws too sharply for the 60 degree rule: up to 90 degrees for this stretch alone, from where the
    // first try left off
    if (!leg) {
      pathNodes = [...keep[0]]; pathWays = [...keep[1]];
      const bg = beside(stations[k + 1]), goal = bg ? Object.assign(new Set(), { edges: bg.edges }) : new Set(near(stations[k + 1]).keys());
      if (k > 0 && pathNodes.length >= 2) leg = shortest(O, graph, [pathNodes[pathNodes.length - 2], pathNodes[pathNodes.length - 1]], goal, running, members, 0);
    }
    // last: from any node of the path at this station (cutting the path back to it), so long as it doesn't double back
    if (!leg && k > 0) {
      pathNodes = [...keep[0]]; pathWays = [...keep[1]];
      const c0 = stations[k].platforms.length ? centroid(stations[k].platforms.flatMap(outlineOf)) : stations[k].p;
      const own = new Map(pathNodes.slice(marks[k - 1][0]).filter(id => dist(P(id), c0) < (stations[k].reach ?? 250)).map(id => [id, 0]));
      const bn = beside(stations[k + 1]), goal = bn ? Object.assign(new Set(), { edges: bn.edges }) : new Set(near(stations[k + 1]).keys());
      const fr = own.size ? shortest(O, graph, own, goal, running, members) ?? shortest(O, graph, own, new Set(near(stations[k + 1]).keys()), running, members) : null;
      if (process.env.LINE_DEBUG) console.log(`debug: restart from ${own.size} path nodes at ${stations[k].name}: ${fr ? fr.nodes.slice(0, 3).join(',') + ' after ' + pathNodes[pathNodes.lastIndexOf(fr.nodes[0]) - 1] : 'none'}`);
      if (fr) { const i = pathNodes.lastIndexOf(fr.nodes[0]); if (i > 0 && fr.nodes[1] !== pathNodes[i - 1]) { pathNodes.length = i + 1; pathWays.length = i; leg = { nodes: [pathNodes[i - 1], ...fr.nodes], ways: [pathWays[i - 1] ?? fr.ways[0], ...fr.ways] }; } }
    }
    // the whole line so far at once: from the first station through each one's platforms in turn to the next (a wrong
    // line chosen stations back, as round by Galton Bridge for Smethwick)
    if (!leg) {
      const edgesOf = st => { const b = beside(st); if (b) return b.edges; const e = new Set(); for (const id of near(st).keys()) for (const x of graph.adj.get(id) ?? []) { e.add(`${id}>${x.to}`); e.add(`${x.to}>${id}`); } return e; };
      const vias = stations.slice(1, k + 1).map(edgesOf), bn = beside(stations[k + 1]), goal = bn ? Object.assign(new Set(), { edges: bn.edges }) : new Set(near(stations[k + 1]).keys());
      const s0 = beside(stations[0])?.nodes ?? near(stations[0]);
      const all = shortest(O, graph, s0, goal, running, members, 0.5, vias) ?? shortest(O, graph, s0, goal, running, members, 0, vias);
      if (process.env.LINE_DEBUG) console.log(`debug: the line at once to ${stations[k + 1].name}: ${all ? all.nodes.length + ' nodes' : 'none'}`);
      if (all) { pathNodes = all.nodes; pathWays = all.ways; continue; }
    }
    // from the first station's own tracks whichever platform: its platforms OSM draws (beside) may all face the other way
    // (Stoke-on-Trent's for the line north, Stone being south)
    if (!leg && k === 0) {
      const bn = beside(stations[1]), goal = bn ? Object.assign(new Set(), { edges: bn.edges }) : new Set(near(stations[1]).keys());
      leg = shortest(O, graph, near(stations[0]), goal, running, members) ?? shortest(O, graph, near(stations[0]), new Set(near(stations[1]).keys()), running, members);
      if (leg) { pathNodes = []; pathWays = []; }
    }
    if (!leg && process.env.LINE_DEBUG) {
      const bn = beside(stations[k + 1]), fresh = shortest(O, graph, near(stations[k]), new Set(near(stations[k + 1]).keys()), running, members);
      const freshB = bn ? shortest(O, graph, near(stations[k]), Object.assign(new Set(), { edges: bn.edges }), running, members) : null;
      console.log(`debug: ${stations[k].name} near ${near(stations[k]).size} nodes, ${stations[k + 1].name} near ${near(stations[k + 1]).size}, beside ${bn?.edges.size ?? 0} edges, platforms ${stations[k + 1].platforms.length}; fresh to near: ${!!fresh}, fresh to beside: ${!!freshB}; at`, pathNodes.slice(-2));
    }
    if (!leg) throw new Error(`no way along the rails from ${stations[k].name} to ${stations[k + 1].name}`);
    add(leg);
  }
  const BEFORE = spec.before ?? 420, AFTER = spec.after ?? 350;
  let path = extend(O, graph, { nodes: pathNodes, ways: pathWays }, BEFORE + 400, running, true);
  path = extend(O, graph, path, AFTER + 400, running, false);
  pathNodes = path.nodes; pathWays = path.ways;
  const dense = pathNodes.map(P), ds = [0]; for (let i = 1; i < dense.length; i++) ds.push(ds[i - 1] + dist(dense[i - 1], dense[i]));
  const sOnDense = p => { let best = Infinity, bs = 0; for (let i = 1; i < dense.length; i++) { const q = toSeg(p, dense[i - 1], dense[i]), d = dist(p, q); if (d < best) { best = d; bs = ds[i - 1] + dist(dense[i - 1], q); } } return { s: bs, d: best }; };
  // the first and last stations' platforms beside the path: where the train stands
  const besidePath = st => st.platforms.filter(w => Math.min(...outlineOf(w).map(p => sOnDense(p).d)) < 4.5);
  const spanOf = st => { const pl = besidePath(st); const pts = pl.length ? pl.flatMap(outlineOf) : [st.p]; const ss = pts.map(p => sOnDense(p).s); return [Math.min(...ss), Math.max(...ss)]; };
  const first = spanOf(stations[0]), last = spanOf(stations[stations.length - 1]);
  const sStart = Math.max(0, first[0] - BEFORE), sEnd = Math.min(ds[ds.length - 1], last[1] + AFTER);
  const denseAt = s => { let i = 1; while (i < ds.length - 1 && ds[i] < s) i++; const t = (s - ds[i - 1]) / ((ds[i] - ds[i - 1]) || 1); return { x: dense[i - 1].x + (dense[i].x - dense[i - 1].x) * t, z: dense[i - 1].z + (dense[i].z - dense[i - 1].z) * t }; };
  const samples = []; for (let s = sStart; s < sEnd - 5; s += 20) samples.push(denseAt(s)); samples.push(denseAt(sEnd));
  const trackLL = samples.map(p => ll(p.x, p.z)), track = new Track(trackLL, origin), L = track.length;
  const segs = [];
  for (let i = 1; i < pathNodes.length; i++) { const s0 = ds[i - 1] - sStart, s1 = ds[i] - sStart; if (s1 <= 0 || s0 >= L) continue;
    segs.push({ s0: Math.max(0, s0), s1: Math.min(L, s1), w: ways.get(pathWays[i - 1]), a: dense[i - 1], b: dense[i] }); }
  const sOf = p => track.nearest(p.x, p.z).s, offOf = p => track.nearest(p.x, p.z).offset;
  const mphOf = v => { if (!v) return null; const m = /^(\d+(?:\.\d+)?)\s*(mph)?/.exec(String(v).trim()); return m ? (m[2] ? +m[1] : Math.round(+m[1] / 1.609)) : null; };
  const speeds = []; for (const g of segs) { const v = mphOf(g.w.tags.maxspeed); if (v === null) continue; if (!speeds.length) speeds.push([0, v]); else if (speeds[speeds.length - 1][1] !== v) speeds.push([Math.round(g.s0), v]); }
  const lineType = (() => { const u = segs.map(g => g.w.tags.usage).filter(Boolean); return u.includes('main') ? 'main' : u.includes('branch') ? 'branch' : 'main'; })();
  if (!speeds.length) speeds.push([0, lineType === 'main' ? 75 : 50]);
  const electrified = []; for (const g of segs) { const v = !!g.w.tags.electrified && g.w.tags.electrified !== 'no'; if (!electrified.length) electrified.push([0, v]); else if (electrified[electrified.length - 1][1] !== v) electrified.push([Math.round(g.s0), v]); }
  const wired = segs.reduce((a, g) => a + (g.w.tags.electrified && g.w.tags.electrified !== 'no' ? g.s1 - g.s0 : 0), 0) > L * 0.9; // a line with a stretch of no wire gets a diesel unit by rule
  // the gauge: OSM's gauge (mm) on most of the length, else standard; a metre-gauge line runs the country's narrow-gauge unit
  const gaugeLen = new Map(); for (const g of segs) { const v = +(g.w.tags.gauge ?? (g.w.tags.railway === 'narrow_gauge' ? 1000 : 1435)) || 1435; gaugeLen.set(v, (gaugeLen.get(v) ?? 0) + g.s1 - g.s0); }
  const gauge = [...gaugeLen].sort((x, y) => y[1] - x[1])[0]?.[0] ?? 1435;

  // ---- places: platforms beside their tracks, structures; existing places keep their own file ----
  const placeIds = stations.map(s => s.id), files = {};
  const pathWaySet = new Set(pathWays);
  for (const st of stations) {
    if (ctx.existing[st.id]) continue;
    const def = { id: st.id, name: st.name, lat: r6(st.lat), lon: r6(st.lon), lang: (COUNTRIES[st.country] ?? country).lang, ...(st.node ? { osm: `node/${st.node.id}` } : {}), platforms: [], structures: [] };
    // numbers: OSM's ref, else its track's railway:track_ref, else in order across the line (by rule, said in the note)
    const plats = st.platforms.filter(w => outlineOf(w).length >= 2);
    // numbered the same whichever way the line is built (the other direction counts from the other side), so a station's one
    // file serves both directions' corridors
    const across = plats.map(w => ({ w, off: offOf(centroid(outlineOf(w))) })).sort((a, b) => (stations[0].id > stations[stations.length - 1].id ? -1 : 1) * (a.off - b.off));
    // a stop position with a number (OSM's railway=stop or public_transport=stop_position, ref or local_ref) on a
    // platform's own track beside its edge numbers a platform OSM leaves unnumbered (Woodsmoor's for Hazel Grove, 1)
    const stops = [...O.nodes.values()].filter(n => n.tags && (n.tags.railway === 'stop' || n.tags.public_transport === 'stop_position') && /^\d{1,2}[A-Za-z]?$/.test(n.tags.ref ?? n.tags.local_ref ?? '') && P(n.id) && dist(P(n.id), st.p ?? centroid(plats.flatMap(outlineOf))) < 600);
    const stopRef = (edge, own) => {
      if (!edge || !own) return undefined;
      const onTrack = q => nearestRail(q, x => x === own.w)?.d < 2.5;
      const byEdge = q => { let bd = Infinity; for (let i = 1; i < edge.length; i++) bd = Math.min(bd, dist(q, toSeg(q, edge[i - 1], edge[i]))); return bd; };
      const refs = new Set(stops.filter(n => { const q = P(n.id); return onTrack(q) && byEdge(q) < 3.5; }).map(n => n.tags.ref ?? n.tags.local_ref));
      return refs.size === 1 ? [...refs][0] : undefined;
    };
    // the numbers claimed first (OSM's, its track's, a stop position's), then the rest numbered in order across the line
    const pending = [];
    for (const { w } of across) {
      const t = w.tags, pts = outlineOf(w), closed = w.nodes[0] === w.nodes[w.nodes.length - 1] && pts.length > 3;
      // the platform's long axis, sampled every 10 m, and the running tracks either side of it within 9 m
      const c0 = centroid(pts); let sxx = 0, sxz = 0, szz = 0; for (const p of pts) { const dx = p.x - c0.x, dz = p.z - c0.z; sxx += dx * dx; sxz += dx * dz; szz += dz * dz; }
      const ang = 0.5 * Math.atan2(2 * sxz, sxx - szz), ax = { x: Math.cos(ang), z: Math.sin(ang) };
      const along = pts.map(p => (p.x - c0.x) * ax.x + (p.z - c0.z) * ax.z), a0 = Math.min(...along), a1 = Math.max(...along), n = Math.max(2, Math.ceil((a1 - a0) / 10));
      const axis = Array.from({ length: n + 1 }, (_, k) => ({ x: c0.x + ax.x * (a0 + (a1 - a0) * k / n), z: c0.z + ax.z * (a0 + (a1 - a0) * k / n) }));
      const sideOf = q => (ax.x * (q.z - c0.z) - ax.z * (q.x - c0.x)) > 0 ? 1 : -1;
      const nearWays = []; for (const x of rail) { const q = nearestRail(c0, y => y === x); if (q && q.d < 9) nearWays.push(q); }
      const tracksBy = sg => nearWays.filter(q => sideOf(q.q) === sg).sort((a, b) => a.d - b.d)[0] ?? null;
      const L = tracksBy(1), R = tracksBy(-1);
      // across from the platform's own track, and the ways it runs on into at either end (Woodsmoor's two Buxton Line
      // ways meet at its stop position, and measured to one way's end the edge went along the line, not across it)
      const sameTrack = tr => { const ends = new Set([tr.w.nodes[0], tr.w.nodes[tr.w.nodes.length - 1]]); return new Set(rail.filter(x => x === tr.w || (!x.tags.service && (ends.has(x.nodes[0]) || ends.has(x.nodes[x.nodes.length - 1])))) ); };
      const offAt = (p, tr) => { const own = tr.same ?? (tr.same = sameTrack(tr)), q = nearestRail(p, x => own.has(x)).q, d = dist(p, q) || 1; return { q, nx: (p.x - q.x) / d, nz: (p.z - q.z) / d, d }; };
      const refs = (t.ref ?? t.local_ref ?? '').split(';').map(x => x.trim()).filter(Boolean);
      const island = L && R && (refs.length === 2 || (!closed && !refs.length && L.d < 5.5 && R.d < 5.5));
      const pieces = [];
      if (island) {
        // an island: a face beside each track, split down the middle (each its own platform, its own number)
        const eL = axis.map(p => { const o = offAt(p, L); return { x: o.q.x + o.nx * 1.68, z: o.q.z + o.nz * 1.68 }; });
        const eR = axis.map(p => { const o = offAt(p, R); return { x: o.q.x + o.nx * 1.68, z: o.q.z + o.nz * 1.68 }; });
        const mid = eL.map((p, k) => ({ x: (p.x + eR[k].x) / 2, z: (p.z + eR[k].z) / 2 }));
        pieces.push({ ref: refs[0], ring: [...eL, ...[...mid].reverse()], edge: eL, own: L }, { ref: refs[1], ring: [...eR, ...[...mid].reverse()], edge: eR, own: R });
      } else if (closed) pieces.push({ ref: refs.join(';') || undefined, ring: pts.slice(0, -1) });
      else {
        // a platform OSM draws as a line: its edge 1.68 m from its track's centre and 4.8 m deep beyond (as
        // tools/de-heilbronn-route.mjs does, from The Commute's Heaton Chapel kit)
        const r = L && R ? (L.d < R.d ? L : R) : L ?? R ?? nearestRail(c0, x => !x.tags.service), inner = [], outer = [];
        for (const p of pts) { const o = offAt(p, r); inner.push({ x: o.q.x + o.nx * 1.68, z: o.q.z + o.nz * 1.68 }); outer.push({ x: o.q.x + o.nx * 6.48, z: o.q.z + o.nz * 6.48 }); }
        pieces.push({ ref: refs.join(';') || undefined, ring: [...inner, ...outer.reverse()], edge: inner, own: r });
      }
      for (const pc of pieces) {
        const ring = pc.ring, own = pc.own ?? nearestRail(centroid(ring));
        // a track's railway:track_ref only where it reads as a platform's number (a track called "Up Slow" isn't one)
        const tref = own && own.d < 12 ? own.w.tags['railway:track_ref'] : undefined;
        const given = pc.ref ?? t['railway:platform:ref'] ?? (/^\d{1,2}[A-Za-z]?$/.test(tref ?? '') ? tref : undefined);
        const pd = { id: given, outline: ring.map(p => ll(p.x, p.z)), osm: `way/${w.id}` };
        if (t['abandoned:railway'] || t.disused === 'yes') pd.abandoned = true;
        for (const k of ['shelter', 'bench', 'lit', 'covered']) if (t[k] === 'yes') pd[k] = true;
        if (t.tactile_paving === 'yes') pd.tactile = true;
        // the edge: given (an island's face, a line's inner edge), else the outline's points within 1.2 m of the nearest to
        // its own track
        let edge = pc.edge ?? null;
        if (!edge && own) {
          const dRail = p => { let bd = Infinity; for (let i = 1; i < own.w.nodes.length; i++) { const a = P(own.w.nodes[i - 1]), b = P(own.w.nodes[i]); bd = Math.min(bd, dist(p, toSeg(p, a, b))); } return bd; };
          const dd = ring.map(dRail), m = Math.min(...dd); if (m < 3.5) edge = ring.filter((p, i) => dd[i] < m + 1.2);
        }
        if (edge && own) {
          const e = [...edge].sort((a, b) => sOf(a) - sOf(b));
          pd.edge = e.map(p => ll(p.x, p.z));
          const c = centroid(e), q = track.nearest(c.x, c.z), rq = nearestRail(c, x => x === own.w).q, tp = track.at(q.s);
          pd.side = (tp.dx * (c.z - rq.z) - tp.dz * (c.x - rq.x)) > 0 ? 'right' : 'left';
          if (own.w.tags['railway:track_ref']) pd.track = own.w.tags['railway:track_ref'];
        }
        const fromStop = given ? undefined : stopRef(edge, own);
        pending.push({ pd, w, island, closed, own, fromStop });
      }
    }
    const used = new Set();
    for (const x of pending) { const id = x.pd.id ?? x.fromStop; if (id && !used.has(id)) { x.pd.id = id; used.add(id); x.byStop = !!x.fromStop && id === x.fromStop; } else { x.pd.id = undefined; x.byStop = false; } }
    for (const x of pending) if (!x.pd.id) { let k = 1; while (used.has(String(k))) k++; x.pd.id = String(k); used.add(x.pd.id); x.byRule = true; }
    // listed in number order (1, 2, 2a, 10), as a station's platforms are read in order (tier 0 sides them so)
    pending.sort((a, b) => a.pd.id.localeCompare(b.pd.id, 'en', { numeric: true }));
    for (const { pd, w, island, closed, own, byRule, byStop } of pending) {
      const { outline, osm, ...rest } = pd, id = pd.id;
      const out = { id, outline, osm, ...rest };
      out.note = `${src}: way ${w.id}${island ? ' (an island: a face beside each track, split down the middle, by rule)' : closed ? '' : ' (a line in OSM: its edge put 1.68 m from its track\'s centre and 4.8 m deep)'}${byRule ? '; OSM gives it no number, so it is numbered in order across the line, by rule' : ''}${byStop ? `; OSM gives it no number, so it takes the ref of the stop position on its track beside its edge` : ''}${pd.edge ? `; its edge beside its own track (way ${own.w.id}), the side worked out from the track` : ''}.`;
      def.platforms.push(out);
    }
    // a train shed is a roof over the tracks themselves (tools/line/sheds.mjs, the one rule with the skeleton's stations):
    // at least 60 m of running track more than 3 m inside a station building's or roof's outline
    const overTracks = w => w.nodes[0] === w.nodes[w.nodes.length - 1] && ringOf(w).length >= 4 && shedOver(ringOf(w), rail.map(r => r.nodes.map(P)));
    for (const w of ways.values()) {
      const t = w.tags; if (!t) continue; const pts = outlineOf(w); if (pts.length < 2 || dist(centroid(pts), st.p) > (st.radius ?? 260)) continue;
      let kind = null;
      if (t.building === 'roof' || t.building === 'train_station' || (t.building && /station|gare|bahnhof|ticket/i.test(t.name ?? ''))) kind = shedKind(t, overTracks(w));
      else if (t.railway === 'signal_box') kind = 'signalbox';
      else if ((t.highway === 'footway' || t.highway === 'steps') && t.bridge === 'yes' && !t.footway) {
        if (!rail.some(r => { const rp = r.nodes.map(P); for (let i = 1; i < rp.length; i++) for (let k = 1; k < pts.length; k++) if (cross(rp[i - 1], rp[i], pts[k - 1], pts[k])) return true; return false; })) continue;
        kind = 'footbridge';
      }
      if (!kind) continue;
      const sd = { kind, osm: `way/${w.id}`, outline: (kind === 'footbridge' ? pts : ringOf(w)).map(p => ll(p.x, p.z)) };
      if (t.name) sd.name = t.name; if (t.height) sd.height = parseFloat(t.height); if (t.min_height) sd.minHeight = parseFloat(t.min_height);
      if (t['building:levels']) sd.levels = +t['building:levels']; if (t['roof:shape']) sd.roof = t['roof:shape']; if (t['roof:height']) sd.roofHeight = parseFloat(t['roof:height']);
      if (t.layer) sd.layer = +t.layer; if (t.width) sd.width = parseFloat(t.width); if (t['roof:material'] || t['building:material']) sd.material = t['roof:material'] ?? t['building:material'];
      sd.note = `${src}: way ${w.id} (${Object.entries(t).filter(([k]) => /^(building|roof:shape|height|railway|highway|bridge|layer)$/.test(k)).map(([k, v]) => `${k}=${v}`).join(', ')}).`;
      def.structures.push(sd);
    }
    if (!def.structures.length) delete def.structures;
    def.walkable = walkableOf(def, O, st, ll, src);
    def.note = `Built by tools/build-line.mjs from OpenStreetMap (${src}). Platforms, structures and walkable areas by rule; nothing from memory.`;
    files[st.id] = def;
  }
  const platformsOf = id => (files[id] ?? ctx.existing[id])?.platforms ?? [];

  // ---- each station's stop along this track: the middle of the platform edge beside it ----
  const stops = stations.map(st => {
    const cand = platformsOf(st.id).filter(p => (p.edge ?? p.outline) && !p.abandoned).map(p => {
      const q = (p.edge ?? p.outline).map(([la, lo]) => xz(la, lo)).map(x => track.nearest(x.x, x.z)); return { p, q, off: Math.min(...q.map(x => Math.abs(x.offset))) };
    }).filter(c => c.off < 3.5).sort((a, b) => a.off - b.off);
    if (cand.length) { const ss = cand[0].q.map(q => q.s); return { place: st.id, at: Math.round(Math.max(1, Math.min(L - 1, (Math.min(...ss) + Math.max(...ss)) / 2))), platform: cand[0].p.id, side: cand[0].p.side }; }
    return { place: st.id, at: Math.round(Math.max(1, Math.min(L - 1, sOf(st.p)))), platform: undefined };
  });
  for (let k = 1; k < stops.length; k++) if (stops[k].at <= stops[k - 1].at) throw new Error(`${stations[k].name} isn't after ${stations[k - 1].name} along the track`);

  // ---- features along the track (as tools/de-heilbronn-route.mjs) ----
  const features = featuresOf({ O, segs, track, L, sOf, offOf, pathWays: pathWaySet, ll, atLL, ringOf, outlineOf, rail, src, stations, files });

  // ---- signals within 40 m, and the neighbouring tracks within 60 m ----
  const signals = [];
  {
    const wayOf = new Map(); for (const w of rail) w.nodes.forEach((id, i) => { if (!wayOf.has(id)) wayOf.set(id, { w, i }); });
    for (const n of nodes.values()) {
      const t = n.tags; if (t?.railway !== 'signal' || !wayOf.has(n.id)) continue;
      const p = P(n.id), q = track.nearest(p.x, p.z); if (Math.abs(q.offset) > 40 || q.s < 0 || q.s > L) continue;
      const { w, i } = wayOf.get(n.id), a = P(w.nodes[Math.max(0, i - 1)]), b = P(w.nodes[Math.min(w.nodes.length - 1, i + 1)]);
      const tp = track.at(q.s), along = (b.x - a.x) * tp.dx + (b.z - a.z) * tp.dz;
      const fwd = (t['railway:signal:direction'] ?? 'forward') !== 'backward', faces = (along >= 0) === fwd ? 'with' : 'against';
      const states = (t['railway:signal:main:states'] ?? '').split(';').filter(Boolean).length;
      const sg = { at: { lat: r6(n.lat), lon: r6(n.lon) }, s: Math.round(q.s), faces, position: t['railway:signal:position'] ?? (running === 'left' ? 'left' : 'right'), aspects: states || 4, osm: `node/${n.id}` };
      if (t.ref) sg.ref = t.ref; if (t['railway:signal:main:form'] && t['railway:signal:main:form'] !== 'light') sg.form = t['railway:signal:main:form'];
      signals.push(sg);
    }
    signals.sort((a, b) => a.s - b.s || a.osm.localeCompare(b.osm));
  }
  const lines = [];
  {
    const onRun = new Set(); for (let i = 1; i < pathNodes.length; i++) { onRun.add(`${pathNodes[i - 1]},${pathNodes[i]}`); onRun.add(`${pathNodes[i]},${pathNodes[i - 1]}`); }
    for (const w of rail) {
      let run = [];
      const flush = () => { if (run.length > 1) { const o = { points: run.map(p => ll(p.x, p.z)), osm: `way/${w.id}` }; const t = w.tags;
        if (t['railway:track_ref']) o.ref = t['railway:track_ref']; if (t.name) o.name = t.name; if (t.service) o.service = t.service;
        o.electrified = !!t.electrified && t.electrified !== 'no'; if (t.bridge && t.bridge !== 'no') o.bridge = true; if (t.tunnel === 'yes') o.tunnel = true; if (t.covered === 'yes') o.covered = true; lines.push(o); } run = []; };
      for (let i = 0; i < w.nodes.length; i++) {
        const p = P(w.nodes[i]);
        if (i > 0 && onRun.has(`${w.nodes[i - 1]},${w.nodes[i]}`)) { flush(); continue; }
        const q = track.nearest(p.x, p.z); if (Math.abs(q.offset) < 60 && q.s > -1 && q.s < L + 1) run.push(p); else { if (run.length) run.push(p); flush(); }
      }
      flush();
    }
  }

  // ---- the tracks near the line and through each station (as tools/osm-to-tracks.mjs) ----
  const tracks = tracksOf({ O, track, L, stations, rail, otherTracks: ctx.otherTracks, src });

  // ---- the trains ----
  const services = servicesOf({ O, ctx, stations, stops, pathWays: pathWaySet, wired, lineType, gauge, speeds, track, L, dir, features });
  const id = `${slug(stations[0].id)}-${slug(stations[stations.length - 1].id)}`;
  const name = `${ctx.nameOf(stations[0].id)} to ${ctx.nameOf(stations[stations.length - 1].id)}`;
  const trackNote = `${src}: the cheapest way through OSM's rail ways from ${stations.map(s => ctx.nameOf(s.id)).join(' to ')}, never turning more than 60 degrees at a node, dearer on sidings and crossovers and on the track with its neighbour on the ${running === 'left' ? 'left' : 'right'} (trains run on the ${running} here), carried on ${BEFORE} m before the first platform and ${AFTER} m past the last, resampled every 20 m. Chainage 0 is its first point.`;
  const corridor = {
    id, name, region: ctx.region, ref: 'main', ...(gauge !== 1435 ? { gauge } : {}),
    paths: { main: { track: trackLL, speeds, electrified, stations: stops.map(s => ({ place: s.place, at: s.at, ...(s.platform ? { platform: s.platform } : {}) })) } },
    features, lines, signals, secrets: [],
    notes: {
      track: trackNote,
      speeds: `${src}: maxspeed of the OSM ways the track runs on, in mph (km/h converted), each from where it starts (a way without one holds the speed before it${speeds.length === 1 && !segs.some(g => g.w.tags.maxspeed) ? '; OSM has none here, so the line\'s type sets it, by rule' : ''}).`,
      electrified: `${src}: electrified on the ways the track runs on.`,
      calls: 'Stopping points: the middle of the platform edge beside the track at each station.',
      times: services.timesNote,
      announcements: services.announceNote,
      signals: `${src}: railway=signal nodes on the rail ways within 40 m of the track, which way each faces from railway:signal:direction against the way's direction.`,
      ...(gauge !== 1435 ? { gauge: `${src}: the gauge (mm) of most of the length of the ways the track runs on (gauge, or railway=narrow_gauge as metre gauge).` } : {}),
      lines: `${src}: every railway=rail or narrow_gauge way within 60 m of the track, clipped there, less the segments the train runs on.`,
    },
    note: `Built by tools/build-line.mjs from OpenStreetMap (${src}), end to end by rule: the track, features, signals, stations and trains. Which side each landmark is on is worked out from its position and the track (src/sim/route.ts, sideOf).`,
  };
  for (const p of services.patterns) p.corridor = id;
  return { corridor, files, tracks: { corridor: id, ...tracks }, patterns: services.patterns, relations: services.relations, operators: services.operators, units: services.units, stops, L, wired, lineType };
}

// ---------------------------------------------------------------------------------------------------------------
/** The features along the track: bridges carrying it and what they cross, bridges over it, tunnels, junctions, depots,
 *  the rivers and main roads it crosses, and landmarks by rule. */
function featuresOf(c) {
  const { O, segs, track, L, sOf, offOf, pathWays, ll, atLL, ringOf, outlineOf, rail, src } = c, { ways, nodes, P } = O;
  // the path's segments by 200 m cell, so a way is tested only against those near it (a long line has tens of thousands)
  const GC = 200, segGrid = new Map();
  segs.forEach((g, k) => { for (let i = Math.floor(Math.min(g.a.x, g.b.x) / GC); i <= Math.floor(Math.max(g.a.x, g.b.x) / GC); i++) for (let j = Math.floor(Math.min(g.a.z, g.b.z) / GC); j <= Math.floor(Math.max(g.a.z, g.b.z) / GC); j++) { const key = i * 1e6 + j; const l = segGrid.get(key); if (l) l.push(k); else segGrid.set(key, [k]); } });
  const crossings = w => { const out = [], pts = w.nodes.map(P);
    for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i]; if (!a || !b) continue;
      const near = new Set(); for (let x = Math.floor((Math.min(a.x, b.x) - 1) / GC); x <= Math.floor((Math.max(a.x, b.x) + 1) / GC); x++) for (let z = Math.floor((Math.min(a.z, b.z) - 1) / GC); z <= Math.floor((Math.max(a.z, b.z) + 1) / GC); z++) for (const k of segGrid.get(x * 1e6 + z) ?? []) near.add(k);
      for (const k of [...near].sort((p, q) => p - q)) { const g = segs[k]; if (Math.max(a.x, b.x) < Math.min(g.a.x, g.b.x) - 1 || Math.min(a.x, b.x) > Math.max(g.a.x, g.b.x) + 1) continue; const p = cross(g.a, g.b, a, b); if (p) out.push({ p, s: sOf(p), seg: g }); } }
    return out; };
  const layer = w => +(w.tags?.layer ?? (w.tags?.bridge ? 1 : w.tags?.tunnel ? -1 : 0));
  const bridgeOutlines = [...ways.values()].filter(w => w.tags?.man_made === 'bridge' && w.nodes.every(id => P(id))).map(w => ({ w, poly: ringOf(w) }));
  const bridgeAt = p => bridgeOutlines.find(b => b.poly.length > 2 && inPoly(p, b.poly))?.w;
  const RANK = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'service', 'pedestrian', 'cycleway', 'footway', 'path', 'steps'];
  const rank = w => { const h = (w.tags.highway ?? '').replace('_link', ''); const i = RANK.indexOf(h); return i < 0 ? (w.tags.railway ? 3 : 20) : i; };
  const label = w => w.tags.ref && w.tags.name ? `${w.tags.name} (${w.tags.ref})` : w.tags.name ?? w.tags.ref ?? (w.tags.railway ? 'a railway' : w.tags.waterway ? 'a stream' : /footway|path|steps|cycleway/.test(w.tags.highway ?? '') ? 'a footpath' : 'a road');
  const clipLL = (w, r = 60) => w.nodes.map(P).filter(p => p && Math.abs(offOf(p)) < r).map(p => ll(p.x, p.z));
  const features = [], ids = new Set();
  const add = f => { let id = f.id, k = 2; while (ids.has(id)) id = `${f.id}-${k++}`; ids.add(id); features.push({ ...f, id }); };
  // bridges carrying the train
  {
    const runsB = []; let cur = null;
    for (const g of segs) { const b = g.w.tags.bridge; if (b && b !== 'no') { const key = g.w.tags['bridge:name'] ?? b; if (cur && cur.key === key && g.s0 - cur.s1 < 2) { cur.s1 = g.s1; cur.segs.push(g); } else runsB.push(cur = { key, s0: g.s0, s1: g.s1, segs: [g], w: g.w }); } else cur = null; }
    const under = [...ways.values()].filter(w => (w.tags?.highway || w.tags?.waterway || (w.tags?.railway && w.tags.railway !== 'platform')) && !pathWays.has(w.id) && w.tags.highway !== 'construction' && !w.tags.indoor && w.nodes.some(id => P(id)));
    for (const r of runsB) {
      const beneath = [];
      for (const w of under) { if (w.tags.bridge && layer(w) >= layer(r.w)) continue; if (w.tags.railway && layer(w) >= layer(r.w)) continue; for (const x of crossings(w)) if (x.s >= r.s0 - 3 && x.s <= r.s1 + 3) beneath.push({ w, s: x.s, p: x.p }); }
      const names = [...new Set(beneath.sort((a, b) => a.s - b.s || a.w.id - b.w.id).filter(b => b.w.tags.footway !== 'sidewalk').map(b => label(b.w)))];
      // its name: the bridge's own, else the track's way's where that names the structure (OSM often names the bridge's
      // run of track, not the bridge: "Spean Viaduct", "Tulloch Viaduct"); a name that says viaduct makes it one
      const wayName = r.segs.map(g => g.w.tags.name).find(n => /\b(viaduct|bridge|aqueduct)\b/i.test(n ?? ''));
      const named = r.w.tags['bridge:name'] ?? wayName, mb = r.segs.map(g => bridgeAt({ x: (g.a.x + g.b.x) / 2, z: (g.a.z + g.b.z) / 2 })).find(Boolean);
      const own = named ?? mb?.tags?.['bridge:name'] ?? mb?.tags?.name;
      const len = r.s1 - r.s0, isVia = r.w.tags.bridge === 'viaduct' || /viaduct/i.test(own ?? '') || len > 120;
      const nm = named ?? mb?.tags?.['bridge:name'] ?? mb?.tags?.name ?? (names.length ? (isVia ? `Viaduct over ${names.slice(0, 3).join(', ')}${names.length > 3 ? ' and more' : ''}` : `Bridge over ${names.slice(0, 2).join(' and ')}`) : isVia ? 'Viaduct' : 'Underbridge');
      const detail = { crosses: names.join('; ') || 'nothing OSM marks', length: Math.round(len), osmBridge: r.w.tags.bridge };
      if (mb?.tags?.ref) detail.ref = mb.tags.ref; if (mb?.tags?.['bridge:structure']) detail.structure = mb.tags['bridge:structure'];
      // its height over what it crosses, where OSM has it on the track's way or the bridge's outline (the page carves the
      // valley under a high bridge to it: a coarse terrain model fills a gorge)
      { const h = parseFloat(r.w.tags.height ?? r.w.tags['bridge:height'] ?? mb?.tags?.height ?? ''); if (h > 3 && h < 150) detail.height = h; }
      const f = { id: named ? slug(named) : `under-${Math.round(r.s0)}`, kind: isVia ? 'viaduct' : 'bridge', name: nm, from: Math.round(r.s0), to: Math.round(r.s1), detail, osm: `way/${r.w.id}`,
        note: `${src}: the run of the train's track tagged bridge=${r.w.tags.bridge}${named ? ` (${r.w.tags['bridge:name'] ? 'bridge:name' : 'its way\'s name'} ${named})` : ''}; what it crosses from the ways beneath it${mb ? `; its outline is way ${mb.id}` : ''}.` };
      if (mb) f.path = ringOf(mb).map(p => ll(p.x, p.z));
      add(f);
      for (const b of beneath) {
        const t = b.w.tags;
        if (!(t.waterway === 'river' || t.waterway === 'canal' || /^(motorway|trunk|primary)$/.test(t.highway ?? ''))) continue;
        const fid = slug(t.ref ?? t.name ?? 'crossing'); if (ids.has(fid)) continue;
        add({ id: fid, kind: t.waterway ? 'river' : 'road', name: t.ref && t.name ? `${t.name} (${t.ref})` : t.name ?? t.ref ?? (t.waterway ? 'A river' : 'A main road'), from: Math.round(b.s), to: Math.round(b.s), at: atLL(b.p),
          ...(t.waterway === 'river' || t.highway === 'motorway' ? { worth: true } : {}), detail: { under: nm, ...(t.highway ? { highway: t.highway } : { waterway: t.waterway }) }, path: clipLL(b.w, 300), osm: `way/${b.w.id}`,
          note: `${src}: way ${b.w.id} (${t.waterway ?? t.highway}) where it passes under ${nm}.` });
      }
    }
  }
  // bridges over the train, grouped where they cross within 20 m of each other
  {
    const cs = [];
    for (const w of ways.values()) {
      const t = w.tags; if (!t || !(t.highway || t.railway || t.waterway) || pathWays.has(w.id) || t.railway === 'platform' || t.indoor) continue;
      if (!(t.bridge && t.bridge !== 'no')) continue;
      for (const x of crossings(w)) { if (x.s < 1 || x.s > L - 1) continue; if (x.seg.w.tags.bridge && layer(x.seg.w) >= layer(w)) continue; cs.push({ ...x, w }); }
    }
    cs.sort((a, b) => a.s - b.s || a.w.id - b.w.id);
    const groups = []; for (const x of cs) { const g = groups[groups.length - 1]; if (g && x.s - g.s1 < 20) { g.s1 = x.s; g.cs.push(x); } else groups.push({ s0: x.s, s1: x.s, cs: [x] }); }
    for (const g of groups) {
      const byRank = g.cs.slice().sort((a, b) => rank(a.w) - rank(b.w) || a.w.id - b.w.id), top = byRank[0].w, mb = g.cs.map(x => bridgeAt(x.p)).find(Boolean);
      const roads = [...new Set(byRank.map(x => label(x.w)))];
      const name = mb?.tags?.['bridge:name'] ?? (top.tags.name ? `${top.tags.name} bridge` : top.tags.railway ? 'Railway bridge' : rank(top) >= 9 ? 'Footbridge' : 'Road bridge');
      const widths = g.cs.map(x => +(x.w.tags.width ?? (rank(x.w) >= 9 ? 3 : 8))), half = Math.max(...widths.map(v => Number.isFinite(v) ? v : 8)) / 2, mid = (g.s0 + g.s1) / 2;
      const f = { id: `over-${Math.round(mid)}`, kind: 'overbridge', name, from: Math.max(0, Math.round(g.s0 - half)), to: Math.min(Math.round(L), Math.round(g.s1 + half)),
        detail: { carries: roads.join('; '), deck: Math.round(g.s1 - g.s0 + 2 * half), highway: top.tags.highway ?? top.tags.railway ?? '', ...(mb?.tags?.['bridge:structure'] ? { structure: mb.tags['bridge:structure'] } : {}) },
        path: clipLL(top, 40), osm: `way/${top.id}`,
        note: `${src}: ${g.cs.length} bridged way${g.cs.length > 1 ? 's' : ''} over the train's track (${[...new Set(g.cs.map(x => x.w.id))].join(', ')})${mb ? `, in the bridge outline way ${mb.id}` : ''}; its depth along the line from their widths (OSM's width, or 8 m a road and 3 m a path).` };
      if (mb) f.outline = ringOf(mb).map(p => ll(p.x, p.z));
      add(f);
    }
  }
  // tunnels on the train's track; not under a train shed (tools/line/sheds.mjs), where OSM's mappers often tag the tracks
  // tunnel=yes for the roof over them (Paddington's, layer -1), though it's a station in daylight, not a bore
  {
    const sheds = [];
    for (const w of ways.values()) {
      const t = w.tags; if (!t || !(t.building === 'roof' || t.building === 'train_station') || w.nodes[0] !== w.nodes[w.nodes.length - 1]) continue;
      const ring = ringOf(w); if (ring.length < 4) continue;
      if (shedKind(t, shedOver(ring, rail.map(r => r.nodes.map(P)))) === 'shed') sheds.push(ring);
    }
    const inPolyXZ = (q, R) => { let c = false; for (let i = 0, j = R.length - 1; i < R.length; j = i++) { const a = R[i], b = R[j]; if ((a.z > q.z) !== (b.z > q.z) && q.x < (b.x - a.x) * (q.z - a.z) / (b.z - a.z) + a.x) c = !c; } return c; };
    const underShed = g => { const q = { x: (g.a.x + g.b.x) / 2, z: (g.a.z + g.b.z) / 2 }; return sheds.some(R => inPolyXZ(q, R)); };
    let cur = null; const rs = [];
    for (const g of segs) { if (g.w.tags.tunnel && g.w.tags.tunnel !== 'no' && !underShed(g)) { if (cur && g.s0 - cur.s1 < 2) cur.s1 = g.s1; else rs.push(cur = { s0: g.s0, s1: g.s1, w: g.w }); } else cur = null; }
    for (const r of rs) {
      const named = r.w.tags['tunnel:name'] ?? (r.w.tags.tunnel === 'yes' ? null : null);
      add({ id: named ? slug(named) : `tunnel-${Math.round(r.s0)}`, kind: 'tunnel', name: named ?? (r.s1 - r.s0 > 100 ? 'Tunnel' : 'Covered way'), from: Math.round(r.s0), to: Math.round(r.s1), detail: { length: Math.round(r.s1 - r.s0) }, osm: `way/${r.w.id}`,
        note: `${src}: the train's track is tagged tunnel=${r.w.tags.tunnel} here (way ${r.w.id}).` });
    }
  }
  // level crossings on the train's track (and the tracks beside it): OSM's railway=level_crossing, crossing and
  // tram_level_crossing nodes within 6 m of it, the road through each (its line 30 m each side), as
  // tools/line/junctions.mjs adds them to corridors already built
  {
    const roadsAt = new Map();
    for (const w of ways.values()) if (w.tags?.highway) for (const id of w.nodes) { const n = nodes.get(id); if (n?.tags?.railway && /^(level_crossing|crossing|tram_level_crossing)$/.test(n.tags.railway)) roadsAt.set(id, w); }
    const got = [];
    for (const n of nodes.values()) {
      if (!n.tags?.railway || !/^(level_crossing|crossing|tram_level_crossing)$/.test(n.tags.railway)) continue;
      const p = P(n.id); if (!p) continue; const q = track.nearest(p.x, p.z); if (Math.abs(q.offset) > 6 || q.s < 5 || q.s > L - 5) continue;
      if (got.some(f => Math.abs(f.from - q.s) < 10 && f.detail.crossing === n.tags.railway)) continue;
      const w = roadsAt.get(n.id), path = w ? w.nodes.map(P).filter(r => r && Math.hypot(r.x - p.x, r.z - p.z) < 30).map(r => ll(r.x, r.z)) : [];
      const f = crossingFeature(n, w ? { ...w, path: path.length >= 2 ? path : undefined } : null, q.s, { lat: r6(n.lat), lon: r6(n.lon) }, src);
      got.push(f); add(f);
    }
  }
  // junctions near the track
  {
    const seen = new Map();
    for (const n of nodes.values()) { const t = n.tags; if (!t || t.highway || !/Junction|Abzweig|Bif\b|Bifurcation/.test(t.name ?? '')) continue;
      const p = P(n.id), q = track.nearest(p.x, p.z); if (Math.abs(q.offset) > 60 || q.s <= 0 || q.s >= L) continue;
      const prev = seen.get(t.name); if (!prev || Math.abs(q.offset) < Math.abs(prev.off)) seen.set(t.name, { n, s: q.s, off: q.offset }); }
    for (const [name, j] of [...seen].sort((a, b) => a[1].s - b[1].s)) add({ id: slug(name), kind: 'junction', name, from: Math.round(j.s), to: Math.round(j.s), at: { lat: r6(j.n.lat), lon: r6(j.n.lon) }, osm: `node/${j.n.id}`, note: `${src}: node ${j.n.id} (railway=${j.n.tags.railway ?? '-'}).` });
  }
  // depots within reach of the window
  for (const w of ways.values()) {
    const t = w.tags; if (!t?.name || !(t.landuse === 'railway' || t.railway === 'yard' || t.railway === 'depot') || !w.nodes.every(id => P(id))) continue;
    const pts = ringOf(w); if (pts.length < 3) continue; const cc = centroid(pts), q = track.nearest(cc.x, cc.z); if (Math.abs(q.offset) > 300 || q.s <= 0 || q.s >= L) continue;
    const ss = pts.map(sOf); add({ id: slug(t.name), kind: 'depot', name: t.name, from: Math.round(Math.max(0, Math.min(...ss))), to: Math.round(Math.min(L, Math.max(...ss))), at: atLL(cc), path: pts.map(p => ll(p.x, p.z)), osm: `way/${w.id}`, note: `${src}: way ${w.id} (${t.landuse ? 'landuse=' + t.landuse : 'railway=' + t.railway}).` });
  }
  // landmarks by rule: what OSM links to Wikidata and stands out, within 700 m of the line
  {
    const STANDS = t => t.amenity === 'place_of_worship' || ['castle', 'tower', 'monument', 'fort', 'city_gate', 'aqueduct'].includes(t.historic) || ['tower', 'lighthouse', 'windmill', 'water_tower'].includes(t.man_made) || t.leisure === 'stadium' || ['cathedral', 'church'].includes(t.building) || t.tourism === 'attraction' || t.power === 'plant';
    const cands = [];
    for (const e of [...ways.values(), ...nodes.values()]) {
      const t = e.tags; if (!t?.wikidata || !t.name || !STANDS(t)) continue;
      const pts = e.type === 'way' ? ringOf(e).filter(Boolean) : [P(e.id)]; if (!pts.length || pts.some(p => !p)) continue;
      const cc = centroid(pts), q = track.nearest(cc.x, cc.z); if (Math.abs(q.offset) > 700 || q.s <= 0 || q.s >= L) continue;
      cands.push({ e, t, pts, cc, q });
    }
    cands.sort((a, b) => Math.abs(a.q.offset) - Math.abs(b.q.offset) || (a.e.type + a.e.id).localeCompare(b.e.type + b.e.id));
    const seen = new Set();
    for (const { e, t, pts, cc, q } of cands.slice(0, 12)) {
      if (seen.has(t.wikidata)) continue; seen.add(t.wikidata);
      const s = Math.round(q.s), f = { id: slug(t.name), kind: 'landmark', name: t.name, from: s, to: s, at: atLL(cc), worth: Math.abs(q.offset) < 450 || undefined,
        detail: { ...(t.height ? { height: parseFloat(t.height) } : {}), ...(t.amenity === 'place_of_worship' || /church|cathedral/.test(t.building ?? '') ? { shape: 'church' } : {}) },
        osm: `${e.type}/${e.id}`, note: `${src}: ${e.type} ${e.id} (wikidata ${t.wikidata}), picked by rule: it has a Wikidata link and is a ${t.amenity ?? t.historic ?? t.man_made ?? t.leisure ?? t.building ?? t.tourism ?? t.power} within 700 m of the line.` };
      if (!f.worth) delete f.worth;
      if (pts.length > 2) f.path = pts.map(p => ll(p.x, p.z));
      // a church drawn by the church kit (src/render/line/landmark-shapes.ts): its tower only where the map shows one
      if (f.detail.shape === 'church') delete f.detail.shape;
      if (e.type === 'way' && pts.length > 2 && isChurch(t)) {
        const inside = [...ways.values(), ...nodes.values()].filter(x => x !== e && x.tags && (x.type === 'node' ? P(x.id) : null)).filter(x => { const p = P(x.id); return p && inRingXZ(pts, p.x, p.z); }).map(x => x.tags);
        for (const w of ways.values()) if (w !== e && w.tags && (w.tags['building:part'] || w.tags.man_made === 'tower')) { const r = ringOf(w).filter(Boolean); if (r.length > 2) { const c = centroid(r); if (inRingXZ(pts, c.x, c.z)) inside.push(w.tags); } }
        const ch = churchDetail(t, inside); Object.assign(f.detail, ch.detail); f.note += ` Drawn by the church kit: ${ch.why}.`;
      }
      add(f);
    }
  }
  features.sort((a, b) => a.from - b.from || a.to - b.to || a.id.localeCompare(b.id));
  return features;
}

// ---------------------------------------------------------------------------------------------------------------
/** A station's walkable areas by rule: each platform's outline at platform level, each footbridge as a bridge 6 m up
 *  (from memory of a typical one), and a place to walk to on each platform and at each mapped entrance. */
function walkableOf(def, O, st, ll, src) {
  const areas = [], places = [];
  for (const p of def.platforms ?? []) {
    if (!p.outline || p.outline.length < 3 || p.abandoned) continue;
    const a = `platform-${slug(p.id)}`;
    areas.push({ id: a, kind: 'platform', outline: p.outline, level: 0, osm: p.osm, note: `${src}: the platform's outline (by rule: walkable at platform level).` });
    const mid = p.outline.reduce((s, q) => [s[0] + q[0] / p.outline.length, s[1] + q[1] / p.outline.length], [0, 0]);
    places.push({ id: `platform-${slug(p.id)}`, name: `Platform ${p.id}`, kind: 'platform', area: a, at: [r6(mid[0]), r6(mid[1])], level: 0, osm: p.osm });
  }
  for (const s of def.structures ?? []) if (s.kind === 'footbridge' && s.outline.length >= 2) {
    // the footbridge's line widened to its width (OSM's, or 3 m)
    const w = (s.width ?? 3) / 2, pts = s.outline.map(([la, lo]) => ({ la, lo }));
    const kLon = 111320 * Math.cos(def.lat * Math.PI / 180), left = [], right = [];
    for (let k = 0; k < pts.length; k++) {
      const a = pts[Math.max(0, k - 1)], b = pts[Math.min(pts.length - 1, k + 1)], dx = (b.lo - a.lo) * kLon, dz = (b.la - a.la) * 111320, L = Math.hypot(dx, dz) || 1, nx = -dz / L, nz = dx / L;
      left.push([r6(pts[k].la + nz * w / 111320), r6(pts[k].lo + nx * w / kLon)]); right.push([r6(pts[k].la - nz * w / 111320), r6(pts[k].lo - nx * w / kLon)]);
    }
    areas.push({ id: `bridge-${s.osm.split('/')[1]}`, kind: 'bridge', outline: [...left, ...right.reverse()], level: 6, osm: s.osm, note: `${src}: the footbridge's line, ${2 * w} m wide; its 6 m over the platforms is by rule, not surveyed.` });
  }
  for (const n of O.nodes.values()) {
    if (!n.tags?.entrance && n.tags?.railway !== 'subway_entrance' && n.tags?.railway !== 'train_station_entrance') continue;
    const p = O.P(n.id); if (Math.hypot(p.x - st.p.x, p.z - st.p.z) > (st.radius ?? 260)) continue;
    places.push({ id: `exit-${n.id}`, name: n.tags.name ?? 'Exit', kind: 'exit', area: null, at: [r6(n.lat), r6(n.lon)], level: 0, osm: `node/${n.id}`, note: `${src}: node ${n.id} (entrance=${n.tags.entrance ?? n.tags.railway}).` });
  }
  return { areas, barriers: [], places };
}

// ---------------------------------------------------------------------------------------------------------------
/** The tracks: every rail way within 60 m of the line and within each station's reach, cut where ways meet, less the
 *  pieces another corridor of the region already draws; and the switches, crossings and buffers among them. */
function tracksOf(c) {
  const { O, track, L, stations, rail, otherTracks, src } = c, { nodes, P } = O, REACH = 60;
  const keep = p => stations.some(s => Math.hypot(p.x - s.p.x, p.z - s.p.z) < Math.max(200, s.radius ?? 260)) || (() => { const q = track.nearest(p.x, p.z); return Math.abs(q.offset) < REACH && q.s > -REACH && q.s < L + REACH; })();
  const uses = new Map(); for (const w of rail) for (const id of new Set(w.nodes)) uses.set(id, (uses.get(id) ?? 0) + 1);
  const kept = new Map(); for (const w of rail) for (const id of w.nodes) if (!kept.has(id)) kept.set(id, keep(P(id)));
  const isJunction = id => (uses.get(id) ?? 0) > 1 || ['switch', 'crossing', 'railway_crossing', 'buffer_stop'].includes(nodes.get(id)?.tags?.railway);
  const ptKey = id => { const n = nodes.get(id); return `${r7(n.lat)},${r7(n.lon)}`; };
  const out = [];
  for (const w of [...rail].sort((a, b) => a.id - b.id)) {
    let run = [];
    const flush = () => {
      if (run.length > 1 && !(otherTracks && run.every(id => otherTracks.has(ptKey(id))))) {
        const t = w.tags, o = { points: run.map(id => { const n = nodes.get(id); return [r7(n.lat), r7(n.lon)]; }), osm: `way/${w.id}` };
        if (t['railway:track_ref']) o.ref = t['railway:track_ref']; if (t.service) o.service = t.service; if (t.usage) o.usage = t.usage;
        o.electrified = !!t.electrified && t.electrified !== 'no'; if (t.bridge && t.bridge !== 'no') o.bridge = true; if (t.tunnel && t.tunnel !== 'no') o.tunnel = true;
        if (t.covered === 'yes') o.covered = true; if (t.layer) o.layer = +t.layer; if (t.maxspeed) o.maxspeed = t.maxspeed;
        out.push(o);
      }
      run = [];
    };
    for (let i = 0; i < w.nodes.length; i++) {
      const id = w.nodes[i];
      if (!kept.get(id)) { if (run.length) { run.push(id); flush(); } continue; }
      if (!run.length && i > 0 && !kept.get(w.nodes[i - 1])) run.push(w.nodes[i - 1]);
      run.push(id);
      if (run.length > 1 && isJunction(id) && i < w.nodes.length - 1) { flush(); run = [id]; }
    }
    flush();
  }
  const meet = new Map(); for (const o of out) for (const p of [o.points[0], o.points[o.points.length - 1]]) { const k = p.join(','); meet.set(k, (meet.get(k) ?? 0) + 1); }
  const inOut = new Set(out.flatMap(o => o.points.map(p => p.join(','))));
  const outNodes = [];
  for (const [id, n] of [...nodes].sort((a, b) => a[0] - b[0])) {
    if (!kept.get(id) || !uses.has(id)) continue;
    const t = n.tags ?? {}, k = ptKey(id), m = meet.get(k) ?? 0; if (!inOut.has(k)) continue;
    let kind = null;
    if (t.railway === 'switch') kind = 'switch'; else if (t.railway === 'crossing' || t.railway === 'railway_crossing') kind = 'crossing'; else if (t.railway === 'buffer_stop') kind = 'buffer'; else if (m >= 3) kind = m >= 4 ? 'crossing' : 'switch';
    if (!kind) continue;
    const o = { at: [r7(n.lat), r7(n.lon)], kind, osm: `node/${id}` };
    if (t['railway:switch']) o.type = t['railway:switch']; if (t.ref) o.ref = t.ref; if (!t.railway) o.note = `untagged in OSM: ${m} pieces of track meet here`;
    outNodes.push(o);
  }
  return { pieces: out, nodes: outNodes, note: `${src}: every railway=rail or narrow_gauge way within ${REACH} m of the track and within each station's reach, at OSM's geometry, cut where ways meet, less the pieces the region's other corridors already draw; and the switches, crossings and buffer stops among them.` };
}

// ---------------------------------------------------------------------------------------------------------------
/** Minutes from leaving the first stop to each stop: the line speeds (capped at the unit's), accelerating and braking at
 *  the unit's rates between stops, dwelling at each. */
export function runTimes(stops, speeds, unit, condensed = null) {
  const MPH = 0.44704, vmaxUnit = unit.vmax * MPH, acc = unit.accel, dec = 0.7;
  // each step as the train feels it: less what a seam leaves out, over its hurry (src/sim/condense.ts)
  const felt = (x, y) => condensed ? condensed.played(y) - condensed.played(x) : y - x;
  const limit = s => { let v = speeds[0]?.[1] ?? 50; for (const [f, x] of speeds) { if (f <= s) v = x; else break; } return Math.min(v * MPH, vmaxUnit); };
  const out = [0]; let t = 0;
  for (let k = 1; k < stops.length; k++) {
    const a = stops[k - 1].at, b = stops[k].at, step = 10, n = Math.max(2, Math.ceil((b - a) / step)), h = (b - a) / n;
    const v = new Float64Array(n + 1), e = new Float64Array(n + 1);
    for (let i = 1; i <= n; i++) e[i] = felt(a + (i - 1) * h, a + i * h);
    // pulling away at the unit's rate, held by its traction's power as it gathers speed (the sim's rule, journey.ts)
    const accAt = x => unit.power ? Math.min(acc, unit.power / Math.max(x, 0.1)) : acc;
    for (let i = 1; i <= n; i++) v[i] = Math.min(limit(a + i * h), Math.sqrt(v[i - 1] ** 2 + 2 * accAt(v[i - 1]) * e[i]));
    v[n] = 0; for (let i = n - 1; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * dec * e[i + 1]));
    v[0] = 0; for (let i = 1; i <= n; i++) v[i] = Math.min(v[i], Math.sqrt(v[i - 1] ** 2 + 2 * accAt(v[i - 1]) * e[i]));
    let run = 0; for (let i = 1; i <= n; i++) run += e[i] / Math.max(0.5, (v[i - 1] + v[i]) / 2);
    t += run; out.push(t);
    t += stops[k].dwell ?? 0;
  }
  return out;
}

export const ANNOUNCE = {
  'en-GB': { board: (op, to, calls) => `Welcome aboard this ${op} service to ${to}. This train will call at ${calls}.`, next: (x, side) => `The next station is ${x}.${side ? ` Doors will open on the ${side} side.` : ''}`, last: (x, op) => `We will shortly be arriving at ${x}, where this train terminates. Please take all your belongings with you. Thank you for travelling with ${op}.`, and: ' and ', left: 'left', right: 'right' },
  'fr-FR': { board: (op, to, calls) => `Bienvenue à bord de ce train ${op} à destination de ${to}. Il desservira ${calls}.`, next: (x, side) => `Prochain arrêt : ${x}.${side ? ` Descente côté ${side}.` : ''}`, last: (x) => `Nous arrivons à ${x}, terminus de ce train. Veillez à ne rien oublier à bord. Merci d'avoir voyagé avec nous.`, and: ' et ', left: 'gauche', right: 'droit' },
  'de-DE': { board: (op, to) => `Willkommen im ${op} nach ${to}.`, next: (x, side) => `Nächster Halt: ${x}.${side ? ` Ausstieg in Fahrtrichtung ${side}.` : ''}`, last: (x) => `Nächster Halt: ${x}. Endstation. Bitte alle aussteigen.`, and: ' und ', left: 'links', right: 'rechts' },
  // the Swiss style: the train's name and where it goes, the stops it serves; "Nächster Halt", the side on the right or
  // left in the direction of travel, and the end of the line with thanks (from memory of SBB and RhB announcements)
  'de-CH': { board: (op, to, calls) => `Willkommen im ${op} nach ${to}. Nächste Halte: ${calls}.`, next: (x, side) => `Nächster Halt: ${x}.${side ? ` Ausstieg in Fahrtrichtung ${side}.` : ''}`, last: (x) => `Nächster Halt: ${x}. Endstation. Wir danken für Ihre Reise und wünschen einen schönen Tag.`, and: ' und ', left: 'links', right: 'rechts' },
  'de-AT': { board: (op, to) => `Herzlich willkommen im ${op} nach ${to}.`, next: (x, side) => `Nächster Halt: ${x}.${side ? ` Ausstieg in Fahrtrichtung ${side}.` : ''}`, last: (x) => `In Kürze erreichen wir ${x}. Dieser Zug endet hier. Bitte alle aussteigen.`, and: ' und ', left: 'links', right: 'rechts' },
};
/** A French regional train's operator: the TER of the région holding most of its stops (Île-de-France's trains are
 *  Transilien: SNCF runs no TER there), else OSM's network tag where it names a TER, else plain TER. */
export const terName = (region, network) => region ? (region === 'Île-de-France' ? 'Transilien' : `TER ${region}`) : /^TER\b/.test(network ?? '') ? network : 'TER';
export const listOf = (xs, and) => xs.length > 1 ? xs.slice(0, -1).join(', ') + and + xs[xs.length - 1] : xs[0] ?? '';

/** The trains over this direction: one pattern per route=train relation OSM has over the line (its operator, name or
 *  ref, where it runs to, and which of the stations it stops at), else one all-stations train by the line's type. */
function servicesOf(c) {
  const { O, ctx, stations, stops, pathWays, wired, lineType, gauge, speeds, dir, features } = c, { rels, nodes, ways } = O, country = ctx.country;
  const langAt = i => (COUNTRIES[stations[i].country] ?? country).lang;
  const nameOf = id => ctx.nameOf(id);
  // the relations over the line: route=train, most of whose member ways the path runs on
  const routes = [];
  for (const r of [...rels.values()].sort((a, b) => a.id - b.id)) {
    const t = r.tags ?? {}; if (t.type !== 'route' || !['train'].includes(t.route) || t.disused || t.state === 'proposed') continue;
    if (ctx.spec?.skipRefs?.includes(t.ref)) continue;   // a service another line of the record's neighbours models (the branch's own, over the trunk it changes onto)
    const mw = r.members.filter(m => m.type === 'way' && pathWays.has(m.ref)); // (a relation counts if it stops at two of the line's stations in this direction's order, below, even when it runs on the other tracks beside: an S-Bahn's own)
    // its stops: the member nodes or platforms with a stop or platform role, as places along this line
    const stopPts = r.members.filter(m => /stop|platform/.test(m.role ?? '')).map(m => m.type === 'node' ? O.P(m.ref) : m.type === 'way' && ways.get(m.ref) ? centroid(ways.get(m.ref).nodes.map(O.P).filter(Boolean)) : null).filter(Boolean);
    const calls = stations.map((s, i) => ({ i, k: stopPts.findIndex(p => Math.hypot(p.x - s.p.x, p.z - s.p.z) < (s.radius ?? 260)) })).filter(x => x.k >= 0);
    // this direction's relation: its stops come in this direction's order
    if (calls.length < 2 || calls[calls.length - 1].k < calls[0].k) continue;
    // a train whose stops here a line already built serves, in order, stays that line's (a link through Piccadilly's
    // platforms 13 and 14 doesn't take the Stockport to Piccadilly trains, only those calling on to Oxford Road)
    if (ctx.servedTogether?.(calls.map(x => stations[x.i].id))) continue;
    routes.push({ r, t, calls: calls.map(x => x.i), cover: mw.length });
  }
  const spd = Math.max(...speeds.map(x => x[1]));
  // (its kind by OSM's tags, then the skeleton's verdict on the same relation: routeKind)
  const relOf = new Map(routes.map(x => [x.t, x.r.id]));
  const kindOf = t => routeKind(t, ctx.skeletonKind?.(relOf.get(t)));
  // who runs it: OSM's operator as it is now; a fast or long-distance train in France is SNCF Voyageurs's, a regional one
  // its TER network's
  const opOf = (t, r) => {
    const o = t.operator?.split(';')[0].trim(), k = kindOf(t);
    // (a regional one is the TER of the région holding most of its stops, from ctx.terRegion (tools/build-line.mjs,
    // tools/line/regions.mjs), Île-de-France's Transilien; without it OSM's network tag: Narbonne to Avignon is tagged
    // Provence-Alpes-Côte d'Azur's, though most of its stops are in Occitanie)
    if (ctx.countryCode === 'FR' && !/eurostar/i.test(o ?? '')) return k === 'regional' ? terName(r && ctx.terRegion?.get(r.id), t.network) : /ouigo/i.test(`${t.brand} ${t.name}`) ? 'OUIGO' : 'SNCF Voyageurs';
    // a group's brand where the relation's name starts with it ("Southern: London Victoria → Brighton", operator Govia
    // Thameslink Railway): an operator the tables know, not an abbreviation ("NT:", "LNWR:" stay their operator's)
    const brand = t.brand?.split(';')[0].trim() ?? t.name?.match(/^([^:→]{3,40}):/)?.[1]?.trim();
    if (brand && (OPERATOR_UNITS[OPERATOR_NOW[brand] ?? brand] || Object.values(OPERATOR_NOW).includes(brand)) && (OPERATOR_NOW[brand] ?? brand) !== (o && (OPERATOR_NOW[o] ?? o))) return OPERATOR_NOW[brand] ?? brand;
    return o ? OPERATOR_NOW[o] ?? o : country.operator;
  };
  const chosen = []; const seen = new Set();
  for (const x of routes.sort((a, b) => b.cover - a.cover || a.r.id - b.r.id)) {
    const op = opOf(x.t, x.r), key = `${op}|${kindOf(x.t)}|${(x.calls ?? []).join(',')}|${x.t.ref ?? ''}|${x.t.to ?? ''}`;
    if (seen.has(key)) continue;
    // at most twelve stopping or semi-fast services and two fast ones (a trunk's S-Bahn, regional and express lines each their own)
    const k = kindOf(x.t) === 'regional' ? 'r' : 'f'; if (chosen.filter(c => (kindOf(c.t) === 'regional' ? 'r' : 'f') === k).length >= (k === 'r' ? 12 : 2)) continue;
    seen.add(key); chosen.push(x);
  }
  const regionals = chosen.filter(c => kindOf(c.t) === 'regional').length;
  const patterns = [], operators = {}, units = {};
  const AN = ANNOUNCE[country.lang] ?? ANNOUNCE['en-GB'], anOf = lang => ANNOUNCE[lang] ?? ANNOUNCE[lang.split('-')[0] + '-' + lang.split('-')[0].toUpperCase()] ?? AN;
  // a high-speed line (its fastest stretch at 155 mph, 250 km/h, or more) gets the generic high-speed train for a fast
  // service, there being no particular model of one yet (src/sim/units.ts)
  const HIGH_SPEED = spd >= 155;
  // a train made by rule where no relation fits is run by whoever runs most of the relations over the line (West
  // Midlands Trains between Rugby and Euston, not the country's usual), else the country's usual
  const ops = {}; for (const x of routes) { const o = opOf(x.t, x.r); ops[o] = (ops[o] ?? 0) + (kindOf(x.t) === 'regional' ? 2 : 1); }
  const usual = Object.entries(ops).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? country.operator;
  const make = (x, idx) => {
    const t = x?.t ?? {}, kind = x ? kindOf(t) : spd >= 110 && lineType === 'main' ? 'long' : 'regional';
    const op = x ? opOf(t, x.r) : usual;
    const u = unitFor({ op, kind, wired, gauge, tags: t, relation: x?.r.id, lines: [ctx.spec], highSpeed: HIGH_SPEED });
    // which stations: the relation's own stops where it lists them; a fast train the bigger stations (most platforms) and
    // both ends; otherwise all of them
    let calls = x?.calls ?? null;
    if (!calls) {
      if (kind === 'regional') calls = stations.map((_, i) => i);
      else { const size = stations.map(s => s.platforms.length + (s.node?.tags?.railway === 'station' ? 1 : 0)); const cut = [...size].sort((a, b) => b - a)[Math.min(2, size.length - 1)]; calls = stations.map((_, i) => i).filter(i => i === 0 || i === stations.length - 1 || size[i] >= cut); }
    }
    if (!calls.includes(0) || calls.length < 2) return;
    const callStops = calls.map(i => ({ ...stops[i], dwell: i === calls[calls.length - 1] ? 0 : (stations[i].platforms.length > 2 ? 60 : 30) }));
    // a long run plays shorter (src/sim/condense.ts): its seams in the dark and its hurried stretches, by the same rule
    // the sim runs, so the times here are the ones it keeps
    const called = new Set(callStops.map(s => s.place)), lo = callStops[0].at, hi = callStops[callStops.length - 1].at;
    const condensed = !ctx.Condensed ? null : new ctx.Condensed(features, callStops.map(s => s.at), stops.filter(s => !called.has(s.place) && s.at > lo && s.at < hi).map(s => s.at), c.L);
    const condense = !!condensed?.active;
    const times = runTimes(callStops, speeds, u, condense ? condensed : null);
    const mins = [];
    let tdep = 0;
    callStops.forEach((s, k) => {
      if (k === 0) { mins.push({ dep: 0 }); return; }
      const arr = Math.max(Math.ceil((times[k] - 10) / 60), (mins[k - 1].dep ?? 0) + 1);
      const dep = k < callStops.length - 1 ? arr + (s.dwell >= 60 ? 1 : 0) : undefined;
      mins.push({ arr, ...(dep !== undefined ? { dep } : {}) }); tdep = dep ?? arr;
    });
    const last = stations[calls[calls.length - 1]], firstSt = stations[calls[0]];
    // where it's going: the relation's last stop (its stops come in this direction's order), else its `to`
    const lastStop = x ? [...x.r.members].reverse().find(m => /stop/.test(m.role ?? '') && m.type === 'node') : null;
    // (a relation whose first stop is its own `to` has them the wrong way round: its `from` then)
    const firstStop = x ? x.r.members.find(m => /stop/.test(m.role ?? '') && m.type === 'node') : null, firstName = firstStop && nodes.get(firstStop.ref)?.tags?.name;
    const to = x && t.to && firstName && slug(firstName) === slug(t.to) ? t.from : t.to;
    // a relation's stops or its `to` can be muddled: never the train's own first station; a stop node named for its
    // platform ("Paris Gare du Nord - Voie 6") is the station's own name; a place the network has by its name there
    const stopName = lastStop && nodes.get(lastStop.ref)?.tags?.name, own = stopName && slug(stopName).startsWith(slug(nameOf(last.id)));
    let headsign = headsignOf((own ? nameOf(last.id) : stopName) || (x && to && dir.matches({ ...t, to }) ? to : null) || nameOf(last.id));
    if (slug(headsign) === slug(nameOf(firstSt.id)) || !headsign) headsign = nameOf(last.id);
    headsign = ctx.placeName?.(headsign) ?? headsign;
    const id = slug(`${op}-${kind === 'regional' && calls.length === stations.length ? 'stopper' : kind === 'regional' ? 'semi-fast' : kind}-${nameOf(firstSt.id)}-${nameOf(last.id)}`) + (idx ? `-${idx + 1}` : '');
    const sbahn = kind === 'regional' && (/^S\d/.test(t.ref ?? '') || /S-?Bahn/i.test(`${t.name ?? ''} ${t.network ?? ''}`)), every = sbahn ? 20 : kind === 'regional' ? (wired && lineType === 'main' && regionals < 2 ? 30 : 60) : 60;   // an S-Bahn every 20 minutes (a German city's usual), by rule
    const offset = hash(id) % every;
    const night = !!x && isSleeper(t, op);
    const minutes = []; for (let m = offset; m < 60; m += night ? 60 : every) minutes.push(m);
    const callNames = calls.slice(1).map(i => nameOf(stations[i].id));
    const lname = nameOnBoard(t.ref, op, ctx.countryCode, t.brand);
    // in the language of the country it starts in; approaching each call, that country's language first and then the
    // train's own if it's another (a train crossing a border speaks both)
    const lang0 = langAt(calls[0]);
    const announcements = [{ when: { board: true }, lang: lang0, text: AN.board(lname, headsign, listOf(callNames, AN.and)) }];
    calls.slice(1).forEach((i, k) => {
      const s = stops[i], end = k === calls.length - 2 && headsign === nameOf(last.id);
      for (const lang of [...new Set([langAt(i), lang0])]) { const W = anOf(lang), sideWord = s.side ? W[s.side] : null; announcements.push({ when: { approach: s.place }, lang, text: end ? W.last(nameOf(s.place), op) : W.next(nameOf(s.place), sideWord) }); }
    });
    // its kind for the train by rule (src/sim/units.ts): metre gauge, high speed, intercity, or a stopping or regional train
    const bySkeleton = !!x && kind === 'long' && kindOfRoute(t) === 'regional';
    const svcKind = gauge < 1435 ? 'metre' : kind === 'fast' ? (HIGH_SPEED ? 'high-speed' : 'intercity') : kind === 'long' && !(bySkeleton && !intercityOnBoard(op, u)) ? 'intercity' : calls.length === stations.length ? 'stopping' : 'regional';
    const service = { operator: op, headsign, unit: u.unit, cars: u.cars, unitFrom: u.from, kind: svcKind, lang: lang0, ...(t.from ? { origin: t.from } : {}),
      note: x ? `From OpenStreetMap's route relation ${x.r.id} (${[t.name, t.ref && `ref ${t.ref}`, t.operator && `operator ${t.operator}`].filter(Boolean).join(', ')}): who runs it${t.operator && op !== t.operator ? ` (${op} now, from memory)` : ''}, where it goes and which stations it stops at. ${u.why}` : `No route relation over this line in OpenStreetMap: an all-stations train by the line's type (${wired ? 'electrified' : 'not electrified'}, ${lineType}), its operator the country's usual, by rule. ${u.why}` };
    patterns.push({ id, corridor: null, path: 'main', ...(x ? { relation: x.r.id } : {}), service, calls: callStops.map((s, k) => ({ place: s.place, ...(s.platform ? { platform: s.platform } : {}), ...mins[k] })), minutes, hours: night ? [SLEEPER_RUN.hour, SLEEPER_RUN.hour] : kind === 'regional' ? [6, 23] : [7, 21], ...(night ? { minRide: SLEEPER_RUN.minRide } : {}), announcements, ...(condense ? { condense: true } : {}),
      timesNote: `Made up but realistic, by rule: ${minutes.length === 1 ? 'hourly' : `every ${every} minutes`} (${sbahn ? 'an S-Bahn, every 20 minutes by rule' : kind === 'regional' ? (wired ? 'an electrified' : 'a') + ` ${lineType} line's stopping train` : 'a faster train'}), leaving at a minute past the hour picked from its name; run times from the line speeds and the unit's acceleration, with ${callStops.some(s => s.dwell >= 60) ? 'a minute at the bigger stations and ' : ''}half a minute at the others${condense ? '; its long run condensed as the sim plays it (src/sim/condense.ts: the middles of its long tunnels left out, its dull stretches hurried), so the times are the game\'s, shorter than the real ones' : ''}. Not a published timetable.` });
    operators[op] ??= { country: ctx.countryCode, lang: lang0, staff: country.staff, note: x ? `From OpenStreetMap's route relation ${x.r.id}.` : op === country.operator ? 'The country\'s usual operator for such a line, by rule.' : 'Who runs most of the relations over the line, by rule.' };
    units[u.unit] ??= unitEntry(u);
  };
  if (chosen.length) chosen.forEach((x, i) => make(x, i));
  if (!patterns.length) make(null, 0);
  // every relation over the line, with its stops in order, for the trains that run on beyond it (tools/line/through.mjs)
  const relations = routes.map(({ r, t }) => ({ id: r.id, kind: kindOf(t), operator: opOf(t, r), ...(t.name ? { name: t.name } : {}), ...(t.ref ? { ref: t.ref } : {}), ...(t.from ? { from: t.from } : {}), ...(t.to ? { to: t.to } : {}),
    stops: r.members.filter(m => /stop/.test(m.role ?? '') && m.type === 'node' && nodes.get(m.ref)).map(m => { const n = nodes.get(m.ref); return [+n.lat.toFixed(6), +n.lon.toFixed(6), n.tags?.name ?? '']; }) })).filter(r => r.stops.length >= 2);
  return { patterns, operators, units, relations,
    timesNote: patterns[0]?.timesNote ?? '',
    announceNote: `In the ${country.lang} style, by rule (tools/line/core.mjs, ANNOUNCE): the next station and, where the platform's side is known, the side the doors open; worked out from the data, never written by hand. Not a recording.` };
}
