// The shapes of the network's data (src/data/network/: regions, places, corridors, junctions, operators, units, service
// patterns, walks and coaches) and of the route a journey runs: a route is what the planner (src/sim/network.ts) makes
// of a path through the network, plain JSON the sim reads and the view draws. Nothing about a particular line lives in
// code (docs/DESIGN.md, The network).

export interface LatLon { lat: number; lon: number }

/** A route: one door-to-door journey, as legs (a train, a walk, a coach, a ferry) between places, built by the planner
 *  from the network (src/sim/network.ts, routeFor). */
export interface RouteDef {
  id: string;
  name: string;
  /** The frame's origin: game metres are x east and z south of it, y up, metres above Ordnance Datum (or the local
   *  datum where the route leaves Great Britain). A flat projection is fine within ~50 km of it; a longer route is cut
   *  into regions, each with its own origin (docs/DESIGN.md, The frame). */
  origin: LatLon;
  /** The region whose terrain and world tiles it runs on (src/data/regions/<region>/); absent for the Stockport tiles. */
  region?: string;
  /** More tile sets in the region's frame (src/data/regions/<set>/: the lines tools/build-line.mjs added), drawn where
   *  the region's own tiles have none. */
  tileSets?: string[];
  /** The day the journey is set on (ISO date) and the time the passenger arrives at the first stop ("HH:MM"). */
  date: string;
  start: string;
  /** The country whose clock every time in the route is in (ISO 3166 alpha-2, the start's; src/sim/zones.ts): shown
   *  in each place's local time. GB when absent. */
  base?: string;
  places: Record<string, PlaceDef>;
  legs: LegDef[];
  /** Things people from the place would recognise, each found somewhere along the journey. */
  secrets?: SecretDef[];
  /** The ways to make it (by train and a connection, by bus...), from a connections file (src/sim/connections.ts);
   *  a route without them is its first rail leg. */
  ways?: WayDef[];
  /** Football on the day (src/sim/packs.ts, matchFor): fans in their colours ride to it in the hours before kick-off
   *  (src/sim/crowd.ts), with the matches of src/data/crowd.json. */
  matches?: { date: string; kickoff: string; ground?: string; fans?: number; colours?: string[] }[];
  /** 0 when the journey runs on skeleton lines (docs/DESIGN.md, Tier 0): no terrain or world tiles, the page draws the
   *  ground, towns, fields and stations by rule round the track (src/render/tier0/, src/sim/tier0.ts). */
  tier?: number;
  /** The start's region has no tiles (a skeleton region): drawn by rule as tier 0. */
  bare?: boolean;
  note?: string;
}

/** A station, stop or port. */
export interface PlaceDef {
  name: string;
  lat: number;
  lon: number;
  /** Its language for announcements (BCP 47, e.g. en-GB, fr-FR, de-DE). */
  lang: string;
  /** Its region in the network (the network's place carries it into the route), for what goes by region (station signs). */
  region?: string;
  platforms?: PlatformDef[];
  /** The station's buildings, canopies, train shed, signal boxes and footbridges, from OpenStreetMap. */
  structures?: StructureDef[];
  /** Ways on foot between its platforms (for a platform alteration), each way round once: from < to. */
  paths?: PathDef[];
  /** Its OpenStreetMap element, e.g. "node/5356293946". */
  osm?: string;
  /** The settlement round it, from the nearest OSM place node (a skeleton import's size hint for the town drawn by
   *  rule, src/sim/tier0.ts). */
  settlement?: { kind: 'city' | 'town' | 'suburb' | 'village' | 'hamlet'; population?: number };
  /** How built up the land round it is, from GHSL (src/data/builtup/<country>.json, tools/line/ghsl.mjs): the per cent
   *  built up within 300, 700, 1,200 and 2,000 m (each ring outside the last), then the mean building height (dm) within
   *  700 m. A skeleton station's town is sized from it (src/sim/tier0.ts, townsOf). */
  builtup?: number[];
  /** Its altitude in metres, where the map gives it (OSM's ele: a skeleton import's). */
  ele?: number;
  /** Its minimum connection time, minutes (the national timetable's interchange time). */
  mct?: number;
  /** A big station's concourse, for the page to draw (src/render/line/concourse.ts). */
  concourse?: ConcourseDef;
  /** Where a passenger can walk in the station, and the places to walk to (the place's file in src/data/network/places/, from tools/osm-to-walkable.mjs;
   *  merged by src/sim/walkable.ts). */
  walkable?: WalkableDef;
  note?: string;
}

/** A station's walkable area: areas with their heights (m above platform level), the ticket barriers and their gates,
 *  and the places a passenger can choose to walk to. */
export interface WalkableDef { areas: WalkAreaDef[]; barriers: BarrierDef[]; places: WalkPlaceDef[] }
export interface WalkAreaDef {
  id: string;
  kind: 'platform' | 'concourse' | 'walkway' | 'bridge' | 'subway' | 'ramp' | 'stairs' | 'travelator';
  outline: [number, number][];
  /** Its height, or a corridor's at its first and last end (along). */
  level: number | [number, number];
  along?: [[number, number], [number, number]];
  /** A corridor open to the sky (OSM maps it as none of indoor, tunnel, covered or under ground, and it doesn't come up
   *  into a platform): steps up from the street, drawn without walls or a ceiling. */
  open?: boolean;
  osm?: string; note?: string;
}
/** A line of ticket barriers: its line, height, and the gates along it (metres from its first point). */
export interface BarrierDef { id: string; line: [number, number][]; level: number; gates: [number, number][]; between?: string[]; note?: string }
/** Somewhere to walk to: where to stand, which way to face (compass degrees), on which area. */
export interface WalkPlaceDef {
  id: string; name: string;
  kind: 'platform' | 'shop' | 'cafe' | 'food' | 'toilets' | 'tickets' | 'exit' | 'lift' | 'tram';
  area: string | null; at: [number, number]; level: number; facing?: number;
  osm?: string; note?: string;
}

/** A concourse: the building's outline, its shops and cafes, the travelators and escalators, rooms upstairs. */
export interface ConcourseDef {
  outline: [number, number][];
  height?: number;
  shops: { name: string; kind?: string; at: [number, number]; osm?: string }[];
  movers: { kind: 'travelator' | 'escalator'; points: [number, number, number][]; osm?: string }[];
  rooms?: { name: string; outline: [number, number][]; minHeight: number; height: number; osm?: string }[];
  osm?: string;
  note?: string;
}

export interface PlatformDef {
  /** Its number as the station signs it ("4", "3a"; "1;2" for an island OpenStreetMap maps as one). */
  id: string;
  /** The platform edge beside its own track, as [lat, lon] points in order along the line, from the OSM outline. */
  edge?: [number, number][];
  /** Which side of a train on its own track the platform is, the train running the way the leg runs (towards the
   *  leg's `to`). Worked out from the track by the tool, never written by hand. */
  side?: 'left' | 'right';
  /** Its whole outline, [lat, lon] (a polygon, not closed), from OpenStreetMap's railway=platform. */
  outline?: [number, number][];
  /** OSM's railway:track_ref of its own track (Network Rail's line or platform line name). */
  track?: string;
  /** OSM's width, m (a platform mapped as a line, whose outline is made beside the track: src/sim/tier0.ts). */
  width?: number;
  /** OSM's height of the platform above the rail, m, where mapped (else the country's by rule). */
  height?: number;
  /** OSM's tags: shelter, bench, lit, covered (under a roof), tactile paving; abandoned for a disused platform. */
  shelter?: boolean; bench?: boolean; lit?: boolean; covered?: boolean; tactile?: boolean; abandoned?: boolean;
  /** A low-floor tram's stop (src/sim/stops.ts): a low kerb over its street, with a white line, not a railway's yellow. */
  low?: boolean;
  /** A ticket machine on it (a tram stop's, by rule: src/sim/stops.ts). */
  machine?: boolean;
  osm?: string;
  note?: string;
}

/** Something built at a station, from OpenStreetMap: a building, a platform canopy, a train shed (a big roof over the
 *  platforms), a signal box, or a footbridge over the line. */
export interface StructureDef {
  kind: 'building' | 'canopy' | 'shed' | 'signalbox' | 'footbridge';
  /** [lat, lon]: a building's or roof's outline (a polygon, not closed), or a footbridge's line. */
  outline: [number, number][];
  name?: string;
  /** OSM's height (m, to the top), min_height (the roof's underside), building:levels, roof:shape and roof:height,
   *  layer, width (m) and material, where it has them. */
  height?: number; minHeight?: number; levels?: number; roof?: string; roofHeight?: number; layer?: number; width?: number; material?: string;
  osm?: string;
  note?: string;
}

/** A way on foot between two platforms of a station. */
export interface PathDef {
  from: string;
  to: string;
  /** [lat, lon, dy]: dy is metres above the platform surface (negative down a subway). */
  points: [number, number, number][];
  /** Indices of the segments (points[i] to points[i+1]) that are stairs. */
  steps?: number[];
  /** Indices of the segments that are travelators or escalators. */
  moving?: number[];
  note?: string;
}

export type LegDef = RailLegDef | WalkLegDef | BusLegDef;

/** A rail leg. Its own fields are its default run (the first of `services`): code that reads leg.track, leg.calls and
 *  leg.service rides that train. Other runs, the other trains the passenger can take over the same line and the same
 *  trains after a platform alteration, are in `services`; src/sim/route.ts's runOf(leg, id) gives any of them as a
 *  full leg. */
/** The frame a leg is measured in (docs/decisions/ADR-2026-12-06-frame-seams.md): a region's origin, its tiles and the
 *  other tile sets drawn there; `id` is the region's, so two steps in one frame share it. */
export interface FrameDef { id: string; origin: LatLon; region?: string; tileSets?: string[] }

export interface RailLegDef {
  kind: 'rail';
  id: string;
  /** The frame it's measured in, where the route was asked for frames (routeFor, `frames`); else the route's. */
  frame?: FrameDef;
  /** 0 over a skeleton line (CorridorDef.tier, docs/decisions/ADR-2026-11-29-tiers.md): drawn by rule (src/render/tier0/),
   *  the legs beside it by their tiles; absent over a built one. */
  tier?: number;
  /** A tram or metro line's leg (CorridorDef.mode); absent for a train. */
  mode?: TransitMode;
  /** Where a tram runs in the street ([chainage m where it starts, in the street], increasing), its own way elsewhere. */
  street?: [number, boolean][];
  /** The street's lights a tram meets, chainage m along it (tools/line/transit.mjs); the journey draws its waits there. */
  streetSignals?: number[];
  /** A metro's stations' look (src/sim/stops.ts, dressHalls, from the packs). */
  hall?: MetroStyle;
  from: string;
  to: string;
  service: ServiceDef;
  /** The track the train runs on, from the departure stop to the arrival stop, as [lat, lon] about every 20 m. */
  track: [number, number][];
  /** The rail level along the track: [chainage m, height m above datum], increasing chainage. */
  profile?: [number, number][];
  /** Line speeds: [chainage m where it starts, mph], increasing chainage; each holds until the next. */
  speeds: [number, number][];
  /** Stops in order, the first and last being the leg's ends. */
  calls: CallDef[];
  /** Stations the train runs through without stopping. */
  passes: { place: string; at: number }[];
  /** What's along the line: the things worth looking at and the shape of the line itself. */
  features: FeatureDef[];
  /** What's said on board, in the service's language and the place's. */
  announcements?: AnnouncementDef[];
  /** Whether the line is wired: [chainage m where it starts, wired], increasing chainage. */
  electrified?: [number, boolean][];
  /** The track gauge, mm, where it isn't standard (the corridor's). */
  gauge?: number;
  /** The trains the passenger can take: the first is the leg's own fields (only its id and service are given), the
   *  rest each have their own track and everything measured along it. */
  services?: ServiceRunDef[];
  /** The corridor it runs on (src/data/network/corridors/), and that corridor's paths by id (the other running lines
   *  and platform roads, for what's measured across the line, src/sim/traffic.ts); its own track is the reference's. */
  corridor?: string;
  paths?: Record<string, [number, number][]>;
  /** Every station along its track, called at or not, chainage along it; a tram or metro stop's platform side. */
  stations?: { place: string; at: number; side?: 'left' | 'right' }[];
  /** The other tracks seen from the train: the neighbouring lines, junctions, sidings and depots, less what any run
   *  runs on (draw those from the runs' tracks). */
  lines?: LineDef[];
  /** Every track along the leg as OpenStreetMap maps it (src/data/network/tracks/<corridor>.json, read by
   *  src/sim/tracks.ts): what the renderer draws, runs and neighbours alike. */
  network?: TrackNetDef;
  /** The lineside signals, from OpenStreetMap. */
  signals?: SignalDef[];
  /** Where each of its numbers came from, by field. */
  notes?: Record<string, string>;
  /** Whether its trains' dull stretches play shorter (src/sim/condense.ts), as the timetable that made their times did. */
  condense?: boolean;
  /** Its train is a sleeper (its pattern's minRide): the night passes quickly, and the morning is called (src/sim/journey.ts). */
  sleeper?: true;
  /** Where the track crosses into another country: chainage, and the country entered (ISO 3166 alpha-2). */
  borders?: BorderDef[];
  note?: string;
}

/** A border on a track: the chainage it's crossed at, and the country entered (GB, FR, BE...). */
/** Where a line crosses into another country (ISO 3166 alpha-2): its chainage, m. `estimated` where it's worked out from
 *  the stations either side (src/sim/borders.ts, bordersByRule) rather than the map's boundary. */
export interface BorderDef { at: number; to: string; estimated?: true }

/** A lineside signal: where it stands (on its own track), its chainage along the default run, which way it faces
 *  ('with' a train running the leg's way, or 'against'), where it's mounted (OSM's left, right, or bridge for a
 *  gantry), how many aspects (red, yellow, double yellow, green: 4), and a junction indicator's design if it has one. */
export interface SignalDef {
  at: LatLon; s: number; faces: 'with' | 'against'; position: string; aspects: number;
  ref?: string; route?: string; form?: string; osm?: string;
}

/** One train over a rail leg. Fields left out are the leg's (only the default run leaves them out). */
export interface ServiceRunDef {
  id: string;
  /** The service pattern it was generated from, and the corridor path it runs (src/sim/network.ts). */
  pattern?: string; path?: string;
  /** Its train; left out, the leg's. */
  service?: ServiceDef;
  /** The same train after a platform alteration: which run it alters, at which place, to which platform. */
  alt?: { of: string; place: string; platform: string };
  /** Its own track, chainage 0 at its first point; and everything below measured along it. */
  track?: [number, number][];
  profile?: [number, number][];
  speeds?: [number, number][];
  electrified?: [number, boolean][];
  calls?: CallDef[];
  passes?: { place: string; at: number }[];
  announcements?: AnnouncementDef[];
  /** Where each of the leg's features falls on this run's track: id -> [from, to]. */
  featureAt?: Record<string, [number, number]>;
  notes?: Record<string, string>;
  /** Its pattern's condensing (RailLegDef.condense), and its own track's borders. */
  condense?: boolean;
  borders?: BorderDef[];
}

/** A track beside the train's, from OpenStreetMap's railway=rail: [lat, lon] points, and what OSM says of it. */
export interface LineDef {
  points: [number, number][];
  /** railway:track_ref (DF, UF, US, a platform's number...), name, and service (siding, crossover, yard). */
  ref?: string; name?: string; service?: string;
  electrified?: boolean; bridge?: boolean; tunnel?: boolean; covered?: boolean;
  osm?: string;
}

/** The tracks of a leg as OSM maps them: pieces from one junction node to the next, and the nodes. */
export interface TrackNetDef { pieces: TrackPieceDef[]; nodes: TrackNodeDef[] }
export interface TrackPieceDef {
  points: [number, number][];
  ref?: string; service?: string; usage?: string; maxspeed?: string;
  electrified?: boolean; bridge?: boolean; tunnel?: boolean; covered?: boolean; layer?: number;
  osm?: string;
}
/** Where track divides or ends: a switch (railway:switch's type: default, double_slip...), a diamond crossing, a
 *  buffer stop. */
export interface TrackNodeDef { at: [number, number]; kind: 'switch' | 'crossing' | 'buffer'; type?: string; ref?: string; osm?: string; note?: string }

export interface WalkLegDef {
  kind: 'walk';
  id: string;
  from: string;
  to: string;
  /** The path, [lat, lon] points (empty when the way is a place's paths, or out of sight). */
  path: [number, number][];
  /** Out in the street: heights are the ground's (straight across each bridge), not the platform's. */
  street?: boolean;
  /** Point index ranges [i0, i1] carried on a bridge (a street walk's heights go straight across). */
  bridges?: [number, number][];
  /** Indices of the segments that are stairs. */
  steps?: number[];
  /** The way is the paths of this place (PlaceDef.paths), between the platform the passenger arrives at and the one
   *  the next train leaves from. */
  paths?: string;
  /** Out of sight (the screen fades, with the target as a caption): a walk through a station the data doesn't map. */
  hidden?: boolean;
  /** How long an out-of-sight walk takes, minutes. */
  minutes?: number;
  /** What's shown as the walk's goal ("Platform 13"; "platform" names the next train's platform). */
  target?: string;
  note?: string;
}

/** A bus or coach: its road, its stops along it, and how often it runs. */
export interface BusLegDef {
  kind: 'bus';
  id: string;
  from: string;
  to: string;
  /** A rail replacement coach, used only when the line is blocked. */
  replacement?: boolean;
  service: BusServiceDef;
  /** The road it drives, [lat, lon] about every 15 m. */
  road: [number, number][];
  /** Speed limits: [metres along the road where it starts, mph]. */
  speeds: [number, number][];
  /** The traffic signals, metres along the road. */
  signals?: number[];
  /** Where the road is on a bridge: [from, to] metres along it. */
  bridges?: [number, number][];
  /** The stops in order, the first and last its ends. */
  stops: BusStopDef[];
  /** When it runs: the first and last departure from the first stop ("HH:MM") and the minutes between. */
  timetable: { first?: string; last?: string; every: number };
  notes?: Record<string, string>;
  note?: string;
}

export interface BusServiceDef {
  operator: string;
  /** The route's number ("192"), or what it's signed as. */
  route: string;
  headsign: string;
  network?: string;
  vehicle: 'double-decker' | 'single-decker' | 'coach';
  lang: string;
  note?: string;
}

export interface BusStopDef {
  name: string;
  /** Metres along the road. */
  at: number;
  lat: number;
  lon: number;
  /** Its NaPTAN ATCO code; the place it serves (a station), if any. */
  naptan?: string;
  place?: string;
  /** Which side of the road it's on, the bus driving the leg's way. */
  side?: 'left' | 'right';
  street?: string;
}

/** A way to make the journey: the legs in order, and the legs that replace some of them when the line is blocked. */
export interface WayDef {
  id: string;
  name: string;
  blurb?: string;
  legs: string[];
  replace?: { legs: string[]; with: string[] };
  /** Kept but not offered on the start screen (the 192, while buses wait: the owner, 29 November 2026). */
  parked?: boolean;
}

/** The kinds of service a train can be (src/data/countries/trains.json). */
export type ServiceKind = 'tram-train' | 'metre' | 'stopping' | 'regional' | 'intercity' | 'high-speed' | 'tram' | 'metro' | 'bus' | 'ferry' | 'suspended';

export interface ServiceDef {
  operator: string;
  /** What the board shows, e.g. "Manchester Piccadilly". */
  headsign: string;
  /** The unit, e.g. "Class 323", and how many cars. */
  unit: string;
  cars: number;
  /** Where a built line's unit comes from (tools/line/core.mjs unitFor): OSM's route tags, the line's own data, the
   *  operator's row, or the labelled generic stand-in; a hand-written pattern's note says. */
  unitFrom?: 'osm' | 'line' | 'operator' | 'generic';
  /** A city line's own name or number where it has one ("1", "U2"; tools/line/transit.mjs): a driverless line is known by it. */
  line?: string;
  /** Two decks (from the units registry when the pattern doesn't say; src/sim/network.ts). */
  decks?: 1 | 2;
  /** Its kind of service where the route builder knows it (src/sim/units.ts, the train by rule); else by rule. */
  kind?: ServiceKind;
  lang: string;
  /** Where the train started its journey, if not here (e.g. "London Euston"). */
  origin?: string;
  note?: string;
}

export interface CallDef {
  place: string;
  /** Chainage of the stopping point (the train's middle) along the leg's track, m. */
  at: number;
  platform?: string;
  /** Timetabled times, "HH:MM" (or "HH:MM:SS"); the first call has only dep, the last only arr. */
  arr?: string;
  dep?: string;
  /** Only to pick up, or only to set down (the pattern's call's, src/sim/calls.ts). */
  only?: 'pick-up' | 'set-down';
}

/** A city line's kind: a tram (or light rail: street-running or on its own way, stops by the road), a metro (on its own
 *  way, mostly underground) or an icon's bus (London's red double-decker: on the road, its stops at the kerb) or a ferry (on
 *  the water, its stops piers: the Mersey Ferry). A corridor without one is a railway. */
export type TransitMode = 'tram' | 'metro' | 'bus' | 'ferry' | 'suspended';
/** How a network's underground stations look (a pack's `metro`, src/sim/packs.ts, metroStyleAt; drawn by
 *  src/render/line/tunnels.ts): the walls' finish ('bevel' tiles as Paris's, square 'flat' tiles, enamel 'panel's), the tokens
 *  (--map-<name>) for the walls, the ceiling, a frieze along the walls, the name plates and their lettering, a white
 *  rule round the plate, and capitals. Each field from the deepest pack that gives it. */
export interface MetroStyle { tiles?: 'bevel' | 'flat' | 'panel'; wall?: string; ceiling?: string; band?: string; plate?: string; plateText?: string; frame?: boolean; caps?: boolean; note?: string }

export type FeatureKind = 'viaduct' | 'bridge' | 'overbridge' | 'tunnel' | 'cutting' | 'embankment' | 'river' | 'road' | 'landmark' | 'junction' | 'depot' | 'crossing';

export interface FeatureDef {
  id: string;
  kind: FeatureKind;
  name: string;
  /** Where along the track it starts and ends (m); a point feature has from === to. */
  from: number;
  to: number;
  /** Where it stands, for a landmark seen from the train: which side it's on is worked out from this and the track,
   *  never written by hand (src/sim/route.ts, sideOf). */
  at?: LatLon;
  /** Worth skipping to: the time control's "next thing worth seeing" stops before it. */
  worth?: boolean;
  /** Free details for the view (arches, height, colour...). */
  detail?: Record<string, number | string>;
  /** Its shape, [lat, lon]: a landmark's or depot's footprint, a bridge's outline, a road's or river's course, the
   *  line an overbridge's road takes across. */
  path?: [number, number][];
  /** An overbridge's outline (OSM's man_made=bridge), [lat, lon], where OSM maps one. */
  outline?: [number, number][];
  osm?: string;
  note?: string;
}

export interface AnnouncementDef {
  id?: string;
  /** When: on boarding, approaching a call (by place id), or at a chainage. */
  when: { board: true } | { approach: string } | { at: number };
  lang: string;
  text: string;
}

export interface SecretDef {
  id: string;
  name: string;
  /** Where it's found: a place, or a chainage on a leg. */
  place?: string;
  leg?: string;
  at?: number;
  text: string;
  /** How it's noticed (src/sim/secrets.ts): looking at where it stands (its OpenStreetMap position, aimed `height` m
   *  above the ground, from within `range` m); hearing these words in an announcement; or looking out of the window
   *  while the train is on one of the leg's features (by id). */
  see?: LatLon; height?: number; range?: number;
  hear?: string;
  feature?: string;
  note?: string;
}

// ---- the network (src/data/network/) ----

/** The network's index (src/data/network/network.json): small enough to load at the start, so the planner and the
 *  start screen work from it; the places, corridors, tracks and links it names are loaded for the journey chosen. */
export interface NetworkDef {
  regions: Record<string, RegionDef>;
  /** Every place, in brief (its full record is places/<id>.json). */
  places: Record<string, PlaceIndexDef>;
  /** Every corridor, in brief: its region, reference path, and each path's stations in order (corridors/<id>.json). */
  corridors: Record<string, CorridorIndexDef>;
  junctions: JunctionDef[];
  operators: Record<string, OperatorDef>;
  units: Record<string, UnitDef>;
  patterns: PatternDef[];
  /** The walk between platforms at a station, by place (its paths: PlaceDef.paths). */
  interchanges: Record<string, WalkLegDef>;
  /** Walks and coaches outside the stations, in brief (their bodies are links/<id>.json). */
  links: Record<string, { kind: 'walk' | 'bus'; from: string; to: string; replacement?: boolean }>;
  /** Ways kept but not offered (the 192): from a place, by these links. */
  parked: (WayDef & { from: string })[];
  note?: string;
}

/** A region: a frame with its own origin and tiles (docs/DESIGN.md, The frame), and its morning. */
export interface RegionDef {
  name: string;
  origin: LatLon;
  /** Its tile folder under src/data/regions/; absent for the Stockport tiles (src/data/world/, src/data/terrain/). */
  tiles?: string;
  /** More tile sets in its frame (src/data/regions/<set>/), each a line tools/build-line.mjs added; their tiles.json
   *  says where their hosted tiles are. */
  more?: string[];
  /** The day journeys in it are set on, and the time the passenger reaches the station in the morning. */
  date: string; start: string;
  /** The data's licences to credit on the page, beyond OpenStreetMap's. */
  credits?: string[];
  /** The illustrative fare printed on a ticket: so much plus so much a kilometre, in its currency. */
  fare?: { currency: string; base: number; perKm: number };
  /** 0 for a region of skeleton lines with no tiles: its journeys are drawn by rule (RouteDef.tier). */
  tier?: number;
  /** A skeleton region: no tiles, not even the Stockport ones (RouteDef.bare); its journeys' ground is by rule. */
  bare?: boolean;
  /** ISO 3166-1 alpha-2, where it says (the skeleton's regions). */
  country?: string;
  note?: string;
}

export interface PlaceIndexDef {
  name: string; lat: number; lon: number; lang: string; region: string;
  /** The region it's listed under where that isn't its frame's (a built station the skeleton has in the region it
   *  stands in: Euston, built in Greater Manchester's frame, is in Greater London). */
  area?: string;
  /** Its other names a passenger might search for (in English, or a short form), beside its own. */
  alt?: string[];
  kind: 'station' | 'stop' | 'port';
  mct?: number;
  /** What a ticket calls it, where that isn't its name (a station group: "Manchester Stns"). */
  ticket?: string;
  /** A skeleton station's settlement (PlaceDef.settlement), which its file (src/sim/skeleton.ts, placeOf) carries. */
  settlement?: PlaceDef['settlement'];
  /** A skeleton station's altitude in metres (OSM's ele), which its file carries. */
  ele?: number;
}

/** A place's full record (places/<id>.json): the PlaceDef, and the secrets found there. */
export interface PlaceFileDef extends PlaceDef { id: string; secrets?: SecretDef[] }

export interface CorridorIndexDef {
  name: string; region: string;
  /** A skeleton line's body file (src/data/network/skeleton/regions/), where that isn't its region's. */
  file?: string;
  /** The path the corridor's features, signals and secrets are measured along. */
  ref: string;
  paths: Record<string, { stations: string[] }>;
  /** The same line the other way (tools/build-line.mjs builds a line's two directions as a corridor each): drawn round a
   *  journey that rides neither, one of the two is enough, its neighbouring tracks having the other's. */
  twin?: string;
  /** The region's tile set its world is in (a line tools/build-line.mjs built); a journey loads only the sets of the
   *  corridors drawn round it. Left out, the region's own tiles. */
  tiles?: string;
  /** A tram or metro line (CorridorDef.mode); absent for a railway. */
  mode?: TransitMode;
  /** A skeleton line's body's folder under src/data/network/skeleton/ (`transit/gb`: the tier-0 transit run's), where
   *  it isn't the national skeleton's `regions/`. */
  body?: string;
  /** The region's other tile sets whose world squares it shows (a tram through squares a railway built before it made):
   *  a journey on it loads them too. */
  shows?: string[];
  /** Its tier (docs/decisions/ADR-2026-11-29-tiers.md): 0 for a skeleton line, its body in src/data/network/skeleton/
   *  regions/<region>.json, not corridors/<id>.json; absent for a built one. Built corridors win: a skeleton train
   *  isn't offered between two places the built lines go between (with changes or not). */
  tier?: number;
  /** When the line is blocked: the coach that replaces a train between these places, the walk out to it (legs), and
   *  the walk in to the next train when there is one (onward); the odds of it and why. */
  replacement?: { from: string; to: string; legs: string[]; onward?: string[]; blocked?: { chance: number; causes: string[] } };
}

/** A corridor (corridors/<id>.json): one stretch of line, built once: the paths its trains take through it (the
 *  running lines and platform roads, each with its own track), what's along it, the neighbouring lines and signals. */
export interface CorridorDef {
  id: string; name: string; region: string; ref: string;
  /** The track gauge, mm, where it isn't standard (1435): 1000 for a metre-gauge line. */
  gauge?: number;
  /** A tram or metro line (tools/line/transit.mjs: its trains every few minutes, its stops places of kind `stop` where
   *  they aren't a station); absent for a railway. */
  mode?: TransitMode;
  /** 0 for a skeleton line (track, stations, speeds, wires, tunnels and viaducts, nothing built round it; expanded
   *  from its compact form by src/sim/skeleton.ts): a journey on it is drawn by rule (RouteDef.tier). */
  tier?: number;
  /** Measured in the route's frame from another region's (src/sim/skeleton.ts, reframe): drawn by rule, not cut again. */
  reframed?: boolean;
  paths: Record<string, CorridorPathDef>;
  /** Measured along the reference path; each path says where they fall on its own track (featureAt). */
  features: FeatureDef[];
  lines?: LineDef[];
  signals?: SignalDef[];
  /** Secrets found along it, `at` along the reference path. */
  secrets?: SecretDef[];
  notes?: Record<string, string>;
  note?: string;
}

/** One way through a corridor: its track ([lat, lon] about every 20 m), rail level, line speeds and wires, where the
 *  corridor's features fall on it, and its stations with the chainage a train stops at (its platform). */
export interface CorridorPathDef {
  track: [number, number][];
  profile?: [number, number][];
  speeds: [number, number][];
  electrified?: [number, boolean][];
  featureAt?: Record<string, [number, number]>;
  /** A tram's street-running ([chainage m where it starts, in the street], increasing); its own way elsewhere. */
  street?: [number, boolean][];
  /** The street's lights a tram meets, chainage m along it (tools/line/transit.mjs); the journey draws its waits there. */
  streetSignals?: number[];
  /** Its stations, and for a tram or metro stop the side its platform is on, the train running the path's way. */
  stations: { place: string; at: number; platform?: string; side?: 'left' | 'right' }[];
  /** Where it crosses into another country (from OpenStreetMap's boundaries, by tools/build-line.mjs). */
  borders?: BorderDef[];
  notes?: Record<string, string>;
}

/** Where corridors join: at a station both serve, where a passenger changes on foot, or a train runs on from one to the
 *  other (`through`: the corridors trains run on between, in pairs from and to). */
export interface JunctionDef { id: string; place: string; corridors: string[]; through?: [string, string][]; note?: string }

/** A train operator: its country, the language it announces in, its livery and who checks the tickets. */
export interface OperatorDef { country: string; lang: string; livery?: string; staff?: string; note?: string }
/** A unit in the registry: its usual cars, and two decks where it has them (src/sim/units.ts builds it so). */
export interface UnitDef { cars: number; decks?: 1 | 2; note?: string }

/** A service pattern: a line's stopping pattern, the times it leaves at through the day, and its announcements; the
 *  timetable is generated from these (src/sim/network.ts, timetable). Made up but realistic. */
export interface PatternDef {
  id: string;
  /** What its departures are called: `<run>-<HHMM>` (its id, if not given). */
  run?: string;
  corridor: string; path: string;
  /** Where the train runs on beyond its first corridor (a corridor that joins part-way): from `from`, a station both
   *  corridors serve, onto `corridor`'s `path`; `call` is the index of the first of its calls on that corridor (the
   *  junction's own call where it stops there). Chainage is carried through the join (src/sim/network.ts, joinCorridors). */
  /** `cross`: the train calls at the junction at the platform it came in on and crosses to this path beyond it (Stoke-on-
   *  Trent going north). */
  then?: { corridor: string; path: string; from: string; call: number; cross?: boolean }[];
  /** The OpenStreetMap route relation it was made from (tools/line/), if any. */
  relation?: number;
  service: ServiceDef;
  /** Its calls in order: minutes after it leaves the first (arr and dep), and the platform; `at` where the train stops
   *  somewhere other than the path's own stop for the place. */
  calls: { place: string; platform?: string; arr?: number; dep?: number; at?: number;
    /** A call made only to pick up (nobody gets off) or only to set down (nobody gets on): a sleeper's on its way out
     *  of London and back (src/sim/calls.ts). Absent, both. */
    only?: 'pick-up' | 'set-down' }[];
  /** When it leaves the first call: these minutes past each hour, from the first hour to the last inclusive; or, with
   *  `every` and no minutes, every so many minutes from a minute past the hour drawn from the timetable's seed. */
  minutes?: number[];
  every?: number;
  hours: [number, number];
  /** The same train after a platform alteration at a place: its platform, path, and anything said differently. */
  alts?: { run: string; place: string; platform: string; path: string; at?: Record<string, number>; announcements?: AnnouncementDef[]; note?: string }[];
  announcements?: AnnouncementDef[];
  /** Its times were worked out with its dull stretches condensed (src/sim/condense.ts), so the sim condenses them too. */
  condense?: boolean;
  /** The least a passenger rides it, minutes: a sleeper sells no short hops, so the planner never takes one a stop or two. */
  minRide?: number;
  timesNote?: string;
}

// ---- the skeleton (src/data/network/skeleton/, docs/decisions/ADR-2026-11-29-tiers.md) ----

/** The skeleton's index (src/data/network/skeleton/index.json): every station of every country it covers by rule from
 *  open data (tools/build-network.mjs), compact, loaded once by the page and folded into the network (src/sim/skeleton.ts,
 *  addSkeleton) where nothing built is there already. Each country's lines and trains are in its lines file
 *  (SkeletonLinesDef, loaded for a journey through it, addSkeletonLines); a corridor's body is in its region's file.
 *  (A version 1 index, and the tests' small ones, carry their corridors and patterns themselves.) */
/** A country's sights' one-line descriptions (src/data/descriptions/<cc>.json, tools/descriptions.mjs, Wikidata's, CC0):
 *  the languages, and for each sight by its Wikidata id its sitelinks (how widely it's known) and a description in each
 *  of the languages in order ('' where Wikidata has none). */
export interface DescriptionsDef { langs: string[]; items: Record<string, [number, ...string[]]> }

export interface SkeletonIndexDef {
  version: 1 | 2 | 3;
  note?: string;
  /** Its places' kind (a transit run's are tram and metro stops), and its line bodies' folder under
   *  src/data/network/skeleton/ (CorridorIndexDef.body); a national skeleton's are stations, its bodies in `regions/`. */
  placeKind?: 'station' | 'stop';
  key?: string;
  /** Per country: the language, the day and morning, the fare, the credits a skeleton region of it takes, and the
   *  countries its trains run into (a train calling in both, or a built line over the border). */
  countries: Record<string, { lang: string; date: string; start: string; fare: { currency: string; base: number; perKm: number }; credits?: string[]; links?: string[] }>;
  /** The skeleton's regions: a built region of the same id keeps its own frame and only gains the places and lines.
   *  `lang` where its trains speak other than the country's (Flanders, French Switzerland). */
  regions: Record<string, { name: string; country: string; origin: LatLon; lang?: string }>;
  /** Every station: [id, name, lat, lon, region, code, other names?, settlement?, altitude?]; the id '' where it's the
   *  name's own (src/sim/skeleton.ts, slugOf: Köln Hauptbahnhof is koln-hauptbahnhof); code is Great Britain's CRS, or ''; the other names are its names in the other languages there and
   *  English (Welsh, Gaelic, Irish; Bruxelles-Midi's Dutch and English; Köln's Cologne), [] when only what follows is
   *  given; the settlement, a size hint for the town round it, is OSM's nearest place node as [kind, population?]
   *  (PlaceDef.settlement), [] for none; the altitude in metres, OSM's ele. */
  places?: SkeletonPlace[];
  /** Version 3: the regions in order, and every station in brief, [id, name, region (its place in regionIds), lat, lon
   *  (to 0.01 degrees), other names?] (the id '' where it's the name's own); each country's places in full are in
   *  places/<country>.json (SkeletonPlacesDef), loaded with its lines. */
  regionIds?: string[];
  stations?: SkeletonStation[];
  /** The page's brief index (skeleton/brief.json): no `stations`, their number here; each country's in
   *  skeleton/stations/<country>.json (SkeletonStationsDef), folded in as they come (src/sim/skeleton.ts fillStations). */
  stationCount?: number;
  /** The stations trains only pass (no train calls there): not offered as a start or an end. */
  passed?: string[];
  /** The region each built station the skeleton's lines serve stands in, where that isn't its frame's (Euston, built in
   *  Greater Manchester's frame, is in Greater London): the picker lists it there (PlaceIndexDef.area). */
  areas?: Record<string, string>;
  /** The parts of the network no train joins to the rest (an island's line), the largest left out: a journey is offered
   *  only within one. Built stations among them by their own ids. */
  parts?: string[][];
  corridors?: SkeletonLinesDef['corridors'];
  operators: Record<string, OperatorDef>;
  units: Record<string, UnitDef>;
  patterns?: SkeletonPatternDef[];
  /** How a line's announcements go, by language: {to}, {calls} and {next} are filled in (src/sim/skeleton.ts). */
  announce: Record<string, { board: string; next: string; last: string; and: string }>;
}
/** A country's skeleton lines (src/data/network/skeleton/lines/<country>.json): every line that calls in it, and their
 *  trains. A line over a border is in both countries' files. */
export interface SkeletonLinesDef {
  country?: string;
  /** Every line: its region, the file of its body where that isn't its region's, its stations in order (each a
   *  station's place in the index's list, or a built place's id; none where they're its twin's the other way round), length (km), its OpenStreetMap route relation, its
   *  other direction where there's one, and its name where that isn't its first and last stations' ("A to B"). */
  corridors: Record<string, { name?: string; region: string; file?: string; stations?: (string | number)[]; km: number; osm: number; twin?: string; mode?: TransitMode }>;
  /** Service patterns: the corridor's stations it calls at, [station index, arr, dep] (minutes after leaving the
   *  first; -1 for none), and the rest of a PatternDef's fields. */
  patterns: SkeletonPatternDef[];
  /** The operators its trains run as (carried here, not in the brief: each country's with its lines). */
  operators?: Record<string, OperatorDef>;
}
/** A country's stations for the page (src/data/network/skeleton/stations/<country>.json, tools/line/skeleton-split.mjs):
 *  its own, and those over the border its lines and places name, each at its place in the index's list (`k`), its id
 *  that of the whole index folded (so a station's id never depends on which countries came first). */
export interface SkeletonStationsDef {
  country: string; k: number[]; stations: SkeletonStation[];
  /** Each station's part of the network (SkeletonIndexDef.parts), in k's order, -1 for the main one; and those no train
   *  calls at (SkeletonIndexDef.passed), by their place in k: carried here, not in the brief, so a journey fetches only
   *  its countries' before the start screen. */
  part?: number[]; passed?: number[];
}
/** Which country a skeleton station is in, by id, for ids starting with one character (skeleton/where/<c>.json): the
 *  page finds a journey's countries before their stations come. */
export type SkeletonWhereDef = Record<string, string>;
export type SkeletonStation = [string, string, number, number, number] | [string, string, number, number, number, string[]];
/** A country's skeleton places in full (src/data/network/skeleton/places/<country>.json): its stations and those over
 *  the border its lines call at, [station (its place in the index's list), lat, lon, code, settlement, altitude?]. */
export interface SkeletonPlacesDef { country?: string; places: ([number, number, number, string, SkeletonSettlement] | [number, number, number, string, SkeletonSettlement, number])[] }
/** A skeleton region's stations' platforms and buildings from OpenStreetMap (src/data/network/skeleton/platforms/<region>.json,
 *  tools/line/skeleton-platforms.mjs), each station by its place in the index; expanded into its place's platforms and
 *  structures (src/sim/skeleton.ts, stationParts). Points are a Google encoded polyline at 1e-6 degrees, the first from
 *  the station's own position. */
export interface SkeletonPlatformsDef { region: string; note?: string; stations: Record<string, SkeletonStationParts> }
export interface SkeletonStationParts { p?: SkeletonPlatform[]; s?: SkeletonStructure[] }
/** [number, points (an area's outline, or a platform line's edge), flags, its OSM element, { track (OSM's
 *  railway:track_ref), width (m, a line's), height (m above the rail, OSM's height) }?]. Flags: 1 shelter, 2 bench,
 *  4 lit, 8 covered, 16 tactile paving, 32 a line (its edge, no outline), 64 numbered by rule (OSM gives none). */
export type SkeletonPlatform = [string, string, number, string] | [string, string, number, string, { track?: string; width?: number; height?: number }];
/** [kind (a train shed by the one rule, tools/line/sheds.mjs), outline, its OSM element, { name, height, minHeight,
 *  levels, roof, roofHeight, material }?]. */
export type SkeletonStructure = [StructureDef['kind'], string, string] | [StructureDef['kind'], string, string, { name?: string; height?: number; minHeight?: number; levels?: number; roof?: string; roofHeight?: number; material?: string }];
export type SkeletonSettlement = [NonNullable<PlaceDef['settlement']>['kind'], number?] | [];
export type SkeletonPlace = [string, string, number, number, string, string] | [string, string, number, number, string, string, string[]]
  | [string, string, number, number, string, string, string[], SkeletonSettlement] | [string, string, number, number, string, string, string[], SkeletonSettlement, number];
export interface SkeletonPatternDef {
  id: string; corridor: string; operator: string; headsign: string; unit: string; cars: number;
  /** Its kind of service for the train by rule (src/sim/units.ts), where the skeleton import wrote it. */
  kind?: ServiceKind;
  /** [index of its station on the line, arr, dep (minutes, -1 none), 1 pick up only or 2 set down only (OSM's
   *  stop_entry_only and stop_exit_only)?]. */
  calls: ([number, number, number] | [number, number, number, 1 | 2])[];
  minutes?: number[]; every?: number; hours: [number, number];
  /** Its announcements' language, where it isn't its operator's (a Flemish line of SNCB's). */
  lang?: string;
  /** Its times were worked out with its long stretches condensed (src/sim/condense.ts), so the sim condenses them too. */
  condense?: boolean;
  /** The least a passenger rides it, minutes (a sleeper's). */
  minRide?: number;
  /** Where it runs on beyond its corridor: from `from`, a station both serve, onto `corridor` (its main path), and so
   *  on; its calls' station indexes are then into the stations joined (the first corridor's up to each junction, the
   *  next one's beyond it). A through train over lines mapped apart (src/sim/skeleton.ts, foldPattern). */
  then?: { corridor: string; from: string }[];
  note?: string;
}

/** A skeleton region's file (src/data/network/skeleton/regions/<region>.json): the bodies of its lines. */
export interface SkeletonRegionDef { region: string; corridors: Record<string, SkeletonCorridorDef | SkeletonReverseDef> }
/** A line OSM maps one way only, run the other way by rule: the body of the line it reverses, in the same file. */
export interface SkeletonReverseDef { reverse: string }
/** A skeleton line's body: its track as a Google encoded polyline (1e-5 degrees, simplified to a few metres; expanded
 *  to a point about every 20 m), line speeds and wires ([chainage m, value], increasing), each station's chainage, its
 *  gauge where it isn't standard, and its tunnels and viaducts ([kind, name, from m, to m]). */
export interface SkeletonCorridorDef {
  line: string;
  speeds: [number, number][];
  electrified?: [number, boolean][];
  stations: [string, number][];
  gauge?: number;
  features?: [FeatureKind, string, number, number][];
  /** A tram's street-running, where OSM tags its ways embedded ([chainage m, in the street]). */
  street?: [number, boolean][];
  /** Where it crosses from one country to another, by their boundaries ([chainage m, the country left, the country
   *  entered], ISO 3166 alpha-2): the leg's borders, over the rule's (src/sim/borders.ts). */
  borders?: [number, string, string][];
  note?: string;
}
