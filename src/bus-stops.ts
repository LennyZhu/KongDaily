import type { BusDirection, BusRoute, BusSource, RouteName } from '@/bus-routes';
import { busSearchRoutes, rememberBusSequence } from '@/bus-service-mapping';
import { mtrBusPattern } from '@/mtr-bus-static';
import { isNearHongKong, type Coordinates } from '@/nearby-bus-data';

export type TravelDirection = Exclude<BusDirection, 'listed'>;
export type StopNameSource = Exclude<BusSource, 'nlb'>;
export type RouteStopIdentity = { number: string } & (
  { source: 'kmbLwb'; direction: TravelDirection; serviceType: string }
  | { source: 'citybus'; direction: TravelDirection }
  | { source: 'mtrBus'; direction: TravelDirection; referenceId: string; lineRef: string }
  | { source: 'nlb'; routeId: string }
);
export type RouteStop = {
  seq: number;
  id: string;
  name?: RouteName;
  someDeparturesOnly?: boolean;
  coordinate?: Coordinates;
};
export type BusStop = { id: string; name: RouteName; coordinate?: Coordinates };
export type RouteSequenceChoice = { identity: RouteStopIdentity; catalogueRoute?: BusRoute };

export function routeOptionKey(route: BusRoute) {
  return route.source === 'nlb' ? route.routeId : route.source === 'mtrBus' ? route.referenceId : route.serviceType;
}

export function routeSequenceChoices(routes: BusRoute[], option?: string): RouteSequenceChoice[] {
  const first = routes[0];
  if (!first) return [];
  if (first.source === 'mtrBus') return routes.filter((route): route is Extract<BusRoute, { source: 'mtrBus' }> =>
    route.source === 'mtrBus' && route.referenceId === option)
    .map(route => ({ identity: { source: 'mtrBus', number: route.number, direction: route.direction,
      referenceId: route.referenceId, lineRef: route.lineRef }, catalogueRoute: route }));
  if (first.source === 'nlb') {
    const route = routes.find((entry) => entry.source === 'nlb' && entry.routeId === option);
    return route?.source === 'nlb' ? [{
      identity: { source: 'nlb', number: route.number, routeId: route.routeId },
      catalogueRoute: route,
    }] : [];
  }
  if (first.source === 'citybus') {
    const verified = busSearchRoutes(routes).flatMap((route): RouteSequenceChoice[] =>
      route.source === 'citybus' && route.display ? [{
        identity: { source: 'citybus', number: route.number, direction: route.display.direction },
        catalogueRoute: route,
      }] : []);
    if (verified.length) return verified;
    // Unknown or changed catalogue pair: probe live sequences without advertising either direction.
    return (['outbound', 'inbound'] as const).map((direction) => ({
      identity: { source: 'citybus', number: first.number, direction },
    }));
  }
  return routes
    .filter((route) => route.source === 'kmbLwb')
    .filter((route) => route.serviceType === option)
    .sort((a, b) => Number(a.direction === 'inbound') - Number(b.direction === 'inbound'))
    .map((route) => ({
      identity: { source: 'kmbLwb', number: route.number, direction: route.direction, serviceType: route.serviceType },
      catalogueRoute: route,
    }));
}

export function routeStopKey(identity: RouteStopIdentity) {
  if (identity.source === 'nlb') return JSON.stringify([identity.source, identity.routeId]);
  if (identity.source === 'mtrBus') return JSON.stringify([identity.source, identity.number, identity.direction, identity.referenceId, identity.lineRef]);
  return JSON.stringify([
    identity.source, identity.number, identity.direction,
    identity.source === 'kmbLwb' ? identity.serviceType : null,
  ]);
}

export function stopVisitKey(identity: RouteStopIdentity, stop: RouteStop) {
  return JSON.stringify([routeStopKey(identity), stop.seq, stop.id]);
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>) : undefined;
}

function validStopId(source: StopNameSource, value: unknown): value is string {
  return typeof value === 'string' && (source === 'mtrBus' ? /^[A-Za-z0-9_-]+$/ : source === 'citybus' ? /^\d{6}$/ : /^[A-F0-9]{16}$/i).test(value);
}

function readStopCoordinate(latitude: unknown, longitude: unknown) {
  const number = (value: unknown) => typeof value === 'number' || (typeof value === 'string' && value.trim())
    ? Number(value) : NaN;
  const point = { latitude: number(latitude), longitude: number(longitude) };
  return isNearHongKong(point) ? point : undefined;
}

export function parseRouteStops(identity: RouteStopIdentity, payload: unknown): RouteStop[] {
  const envelope = record(payload);
  if (identity.source === 'mtrBus') {
    const pattern = mtrBusPattern(identity), stops = envelope?.stops;
    if (!pattern || !Array.isArray(stops) || stops.length !== pattern.stops.length || stops.some((value, i) => {
      const stop = record(value); return stop?.id !== pattern.stops[i].id || stop.seq !== pattern.stops[i].seq;
    })) throw new Error('Invalid MTR Bus offline sequence');
    return pattern.stops;
  }
  if (identity.source === 'nlb') {
    const stops = envelope?.stops;
    if (!Array.isArray(stops)) throw new Error('Invalid NLB stop list');

    // NLB V2 documents the order of the array as the route's stop sequence.
    return stops.map((value, index) => {
      const row = record(value);
      const rawId = row?.stopId;
      const id = typeof rawId === 'number' && Number.isSafeInteger(rawId) ? String(rawId) : rawId;
      if (!row || typeof id !== 'string' || !/^\d+$/.test(id)) throw new Error('Invalid NLB stop');
      const coordinate = readStopCoordinate(row.latitude, row.longitude);
      return {
        seq: index + 1,
        id,
        name: {
          zh: typeof row.stopName_c === 'string' ? row.stopName_c.trim() : '',
          en: typeof row.stopName_e === 'string' ? row.stopName_e.trim() : '',
        },
        someDeparturesOnly: row.someDepartureObserveOnly === 1,
        ...(coordinate && { coordinate }),
      };
    });
  }

  const data = envelope?.data;
  if (!Array.isArray(data)) throw new Error('Invalid route-stop catalogue');
  const bound = identity.direction === 'outbound' ? 'O' : 'I';
  const sequenceNumbers = new Set<number>();

  const stops = data.map((value): RouteStop => {
    const row = record(value);
    if (!row || row.route !== identity.number || !validStopId(identity.source, row.stop)) {
      throw new Error('Invalid route-stop row');
    }
    const matches = identity.source === 'citybus'
      ? row.co === 'CTB' && row.dir === bound
      : row.bound === bound && String(row.service_type) === identity.serviceType;
    const seq = typeof row.seq === 'number' || (typeof row.seq === 'string' && /^\d+$/.test(row.seq))
      ? Number(row.seq) : NaN;
    if (!matches || !Number.isSafeInteger(seq) || seq < 1 || sequenceNumbers.has(seq)) {
      throw new Error('Invalid route-stop direction, service type or sequence');
    }
    sequenceNumbers.add(seq);
    return { seq, id: row.stop };
  }).sort((a, b) => a.seq - b.seq);
  rememberBusSequence(identity, stops);
  return stops;
}

export function parseBusStop(source: StopNameSource, id: string, payload: unknown): BusStop {
  const row = record(record(payload)?.data);
  const zh = typeof row?.name_tc === 'string' ? row.name_tc.trim() : '';
  const en = typeof row?.name_en === 'string' ? row.name_en.trim() : '';
  if (!validStopId(source, row?.stop) || row.stop !== id || !(zh || en)) {
    throw new Error('Invalid or missing stop details');
  }
  const coordinate = readStopCoordinate(row.lat, row.long);
  return { id, name: { zh, en }, ...(coordinate && { coordinate }) };
}
