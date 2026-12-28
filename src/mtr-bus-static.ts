import data from '../assets/data/mtr-bus-static.json';
import type { BusRoute } from '@/bus-routes';
import type { RouteStopIdentity } from '@/bus-stops';

export const mtrBusSource = data.source;
export const mtrBusPatterns = data.patterns;
export const mtrBusStops = data.stops;
export const mtrBusRoutes: BusRoute[] = mtrBusPatterns.map(({ stops: _stops, ...pattern }) => ({ source: 'mtrBus', ...pattern,
  direction: pattern.direction as 'outbound' | 'inbound' }));
const byId = new Map(mtrBusPatterns.map(pattern => [pattern.id, pattern]));
const byStop = new Map(mtrBusStops.map(stop => [stop.id, stop]));

export function mtrBusPattern(identity: RouteStopIdentity) {
  if (identity.source !== 'mtrBus') return;
  const pattern = byId.get(`MTR-BUS:${identity.referenceId}:${identity.direction === 'outbound' ? 'O' : 'I'}`);
  return pattern?.number === identity.number && pattern.lineRef === identity.lineRef ? pattern : undefined;
}

export function mtrBusStop(id: string) { return byStop.get(id); }

// A provider can close a sequence gap without changing any stop or line.
// Use the published sequence for boarding and preserve the original SQLite key.
export function mtrFavoriteSequence(identity: RouteStopIdentity, stopId: string) {
  const pattern = mtrBusPattern(identity);
  return pattern && data.favoriteSequences.find(row => row.pattern === pattern.id && row.stopId === stopId);
}
