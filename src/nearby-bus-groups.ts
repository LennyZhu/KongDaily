import { busRouteDisplayIdentity } from '@/bus-route-groups';
import type { BusRoute, RouteName } from '@/bus-routes';
import type { NearbyRoute, StationRoute } from '@/nearby-stop-routes';
import { routeStopKey } from '@/bus-stops';
import { jointBoardingKey } from '@/bus-service-mapping';
import { mtrBusPattern } from '@/mtr-bus-static';

export type StationRouteGroup = {
  key: string;
  route: StationRoute;
  members: readonly StationRoute[];
  terminalName?: RouteName;
};

export type NearbyBusRouteGroup = NearbyRoute & {
  key: string;
  members: readonly NearbyRoute[];
  terminalName?: RouteName;
};

const order = new Intl.Collator('en', { numeric: true });

function boardingIdentity(route: StationRoute) {
  const { target, destination } = route;
  let display = { key: routeStopKey(target), terminalName: undefined as RouteName | undefined };
  if (target.source === 'kmbLwb') {
    const raw: BusRoute = {
      id: `KMB-LWB:${target.number}:${target.direction === 'outbound' ? 'O' : 'I'}:${target.serviceType}`,
      source: target.source, number: target.number, direction: target.direction, serviceType: target.serviceType,
      origin: route.origin ?? { zh: '', en: '' }, destination,
    };
    display = busRouteDisplayIdentity(raw);
  }
  if (target.source === 'mtrBus') {
    const pattern = mtrBusPattern(target);
    if (pattern) display = busRouteDisplayIdentity({ ...pattern, source: 'mtrBus', direction: target.direction });
  }
  // A repeated visit may have a different onward journey. Retain each exact visit until verified.
  const occurrence = route.repeatedVisit !== false || target.repeatedStop ? route.id : null;
  const joint = !occurrence && !route.terminalVisit ? jointBoardingKey(target) : undefined;
  return {
    key: joint ?? `bus_boarding_group:${JSON.stringify([target.source, display.key, target.stopId, !!route.terminalVisit, occurrence])}`,
    terminalName: display.terminalName,
  };
}

function compareMembers(a: StationRoute, b: StationRoute) {
  const type = (route: StationRoute) => route.target.source === 'kmbLwb' ? route.target.serviceType : '';
  return Number(type(b) === '1') - Number(type(a) === '1')
    || order.compare(type(a), type(b))
    || a.target.stopSeq - b.target.stopSeq || a.id.localeCompare(b.id);
}

const stationGroups = new WeakMap<readonly StationRoute[], StationRouteGroup[]>();
export function groupStationRoutes(routes: readonly StationRoute[]): StationRouteGroup[] {
  const cached = stationGroups.get(routes);
  if (cached) return cached;
  const groups = new Map<string, Omit<StationRouteGroup, 'members'> & { members: StationRoute[] }>();
  for (const route of routes) {
    const { key, terminalName } = boardingIdentity(route);
    let group = groups.get(key);
    if (!group) {
      group = { key, route, terminalName, members: [] };
      groups.set(key, group);
    } else if (compareMembers(route, group.route) < 0) group.route = route;
    group.members.push(route);
  }
  const result = [...groups.values()];
  stationGroups.set(routes, result);
  return result;
}

const nearbyGroups = new WeakMap<readonly NearbyRoute[], NearbyBusRouteGroup[]>();
export function compareNearbyBusGroups(a: NearbyBusRouteGroup, b: NearbyBusRouteGroup) {
  return a.stop.distance - b.stop.distance
    || order.compare(a.route.target.number, b.route.target.number) || a.key.localeCompare(b.key);
}

export function groupNearbyBusRoutes(candidates: readonly NearbyRoute[]): NearbyBusRouteGroup[] {
  const cached = nearbyGroups.get(candidates);
  if (cached) return cached;
  const groups = new Map<string, NearbyBusRouteGroup & { members: NearbyRoute[] }>();
  for (const candidate of candidates) {
    const { route } = candidate;
    const { key, terminalName } = boardingIdentity(route);
    let group = groups.get(key);
    if (!group) {
      group = { ...candidate, key, terminalName, members: [] };
      groups.set(key, group);
    } else if (candidate.stop.distance < group.stop.distance
      || (candidate.stop.distance === group.stop.distance && compareMembers(route, group.route) < 0)) {
      group.route = route;
      group.stop = candidate.stop;
    }
    group.members.push(candidate);
  }
  const result = [...groups.values()].sort(compareNearbyBusGroups);
  nearbyGroups.set(candidates, result);
  return result;
}
