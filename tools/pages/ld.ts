// The journey and station pages' structured data (docs/DESIGN.md, Journey and station pages), typed against schema.org
// by schema-dts so `tsc` (tsconfig.json includes this file) catches a property the schema doesn't have: a breadcrumb
// trail on every page, a TrainTrip on a journey's and a TrainStation on a station's. tools/pages/html.mjs calls these
// through tsx and writes the result into the page's JSON-LD.
import type { BreadcrumbList, TrainStation, TrainTrip, WithContext } from 'schema-dts';

/** The breadcrumb trail: each crumb's name, and its address where it has one (the last, the page itself, has none). */
export function breadcrumbs(crumbs: [string, string | null][]): WithContext<BreadcrumbList> {
  return {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: crumbs.map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, ...(item !== null ? { item } : {}) })),
  };
}

/** A journey: from one station to another, by the operator where it's known. */
export function trainTrip(o: { from: string; to: string; operator?: string | null }): WithContext<TrainTrip> {
  return {
    '@context': 'https://schema.org', '@type': 'TrainTrip', name: `${o.from} – ${o.to}`,
    departureStation: { '@type': 'TrainStation', name: o.from }, arrivalStation: { '@type': 'TrainStation', name: o.to },
    ...(o.operator ? { provider: { '@type': 'Organization', name: o.operator } } : {}),
  };
}

/** A station, where it is. */
export function trainStation(o: { name: string; lat: number; lon: number }): WithContext<TrainStation> {
  return { '@context': 'https://schema.org', '@type': 'TrainStation', name: o.name, geo: { '@type': 'GeoCoordinates', latitude: o.lat, longitude: o.lon } };
}
