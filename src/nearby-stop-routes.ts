import { BusFeedError } from '@/bus-data';
import { etaUrl, mergeJointEta, parseEta, readEtaTarget, requestEtaJson, type EtaEntry, type EtaLocale, type EtaSnapshot, type EtaTarget,
  type OperatorEtaResult } from '@/bus-eta';
import { jointEtaTargets } from '@/bus-service-mapping';
import { mtrBusPatterns, mtrBusSource } from '@/mtr-bus-static';
import { fetchMtrBusEta } from '@/bus-eta';
import type { BusSource, RouteName } from '@/bus-routes';
import { routeStopKey, stopVisitKey } from '@/bus-stops';
import type { NearbyBusStop } from '@/nearby-bus-data';
import type { NearbyLocationTrace } from '@/nearby-location-diagnostics';

type RouteRecord = [number: string, bound: string, variant: string, zh: string, en: string, terminal: string,
  originZh?: string, originEn?: string];
type StopRouteIndex = {
  capturedAt: number;
  sources: Record<BusSource, { routes: RouteRecord[]; stops: Record<string, [routeIndex: number, sequence: number][]> }>;
};
type SourceIndex = StopRouteIndex['sources'][BusSource];

export type StationRoute = {
  id: string;
  target: EtaTarget;
  destination: RouteName;
  origin?: RouteName;
  destinationStopId?: string;
  repeatedVisit?: boolean;
  terminalVisit?: boolean;
};

const order = new Intl.Collator('en', { numeric: true });

function loadStopRouteIndex() {
  return preparedIndex ??= import('../assets/data/nearby-stop-routes.json').then(({ default: raw }) => {
    const routes: RouteRecord[] = [], stops: Record<string, [number, number][]> = {};
    mtrBusPatterns.forEach((pattern, index) => {
      routes.push([pattern.number, pattern.direction === 'outbound' ? 'O' : 'I', JSON.stringify([pattern.referenceId, pattern.lineRef]),
        pattern.destination.zh, pattern.destination.en, pattern.terminalId, pattern.origin.zh, pattern.origin.en]);
      for (const stop of pattern.stops) (stops[stop.id] ??= []).push([index, stop.seq]);
    });
    return { capturedAt: raw.capturedAt, sources: { ...raw.sources, mtrBus: { routes, stops } } } as unknown as StopRouteIndex;
  }).catch(error => { preparedIndex = undefined; throw error; });
}
let preparedIndex: Promise<StopRouteIndex> | undefined;

function routesAtStop(table: SourceIndex, source: BusSource, stopId: string) {
  const visits = Object.hasOwn(table.stops, stopId) ? table.stops[stopId] : [];
  const repeated = new Map<number, number>();
  for (const [route] of visits) repeated.set(route, (repeated.get(route) ?? 0) + 1);

  return visits.flatMap(([route, seq]): { route: StationRoute; index: number }[] => {
    const [number, bound, variant, zh, en, terminal, originZh = '', originEn = ''] = table.routes[route];
    const mtr = source === 'mtrBus' ? JSON.parse(variant) as [string, string] : undefined;
    const target = readEtaTarget({
      source, number, stopId, stopSeq: String(seq),
      direction: bound === 'I' ? 'inbound' : bound === 'O' ? 'outbound' : undefined,
      serviceType: source === 'kmbLwb' ? variant : undefined,
      nlbRouteId: source === 'nlb' ? variant : undefined,
      mtrReferenceId: mtr?.[0], mtrLineRef: mtr?.[1],
      repeatedStop: (repeated.get(route) ?? 0) > 1 ? '1' : '0',
    });
    if (!target) return [];
    return [{ index: route, route: {
      target, id: stopVisitKey(target, { id: stopId, seq }), destination: { zh, en },
      origin: originZh || originEn ? { zh: originZh, en: originEn } : undefined,
      destinationStopId: source === 'citybus' ? terminal : undefined,
      repeatedVisit: (repeated.get(route) ?? 0) > 1,
      terminalVisit: seq >= lastSequenceByRoute(table)[route],
    } }];
  });
}

export async function readStationRoutes(source: BusSource, stopId: string) {
  const index = await loadStopRouteIndex();
  const routes = routesAtStop(index.sources[source], source, stopId).map(({ route }) => route)
    .sort((a, b) => order.compare(a.target.number, b.target.number)
      || order.compare(a.target.source === 'nlb' ? a.target.routeId : a.target.direction,
        b.target.source === 'nlb' ? b.target.routeId : b.target.direction)
      || order.compare(a.target.source === 'kmbLwb' ? a.target.serviceType : '',
        b.target.source === 'kmbLwb' ? b.target.serviceType : '')
      || a.target.stopSeq - b.target.stopSeq);

  return { routes, capturedAt: source === 'mtrBus' ? mtrBusSource.capturedAt : index.capturedAt };
}

export type NearbyRoute = { route: StationRoute; stop: NearbyBusStop };

const lastSequences = new WeakMap<SourceIndex, number[]>();

function lastSequenceByRoute(table: SourceIndex) {
  const cached = lastSequences.get(table);
  if (cached) return cached;
  const sequences = table.routes.map(() => 0);
  for (const visits of Object.values(table.stops)) {
    for (const [index, seq] of visits) sequences[index] = Math.max(sequences[index], seq);
  }
  lastSequences.set(table, sequences);
  return sequences;
}

export async function readNearbyRoutes(stops: NearbyBusStop[]) {
  if (!stops.length) return [];
  const { sources } = await loadStopRouteIndex();
  const recommendations = new Map<string, NearbyRoute[]>();
  for (const stop of stops) {
    const table = sources[stop.source];
    const terminals = lastSequenceByRoute(table);
    for (const { route, index } of routesAtStop(table, stop.source, stop.stop_id)) {
      const { target } = route;
      // A loop can visit the same stop ID earlier. Only the final visit has no onward leg.
      if (target.stopSeq >= terminals[index]) continue;
      const key = routeStopKey(target);
      const candidates = recommendations.get(key);
      const previous = candidates?.[0];
      if (candidates && previous && previous.stop.stop_id === stop.stop_id) {
        // Preserve separate visits at the chosen physical stop, including a loop's second boarding leg.
        candidates.push({ route, stop });
        if (target.stopSeq < previous.route.target.stopSeq) {
          candidates[candidates.length - 1] = previous;
          candidates[0] = { route, stop };
        }
      } else if (!previous || stop.distance < previous.stop.distance
        || (stop.distance === previous.stop.distance && target.stopSeq < previous.route.target.stopSeq)) {
        recommendations.set(key, [{ route, stop }]);
      }
    }
  }
  return [...recommendations.values()].flat().sort((a, b) => a.stop.distance - b.stop.distance
    || order.compare(a.route.target.number, b.route.target.number)
    || routeStopKey(a.route.target).localeCompare(routeStopKey(b.route.target))
    || a.route.target.stopSeq - b.route.target.stopSeq);
}

let preparedRouteIndex: Promise<number> | undefined;
export function prepareNearbyRouteIndex(trace?: NearbyLocationTrace) {
  if (preparedRouteIndex) {
    trace?.mark('index', { provider: 'bus-route', result: 'reuse-or-join' });
    return preparedRouteIndex;
  }
  const started = Date.now();
  preparedRouteIndex = loadStopRouteIndex().then(index => {
    for (const table of Object.values(index.sources)) lastSequenceByRoute(table);
    trace?.mark('index', { provider: 'bus-route', durationMs: Date.now() - started, result: 'ready' });
    return index.capturedAt;
  }).catch(error => {
    preparedRouteIndex = undefined;
    throw error;
  });
  return preparedRouteIndex;
}

export function nearbyRouteHref(target: EtaTarget) {
  const routeId = target.source === 'nlb' ? `NLB:${target.routeId}`
    : target.source === 'mtrBus' ? `MTR-BUS:${target.referenceId}:${target.direction === 'outbound' ? 'O' : 'I'}`
    : target.source === 'citybus' ? `CTB:${target.number}`
    : `KMB-LWB:${target.number}:${target.direction === 'outbound' ? 'O' : 'I'}:${target.serviceType}`;
  return { pathname: '/bus/route' as const, params: {
    routeId, stopId: target.stopId, stopSeq: String(target.stopSeq),
    ...(target.source === 'citybus' ? { direction: target.direction } : {}),
  } };
}

export type StationEtaJob = { url: string; source: BusSource; routes: StationRoute[]; locale?: EtaLocale };
export type StationEtaRecord = { snapshot?: EtaSnapshot; error?: BusFeedError; sharedThrough?: number };

export function stationEtaJobs(routes: StationRoute[], locale: EtaLocale) {
  const jobs = new Map<string, StationEtaJob>();
  for (const route of routes) {
    const { target } = route;
    const url = target.source === 'mtrBus' ? JSON.stringify(['mtrBus', target.number, locale]) : target.source === 'kmbLwb'
      ? `https://data.etabus.gov.hk/v1/transport/kmb/stop-eta/${encodeURIComponent(target.stopId)}`
      : etaUrl(target, locale);
    const job = jobs.get(url);
    if (job) job.routes.push(route);
    else jobs.set(url, { url, source: target.source, routes: [route], locale });
  }
  return [...jobs.values()];
}

export function stationEtaError(error: unknown) {
  return error instanceof BusFeedError ? error : new BusFeedError('network');
}

function sharedKmbKey(target: Extract<EtaTarget, { source: 'kmbLwb' }>, entry: EtaEntry) {
  // A matching numbered departure in another service type is shared only at the same route, bound and stop sequence.
  return JSON.stringify([target.number, target.direction, target.stopSeq, entry.etaSequence,
    entry.arrivalAt, entry.destination, entry.remark, entry.generatedAt]);
}

export function parseStationEta(job: StationEtaJob, payload: unknown, receivedAt = Date.now()) {
  const variants = new Map<string, string>();
  return Object.fromEntries(job.routes.map(({ id, target }): [string, StationEtaRecord] => {
    try {
      const snapshot = parseEta(target, payload, receivedAt);
      if (target.source !== 'kmbLwb') return [id, { snapshot }];
      let sharedThrough: number | undefined;
      const entries = snapshot.entries.filter((entry) => {
        if (entry.arrivalAt === undefined || entry.etaSequence === undefined) return true;
        const key = sharedKmbKey(target, entry);
        const owner = variants.get(key);
        if (owner && owner !== target.serviceType) {
          sharedThrough = Math.max(sharedThrough ?? 0, entry.arrivalAt);
          return false;
        }
        variants.set(key, target.serviceType);
        return true;
      });
      return [id, { snapshot: { ...snapshot, entries }, sharedThrough }];
    } catch (error) {
      return [id, { error: stationEtaError(error) }];
    }
  }));
}

export async function fetchStationEta(job: StationEtaJob, signal: AbortSignal, visible?: ReadonlySet<string>): Promise<Record<string, StationEtaRecord>> {
  if (job.source === 'mtrBus') return Object.fromEntries(await Promise.all(job.routes.map(async ({ id, target }): Promise<[string, StationEtaRecord]> => {
    if (target.source !== 'mtrBus') return [id, { error: new BusFeedError('invalid') }];
    try { return [id, { snapshot: await fetchMtrBusEta(target, job.locale ?? 'zh-HK', signal) }]; }
    catch (error) { return [id, { error: stationEtaError(error) }]; }
  })));
  // Keep the existing shared primary request. Partner requests are bounded to visible, reviewed visits.
  const requests = new Map<string, Promise<unknown>>();
  const request = (source: BusSource, url: string) => {
    if (!requests.has(url)) requests.set(url, requestEtaJson(source, url, signal));
    return requests.get(url)!;
  };
  const primary = request(job.source, job.url).then(payload => ({ payload }), error => ({ error: stationEtaError(error) }));
  const joint = job.routes.filter(route => (!visible || visible.has(route.id)) && jointEtaTargets(route.target).length > 1);
  const groups = await Promise.all(joint.map(async (route): Promise<[string, StationEtaRecord]> => {
    const results = await Promise.all(jointEtaTargets(route.target).map(async (target, index): Promise<OperatorEtaResult> => {
      try {
        const payload = index === 0 ? await primary.then(result => {
          if ('error' in result) throw result.error;
          return result.payload;
        }) : await request(target.source, etaUrl(target, 'zh-HK'));
        return { target, snapshot: parseEta(target, payload) };
      } catch (error) { return { target, error: stationEtaError(error) }; }
    }));
    try { return [route.id, { snapshot: mergeJointEta(route.target, results) }]; }
    catch (error) { return [route.id, { error: stationEtaError(error) }]; }
  }));
  const result = await primary;
  if ('error' in result && !joint.length) throw result.error;
  const base = 'payload' in result ? parseStationEta(job, result.payload)
    : Object.fromEntries(job.routes.map(route => [route.id, { error: result.error }]));
  return { ...base, ...Object.fromEntries(groups) };
}
