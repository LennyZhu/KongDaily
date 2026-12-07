import evidence from '../assets/data/bus-service-mapping.json';
import type { BusRoute, RouteName } from '@/bus-routes';
import type { EtaTarget } from '@/bus-eta';
import type { RouteStop, RouteStopIdentity, TravelDirection } from '@/bus-stops';

type DirectionEvidence = (typeof evidence.citybus)[number];
type JointEvidence = (typeof evidence.joint)[number];
const bound = (direction: TravelDirection) => direction === 'outbound' ? 'O' : 'I';
const direction = (value: string): TravelDirection => value === 'O' ? 'outbound' : 'inbound';
const name = (value: string[]): RouteName => ({ zh: value[0], en: value[1] });
const citybus = new Map<string, DirectionEvidence[]>();
for (const row of evidence.citybus) citybus.set(row.number, [...citybus.get(row.number) ?? [], row]);
const projected = new WeakMap<BusRoute, BusRoute[]>();
const sequences = new Map<string, readonly RouteStop[]>();
const sequenceKey = (id: RouteStopIdentity) => id.source === 'nlb' ? `nlb:${id.routeId}`
  : `${id.source}:${id.number}:${id.direction}:${id.source === 'kmbLwb' ? id.serviceType : ''}`;

/** Called by the existing sequence parser for both cached and downloaded data. No extra reads. */
export function rememberBusSequence(identity: RouteStopIdentity, stops: readonly RouteStop[]) {
  sequences.set(sequenceKey(identity), stops);
}

export function verifiedCitybusDirections(route: BusRoute) {
  if (route.source !== 'citybus') return [];
  return (citybus.get(route.number) ?? []).filter(row =>
    JSON.stringify(row.catalogue) === JSON.stringify([route.origin.zh, route.origin.en, route.destination.zh, route.destination.en]));
}

/** Projection only: the raw catalogue ID and operator identity remain intact. */
export function busSearchRoutes(routes: readonly BusRoute[]): BusRoute[] {
  return routes.flatMap(route => {
    if (route.source !== 'citybus' || route.display) return [route];
    const cached = projected.get(route);
    if (cached) return cached;
    const rows = verifiedCitybusDirections(route);
    const result: BusRoute[] = rows.length ? rows.map(row => ({ ...route,
      display: { direction: direction(row.bound), origin: name(row.origin), destination: name(row.destination) },
    })) : [route];
    projected.set(route, result);
    return result;
  });
}

export function busRouteIndexKey(route: BusRoute) {
  return route.source === 'citybus' && route.display ? `${route.id}:${route.display.direction}` : route.id;
}

export function jointRouteEvidence(route: BusRoute) {
  return evidence.joint.find(row => {
    if (row.number !== route.number) return false;
    if (route.source === 'kmbLwb') return row.kmbBound === bound(route.direction)
      && row.catalogue.some(guard => JSON.stringify(guard) === JSON.stringify([
        route.serviceType, route.origin.zh, route.origin.en, route.destination.zh, route.destination.en]));
    return route.source === 'citybus' && !!route.display && row.citybusBound === bound(route.display.direction)
      && verifiedCitybusDirections(route).some(known => known.bound === row.citybusBound);
  });
}

function citybusSequence(identity: Extract<RouteStopIdentity, { source: 'citybus' }>) {
  return sequences.get(sequenceKey(identity)) ?? citybus.get(identity.number)?.find(row => row.bound === bound(identity.direction))
    ?.stops.map(([seq, id]) => ({ seq: Number(seq), id: String(id) }));
}

/** A provider ETA sequence can differ from its union route-stop list. Never relax repeated visits. */
export function isUniqueCitybusVisit(target: EtaTarget) {
  if (target.source !== 'citybus') return false;
  const visits = citybusSequence(target)?.filter(stop => stop.id === target.stopId);
  return visits?.length === 1 && visits[0].seq === target.stopSeq;
}

function jointVisit(target: EtaTarget) {
  if (target.source === 'nlb' || target.source === 'mtrBus') return;
  for (const row of evidence.joint) {
    if (target.number !== row.number || bound(target.direction) !== (target.source === 'citybus' ? row.citybusBound : row.kmbBound)) continue;
    const visit = row.stops.find(stop => target.source === 'citybus'
      ? stop.citybus[0] === target.stopId && Number(stop.citybus[1]) === target.stopSeq
      : stop.kmb.some(([service, id, seq]) => service === target.serviceType && id === target.stopId && Number(seq) === target.stopSeq));
    if (!visit || visit.terminal) continue;
    const current = sequences.get(sequenceKey(target));
    if (current && (current.filter(stop => stop.id === target.stopId).length !== 1
      || !current.some(stop => stop.id === target.stopId && stop.seq === target.stopSeq))) continue;
    return { row, visit };
  }
}

export function jointBoardingKey(target: EtaTarget) {
  const found = jointVisit(target);
  return found ? `joint:${found.row.number}:${found.row.kmbBound}:${found.visit.tdStop}` : undefined;
}

/** Only reviewed operator/stop/visit pairs are eligible, never a route-number or coordinate join. */
export function jointEtaTargets(target: EtaTarget): EtaTarget[] {
  const found = jointVisit(target);
  if (!found) return [target];
  const { row, visit } = found;
  if (target.source === 'kmbLwb') {
    const partner: EtaTarget = { source: 'citybus', number: target.number, direction: direction(row.citybusBound),
      stopId: String(visit.citybus[0]), stopSeq: Number(visit.citybus[1]) };
    return isUniqueCitybusVisit(partner) ? [target, partner] : [target];
  }
  if (target.source === 'citybus' && isUniqueCitybusVisit(target)) {
    // More than one KMB path at this boarding point cannot be selected on behalf of a CTB passenger.
    // Include each actual service explicitly, retaining all individual forecast identities.
    return [target, ...visit.kmb.map(([service, id, seq]): EtaTarget => ({ source: 'kmbLwb', number: target.number,
      direction: direction(row.kmbBound), serviceType: String(service), stopId: String(id), stopSeq: Number(seq) }))];
  }
  return [target];
}

const normalizeDestination = (value: string) => value.normalize('NFKC').replace(/\s+/g, '').toUpperCase();
export function jointEtaDestinationMatches(target: EtaTarget, destination?: RouteName) {
  const row: JointEvidence | undefined = jointVisit(target)?.row;
  if (!row || !destination) return false;
  const expected = [row.destination];
  // This operator's actual terminal ETA publishes this destination alias (retained FB-07 response).
  if (row.etaDestinations) expected.push(...row.etaDestinations);
  return expected.some(pair => destination.zh && normalizeDestination(destination.zh) === normalizeDestination(pair[0])
    || destination.en && normalizeDestination(destination.en) === normalizeDestination(pair[1]));
}

export function isJointBusTarget(target: EtaTarget) { return !!jointBoardingKey(target); }
