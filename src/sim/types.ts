// The shapes of a route's data (src/data/routes/*.json) and of a journey in progress. A route is plain JSON: the sim
// reads it, the view draws it, and nothing about a particular line lives in code (docs/DESIGN.md, Routes as data).

export interface LatLon { lat: number; lon: number }

/** A route: one door-to-door journey, as legs (a train, a walk, a coach, a ferry) between places. */
export interface RouteDef {
  id: string;
  name: string;
  /** The frame's origin: game metres are x east and z south of it, y up, metres above Ordnance Datum (or the local
   *  datum where the route leaves Great Britain). A flat projection is fine within ~50 km of it; a longer route is cut
   *  into regions, each with its own origin (docs/DESIGN.md, The frame). */
  origin: LatLon;
  /** The day the journey is set on (ISO date) and the time the passenger arrives at the first stop ("HH:MM"). */
  date: string;
  start: string;
  places: Record<string, PlaceDef>;
  legs: LegDef[];
  /** Things people from the place would recognise, each found somewhere along the journey. */
  secrets?: SecretDef[];
  note?: string;
}

/** A station, stop or port. */
export interface PlaceDef {
  name: string;
  lat: number;
  lon: number;
  /** Its language for announcements (BCP 47, e.g. en-GB, fr-FR, de-DE). */
  lang: string;
  platforms?: PlatformDef[];
  note?: string;
}

export interface PlatformDef {
  id: string;
  /** The platform edge as a line of points, from OpenStreetMap's railway=platform way where it has one. */
  edge?: [number, number][];
  /** Which side of the track the platform is on, looking along the track's chainage (the way the leg runs). */
  side?: 'left' | 'right';
  note?: string;
}

export type LegDef = RailLegDef | WalkLegDef;

export interface RailLegDef {
  kind: 'rail';
  id: string;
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
  note?: string;
}

export interface WalkLegDef {
  kind: 'walk';
  id: string;
  from: string;
  to: string;
  /** The path, [lat, lon] points. */
  path: [number, number][];
  note?: string;
}

export interface ServiceDef {
  operator: string;
  /** What the board shows, e.g. "Manchester Piccadilly". */
  headsign: string;
  /** The unit, e.g. "Class 323", and how many cars. */
  unit: string;
  cars: number;
  lang: string;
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
}

export type FeatureKind = 'viaduct' | 'bridge' | 'overbridge' | 'tunnel' | 'cutting' | 'embankment' | 'river' | 'road' | 'landmark' | 'junction';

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
  note?: string;
}

export interface AnnouncementDef {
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
  note?: string;
}
