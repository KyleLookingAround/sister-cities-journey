// Where the sun is for a place, a date and a moment (NOAA's approximation, good to a fraction of a degree), and when it
// rises and sets there: from latitude and longitude, never a fixed place. The moment is in UTC seconds after the
// date's midnight (a journey's base clock less its base country's offset, src/sim/zones.ts). Pure.

const RAD = Math.PI / 180;

/** The day of the year (1 on 1 January) of an ISO date. */
const dayOfYear = (date: string): number => {
  const [y = 2026, m = 1, d = 1] = date.split('-').map(Number);
  return Math.floor((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 0)) / 86400000);
};

/** The equation of time (minutes) and the declination (radians) at a UTC hour of an ISO date. */
function solar(date: string, utcH: number): { eqt: number; decl: number } {
  const g = (2 * Math.PI / 365) * (dayOfYear(date) - 1 + (utcH - 12) / 24);
  const eqt = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  return { eqt, decl };
}

/** The sun's height above the horizon and its bearing from north, clockwise (both radians), at a place and a moment. */
export function sunAt(date: string, utc: number, lat: number, lon: number): { elevation: number; azimuth: number } {
  const utcH = utc / 3600, { eqt, decl } = solar(date, utcH);
  const tst = utcH * 60 + eqt + 4 * lon, ha = (tst / 4 - 180) * RAD, phi = lat * RAD;
  const cosZ = Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(ha);
  const elevation = Math.asin(Math.max(-1, Math.min(1, cosZ)));
  const azimuth = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(phi) - Math.tan(decl) * Math.cos(phi)) + Math.PI;
  return { elevation, azimuth };
}

/** The sun as a unit vector in the game's axes (x east, y up, z south) into out. */
export function sunVector(date: string, utc: number, lat: number, lon: number, out: { x: number; y: number; z: number }): void {
  const { elevation: el, azimuth: az } = sunAt(date, utc, lat, lon);
  out.x = Math.sin(az) * Math.cos(el); out.y = Math.sin(el); out.z = -Math.cos(az) * Math.cos(el);
}

/** Sunrise and sunset (UTC seconds after the date's midnight) at a place, the sun's upper edge on the horizon with the
 *  air's bending (90.833 degrees from overhead); null for a polar day or night. */
export function sunTimes(date: string, lat: number, lon: number): { rise: number; set: number } | null {
  const { eqt, decl } = solar(date, 12), phi = lat * RAD;
  const c = Math.cos(90.833 * RAD) / (Math.cos(phi) * Math.cos(decl)) - Math.tan(phi) * Math.tan(decl);
  if (c < -1 || c > 1) return null;
  const ha = Math.acos(c) / RAD, noon = 720 - 4 * lon - eqt;
  return { rise: (noon - 4 * ha) * 60, set: (noon + 4 * ha) * 60 };
}
/** The local sidereal angle (radians, 0 to 2π) at a place and a moment (UTC seconds after the date's midnight): how far
 *  the stars have turned, for the night sky (src/render/sky.ts). Greenwich mean sidereal time (the IAU 1982 formula's
 *  first two terms, good to a second over centuries) plus the longitude. */
export function siderealAngle(date: string, utc: number, lon: number): number {
  const [y = 2026, m = 1, d = 1] = date.split('-').map(Number);
  const jd = Date.UTC(y, m - 1, d) / 86400000 + 2440587.5 + utc / 86400;
  const gmst = 280.46061837 + 360.98564736629 * (jd - 2451545);
  return ((((gmst + lon) % 360) + 360) % 360) * RAD;
}

/** The moon at a place and a moment: a unit vector in the game's axes (x east, y up, z south) into out, and how much of
 *  its face is lit (0 new to 1 full), returned. A low-precision orbit (the main terms of its longitude and latitude,
 *  good to about a degree, plenty for a disc in the sky), turned into the sky by the local sidereal angle. */
export function moonVector(date: string, utc: number, lat: number, lon: number, out: { x: number; y: number; z: number }): number {
  const [y = 2026, m = 1, d = 1] = date.split('-').map(Number);
  const n = Date.UTC(y, m - 1, d) / 86400000 + 2440587.5 + utc / 86400 - 2451545;
  const L = 218.316 + 13.176396 * n, M = (134.963 + 13.064993 * n) * RAD, F = (93.272 + 13.22935 * n) * RAD;
  const lam = (L + 6.289 * Math.sin(M)) * RAD, bet = 5.128 * Math.sin(F) * RAD, eps = 23.44 * RAD;
  // ecliptic to equatorial
  const ra = Math.atan2(Math.sin(lam) * Math.cos(eps) - Math.tan(bet) * Math.sin(eps), Math.cos(lam));
  const dec = Math.asin(Math.sin(bet) * Math.cos(eps) + Math.cos(bet) * Math.sin(eps) * Math.sin(lam));
  // equatorial to the sky here: the hour angle from the local sidereal angle
  const ha = siderealAngle(date, utc, lon) - ra, phi = lat * RAD;
  const el = Math.asin(Math.max(-1, Math.min(1, Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(ha))));
  const az = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi)) + Math.PI;
  out.x = Math.sin(az) * Math.cos(el); out.y = Math.sin(el); out.z = -Math.cos(az) * Math.cos(el);
  // the phase: how far round from the sun it is along the ecliptic
  const sunLon = (280.46 + 0.9856474 * n + 1.915 * Math.sin((357.528 + 0.9856003 * n) * RAD)) * RAD;
  return (1 - Math.cos(lam - sunLon)) / 2;
}
