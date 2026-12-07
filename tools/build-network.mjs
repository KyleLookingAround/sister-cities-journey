#!/usr/bin/env node
// The skeleton builder (tier 0, docs/decisions/ADR-2026-11-29-tiers.md): every station and every passenger line of a
// set of countries from OpenStreetMap in one unattended run, written compact into src/data/network/skeleton/ for the
// page to fold into the network (src/sim/skeleton.ts). No terrain, world or station detail: the real track
// (simplified), the stations at their chainage, line speeds, wires, gauge, tunnels and viaducts, and service patterns
// made up but realistic from the route relations. Built places and corridors win: a built place keeps its id and file,
// and a line all of whose stations a built corridor serves in order is left out.
//
//    node tools/build-network.mjs [--countries GB,FR,BE,NL,LU,DE,CH,AT] [--fetch] [--cut]   (--cut: only cut the extracts)
//
// The OpenStreetMap is each country's extract (OpenStreetMap France's, data/raw/pbf/<name>-latest.osm.pbf, downloaded
// when missing), cut by osmium (tools/line/skeleton-osm.mjs) into data/raw/skeleton/<cc>/ once; --fetch downloads the
// extracts again. All of it is git-ignored, and a rerun from the same extracts gives the same output.
//
// 1. The stations: OSM's railway=station and halt in each country (inside its national boundary), by the country's
//    rule (Great Britain's national network only: a CRS code, or on National Rail or NI Railways; elsewhere any
//    station that isn't a metro, tram, funicular or heritage one), each with the region it stands in by the country's
//    rule (RULES: Great Britain's ceremonial counties, France's départements, Germany's Regierungsbezirke else its
//    Länder, ...); a built region of the same name keeps its id (Greater Manchester is `manchester`). Its names in the
//    country's other languages and English (name:en, else its town's English name put in its own: Köln Hbf, Cologne
//    Hbf), its altitude (ele), and the settlement round it.
// 2. The lines: every route=train relation in the countries (merged, so a line over a border has its track from both
//    extracts), each a corridor: its stops matched to the stations (by name, else the nearest within 400 m), its track
//    the shortest way through its member ways from stop to stop (straight across a gap the relation doesn't map),
//    simplified to 3 m; the stations it runs through without stopping, at their chainage; maxspeed (stored in mph),
//    electrified, gauge, tunnels and viaducts along it. A relation with the same stops as another adds only its train.
// 3. The trains: a pattern per relation: its operator (as it is now), where it goes, the unit by rule from the country,
//    the line's type (high speed, intercity, regional) and the wires, run times from the line speeds and the unit, the
//    trains an hour from the relation's interval or the line's type, at minutes past the hour picked from its id, its
//    announcements in the language of the region it starts in.
//
// 4. The stations' parts: each station's mapped platforms (an area's outline or a line's edge, its number, its track),
//    station buildings and the roofs over its platforms (tools/line/skeleton-platforms.mjs), the rule kit drawing the
//    rest on the page.
//
// It writes the index (every country's regions and stations, the page loads it first), a lines file a country (its
// corridors and trains, every one that calls in it, loaded for a journey through it), a file of line bodies a region
// (fetched when a journey rides one of its lines) and a platforms file a region (fetched for the stations a journey
// calls at).
import { register } from 'tsx/esm/api';
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync, renameSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { root } from './osm-fetch.mjs';
import { COUNTRIES as CORE_COUNTRIES, OPERATOR_NOW, runTimes, slug as coreSlug, hash } from './line/core.mjs';
/** The countries only the skeleton has (the built lines' are tools/line/core.mjs's): which side trains run, the language,
 *  fares, the usual operator and staff, and the units by kind, from memory. */
const COUNTRIES = { ...CORE_COUNTRIES,
  HU: { running: 'right', lang: 'hu-HU', currency: 'Ft ', fare: { base: 300, perKm: 25 }, operator: 'MÁV-START', staff: 'jegyvizsgáló',
    units: { electric: { unit: 'Stadler FLIRT', cars: 5, vmax: 100, accel: 0.9 }, diesel: { unit: 'Bz motor car', cars: 1, vmax: 50, accel: 0.5 }, fast: { unit: 'Railjet', cars: 7, vmax: 143, accel: 0.45 }, long: { unit: 'MÁV InterCity carriages', cars: 7, vmax: 100, accel: 0.4 } } },
  SI: { running: 'right', lang: 'sl-SI', currency: '€', fare: { base: 1.5, perKm: 0.08 }, operator: 'Slovenske železnice', staff: 'sprevodnik',
    units: { electric: { unit: 'Stadler FLIRT (SŽ 510)', cars: 3, vmax: 100, accel: 0.9 }, diesel: { unit: 'Stadler FLIRT (SŽ 610)', cars: 3, vmax: 87, accel: 0.8 }, fast: { unit: 'SŽ 310 Pendolino', cars: 3, vmax: 124, accel: 0.5 }, long: { unit: 'SŽ InterCity carriages', cars: 5, vmax: 100, accel: 0.4 } } },
  HR: { running: 'right', lang: 'hr-HR', currency: '€', fare: { base: 1.5, perKm: 0.07 }, operator: 'HŽ Putnički prijevoz', staff: 'kondukter',
    units: { electric: { unit: 'HŽ 6112', cars: 3, vmax: 100, accel: 0.9 }, diesel: { unit: 'HŽ 7023', cars: 3, vmax: 75, accel: 0.7 }, fast: { unit: 'HŽ 7123 tilting', cars: 3, vmax: 100, accel: 0.6 }, long: { unit: 'HŽ InterCity carriages', cars: 5, vmax: 100, accel: 0.4 } } },
  GR: { running: 'left', lang: 'el-GR', currency: '€', fare: { base: 1.8, perKm: 0.08 }, operator: 'Hellenic Train', staff: 'ελεγκτής',
    units: { electric: { unit: 'Siemens Desiro (460)', cars: 4, vmax: 100, accel: 0.9 }, diesel: { unit: 'Stadler GTW (560)', cars: 2, vmax: 75, accel: 0.7 }, fast: { unit: 'ETR 470', cars: 9, vmax: 124, accel: 0.45 }, long: { unit: 'Hellenic Train carriages', cars: 6, vmax: 100, accel: 0.4 } } },
  RO: { running: 'right', lang: 'ro-RO', currency: 'lei ', fare: { base: 3, perKm: 0.25 }, operator: 'CFR Călători', staff: 'conductor',
    units: { electric: { unit: 'Alstom Coradia Stream', cars: 6, vmax: 100, accel: 0.8 }, diesel: { unit: 'Siemens Desiro (DMU)', cars: 2, vmax: 75, accel: 0.7 }, fast: { unit: 'CFR InterCity carriages', cars: 7, vmax: 100, accel: 0.4 }, long: { unit: 'CFR InterCity carriages', cars: 7, vmax: 100, accel: 0.4 } } },
  BG: { running: 'right', lang: 'bg-BG', currency: 'лв ', fare: { base: 1, perKm: 0.08 }, operator: 'БДЖ', staff: 'кондуктор',
    units: { electric: { unit: 'Siemens Desiro (30)', cars: 3, vmax: 87, accel: 0.8 }, diesel: { unit: 'Siemens Desiro (10)', cars: 2, vmax: 75, accel: 0.7 }, fast: { unit: 'БДЖ carriages', cars: 6, vmax: 100, accel: 0.4 }, long: { unit: 'БДЖ carriages', cars: 6, vmax: 100, accel: 0.4 } } },
  RS: { running: 'right', lang: 'sr-RS', currency: 'дин ', fare: { base: 100, perKm: 6 }, operator: 'Србијавоз', staff: 'кондуктер',
    units: { electric: { unit: 'Stadler FLIRT (413)', cars: 4, vmax: 100, accel: 0.9 }, diesel: { unit: 'Metrowagonmash (711)', cars: 2, vmax: 75, accel: 0.7 }, fast: { unit: 'Stadler KISS (Soko)', cars: 6, vmax: 124, accel: 0.6, decks: 2 }, long: { unit: 'Srbijavoz carriages', cars: 5, vmax: 100, accel: 0.4 } } },
  EE: { running: 'right', lang: 'et-EE', currency: '€', fare: { base: 1.5, perKm: 0.07 }, operator: 'Elron', staff: 'piletikontrolör',
    units: { electric: { unit: 'Stadler FLIRT', cars: 3, vmax: 100, accel: 0.9 }, diesel: { unit: 'Stadler FLIRT (DMU)', cars: 3, vmax: 100, accel: 0.8 }, fast: { unit: 'Stadler FLIRT (DMU)', cars: 4, vmax: 100, accel: 0.8 }, long: { unit: 'Stadler FLIRT (DMU)', cars: 4, vmax: 100, accel: 0.8 } } },
  LV: { running: 'right', lang: 'lv-LV', currency: '€', fare: { base: 1, perKm: 0.06 }, operator: 'Pasažieru vilciens', staff: 'konduktors',
    units: { electric: { unit: 'Škoda 16Ev', cars: 4, vmax: 100, accel: 0.9 }, diesel: { unit: 'DR1A', cars: 3, vmax: 75, accel: 0.6 }, fast: { unit: 'DR1A', cars: 4, vmax: 75, accel: 0.6 }, long: { unit: 'DR1A', cars: 4, vmax: 75, accel: 0.6 } } },
  LT: { running: 'right', lang: 'lt-LT', currency: '€', fare: { base: 1, perKm: 0.06 }, operator: 'LTG Link', staff: 'konduktorius',
    units: { electric: { unit: 'Škoda EJ575', cars: 3, vmax: 100, accel: 0.8, decks: 2 }, diesel: { unit: 'PESA 730ML', cars: 2, vmax: 75, accel: 0.7 }, fast: { unit: 'Stadler FLIRT (DMU)', cars: 4, vmax: 100, accel: 0.8 }, long: { unit: 'LTG Link carriages', cars: 6, vmax: 100, accel: 0.4 } } } };
import { prepareCountry, preparePlatforms, mergeRoutes, readPoints, readAdmin, readRoutes } from './line/skeleton-osm.mjs';
import { writePlatformFiles } from './line/skeleton-platforms.mjs';
import { prepareRegions, keepRegions, regionAt, mostOf } from './line/regions.mjs';

register();
const { encodeLine, translit } = await import('../src/sim/skeleton.ts');
/** An id from a name: the letters NFD leaves whole spelt out first (København, kobenhavn; Gießen, giessen). */
const slug = s => coreSlug(translit(s));
const { Condensed } = await import('../src/sim/condense.ts');
/** A train's long run played shorter, by the sim's rule (src/sim/condense.ts): its line's tunnels and viaducts, its
 *  calls and the stations it passes between them; null where nothing's condensed. */
const condensedFor = (stations, feats, callIdx) => {
  const calls = callIdx.map(i => stations[i].at), lo = calls[0], hi = calls[calls.length - 1], called = new Set(callIdx);
  const c = new Condensed(feats.map(([kind, , from, to]) => ({ kind, from, to })), calls, stations.filter((x, i) => !called.has(i) && x.at > lo && x.at < hi).map(x => x.at), stations[stations.length - 1].at + 1);
  return c.active ? c : null;
};

const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i < 0 ? d : args[i + 1]; };
const CCS = opt('--countries', opt('--country', 'GB')).split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
const raw = join(root, 'data/raw'), EXTRACTS = 'https://download.openstreetmap.fr/extracts/europe';

// ---------------------------------------------------------------------------------------------------------------
// the rules by country: the extract, the boundaries its regions are (the first level that holds a station, by
// admin_level), its other languages (the names searched by), the language its station signs lead with where a name carries
// two (`local`: Bodø - Bådåddjo is shown as Bodø, the whole kept to search by), and what language each region speaks where
// it differs
const RULES = {
  GB: { pbf: 'united_kingdom', levels: ['4', '5', '6'], ceremonial: true, names: ['name:cy', 'name:gd', 'name:ga', 'official_name', 'alt_name'] },
  FR: { pbf: 'france', levels: ['6'], names: ['name:en', 'name:br', 'name:eu', 'name:ca', 'name:oc'] },
  BE: { pbf: 'belgium', levels: ['6', '4'], names: ['name:en', 'name:fr', 'name:nl', 'name:de'], lang: [[/Antwerpen|Limburg|Vlaanderen|Vlaams/, 'nl-BE']] },
  NL: { pbf: 'netherlands', levels: ['4'], names: ['name:en', 'name:fy'] },
  LU: { pbf: 'luxembourg', levels: [], one: 'Luxembourg', names: ['name:en', 'name:lb', 'name:fr', 'name:de'] },
  DE: { pbf: 'germany', levels: ['5', '4'], names: ['name:en', 'name:hsb', 'name:dsb', 'name:fy', 'name:da'] },
  CH: { pbf: 'switzerland', levels: ['4'], names: ['name:en', 'name:de', 'name:fr', 'name:it', 'name:rm'], lang: [[/Genève|Vaud|Neuchâtel|Jura|Fribourg|Valais/, 'fr-CH'], [/Ticino/, 'it-CH']] },
  AT: { pbf: 'austria', levels: ['4'], names: ['name:en', 'name:sl', 'name:hr', 'name:hu'] },
  IT: { pbf: 'italy', levels: ['4'], names: ['name:en', 'name:de', 'name:fr', 'name:sl'] },
  ES: { pbf: 'spain', levels: ['6'], names: ['name:en', 'name:ca', 'name:eu', 'name:gl'] },
  DK: { pbf: 'denmark', levels: ['4'], names: ['name:en', 'name:de'] },
  PT: { pbf: 'portugal', levels: ['6'], names: ['name:en', 'name:mwl'] },
  CZ: { pbf: 'czech_republic', levels: ['6'], names: ['name:en', 'name:de', 'name:pl'] },
  PL: { pbf: 'poland', levels: ['4'], names: ['name:en', 'name:de', 'name:csb', 'name:szl'] },
  SE: { pbf: 'sweden', levels: ['4'], local: ['name:sv'], names: ['name:en', 'name:se', 'name:fi'] },
  NO: { pbf: 'norway', levels: ['4'], local: ['name:no', 'name:nb'], names: ['name:en', 'name:se', 'name:smj', 'name:nn', 'name:nb'] },
  IE: { pbf: 'ireland', levels: ['6'], names: ['name:en', 'name:ga'] },
  FI: { pbf: 'finland', levels: ['6', '4'], local: ['name:fi'], names: ['name:en', 'name:sv', 'name:se'] },
  SK: { pbf: 'slovakia', levels: ['4'], names: ['name:en', 'name:hu', 'name:de'] },
  // (OpenStreetMap France serves no extract of these four, and Geofabrik is out of this container's reach: geo2day's daily
  // country extracts, the same OpenStreetMap data)
  HU: { pbf: 'hungary', url: 'https://geo2day.com/europe/hungary.pbf', levels: ['6'], names: ['name:en', 'name:de', 'name:sk', 'name:ro', 'name:hr'] },
  SI: { pbf: 'slovenia', url: 'https://geo2day.com/europe/slovenia.pbf', levels: ['5', '6', '4'], names: ['name:en', 'name:it', 'name:hu', 'name:de'] },
  HR: { pbf: 'croatia', url: 'https://geo2day.com/europe/croatia.pbf', levels: ['6'], names: ['name:en', 'name:it', 'name:hu', 'name:sr'] },
  GR: { pbf: 'greece', url: 'https://geo2day.com/europe/greece.pbf', levels: ['5', '4'], names: ['name:en', 'name:el-Latn', 'int_name'] },
  RO: { pbf: 'romania', url: 'https://geo2day.com/europe/romania.pbf', levels: ['4'], names: ['name:en', 'name:hu', 'name:de'] },
  BG: { pbf: 'bulgaria', url: 'https://geo2day.com/europe/bulgaria.pbf', levels: ['6', '4'], names: ['name:en', 'name:bg-Latn', 'int_name'] },
  RS: { pbf: 'serbia', url: 'https://geo2day.com/europe/serbia.pbf', levels: ['6', '5', '4'], names: ['name:en', 'name:sr-Latn', 'name:hu', 'int_name'] },
  EE: { pbf: 'estonia', url: 'https://geo2day.com/europe/estonia.pbf', levels: ['6'], names: ['name:en', 'name:ru'] },
  LV: { pbf: 'latvia', url: 'https://geo2day.com/europe/latvia.pbf', levels: ['5', '6', '4'], names: ['name:en', 'name:ru'] },
  LT: { pbf: 'lithuania', url: 'https://geo2day.com/europe/lithuania.pbf', levels: ['4'], names: ['name:en', 'name:pl', 'name:ru'] },
};
for (const cc of CCS) if (!RULES[cc] || !COUNTRIES[cc]) { console.error(`no skeleton rules for ${cc} yet`); process.exit(1); }
/** The skeleton's announcements by language: {op}, {to}, {calls} and {next} filled in (from memory of each country's). */
const ANNOUNCE = {
  'en-GB': { board: 'Welcome aboard this {op} service to {to}. This train will call at {calls}.', next: 'The next station is {next}.', last: 'We will shortly be arriving at {next}, where this train terminates. Please take all your belongings with you. Thank you for travelling with {op}.', and: ' and ' },
  'fr-FR': { board: 'Bienvenue à bord de ce train {op} à destination de {to}. Il desservira {calls}.', next: 'Prochain arrêt : {next}.', last: 'Nous arrivons à {next}, terminus de ce train. Veillez à ne rien oublier à bord. Merci d\'avoir voyagé avec {op}.', and: ' et ' },
  'nl-NL': { board: 'Welkom in deze trein van {op} naar {to}. Deze trein stopt in {calls}.', next: 'De volgende halte is {next}.', last: 'We naderen {next}, waar deze trein eindigt. Vergeet uw bagage niet. Bedankt voor het reizen met {op}.', and: ' en ' },
  'de-DE': { board: 'Willkommen im {op} nach {to}. Nächste Halte: {calls}.', next: 'Nächster Halt: {next}.', last: 'Nächster Halt: {next}. Endstation. Bitte alle aussteigen.', and: ' und ' },
  'de-CH': { board: 'Willkommen im {op} nach {to}. Nächste Halte: {calls}.', next: 'Nächster Halt: {next}.', last: 'Nächster Halt: {next}. Endstation. Wir danken für Ihre Reise und wünschen einen schönen Tag.', and: ' und ' },
  'de-AT': { board: 'Herzlich willkommen im {op} nach {to}.', next: 'Nächster Halt: {next}.', last: 'In Kürze erreichen wir {next}. Dieser Zug endet hier. Bitte alle aussteigen.', and: ' und ' },
  'it-IT': { board: 'Benvenuti a bordo di questo treno {op} per {to}. Fermerà a {calls}.', next: 'Prossima fermata: {next}.', last: 'Stiamo arrivando a {next}, capolinea di questo treno. Vi invitiamo a non dimenticare i vostri bagagli. Grazie per aver viaggiato con {op}.', and: ' e ' },
  'es-ES': { board: 'Bienvenidos a bordo de este tren de {op} con destino {to}. Efectuará parada en {calls}.', next: 'Próxima estación: {next}.', last: 'Próxima estación: {next}, final de trayecto. Por favor, no olviden sus pertenencias. Gracias por viajar con {op}.', and: ' y ' },
  'pt-PT': { board: 'Bem-vindos a bordo deste comboio da {op} com destino a {to}. Este comboio efetua paragem em {calls}.', next: 'Próxima estação: {next}.', last: 'Próxima estação: {next}, término deste comboio. Não se esqueça dos seus pertences. Obrigado por viajar com a {op}.', and: ' e ' },
  'cs-CZ': { board: 'Vítáme vás ve vlaku {op} do stanice {to}. Vlak zastavuje ve stanicích {calls}.', next: 'Příští stanice: {next}.', last: 'Příští stanice: {next}, konečná. Prosíme, nezapomeňte si svá zavazadla. Děkujeme, že jste cestovali s {op}.', and: ' a ' },
  'pl-PL': { board: 'Witamy w pociągu {op} do stacji {to}. Pociąg zatrzymuje się na stacjach {calls}.', next: 'Następna stacja: {next}.', last: 'Następna stacja: {next}, stacja końcowa. Prosimy o zabranie bagażu. Dziękujemy za podróż z {op}.', and: ' i ' },
  'en-IE': { board: 'Welcome aboard this {op} service to {to}. This train will call at {calls}.', next: 'The next station is {next}.', last: 'We will shortly be arriving at {next}, where this train terminates. Please remember to take all your belongings with you. Thank you for travelling with {op}.', and: ' and ' },
  'fi-FI': { board: 'Tervetuloa {op}:n junaan, määränpää {to}. Juna pysähtyy asemilla {calls}.', next: 'Seuraava asema: {next}.', last: 'Seuraava asema: {next}, pääteasema. Muistathan ottaa matkatavarasi mukaan. Kiitos, että matkustit {op}:n kanssa.', and: ' ja ' },
  'hu-HU': { board: 'Üdvözöljük a(z) {op} {to} felé közlekedő vonatán. A vonat megáll: {calls}.', next: 'Következő állomás: {next}.', last: 'Következő állomás: {next}, a vonat végállomása. Kérjük, ne hagyják csomagjaikat a vonaton. Köszönjük, hogy a(z) {op} szolgáltatását választották.', and: ' és ' },
  'sl-SI': { board: 'Dobrodošli na vlaku {op} proti {to}. Vlak ustavlja na postajah {calls}.', next: 'Naslednja postaja: {next}.', last: 'Naslednja postaja: {next}, končna postaja. Ne pozabite svoje prtljage. Hvala, da potujete z {op}.', and: ' in ' },
  'hr-HR': { board: 'Dobro došli u vlak {op} za {to}. Vlak staje na kolodvorima {calls}.', next: 'Sljedeći kolodvor: {next}.', last: 'Sljedeći kolodvor: {next}, završni kolodvor. Ne zaboravite svoju prtljagu. Hvala što putujete s {op}.', and: ' i ' },
  'el-GR': { board: 'Καλώς ήρθατε στο τρένο της {op} για {to}. Το τρένο σταματά στους σταθμούς {calls}.', next: 'Επόμενος σταθμός: {next}.', last: 'Επόμενος σταθμός: {next}, τέρμα διαδρομής. Μην ξεχνάτε τις αποσκευές σας. Ευχαριστούμε που ταξιδέψατε με την {op}.', and: ' και ' },
  'ro-RO': { board: 'Bine ați venit în trenul {op} spre {to}. Trenul oprește în stațiile {calls}.', next: 'Următoarea stație: {next}.', last: 'Următoarea stație: {next}, ultima stație. Vă rugăm să nu uitați bagajele. Vă mulțumim că ați călătorit cu {op}.', and: ' și ' },
  'bg-BG': { board: 'Добре дошли във влака на {op} за {to}. Влакът спира на гарите {calls}.', next: 'Следваща гара: {next}.', last: 'Следваща гара: {next}, крайна гара. Моля, не забравяйте багажа си. Благодарим ви, че пътувахте с {op}.', and: ' и ' },
  'sr-RS': { board: 'Добродошли у воз {op} за {to}. Воз стаје у станицама {calls}.', next: 'Следећа станица: {next}.', last: 'Следећа станица: {next}, крајња станица. Не заборавите свој пртљаг. Хвала што путујете са {op}.', and: ' и ' },
  'et-EE': { board: 'Tere tulemast {op} rongi, mis sõidab {to}. Rong peatub {calls}.', next: 'Järgmine peatus: {next}.', last: 'Järgmine peatus: {next}, lõpp-peatus. Palun ärge unustage oma pagasit. Täname, et sõitsite {op} rongiga.', and: ' ja ' },
  'lv-LV': { board: 'Laipni lūdzam {op} vilcienā uz {to}. Vilciens pietur {calls}.', next: 'Nākamā stacija: {next}.', last: 'Nākamā stacija: {next}, galastacija. Lūdzu, neaizmirstiet savu bagāžu. Paldies, ka braucāt ar {op}.', and: ' un ' },
  'lt-LT': { board: 'Sveiki atvykę į {op} traukinį į {to}. Traukinys sustoja stotyse {calls}.', next: 'Kita stotis: {next}.', last: 'Kita stotis: {next}, galinė stotis. Nepamirškite savo bagažo. Dėkojame, kad keliavote su {op}.', and: ' ir ' },
  'sk-SK': { board: 'Vitajte vo vlaku {op} do stanice {to}. Vlak zastavuje v staniciach {calls}.', next: 'Nasledujúca stanica: {next}.', last: 'Nasledujúca stanica: {next}, konečná stanica. Nezabudnite si svoju batožinu. Ďakujeme, že cestujete s {op}.', and: ' a ' },
  'sv-SE': { board: 'Välkommen ombord på {op}s tåg mot {to}. Tåget stannar i {calls}.', next: 'Nästa station: {next}.', last: 'Nästa station: {next}, där tåget slutar. Glöm inte ditt bagage. Tack för att du reser med {op}.', and: ' och ' },
  'nb-NO': { board: 'Velkommen om bord på {op}s tog til {to}. Toget stopper på {calls}.', next: 'Neste stasjon: {next}.', last: 'Neste stasjon: {next}, endestasjon. Husk bagasjen din. Takk for at du reiste med {op}.', and: ' og ' },
  'da-DK': { board: 'Velkommen om bord på dette tog fra {op} mod {to}. Toget standser i {calls}.', next: 'Næste station er {next}.', last: 'Vi ankommer nu til {next}, hvor toget ender. Husk venligst din bagage. Tak fordi du rejste med {op}.', and: ' og ' },
};
for (const [a, b] of [['fr-BE', 'fr-FR'], ['fr-CH', 'fr-FR'], ['fr-LU', 'fr-FR'], ['nl-BE', 'nl-NL'], ['it-CH', 'it-IT']]) ANNOUNCE[a] = ANNOUNCE[b];
/** An operator OSM names in long or several languages, as passengers know it (from memory, 2026). */
/** The national and regional operators, whose tourist services run to a timetable like any other. */
const KNOWN_OPS = /(?<!\p{L})(SBB|RhB|Rhätische|MGB|Matterhorn|BLS|Vy|NSB|SJ|ÖBB|DB|SNCF|Renfe|FGC|Ferrocarrils|Trenitalia|CP|České dráhy|PKP|DSB|NS|SNCB|NMBS|CFL|VR|ZSSK|Iarnród Éireann|Irish Rail|MÁV|GYSEV|SŽ|HŽ|Hellenic Train|CFR|БДЖ|BDŽ|Srbijavoz|Србијавоз|Elron|Pasažieru vilciens|LTG)(?!\p{L})/u;
const OPERATORS = { 'NMBS/SNCB': 'SNCB', 'SNCB/NMBS': 'SNCB', 'NMBS': 'SNCB', 'Nederlandse Spoorwegen': 'NS', 'Société Nationale des Chemins de fer Luxembourgeois': 'CFL',
  'Thalys': 'Eurostar', 'Thalys International': 'Eurostar', 'Trenitalia S.p.A.': 'Trenitalia', 'Renfe Viajeros': 'Renfe', 'Renfe Operadora': 'Renfe', 'Danske Statsbaner': 'DSB',
  'Schweizerische Bundesbahnen SBB': 'SBB', 'Comboios de Portugal': 'CP', 'CP - Comboios de Portugal': 'CP', 'České dráhy, a.s.': 'České dráhy', 'ČD': 'České dráhy', 'PKP Intercity S.A.': 'PKP Intercity', 'Statens järnvägar': 'SJ', 'Vy Tog': 'Vy', 'Irish Rail': 'Iarnród Éireann', 'Iarnrod Eireann': 'Iarnród Éireann', 'VR-Yhtymä Oy': 'VR', 'VR Group': 'VR', 'Železničná spoločnosť Slovensko': 'ZSSK', 'Železničná spoločnosť Slovensko, a.s.': 'ZSSK', 'MÁV-START Zrt.': 'MÁV-START', 'MÁV Személyszállítási Zrt.': 'MÁV-START', 'Slovenske železnice, d.o.o.': 'Slovenske železnice', 'HŽ Putnički prijevoz d.o.o.': 'HŽ Putnički prijevoz', 'TRAINOSE': 'Hellenic Train', 'SNTFC CFR Călători': 'CFR Călători', 'CFR Calatori': 'CFR Călători', 'Български държавни железници': 'БДЖ', 'BDZ': 'БДЖ', 'Srbija Voz': 'Србијавоз', 'Srbijavoz': 'Србијавоз', 'AS Pasažieru vilciens': 'Pasažieru vilciens', 'LTG Link, UAB': 'LTG Link', 'ΤΡΑΙΝΟΣΕ': 'Hellenic Train', 'NSB': 'Vy', 'Norges Statsbaner': 'Vy', 'SBB CFF FFS': 'SBB', 'ÖBB-Personenverkehr AG': 'ÖBB', 'ÖBB Personenverkehr': 'ÖBB', 'Österreichische Bundesbahnen': 'ÖBB',
  'DB Regio AG': 'DB Regio', 'DB Fernverkehr AG': 'DB Fernverkehr', 'SNCF Voyageurs': 'SNCF', 'Rhätische Bahn': 'RhB', 'Rhaetian Railway': 'RhB', 'Matterhorn Gotthard Bahn': 'MGB' };
/** Those that run the track, never the trains: the brand, or the country's operator, instead. */
const INFRA = /^(Infraestruturas de Portugal|Správa železnic|PKP Polskie Linie Kolejowe( S\.A\.)?|PKP PLK|Trafikverket|Bane NOR|Network Rail|DB (InfraGO|Netz)( AG)?|DB InfraGO AG|SNCF Réseau|Infrabel|ProRail|RFI|Rete Ferroviaria Italiana|Adif|Banedanmark|ÖBB-Infrastruktur( AG)?|CFL Infrastructure)$/i;

// ---------------------------------------------------------------------------------------------------------------
// the extracts, cut
for (const cc of CCS) {
  const pbf = join(raw, 'pbf', `${RULES[cc].pbf}-latest.osm.pbf`);
  if (!existsSync(pbf) || args.includes('--fetch')) {
    mkdirSync(join(raw, 'pbf'), { recursive: true });
    console.log(`${cc}: downloading ${RULES[cc].pbf}-latest.osm.pbf`);
    execFileSync('curl', ['-s', '-f', '-L', '--retry', '4', '-o', `${pbf}.part`, RULES[cc].url ?? `${EXTRACTS}/${RULES[cc].pbf}-latest.osm.pbf`], { stdio: 'inherit' }); renameSync(`${pbf}.part`, pbf);
  }
  const R = RULES[cc];
  prepareCountry(cc, pbf, join(raw, 'skeleton', cc.toLowerCase()), t => (t.admin_level === '2' && t['ISO3166-1'] === cc) || R.levels.includes(t.admin_level) || (R.ceremonial && t.boundary === 'ceremonial') || (R.one && t.admin_level === '6'), args.includes('--fetch'));
  preparePlatforms(cc, pbf, join(raw, 'skeleton', cc.toLowerCase()), args.includes('--fetch'));
  // (France's régions for its TER names, and their small copy put in the shared raw store for any session's tools)
  if (cc === 'FR') { prepareRegions(cc, pbf, join(raw, 'skeleton', 'fr'), 4, args.includes('--fetch')); await keepRegions(cc, join(raw, 'skeleton', 'fr'), 4); }
}
if (args.includes('--cut')) process.exit(0);   // (only cut the extracts)

const M = 111320, r5 = v => Math.round(v * 1e5) / 1e5;
const dist = (a, b) => Math.hypot((b[0] - a[0]) * M, (b[1] - a[1]) * M * Math.cos(a[0] * Math.PI / 180));

// ---------------------------------------------------------------------------------------------------------------
// polygons, for which country and region a station is in: each ring's edges in bands of latitude, so a point is tested
// against the few edges its band holds
const BAND = 0.02;
function polygonOf(f) {
  const g = f.geometry, polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  const bands = new Map(); let w = 180, s = 90, e = -180, n = -90;
  for (const poly of polys) for (const ring of poly) for (let i = 1; i < ring.length; i++) {
    const [ax, ay] = ring[i - 1], [bx, by] = ring[i];
    w = Math.min(w, ax); e = Math.max(e, ax); s = Math.min(s, ay); n = Math.max(n, ay);
    for (let k = Math.floor(Math.min(ay, by) / BAND); k <= Math.floor(Math.max(ay, by) / BAND); k++) (bands.get(k) ?? bands.set(k, []).get(k)).push([ax, ay, bx, by]);
  }
  return { tags: f.properties, box: [w, s, e, n], bands };
}
const inPoly = (P, lat, lon) => {
  if (lon < P.box[0] || lon > P.box[2] || lat < P.box[1] || lat > P.box[3]) return false;
  let c = false; for (const [ax, ay, bx, by] of P.bands.get(Math.floor(lat / BAND)) ?? []) if ((ay > lat) !== (by > lat) && lon < (bx - ax) * (lat - ay) / (by - ay) + ax) c = !c;
  return c;
};

// ---------------------------------------------------------------------------------------------------------------
// 1. the stations and their regions
const net = JSON.parse(readFileSync(join(root, 'src/data/network/network.json'), 'utf8'));
const NOT_TRAINS = ['subway', 'light_rail', 'monorail', 'funicular', 'miniature', 'tram'];
const STATION = {
  GB: t => (t['ref:crs'] || /National Rail|NI Railways|Translink/i.test(`${t.network ?? ''};${t.operator ?? ''}`)),
  any: t => !(t.subway === 'yes' && t.train !== 'yes') && !(t.light_rail === 'yes' && t.train !== 'yes') && !(t.tram === 'yes' && t.train !== 'yes') && t.funicular !== 'yes',
};
const isStation = (cc, t) => (STATION[cc] ?? STATION.any)(t) && /^(station|halt)$/.test(t.railway ?? '') && !NOT_TRAINS.includes(t.station) && t['railway:preserved'] !== 'yes'
  && t.usage !== 'tourism' && !t.disused && t.name;
/** A region's id from its name, short: its first language's part, without the kind of region (Regierungsbezirk
 *  Stuttgart is de-stuttgart, Région de Bruxelles-Capitale - Brussels Hoofdstedelijk Gewest be-bruxelles-capitale). */
const regionSlug = n => slug(n.split(/ [-–\/] | \/ |\//)[0].replace(/^(Regierungsbezirk|Région de|Région|Region|Provincia di|Provincia de|Province de|Province|Provincie|Kanton|Canton|Département de la|Département de|Département|Land)\s+/i, '')) || slug(n);
const builtRegionByName = new Map(Object.entries(net.regions).map(([id, r]) => [r.name, id]));
const builtPlaces = Object.entries(net.places);
const stations = [], byId = new Map(), usedIds = new Set(Object.keys(net.places)), seenOsm = new Set();
const settlements = [], countryOfRegion = new Map(), regionLang = new Map();
const centre = g => {
  if (g.type === 'Point') return [g.coordinates[1], g.coordinates[0]];
  const pts = g.type === 'LineString' ? g.coordinates : g.type === 'Polygon' ? g.coordinates[0] : g.type === 'MultiPolygon' ? g.coordinates[0][0] : [];
  if (!pts.length) return null; let a = 0, b = 0; for (const [x, y] of pts) { a += y; b += x; } return [a / pts.length, b / pts.length];
};
for (const cc of CCS) {
  const R = RULES[cc], dir = join(raw, 'skeleton', cc.toLowerCase()), country = COUNTRIES[cc];
  const polys = readAdmin(dir).filter(f => f.properties['@type'] === 'relation').map(polygonOf);
  const nation = polys.filter(p => p.tags.admin_level === '2' && p.tags['ISO3166-1'] === cc);
  // (of two boundaries at one level holding it, the smaller: Greater Manchester's combined authority, not North West England)
  const area = p => (p.box[2] - p.box[0]) * (p.box[3] - p.box[1]);
  const at = (lvl, lat, lon) => polys.filter(p => p.tags.admin_level === lvl && p.tags.boundary === 'administrative' && p.tags.name && inPoly(p, lat, lon)).sort((a, b) => area(a) - area(b))[0]?.tags.name;
  // the region by rule: Great Britain's as before (in England the ceremonial county, else the combined authority, else
  // the county; in Wales and Scotland the principal or council area; Northern Ireland as one); elsewhere the first of
  // the country's levels that holds it
  const regionName = (lat, lon) => {
    if (R.one) return R.one;
    if (cc === 'GB') {
      const n4 = at('4', lat, lon) ?? '', l6 = at('6', lat, lon);
      if (/Northern Ireland/.test(n4)) return 'Northern Ireland';
      if (/Wales|Scotland|Alba/.test(n4)) return l6 ?? n4.replace(/^.*\/ */, '');
      const cer = polys.find(p => p.tags.boundary === 'ceremonial' && p.tags.name && inPoly(p, lat, lon))?.tags.name;
      if (cer) return cer.replace(/ \(Ceremonial\)$/i, '');
      return at('5', lat, lon) ?? l6 ?? (n4 || null);
    }
    for (const l of R.levels) { const n = at(l, lat, lon); if (n) return n; }
    return null;
  };
  const regional = polys.filter(p => p.tags.boundary === 'administrative' && (R.one ? p.tags.admin_level === '6' : R.levels.includes(p.tags.admin_level)) && (!p.tags['ISO3166-2'] || p.tags['ISO3166-2'].startsWith(`${cc}-`)));
  const feats = readPoints(dir);
  let n0 = stations.length;
  const mine = [];
  for (const f of feats) {
    const t = f.properties, key = `${t['@type']}/${t['@id']}`;
    if (t.place && t['@type'] === 'node') { const [lat, lon] = centre(f.geometry); settlements.push({ kind: t.place, lat, lon, pop: parseInt(String(t.population ?? '').replace(/[, ]/g, ''), 10) || 0, name: t.name, en: t['name:en'], local: R.names.filter(k => /^name:/.test(k)).map(k => t[k]).filter(Boolean) }); continue; }
    if (!t.railway || !isStation(cc, t) || seenOsm.has(key)) continue;
    const c = centre(f.geometry); if (!c) continue;
    // in the country: inside its national boundary, else (a boundary the extract can't close, as the Netherlands' with
    // its islands in the Caribbean) inside one of the regions its rule reads
    if (nation.length ? !nation.some(p => inPoly(p, c[0], c[1])) : !regional.some(p => inPoly(p, c[0], c[1]))) continue;
    mine.push([key, t, c]);
  }
  for (const [key, t0, [lat, lon]] of mine.sort((a, b) => a[0].localeCompare(b[0]))) {
    // a name in two languages (Norwegian and Sámi, "Bodø - Bådåddjo") shown in the one the signs lead with
    const lead = (R.local ?? []).map(k => t0[k]).find(n => n && n !== t0.name && t0.name.startsWith(n) && /^\s*[-–/]\s*\S/.test(t0.name.slice(n.length)));
    const t = lead ? { ...t0, name: lead, whole: t0.name } : t0;
    const rname = regionName(lat, lon) ?? (cc === 'GB' ? 'England' : country && cc);
    const region = builtRegionByName.get(rname) ?? (cc === 'GB' ? slug(rname) : `${cc.toLowerCase()}-${regionSlug(rname)}`);
    countryOfRegion.set(region, cc);
    regionLang.set(region, (R.lang ?? []).find(([re]) => re.test(rname))?.[1] ?? country.lang);
    // a built place: within 150 m, or 400 m with a name one contains the other of
    const sn = slug(t.name), b = builtPlaces.find(([id, p]) => { const d = dist([lat, lon], [p.lat, p.lon]), bn = slug(p.name); return net.regions[p.region] && p.kind === 'station' && (d < 150 || (d < 400 && (sn.includes(bn) || bn.includes(sn) || sn.includes(id)))); });
    let id = b?.[0];
    if (!id) {
      id = sn;
      if (usedIds.has(id)) id = `${sn}-${slug(t['ref:crs'] ?? rname)}`;
      for (let k = 2; usedIds.has(id); k++) id = `${sn}-${slug(rname)}-${k}`;
      usedIds.add(id);
    }
    if (byId.has(id)) continue;
    const alt = [...new Set([...R.names, 'whole'].map(k => t[k]).filter(nm => nm && nm !== t.name).flatMap(nm => nm.split(';').map(x => x.trim())))];
    const ele = Number.parseFloat(String(t.ele ?? '').replace(',', '.'));
    const s = { id, built: !!b, name: b ? b[1].name : t.name, lat: r5(lat), lon: r5(lon), region: b ? b[1].region : region, regionName: b ? net.regions[b[1].region].name : rname, cc, area: region, areaName: rname,
      code: t['ref:crs'] ?? '', alt, osm: key, keyName: sn, ...(Number.isFinite(ele) && ele > -500 && ele < 5000 ? { ele: Math.round(ele) } : {}),
      // which of two close stations stands for both: a built one, then the main line's (station=train), one with a
      // national code, a station before a halt, the shorter name
      rank: (b ? 1e6 : 0) + (t.station === 'train' ? 1e5 : 0) + (t['ref:crs'] || t.uic_ref ? 1e4 : 0) + (t.railway === 'station' ? 1e3 : 0) - t.name.length };
    stations.push(s); byId.set(id, s); seenOsm.add(key);
  }
  console.log(`${cc}: ${stations.length - n0} stations, ${polys.length} boundaries`);
}
// a station outside every region's boundary (Ryde Pier Head, out on its pier): the region of the nearest that isn't
for (const s of stations.filter(x => (x.regionName === x.cc || ['England', 'Wales', 'Scotland'].includes(x.regionName)) && !x.built)) {
  const n = stations.filter(x => x.cc === s.cc && x.regionName !== x.cc && !['England', 'Wales', 'Scotland'].includes(x.regionName)).sort((a, b) => dist([s.lat, s.lon], [a.lat, a.lon]) - dist([s.lat, s.lon], [b.lat, b.lon]))[0];
  if (n) { s.region = n.region; s.regionName = n.regionName; }
}
// close pairs and duplicates, by the built places' rule: a station within 150 m of another, or 400 m with a name one
// contains the other of (Gare de Lyon's three nodes; Paris Austerlitz and Paris Austerlitz RER), or a station named only
// for what it is, is that one. And one station, one place: OSM maps some twice (a station node and its Elizabeth line
// node, a copy left behind), so two within 400 m are one when they share a code, or a name, or one's other names hold
// the other's ("London Paddington", also "Paddington"); the one that knows both names is kept. Two stations whose names
// only overlap stay two (Catford and Catford Bridge, the St Budeaux pair: different lines' stations side by side)
{
  const keep = [], kg = new Map(), KG = 0.01, merged = [];
  // (a station named only for what it is, as Frankfurt's and Munich's "Hauptbahnhof (tief)", is the named one beside it)
  const sameName = (a, b) => (a.code && a.code === b.code) || a.name === b.name || a.alt.includes(b.name) || b.alt.includes(a.name);
  const generic = x => /^(hauptbahnhof|hbf|bahnhof|bf|gare|station|stazione|estacion|centraal|centrale|central)$/.test(slug(x.name.replace(/\(.*?\)/g, '')).replace(/-/g, ''));
  for (const s of [...stations].sort((a, b) => b.rank - a.rank + (generic(a) ? 1e7 : 0) - (generic(b) ? 1e7 : 0) || a.osm.localeCompare(b.osm))) {
    const i0 = Math.floor(s.lat / KG), j0 = Math.floor(s.lon / KG);
    let twin = null;
    for (let i = i0 - 1; i <= i0 + 1 && !twin; i++) for (let j = j0 - 1; j <= j0 + 1 && !twin; j++) for (const k of kg.get(`${i},${j}`) ?? []) {
      const d = dist([s.lat, s.lon], [k.lat, k.lon]); if (d < 150 || (d < 400 && (k.keyName.includes(s.keyName) || s.keyName.includes(k.keyName) || generic(s) || generic(k) || sameName(s, k)))) { twin = k; break; }
    }
    // (of two names one contains, the shorter stands for both: München Hbf, not München Hbf Gleis 5-10; of two the same
    // station, the one knowing both names)
    if (twin && !twin.built && ((twin.keyName !== s.keyName && twin.keyName.includes(s.keyName) && !sameName(s, twin)) || (sameName(s, twin) && s.alt.includes(twin.name) && !twin.alt.includes(s.name)))) {
      merged.push([twin.id, s.id]);
      keep[keep.indexOf(twin)] = s; const l = kg.get(`${Math.floor(twin.lat / KG)},${Math.floor(twin.lon / KG)}`); l[l.indexOf(twin)] = s; continue;
    }
    if (twin && !(s.built && twin.built)) { merged.push([s.id, twin.id]); continue; }
    keep.push(s); const key = `${i0},${j0}`; (kg.get(key) ?? kg.set(key, []).get(key)).push(s);
  }
  const gone = new Set(merged.map(m => m[0]));
  for (let i = stations.length - 1; i >= 0; i--) if (gone.has(stations[i].id)) { byId.delete(stations[i].id); stations.splice(i, 1); }
  console.log(`${merged.length} close pairs and duplicates merged`);
}
console.log(`${stations.length} stations (${stations.filter(s => s.built).length} built already)`);
// the settlement round each station, a size hint for the town the scenery draws: OSM's nearest place node (city or
// town within 4 km, suburb, village or hamlet within 1.5 km, the biggest kind first) and its population where tagged
const KINDS = ['city', 'town', 'suburb', 'village', 'hamlet'], REACH = { city: 4000, town: 4000, suburb: 1500, village: 1500, hamlet: 1500 };
const SG = 0.05, sgrid = new Map();
for (const p of settlements) { const key = `${Math.floor(p.lat / SG)},${Math.floor(p.lon / SG)}`; (sgrid.get(key) ?? sgrid.set(key, []).get(key)).push(p); }
const settlementOf = (lat, lon) => {
  const i0 = Math.floor(lat / SG), j0 = Math.floor(lon / SG), near = [];
  for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) for (const p of sgrid.get(`${i},${j}`) ?? []) { const d = dist([lat, lon], [p.lat, p.lon]); if (d <= REACH[p.kind]) near.push([p, d]); }
  // the biggest kind in reach, the nearest of that kind
  near.sort((a, b) => KINDS.indexOf(a[0].kind) - KINDS.indexOf(b[0].kind) || a[1] - b[1]);
  return near[0]?.[0] ?? null;
};
const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
let english = 0;
for (const s of stations) {
  const p = settlementOf(s.lat, s.lon);
  // (the population to two figures: a size hint)
  const pop = p?.pop ? Number(p.pop.toPrecision(2)) : 0;
  s.settlement = p ? (pop ? [p.kind, pop] : [p.kind]) : null;
  // the town's English name in the station's (Köln Hbf, Cologne Hbf; Bruxelles-Central, Brussels-Central), where the
  // station has none of its own and its town's differs: searched by, never shown
  if (s.cc === 'GB' || !p?.en || s.alt.length && s.alt.some(a => a === s.name.replace(p.name, p.en))) continue;
  for (const local of [p.name, ...p.local].filter(n => n && n !== p.en)) {
    const re = new RegExp(`(^|[^\\p{L}])${escRe(local)}(?=$|[^\\p{L}])`, 'u');
    for (const nm of [s.name, ...s.alt]) if (re.test(nm)) { const e = nm.replace(re, `$1${p.en}`); if (!s.alt.includes(e) && e !== s.name) { s.alt.push(e); english++; } }
    if (english && s.alt.some(a => a.includes(p.en))) break;
  }
}
console.log(`${settlements.length} settlements; ${stations.filter(s => s.settlement).length} stations with one; ${english} English names by their town's`);
// a grid of stations, for matching stops and the stations a line runs through
const G = 0.01, grid = new Map();
for (const s of stations) { const k = `${Math.floor(s.lat / G)},${Math.floor(s.lon / G)}`; (grid.get(k) ?? grid.set(k, []).get(k)).push(s); }
const near = (lat, lon, r) => {
  const out = [], i0 = Math.floor(lat / G), j0 = Math.floor(lon / G), n = Math.ceil(r / (G * M * 0.6));
  for (let i = i0 - n; i <= i0 + n; i++) for (let j = j0 - n; j <= j0 + n; j++) for (const s of grid.get(`${i},${j}`) ?? []) { const d = dist([lat, lon], [s.lat, s.lon]); if (d <= r) out.push([s, d]); }
  return out.sort((a, b) => a[1] - b[1]);
};

// ---------------------------------------------------------------------------------------------------------------
// 2. the lines
const routesFile = join(raw, 'skeleton', `routes-${CCS.map(c => c.toLowerCase()).sort().join('-')}.opl`);
mergeRoutes(CCS.map(cc => join(raw, 'skeleton', cc.toLowerCase())), routesFile);
const { rels: rels0, ways, nodes } = await readRoutes(routesFile);
const rels2 = rels0.filter(r => r.tags.route === 'train' && r.tags.type === 'route').sort((a, b) => a.id - b.id);
console.log(`${rels2.length} route relations, ${ways.size} ways, ${nodes.size} member nodes`);

const mph = v => { if (!v) return null; const m = String(v).match(/^(\d+(?:\.\d+)?)\s*(mph)?/); if (!m) return null; return m[2] ? +m[1] : Math.round(+m[1] / 1.609); };
const wired = t => t.electrified === undefined ? null : !['no', 'none'].includes(t.electrified);

/** A stop's station: one of that name within 1.5 km, else the nearest within 400 m. */
function stationOf(lat, lon, name) {
  const cands = near(lat, lon, 1500), sn = name && slug(name.replace(/\b(platform|platforms|quai|gleis|bahnsteig|spoor|binario|vía|via) .*$/i, ''));
  return (sn && cands.find(([s]) => s.keyName === sn || slug(s.name) === sn || sn.startsWith(s.keyName) || s.keyName.startsWith(sn))?.[0]) ?? cands.find(([, d]) => d <= 400)?.[0] ?? null;
}

/** A relation's member ways as a graph of nodes: neighbours with the metres and the way between. */
function graphOf(rel) {
  const adj = new Map(), pos = new Map();
  for (const m of rel.members) {
    if (m.type !== 'way' || /platform|stop/.test(m.role ?? '')) continue;
    const w = ways.get(m.ref); if (!w?.geometry || !w.nodes) continue;
    for (let i = 0; i < w.nodes.length; i++) {
      pos.set(w.nodes[i], [w.geometry[2 * i], w.geometry[2 * i + 1]]);
      if (i) { const a = w.nodes[i - 1], b = w.nodes[i], d = dist(pos.get(a), pos.get(b));
        (adj.get(a) ?? adj.set(a, []).get(a)).push([b, d, w.id]); (adj.get(b) ?? adj.set(b, []).get(b)).push([a, d, w.id]); }
    }
  }
  return { adj, pos };
}
/** The shortest way between two nodes of the graph: [node, way it came by] in order, or null. */
function shortest(g, from, to) {
  if (from === to) return [[from, null]];
  const best = new Map([[from, 0]]), prev = new Map(), heap = [[0, from]];
  const push = x => { heap.push(x); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= x[0]) break; heap[i] = heap[p]; i = p; } heap[i] = x; };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < (m === i ? last[0] : heap[m][0])) m = l; if (r < heap.length && heap[r][0] < (m === i ? last[0] : heap[m][0])) m = r; if (m === i) break; heap[i] = heap[m]; i = m; } heap[i] = last; } return top; };
  while (heap.length) {
    const [d, n] = pop(); if (d > (best.get(n) ?? Infinity)) continue;
    if (n === to) break;
    for (const [m, w, way] of g.adj.get(n) ?? []) { const e = d + w; if (e < (best.get(m) ?? Infinity)) { best.set(m, e); prev.set(m, [n, way]); push([e, m]); } }
  }
  if (!prev.has(to)) return null;
  const out = []; let n = to; while (n !== from) { const [p, way] = prev.get(n); out.unshift([n, way]); n = p; } out.unshift([from, null]);
  return out;
}
const nearestNode = (g, lat, lon) => { let b = null, bd = Infinity; for (const [n, p] of g.pos) { const d = dist([lat, lon], p); if (d < bd) { bd = d; b = n; } } return bd < 800 ? b : null; };

/** The stations along a relation's ways (within 60 m of its nodes, and the stops it does have, wherever they stand by
 *  it), in order along the way between the two furthest apart. */
function lineStations(g, have = []) {
  const found = new Set(have);
  // (every node: a terminus a few dozen metres off the line, Ljubljana, is one of the ends)
  for (const p of g.pos.values()) for (const [s] of near(p[0], p[1], 60)) found.add(s);
  const st = [...found]; if (st.length < 2) return [];
  let a = st[0], b = st[1], far = -1;
  for (const x of st) for (const y of st) { const d = dist([x.lat, x.lon], [y.lat, y.lon]); if (d > far) { far = d; a = x; b = y; } }
  // the west or north end first, so the same line always comes out the same way round
  if (a.lon > b.lon) [a, b] = [b, a];
  const na = nearestNode(g, a.lat, a.lon), nb = nearestNode(g, b.lat, b.lon), path = na && nb ? shortest(g, na, nb) : null;
  if (!path) return [];
  const at = new Map(); let sAt = 0;
  const own = new Map(have.map(s => [s, [Infinity, 0]]));
  path.forEach(([n], i) => {
    const p = g.pos.get(n); if (i) sAt += dist(g.pos.get(path[i - 1][0]), p);
    for (const [s] of near(p[0], p[1], 60)) if (!at.has(s)) at.set(s, sAt);
    for (const [s, o] of own) { const d = dist([s.lat, s.lon], p); if (d < o[0]) own.set(s, [d, sAt]); }
  });
  for (const [s, [d, sA]] of own) if (!at.has(s) && d < 800) at.set(s, sA);
  return [...at.entries()].sort((x, y) => x[1] - y[1]).map(([s]) => s);
}
/** Douglas-Peucker in metres, keeping the indices asked. */
function simplify(pts, tol, keepIdx) {
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1; for (const i of keepIdx) keep[i] = 1;
  const k = Math.cos(pts[0][0] * Math.PI / 180), xy = pts.map(([a, b]) => [b * M * k, a * M]);
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); if (b - a < 2) continue;
    const [ax, ay] = xy[a], [bx, by] = xy[b], dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
    let far = -1, at = -1;
    for (let i = a + 1; i < b; i++) { const [px, py] = xy[i], t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2)), d = Math.hypot(px - ax - t * dx, py - ay - t * dy); if (d > far || keep[i]) { if (keep[i]) { far = Infinity; at = i; break; } far = d; at = i; } }
    if (far > tol) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return keep;
}
/** Runs of a value along the line: [chainage, value] where it changes, a run shorter than `min` m taking the one before. */
function runs(vals, ss, min) {
  const out = [];
  for (let i = 0; i < vals.length; i++) { const v = vals[i]; if (v === null || v === undefined) continue; if (!out.length || out[out.length - 1][1] !== v) out.push([Math.round(ss[i]), v]); }
  if (!out.length) return out;
  out[0][0] = 0;
  return out.filter((r, i) => i === 0 || i === out.length - 1 || out[i + 1][0] - r[0] >= min || r[1] === out[i - 1][1]).filter((r, i, a) => i === 0 || r[1] !== a[i - 1][1]);
}

// the line's type: high speed, intercity or regional, from the relation's service and the trains' names
// (highspeed=yes or a TGV network is high speed, an international service long; a TER, Transilien or service=regional
// stays regional however far it runs, never promoted by the distance rule below: cities' finding, 7 December)
const kindOf = t => {
  const net = t.network ?? '', s = `${t.name ?? ''} ${t.brand ?? ''} ${t.operator ?? ''} ${t.ref ?? ''} ${net}`;
  if (t.highspeed === 'yes' || /\bTGV\b/.test(net)) return 'fast';
  if (/\bTER\b|Transilien/.test(`${net} ${t.brand ?? ''} ${t.name ?? ''}`) || t.service === 'regional') return 'regional!';
  if (/international/.test(t.service ?? '')) return 'long';
  if (/high_speed/.test(t.service ?? '') || /Pendolino|Avanti|Azuma|LNER|Lumo|\bTGV|inOui|OUIGO|\bICE\b|Eurostar|Thalys|Railjet|\bRJX?\b|Frecciarossa|Frecciargento|Italo|\bAVE\b|Avlo|Iryo|Lyria/i.test(s)) return 'fast';
  if (/long_distance|night/.test(t.service ?? '') || /Intercity|InterCity|Intercités|EuroCity|EuroNight|Nightjet|CrossCountry|Caledonian Sleeper|Night Riviera|TransPennine|\bI[CR]N?\b|\bE[CN]\b|InterRegio|Frecciabianca|Alvia|Euromed|Snälltåget/i.test(s)) return 'long';
  return 'regional';
};
// a sleeper (a night train over a long way: the Caledonian Sleeper, a Nightjet or EuroNight, the Intercités de nuit, the
// night train to Narvik), by its tags or its name; it runs once a night, its times true, to arrive in the morning. A
// short night line (the Dutch Nachtnet) runs through the small hours instead.
const SLEEPER = /Sleeper|Nightjet|EuroNight|Night Riviera|Intercités de nuit|Nattåg|Nattog|Nachtzug|nocny|Juna PYO|^(?:NJ|EN)\b/i;
// (France's ICN is the Intercités de nuit; Croatia's is a tilting train by day)
const nightOf = (t, total, cc) => (t.by_night === 'only' || (cc === 'FR' && /^ICN\b/.test(`${t.name ?? ''} ${t.ref ?? ''}`)) || SLEEPER.test(`${t.name ?? ''}|${t.description ?? ''}|${t.brand ?? ''}|${t.operator ?? ''}`) || SLEEPER.test(t.ref ?? '')
  || /night/.test(t.service ?? '') ? (total >= 250_000 || !/night/.test(t.service ?? '') || t.by_night === 'only' ? 'sleeper' : 'night') : null);
/** A sleeper leaves once a night to arrive about half past seven (between 18:00 and 23:45), a little either side by its id. */
const sleeperDep = (run, pid) => { const d = (((7 * 60 + 30 - run) % 1440) + 1440) % 1440, t = d < 12 * 60 ? 23 * 60 + 45 : Math.min(23 * 60 + 45, Math.max(18 * 60, d)), m = Math.max(18 * 60, t - (hash(pid) % 25)); return { hours: [Math.floor(m / 60), Math.floor(m / 60)], minutes: [m % 60] }; };
// who runs it: OSM's operator as it is now (an infrastructure manager named as operator gives way to the brand); a
// national operator's fast and intercity trains under their own names (SNCF's TGV INOUI, OUIGO and Intercités, DB's
// Fernverkehr)
const LEGAL = /,?\s+(GmbH|AG|S\.?p\.?A\.?|S\.?A\.?|B\.?V\.?|N\.?V\.?|Ltd\.?|plc|A\/S|SE|mbH)$/i;
const opOf = (t, kind, cc) => {
  const o0 = [t.operator, t.brand].map(x => x?.split(';')[0].trim()).find(x => x && !INFRA.test(x));
  if (!o0) return cc === 'GB' ? 'National Rail' : COUNTRIES[cc].operator;
  // as passengers know it: without its company's legal form, a national operator's regional arms as one (DB Regio NRW)
  const o1 = OPERATORS[o0] ?? o0.replace(LEGAL, ''), o = OPERATORS[o1] ?? (/^DB Regio\b/.test(o1) ? 'DB Regio' : /^Soci[ée]t[ée] Nationale des Chemins de fer Luxembourgeois$/i.test(o1) ? 'CFL' : o1);
  if (kind !== 'regional' && /^SNCF$/i.test(o)) return /ouigo/i.test(`${t.brand} ${t.name}`) ? 'OUIGO' : kind === 'fast' ? 'TGV INOUI' : 'Intercités';
  if (kind !== 'regional' && /^(DB|Deutsche Bahn)$/i.test(o)) return 'DB Fernverkehr';
  if (kind === 'regional' && /^SNCF$/i.test(o)) return 'TER';
  return OPERATOR_NOW[o] ?? o;
};
// a French regional train is the TER of the région holding most of its stops (ties to its first stop's; OSM's network
// tag is left be: Narbonne to Avignon is Occitanie's though tagged Provence-Alpes-Côte d'Azur's), one rule with the
// built lines (tools/line/regions.mjs)
const frRegion = existsSync(join(raw, 'skeleton', 'fr', 'regions-4.geojsonseq')) ? regionAt(join(raw, 'skeleton', 'fr'), 4) : null;
// (Île-de-France's are Transilien: SNCF runs no TER of its own there)
const terOf = (op, stops) => (op === 'TER' && frRegion ? (r => (!r ? op : r === 'Île-de-France' ? 'Transilien' : `TER ${r}`))(mostOf(frRegion, stops.filter(s => s.cc === 'FR').map(s => [s.lat, s.lon]))) : op);
/** When a pattern's trains leave: a sleeper once a night, a night line hourly through the small hours, any other at set
 *  minutes past each hour through the day, the last in by half past midnight. */
const timesFor = (night, every, pid, run, kind) => {
  if (night === 'sleeper') return sleeperDep(run, pid);
  const off = hash(pid) % every, minutes = []; for (let m = off; m < 60; m += every) minutes.push(m);
  // (the last train of the day in by half past midnight, as real last trains are: the night is the sleepers')
  const [h0, h1] = night === 'night' ? [0, 5] : kind === 'regional' ? [6, 23] : [7, 21];
  return { minutes, hours: night === 'night' ? [h0, h1] : [h0, Math.max(h0, Math.min(h1, Math.floor((24 * 60 + 30 - (run || 0) - minutes[minutes.length - 1]) / 60)))] };
};
/** A short sleeper (Prague to Vienna, four hours at line speed) takes the night as real ones do, easing along and
 *  standing at its calls: its calls spread in proportion to about seven hours (a little either side by its id), so it
 *  leaves late and arrives at dawn. */
const padSleeper = (calls, pid) => {
  const run = calls[calls.length - 1][1], want = 400 + (hash(`${pid}:pad`) % 50); if (!(run > 0) || run >= want) return;
  const f = want / run; let prev = 0;
  for (let k = 1; k < calls.length; k++) { const c = calls[k], arr = Math.max(prev + 1, Math.round(c[1] * f)), dep = c[2] < 0 ? -1 : Math.max(arr, Math.round(c[2] * f)); c[1] = arr; c[2] = dep; prev = dep < 0 ? arr : dep; }
};
/** The generic sleeper's coaches, until a particular one is drawn (its running the country's intercity unit's). */
const SLEEPER_UNIT = { unit: 'Sleeper coaches', cars: 12 };
/** The least ride a sleeper sells, minutes: no short hops on a night train. */
const SLEEPER_MIN_RIDE = 120;
const intervalOf = t => { const v = t.interval; if (!v) return null; const m = String(v).match(/^(?:(\d+):)?(\d+)/); if (!m) return null; const n = m[1] !== undefined ? +m[1] * 60 + +m[2] : +m[2]; return n >= 10 && n <= 120 ? n : null; };

const lines = new Map(), patterns = [], operators = {}, units = {}, skipped = { stops: 0, built: 0, tourism: 0, track: 0 };
const builtPaths = Object.values(net.corridors).flatMap(c => Object.values(c.paths).map(p => p.stations));
const withinBuilt = st => builtPaths.some(b => { let k = -1; return st.every(s => { const j = b.indexOf(s, k + 1); k = j; return j >= 0; }); });
let gaps = 0, lineRels = 0, done = 0;
for (const rel of rels2) {
  if (++done % 500 === 0) console.log(`relations ${done}/${rels2.length}`);
  const t = rel.tags ?? {};
  // (a heritage line, by its service, or a steam, museum or park railway by its name or operator; a tourist service that
  // runs to a timetable, with a line number or by a national or regional operator, stays: the Flåm line, the Bernina Express)
  const named = `${t.name ?? ''} ${t.operator ?? ''} ${t.network ?? ''}`;
  const timetabled = /^[A-Z]{1,3} ?\d{1,3}$/.test(t.ref ?? '') || KNOWN_OPS.test(t.operator ?? '');
  if (t.disused || t.state === 'proposed' || /heritage/.test(t.service ?? '') || (/tourism/.test(t.service ?? '') && !timetabled) || t['railway:preserved'] === 'yes'
    || /Stoomtrein|Stoomtram|Museum|Muze|Dampf|historique|touristique|Heritage|Steam|Parkeisenbahn|Liliput|Park-?Express|Feldbahn/i.test(named)) { skipped.tourism++; continue; }
  // the stops, as stations, in order
  const stopM = rel.members.filter(m => /^stop/.test(m.role ?? '') && m.type === 'node');
  const platM = rel.members.filter(m => /^platform/.test(m.role ?? ''));
  const pts = (stopM.length >= 2 ? stopM : platM).map(m => {
    if (m.type === 'node') { const n = nodes.get(m.ref); return n && { lat: n.lat, lon: n.lon, name: n.tags?.name }; }
    const w = ways.get(m.ref); if (!w?.geometry?.length) return null; const g = w.geometry, n = g.length / 2; let a = 0, b = 0; for (let i = 0; i < n; i++) { a += g[2 * i]; b += g[2 * i + 1]; } return { lat: a / n, lon: b / n, name: w.tags?.name };
  }).filter(Boolean);
  const stops0 = [];
  for (const p of pts) { const s = stationOf(p.lat, p.lon, p.name); if (s && stops0[stops0.length - 1] !== s && !stops0.includes(s)) stops0.push(s); }
  const g = graphOf(rel); if (g.pos.size < 2) { skipped.track++; continue; }
  // a relation of a line with no stops, or only one matched (the Cumbrian Coast Line; Ljubljana to Novo mesto, mapped with
  // one stop): every station along its ways, from the two furthest apart, both ways
  let variants = [stops0];
  if (stops0.length < 2) { const all = lineStations(g, stops0); variants = all.length >= 2 ? [all, [...all].reverse()] : []; if (all.length >= 2) lineRels++; }
  if (variants[0]?.length < 2 || !variants.length) { skipped.stops++; if (process.env.DEBUG) console.log('skip', rel.id, t.name, pts.length, pts.slice(0, 3).map(p => p.name)); continue; }
  for (const stops of variants) {
  // the track: stop to stop through the member ways
  const track = [], wayAt = [], stopIdx = [];
  for (let k = 0; k < stops.length; k++) {
    const s = stops[k], n = nearestNode(g, s.lat, s.lon);
    if (k === 0) { const p = n ? g.pos.get(n) : [s.lat, s.lon]; track.push(p); wayAt.push(null); stopIdx.push(0); s._n = n; continue; }
    const prevN = stops[k - 1]._n, path = prevN && n ? shortest(g, prevN, n) : null;
    if (path) for (const [node, way] of path.slice(1)) { track.push(g.pos.get(node)); wayAt.push(way); }
    else { gaps++; track.push(n ? g.pos.get(n) : [s.lat, s.lon]); wayAt.push(null); }
    stopIdx.push(track.length - 1); s._n = n;
  }
  for (const s of stops) delete s._n;
  // drop repeated points
  const P = [], W = [], idxMap = new Map();
  track.forEach((p, i) => { if (P.length && dist(P[P.length - 1], p) < 0.5) { idxMap.set(i, P.length - 1); return; } idxMap.set(i, P.length); P.push(p); W.push(wayAt[i]); });
  if (P.length < 2) { skipped.track++; continue; }
  const ss = [0]; for (let i = 1; i < P.length; i++) ss.push(ss[i - 1] + dist(P[i - 1], P[i]));
  const at = stopIdx.map(i => ss[idxMap.get(i)]);
  if (at.some((a, i) => i && a <= at[i - 1])) { skipped.track++; continue; }
  // the stations it runs through without stopping
  const passes = [], stopSet = new Set(stops);
  for (let i = 0; i < P.length; i += 1) {
    if (i && ss[i] - ss[i - 1] < 1 && i % 5) continue;
    for (const [s, d] of near(P[i][0], P[i][1], 60)) if (!stopSet.has(s) && !passes.some(x => x.s === s)) passes.push({ s, at: ss[i], d });
  }
  const all = [...stops.map((s, k) => ({ s, at: at[k], stop: true })), ...passes.filter(x => x.at > 0 && x.at < at[at.length - 1]).map(x => ({ s: x.s, at: x.at, stop: false }))].sort((a, b) => a.at - b.at);
  // two stations at one chainage (St Pancras's two nodes): a passed one gives way, a called one is moved on a metre
  for (let i = 1; i < all.length; i++) if (Math.round(all[i].at) <= Math.round(all[i - 1].at)) { if (!all[i].stop) { all.splice(i--, 1); continue; } if (!all[i - 1].stop) { all.splice(i - 1, 1); i--; continue; } all[i].at = Math.round(all[i - 1].at) + 1; }
  const stIds = all.map(x => x.s.id);
  if (new Set(stIds).size !== stIds.length) { skipped.track++; continue; }
  if (withinBuilt(stops.map(s => s.id))) { skipped.built++; continue; }
  // what's along it, from the ways
  const tag = i => ways.get(W[i])?.tags ?? {};
  const spd = W.map((w, i) => i ? mph(tag(i).maxspeed) : null), ele = W.map((w, i) => i ? wired(tag(i)) : null);
  const known = spd.filter(v => v), wiredLen = ele.reduce((s, v, i) => s + (v ? ss[i] - ss[i - 1] : 0), 0), total = ss[ss.length - 1];
  // the line's type from its relation, else from the line itself: a quarter of it at 155 mph (250 km/h) or more is
  // high speed, a long line with its stops far apart (20 km on average) intercity
  const fastLen = spd.reduce((a, v, i) => a + (v && v >= 155 ? ss[i] - ss[i - 1] : 0), 0), kind0 = kindOf(t);
  const night = nightOf(t, total, stops[0].cc);
  const kind = night === 'sleeper' ? 'long' : kind0 === 'regional!' ? 'regional' : kind0 === 'fast' || fastLen > 0.25 * total ? 'fast' : kind0 === 'long' || (total > 150000 && total / Math.max(1, stops.length - 1) > 20000) ? 'long' : 'regional';
  const isWired = wiredLen > 0.6 * total;
  const dflt = known.length ? Math.round(known.reduce((a, b) => a + b, 0) / known.length / 5) * 5 : (isWired ? 75 : 60);
  if (spd[1] === null) spd[1] = dflt;
  const speeds = runs(spd.map(v => v === null ? null : Math.max(15, Math.round(v / 5) * 5)), ss, 250);
  if (!speeds.length) speeds.push([0, dflt]);
  const electrified = runs(ele.map((v, i) => i ? (v ?? null) : null), ss, 250);
  // the commonest gauge along it
  const gcount = new Map(); for (let i = 1; i < W.length; i++) { const v = +tag(i).gauge || 0; if (v) gcount.set(v, (gcount.get(v) ?? 0) + 1); }
  const gauge = [...gcount.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 1435;
  const features = [];
  for (let i = 1; i < P.length; i++) {
    const tg = tag(i), k = tg.tunnel && tg.tunnel !== 'no' ? 'tunnel' : tg.bridge === 'viaduct' || (/viaduct/i.test(tg['bridge:name'] ?? tg.name ?? '') && tg.bridge && tg.bridge !== 'no') ? 'viaduct' : tg.bridge && tg.bridge !== 'no' ? 'bridge' : null;
    if (!k) continue;
    const name = k === 'tunnel' ? (tg['tunnel:name'] ?? (/tunnel/i.test(tg.name ?? '') ? tg.name : '') ?? '') : (tg['bridge:name'] ?? (/viaduct|bridge/i.test(tg.name ?? '') ? tg.name : '') ?? '');
    const last = features[features.length - 1];
    if (last && last.k === k && last.way === W[i] || last && last.k === k && Math.abs(last.to - ss[i - 1]) < 1 && (last.name === name || !name || !last.name)) { last.to = ss[i]; last.name ||= name; last.way = W[i]; continue; }
    features.push({ k, name, from: ss[i - 1], to: ss[i], way: W[i] });
  }
  const feats = features.filter(f => f.to - f.from >= (f.k === 'tunnel' ? 50 : f.k === 'viaduct' ? 40 : 120)).map(f => [f.k === 'bridge' ? 'viaduct' : f.k, f.name || (f.k === 'tunnel' ? 'Tunnel' : f.k === 'viaduct' ? 'Viaduct' : 'Bridge'), Math.round(f.from), Math.round(f.to)]);
  // the line: one per stopping sequence; the same stations as another relation adds only its train
  const key = stIds.join('>');
  let line = lines.get(key);
  if (!line) {
    const keep = simplify(P, 3, all.map(x => ss.indexOf(x.at)).filter(i => i >= 0));
    const kept = P.filter((_, i) => keep[i]);
    line = { key, stations: all, ids: stIds, first: stops[0], last: stops[stops.length - 1], osm: rel.id, km: Math.round(total / 100) / 10,
      body: { line: encodeLine(kept), speeds, ...(electrified.length ? { electrified } : {}), stations: all.map(x => [x.s.id, Math.round(x.at)]), ...(gauge !== 1435 ? { gauge } : {}), ...(feats.length ? { features: feats } : {}) },
      region: stops[0].region, name: `${stops[0].name} to ${stops[stops.length - 1].name}` };
    lines.set(key, line);
  }
  // the train: the country it starts in for its unit, the region it starts in for its language
  const cc = stops[0].cc, country = COUNTRIES[cc], op = terOf(opOf(t, kind, cc), stops);
  const u0 = kind === 'fast' ? country.units.fast : gauge < 1435 && country.units.narrow ? country.units.narrow : kind === 'long' && country.units.long ? country.units.long : isWired ? country.units.electric : country.units.diesel;
  // (a sleeper runs as the country's intercity would, in sleeper coaches)
  const u = night === 'sleeper' ? { ...(country.units.long ?? (isWired ? country.units.electric : country.units.diesel)), ...SLEEPER_UNIT } : u0;
  const callIdx = stops.map(s => line.ids.indexOf(s.id));
  const callStops = callIdx.map((i, k) => ({ at: line.stations[i].at, dwell: k === callIdx.length - 1 ? 0 : 40 }));
  // (a sleeper's times true and its calls longer, set down and picked up)
  const cond = night === 'sleeper' ? null : condensedFor(line.stations, line.body.features ?? [], callIdx), times = runTimes(callStops, speeds, u, cond);
  const calls = []; let prevDep = 0;
  callStops.forEach((_, k) => {
    if (k === 0) { calls.push([callIdx[0], -1, 0]); return; }
    const arr = Math.max(Math.ceil((times[k] - 10) / 60), prevDep + 1), dep = k < callStops.length - 1 ? arr + (night === 'sleeper' ? 3 : k % 3 === 0 ? 1 : 0) : -1;
    calls.push([callIdx[k], arr, dep]); prevDep = dep;
  });
  // (at most hourly: a pattern's trains are at set minutes past each hour, the same for the planner and the route)
  const every = night === 'sleeper' ? 1440 : Math.min(60, intervalOf(t) ?? (kind === 'regional' ? (isWired ? 30 : 60) : 60));
  const pid0 = slug(`${op}-${stops[0].name}-${stops[stops.length - 1].name}`);
  if (patterns.some(p => p.key === `${key}|${op}`)) continue;
  let pid = pid0; for (let n = 2; patterns.some(p => p.id === pid); n++) pid = `${pid0}-${n}`;
  if (night === 'sleeper') padSleeper(calls, pid);
  const when = timesFor(night, every, pid, calls[calls.length - 1][1], kind);
  const head = stops[stops.length - 1].name, lang = regionLang.get(stops[0].region) ?? country.lang;
  patterns.push({ key: `${key}|${op}`, line, u, every, night, rel: rel.id, cc, id: pid, operator: op, headsign: stops.find(s => slug(s.name) === slug(head))?.name ?? head, unit: u.unit, cars: u.cars, kind: kind === 'regional' ? 'regional' : 'intercity', calls,
    ...when, ...(night === 'sleeper' ? { minRide: SLEEPER_MIN_RIDE } : {}), ...(lang !== country.lang ? { lang } : {}), ...(cond ? { condense: true } : {}),
    note: `From OpenStreetMap's route relation ${rel.id}${t.name ? ` (${t.name})` : ''}: who runs it, its stops and where it goes. ${night === 'sleeper' ? ' A sleeper: once a night, timed to arrive in the morning, by rule; its coaches generic.' : `The unit is by rule from the country and the wires (${isWired ? 'electrified' : 'not electrified'}${kind === 'fast' ? ', a fast train' : kind === 'long' ? ', an intercity' : ''}), not checked for this line.`}` });
  units[u.unit] ??= { cars: u.cars, ...(u.decks ? { decks: u.decks } : {}), note: 'By rule from the country, the line\'s type and the wires (tools/line/core.mjs, COUNTRIES), from memory.' };
  }
}
console.log(`${lines.size} lines, ${patterns.length} patterns; skipped ${JSON.stringify(skipped)}; ${lineRels} relations without stops taken as all-stations lines; ${gaps} gaps crossed straight`);

// a train OSM names no operator for (a line's relation): the commonest operator of the trains calling at its stations
for (const p of patterns.filter(x => x.operator === 'National Rail')) {
  const mine = new Set(p.calls.map(c => p.line.ids[c[0]])), count = new Map();
  for (const q of patterns) if (q.operator !== 'National Rail') { const n = q.calls.filter(c => mine.has(q.line.ids[c[0]])).length; if (n >= 2) count.set(q.operator, (count.get(q.operator) ?? 0) + n); }
  const best = [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];
  if (best) { p.operator = best; p.note += ` OSM names no operator: ${best}, the commonest at its stations.`; }
}
// an operator's country and language: those of the most of its trains' first stations
for (const p of patterns) { const o = operators[p.operator] ??= { n: {} }; o.n[p.cc] = (o.n[p.cc] ?? 0) + 1; }
for (const [k, o] of Object.entries(operators)) {
  const cc = Object.entries(o.n).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0], c = COUNTRIES[cc];
  operators[k] = { country: cc, lang: c.lang, staff: c.staff, note: 'From OpenStreetMap\'s route relations (the skeleton, tools/build-network.mjs).' };
}

// ---------------------------------------------------------------------------------------------------------------
// a line OSM maps one way only (Scarborough, Looe): the other way by rule, its body the first's reversed (stored as a
// reference, `reverse`, in the same region's file) and its trains the same, their times run again the other way
/** Runs [from, value] along a line of length L, the other way round. */
const reverseRuns = (rs, L) => rs.map((r, i) => [Math.round(L - (rs[i + 1]?.[0] ?? L)), r[1]]).reverse().map((r, i) => (i ? r : [0, r[1]]));
let reversed = 0;
for (const l of [...lines.values()]) {
  const rkey = [...l.ids].reverse().join('>'); if (lines.has(rkey)) continue;
  const L = l.stations[l.stations.length - 1].at;
  const st = [...l.stations].reverse().map(x => ({ ...x, at: L - x.at }));
  const r = { key: rkey, stations: st, ids: st.map(x => x.s.id), first: l.last, last: l.first, osm: l.osm + 0.5, km: l.km, body: { reverse: l }, region: l.region, name: `${l.last.name} to ${l.first.name}`, speedsRev: reverseRuns(l.body.speeds, L) };
  lines.set(rkey, r); reversed++;
  for (const p of patterns.filter(x => x.line === l)) {
    const n = l.ids.length, callIdx = p.calls.map(c => n - 1 - c[0]).reverse();
    const featsRev = (l.body.features ?? []).map(([k, nm, f, t]) => [k, nm, L - t, L - f]).reverse(), cond = p.night === 'sleeper' ? null : condensedFor(st, featsRev, callIdx);
    const callStops = callIdx.map((i, k) => ({ at: st[i].at, dwell: k === callIdx.length - 1 ? 0 : 40 })), times = runTimes(callStops, r.speedsRev, p.u, cond);
    const calls = []; let prevDep = 0;
    callStops.forEach((_, k) => { if (k === 0) { calls.push([callIdx[0], -1, 0]); return; } const arr = Math.max(Math.ceil((times[k] - 10) / 60), prevDep + 1), dep = k < callStops.length - 1 ? arr + (p.night === 'sleeper' ? 3 : k % 3 === 0 ? 1 : 0) : -1; calls.push([callIdx[k], arr, dep]); prevDep = dep; });
    const pid0 = slug(`${p.operator}-${r.first.name}-${r.last.name}`); let pid = pid0; for (let k = 2; patterns.some(x => x.id === pid); k++) pid = `${pid0}-${k}`;
    if (p.night === 'sleeper') padSleeper(calls, pid);
    const when = timesFor(p.night, p.every, pid, calls[calls.length - 1][1], p.kind === 'regional' ? 'regional' : 'long');
    const lang = regionLang.get(r.first.region) ?? COUNTRIES[r.first.cc].lang, { lang: _l, condense: _c, ...rest } = p;
    patterns.push({ ...rest, ...(lang !== COUNTRIES[r.first.cc].lang ? { lang } : {}), ...(cond ? { condense: true } : {}), cc: r.first.cc, key: `${rkey}|${p.operator}`, line: r, id: pid, headsign: r.last.name, calls, ...when, note: `${p.note} OSM has this line one way only (relation ${p.rel}): this is the other way, by rule.` });
  }
}
console.log(`${reversed} lines OSM maps one way only, run the other way too`);

// ---------------------------------------------------------------------------------------------------------------
// ids and twins, deterministic: by the first relation's id
const used = new Set(Object.keys(net.corridors));
const sorted = [...lines.values()].sort((a, b) => a.osm - b.osm);
for (const l of sorted) { const base = slug(`${l.first.name}-${l.last.name}`); let id = base; for (let n = 2; used.has(id); n++) id = `${base}-${n}`; used.add(id); l.id = id; }
const byKey = new Map(sorted.map(l => [l.ids.join('>'), l]));
for (const l of sorted) { const tw = byKey.get([...l.ids].reverse().join('>')); if (tw && tw !== l) l.twin = tw.id; }

// only the stations a line serves, and their regions; those its trains only pass, apart (the picker lists the others)
const served = new Set(sorted.flatMap(l => l.ids)), called = new Set(patterns.flatMap(p => p.calls.map(c => p.line.ids[c[0]])));
const places = stations.filter(s => served.has(s.id) && !s.built);
const regions = {};
for (const s0 of stations.filter(x => served.has(x.id))) {
  // (a built station counts for the region it stands in, which the picker lists it under)
  const s = s0.built ? { ...s0, region: s0.area, regionName: s0.areaName } : s0;
  if (net.regions[s.region]) continue;
  const r = regions[s.region] ??= { name: s.regionName, country: s.cc, n: 0, lat: 0, lon: 0 };
  r.n++; r.lat += s.lat; r.lon += s.lon;
}
for (const [id, r] of Object.entries(regions)) { r.origin = { lat: r5(r.lat / r.n), lon: r5(r.lon / r.n) }; delete r.n; delete r.lat; delete r.lon; const l = regionLang.get(id); if (l && l !== COUNTRIES[r.country].lang) r.lang = l; }

// which countries' trains meet: a train calling in two, or a built line over a border (the Channel route); a journey
// loads the lines of the countries on the shortest ways between its ends' (src/app/network.ts)
const ccOfBuilt = id => { const p = net.places[id]; return p ? (net.regions[p.region]?.country ?? p.lang?.split('-')[1]) : undefined; };
const ccOf = id => byId.get(id)?.built ? ccOfBuilt(id) ?? byId.get(id).cc : byId.get(id)?.cc ?? ccOfBuilt(id);
const links = Object.fromEntries(CCS.map(c => [c, new Set()]));
const meet = cs => { for (const a of cs) for (const b of cs) if (a !== b && links[a] && links[b]) links[a].add(b); };
for (const p of patterns) meet(new Set(p.calls.map(c => ccOf(p.line.ids[c[0]])).filter(Boolean)));
for (const p of net.patterns) meet(new Set(p.calls.map(c => ccOfBuilt(c.place)).filter(Boolean)));

// the parts of the network no train joins to the rest (an island's railway, a line OSM leaves apart): the picker offers
// a journey only within one (the largest isn't listed), skeleton and built lines together, a station on both one
const parent = new Map(), find = x => { let r = x; while (parent.has(r) && parent.get(r) !== r) r = parent.get(r); parent.set(x, r); return r; };
const join2 = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };
for (const p of patterns) { const ids = p.calls.map(c => p.line.ids[c[0]]); ids.forEach(id => find(id)); for (let i = 1; i < ids.length; i++) join2(ids[i - 1], ids[i]); }
for (const p of net.patterns) { const ids = p.calls.map(c => c.place); ids.forEach(id => find(id)); for (let i = 1; i < ids.length; i++) join2(ids[i - 1], ids[i]); }
for (const l of Object.values(net.links ?? {})) if (l.from && l.to) { find(l.from); find(l.to); join2(l.from, l.to); }
// and a walk between stations within 1 km (the planner's rule, src/sim/network.ts, WALK_M: Fenchurch Street to Liverpool Street)
for (const s of stations) if (parent.has(s.id)) for (const [o, d] of near(s.lat, s.lon, 1000)) if (o !== s && d <= 1000 && parent.has(o.id)) join2(s.id, o.id);
const comps = new Map(); for (const id of parent.keys()) { const r = find(id); (comps.get(r) ?? comps.set(r, []).get(r)).push(id); }
const parts = [...comps.values()].sort((a, b) => b.length - a.length).slice(1).map(c => c.sort());

// a corridor in the lines file of every country it calls in (a journey through either has it)
const ccsOf = l => new Set(l.ids.map(ccOf).filter(c => CCS.includes(c)));
// the index: every station in brief (the picker lists and searches them all, the planner tells their countries), each
// country's places in full in places/<country>.json (loaded with its lines)
places.sort((a, b) => a.id.localeCompare(b.id));
// (every region a station is in: the skeleton's own, and a built one's, Greater Manchester's, where the skeleton's
// stations join it)
const regionIds = [...new Set([...Object.keys(regions), ...places.map(x => x.region)])].sort(), regionIx = new Map(regionIds.map((r, i) => [r, i]));
const index = {
  version: 3,
  note: `The skeleton (tier 0) of the railway of ${CCS.join(', ')}, by tools/build-network.mjs from OpenStreetMap (ODbL, © OpenStreetMap contributors): every station a passenger line serves in brief; each country's stations in full in places/<country>.json, its corridors and trains in lines/<country>.json. Made up but realistic timetables; units by rule. Regenerated, never edited by hand.`,
  countries: Object.fromEntries(CCS.map(cc => [cc, { lang: COUNTRIES[cc].lang, date: '2026-11-28', start: '09:10', fare: { currency: COUNTRIES[cc].currency, ...COUNTRIES[cc].fare }, links: [...links[cc]].sort() }])),
  regions: Object.fromEntries(regionIds.map(r => [r, regions[r]])),
  regionIds,
  // [id ('' where it's the name's own, as the page works it out: src/sim/skeleton.ts, slugId), name, region (its place
  // in regionIds), lat, lon (to 0.01 degrees, until its country's places come), other names?]
  stations: places.map(s => { const t = [s.id === slug(s.name) ? '' : s.id, s.name, regionIx.get(s.region) ?? -1, Math.round(s.lat * 100) / 100, Math.round(s.lon * 100) / 100]; if (s.alt.length) t.push(s.alt); return t; }),
  passed: places.filter(s => !called.has(s.id)).map(s => s.id).sort(),
  // the region each built station a line serves stands in, where that isn't its frame's (Euston, built in Greater
  // Manchester's frame, in Greater London): the picker lists it there
  areas: Object.fromEntries(stations.filter(s => s.built && served.has(s.id) && s.area !== s.region && (regions[s.area] || net.regions[s.area])).map(s => [s.id, s.area]).sort()),
  parts,
  operators: Object.fromEntries(Object.entries(operators).sort((a, b) => a[0].localeCompare(b[0]))),
  units: Object.fromEntries(Object.entries(units).sort((a, b) => a[0].localeCompare(b[0]))),
  announce: Object.fromEntries([...new Set(['en-GB', ...patterns.map(p => p.lang ?? COUNTRIES[p.cc].lang)])].sort().map(l => [l, ANNOUNCE[l] ?? ANNOUNCE['en-GB']])),
};
const out = join(root, 'src/data/network/skeleton');
for (const d of ['regions', 'lines', 'places']) { rmSync(join(out, d), { recursive: true, force: true }); mkdirSync(join(out, d), { recursive: true }); }
writeFileSync(join(out, 'index.json'), JSON.stringify(index) + '\n');
const pats = patterns.sort((a, b) => a.id.localeCompare(b.id));
// the line bodies a file of about 150 KB at most, a region's in as few as hold them (a line and the one it reverses
// together): a journey fetches only the files of the lines it rides
const fileOf = new Map(), byFile = new Map();
{
  const sizeOf = l => (l.body.reverse ? 30 : JSON.stringify(l.body).length);
  const byReg = new Map(); for (const l of sorted) if (!l.body.reverse) (byReg.get(l.region) ?? byReg.set(l.region, []).get(l.region)).push(l);
  const revOf = new Map(sorted.filter(l => l.body.reverse).map(l => [l.body.reverse.id, l]));
  for (const [r, ls] of byReg) {
    let n = 1, size = 0;
    for (const l of ls) {
      const both = [l, ...(revOf.has(l.id) ? [revOf.get(l.id)] : [])], z = both.reduce((a, x) => a + sizeOf(x), 0);
      if (size && size + z > 150000) { n++; size = 0; }
      const f = n === 1 ? r : `${r}-${n}`; size += z;
      for (const x of both) { fileOf.set(x.id, f); (byFile.get(f) ?? byFile.set(f, {}).get(f))[x.id] = x.body.reverse ? { reverse: x.body.reverse.id } : x.body; }
    }
  }
}
// a station in a lines file by its place in the index (a built one by its id)
const placeIx = new Map(places.map((s, i) => [s.id, i]));
// (a line whose stations are its other direction's the other way round leaves them out)
const byId2 = new Map(sorted.map(l => [l.id, l]));
const lineBytes = {}, placeBytes = {};
for (const cc of CCS) {
  const mine = sorted.filter(l => ccsOf(l).has(cc)), ids = new Set(mine.map(l => l.id));
  const file = {
    country: cc,
    corridors: Object.fromEntries(mine.map(l => [l.id, { region: l.region, ...(fileOf.get(l.id) !== l.region ? { file: fileOf.get(l.id) } : {}), ...(l.twin && l.id > l.twin && byId2.get(l.twin)?.ids.join('>') === [...l.ids].reverse().join('>') ? {} : { stations: l.ids.map(id => placeIx.get(id) ?? id) }), km: l.km, osm: l.osm, ...(l.twin ? { twin: l.twin } : {}) }])),
    patterns: pats.filter(p => ids.has(p.line.id)).map(({ key, line, u, every, night: _n, rel, cc: _c, ...p }) => ({ id: p.id, corridor: line.id, ...p })),
  };
  const t = JSON.stringify(file) + '\n'; lineBytes[cc] = t.length;
  writeFileSync(join(out, 'lines', `${cc}.json`), t);
  // its places in full: its own stations and those over the border its lines call at, [station (its place in the
  // index), lat, lon, code, settlement ([] for none), altitude?]
  const want = new Set([...places.filter(x => x.cc === cc).map(x => placeIx.get(x.id)), ...mine.flatMap(l => l.ids.map(id => placeIx.get(id)).filter(i => i !== undefined))]);
  const pf = { country: cc, places: [...want].sort((a, b) => a - b).map(i => { const x = places[i], t = [i, x.lat, x.lon, x.code, x.settlement ?? []]; if (x.ele !== undefined) t.push(x.ele); return t; }) };
  const pt = JSON.stringify(pf) + '\n'; placeBytes[cc] = pt.length;
  writeFileSync(join(out, 'places', `${cc}.json`), pt);
}
const byRegion = byFile;
let bytes = 0;
for (const [r, corridors] of [...byRegion.entries()].sort()) { const t = JSON.stringify({ region: r, corridors }) + '\n'; bytes += t.length; writeFileSync(join(out, 'regions', `${r}.json`), t); }
const ib = JSON.stringify(index).length;
console.log(`wrote index ${(ib / 1024).toFixed(0)} KB (${index.stations.length} stations, ${Object.keys(index.regions).length} new regions, ${parts.length} parts apart), places ${Object.entries(placeBytes).map(([c, b]) => `${c} ${(b / 1024).toFixed(0)} KB`).join(', ')}, lines ${Object.entries(lineBytes).map(([c, b]) => `${c} ${(b / 1024).toFixed(0)} KB`).join(', ')} (${sorted.length} corridors, ${patterns.length} patterns), ${byRegion.size} region files ${(bytes / 1024).toFixed(0)} KB`);
for (const cc of CCS) console.log(`  ${cc}: ${places.filter(s => s.cc === cc).length} stations, ${sorted.filter(l => l.first.cc === cc).length} lines starting there, links ${[...links[cc]].join(' ') || 'none'}`);
// and each station's mapped platforms and buildings, a file a region (tools/line/skeleton-platforms.mjs; also run alone)
await writePlatformFiles(root);
