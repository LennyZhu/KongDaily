import { compareBusRoutes, matchBusRoutes, routePlaceName, type BusRoute, type RouteName } from '@/bus-routes';
import destinationEvidence from '../assets/data/bus-display-destinations.json';
import { busRouteIndexKey, busSearchRoutes, jointRouteEvidence } from '@/bus-service-mapping';

type DestinationEvidence = [number: string, bound: 'O' | 'I', zh: string, en: string,
  members: [serviceType: string, terminalId: string, stopZh?: string, stopEn?: string][]];

type VerifiedDestination = {
  key: string;
  destination: RouteName;
  terminalName?: RouteName;
};

export type BusRouteGroup = {
  key: string;
  members: readonly BusRoute[];
  defaultRoute: BusRoute;
  terminalName?: RouteName;
  joint?: boolean;
};

export type BusRouteMatch = {
  key: string;
  group: BusRouteGroup;
  matchedRoutes: readonly BusRoute[];
  // This is the actual route opened by the result. It can differ from the catalogue default.
  route: BusRoute;
};

let evidenceByRouteId: Map<string, VerifiedDestination> | undefined;

function verifiedDestinations() {
  if (evidenceByRouteId) return evidenceByRouteId;
  const evidence = new Map<string, VerifiedDestination>();
  for (const [number, bound, zh, en, members] of destinationEvidence.cohorts as DestinationEvidence[]) {
    for (const [serviceType, terminalId, stopZh, stopEn] of members) {
      evidence.set(`KMB-LWB:${number}:${bound}:${serviceType}`, {
        key: `bus_route_group:${JSON.stringify(['kmbLwb', number, bound, terminalId, zh, en])}`,
        destination: { zh, en },
        terminalName: stopZh || stopEn ? { zh: stopZh ?? '', en: stopEn ?? '' } : undefined,
      });
    }
  }
  evidenceByRouteId = evidence;
  return evidence;
}

function verifiedDestination(route: BusRoute) {
  if (route.source !== 'kmbLwb') return;
  const bound = route.direction === 'outbound' ? 'O' : 'I';
  if (route.id !== `KMB-LWB:${route.number}:${bound}:${route.serviceType}`) return;
  const evidence = verifiedDestinations().get(route.id);
  // A changed directory label or a new variant needs refreshed stop evidence. Keep it separate until then.
  if (evidence && route.destination.zh.trim().normalize('NFC') === evidence.destination.zh
    && route.destination.en.trim().normalize('NFC') === evidence.destination.en) return evidence;
}

/** Display identity only. Callers must retain their own exact route/stop identity. */
export function busRouteDisplayIdentity(route: BusRoute) {
  if (route.source === 'mtrBus') return { key: `mtr_bus_group:${JSON.stringify([route.number, route.direction, route.terminalId])}`,
    terminalName: undefined, joint: false };
  const joint = jointRouteEvidence(route);
  if (joint) return { key: `joint_bus_group:${joint.number}:${joint.kmbBound}`, terminalName: undefined, joint: true };
  const evidence = verifiedDestination(route);
  return { key: evidence?.key ?? `bus_route:${busRouteIndexKey(route)}`, terminalName: evidence?.terminalName, joint: false };
}

function compareDefaults(a: BusRoute, b: BusRoute) {
  return Number(b.serviceType === '1') - Number(a.serviceType === '1') || compareBusRoutes(a, b);
}

export function indexBusRouteGroups(routes: readonly BusRoute[]): ReadonlyMap<string, BusRouteGroup> {
  const groups = new Map<string, Omit<BusRouteGroup, 'members'> & { members: BusRoute[] }>();
  const byRouteId = new Map<string, BusRouteGroup>();
  for (const route of busSearchRoutes(routes)) {
    const id = busRouteIndexKey(route);
    if (byRouteId.has(id)) continue;
    const evidence = busRouteDisplayIdentity(route);
    const key = evidence.key;
    let group = groups.get(key);
    if (!group) {
      group = { key, members: [], defaultRoute: route, terminalName: evidence.terminalName, joint: evidence.joint };
      groups.set(key, group);
    } else if (compareDefaults(route, group.defaultRoute) < 0) {
      group.defaultRoute = route;
    }
    group.members.push(route);
    byRouteId.set(id, group);
  }
  return byRouteId;
}

/** Project the full ranked matches. Never pass an already truncated list. */
export function groupBusRouteMatches(
  groups: ReadonlyMap<string, BusRouteGroup>,
  rankedRoutes: readonly BusRoute[],
): BusRouteMatch[] {
  const results = new Map<string, Omit<BusRouteMatch, 'matchedRoutes'> & { matchedRoutes: BusRoute[] }>();
  for (const route of rankedRoutes) {
    const group = groups.get(busRouteIndexKey(route));
    if (!group) continue;
    const result = results.get(group.key);
    if (result) result.matchedRoutes.push(route);
    else results.set(group.key, { key: group.key, group, matchedRoutes: [route], route });
  }
  return [...results.values()];
}

export function searchGroupedBusRoutes(
  routes: BusRoute[],
  input: string,
  groups: ReadonlyMap<string, BusRouteGroup>,
): BusRouteMatch[] {
  return groupBusRouteMatches(groups, matchBusRoutes(busSearchRoutes(routes), input));
}

export function busSearchRouteLabels(route: BusRoute, group: BusRouteGroup, locale: 'zh-HK' | 'en',
  towards: (destination: string) => string) {
  const display = route.source === 'citybus' ? route.display : undefined;
  const destination = routePlaceName(display?.destination ?? route.destination, locale);
  const origin = routePlaceName(display?.origin ?? route.origin, locale);
  if (route.source === 'citybus') return { heading: display ? towards(destination) : [origin, destination].filter(Boolean).join(' – ') };
  if (route.source === 'nlb') return { heading: routePlaceName(route.routeName, locale) };
  if (route.source === 'mtrBus' && route.circular) return { heading: routePlaceName(route.routeName, locale) };
  const terminal = group.terminalName && routePlaceName(group.terminalName, locale);
  const matchedOrigin = origin !== routePlaceName(group.defaultRoute.origin, locale) ? origin : undefined;
  return {
    heading: towards(destination),
    terminal: terminal && terminal !== destination ? terminal : undefined,
    matchedOrigin,
  };
}
