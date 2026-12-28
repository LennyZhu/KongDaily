import { groupNearbyStops, type NearbyStopGroup } from '@/nearby-stop-groups';
import { nearbyBusSourceRevision, prepareNearbyBusIndex, readNearbyBusStops, type BusSearchRadius, type Coordinates } from '@/nearby-bus-data';
import { prepareNearbyRouteIndex, readNearbyRoutes } from '@/nearby-stop-routes';
import { compareNearbyBusGroups, groupNearbyBusRoutes, type NearbyBusRouteGroup } from '@/nearby-bus-groups';
import type { NearbyLandmark } from '@/nearby-bus-landmarks';
import { gmbNearbySnapshotDate, nearbyGmbRows, type GmbNearbyResultRow } from '@/nearby-gmb';
import type { FerryNearbyRow } from '@/nearby-hkkf';
import { nearbyRailwayRows, type NearbyRailwayRow } from '@/nearby-railway';
import { railwayGeoSource } from '@/railway-station-geo';
import { nearbyTramRows, type TramNearbyRow } from '@/nearby-tram';
import { tramFeatureEnabled } from '@/tram-feature';
import { tramSource } from '@/tram-static';
import { hkkfPreviewEnabled } from '@/hkkf-preview';
import type { NearbyLocationTrace } from '@/nearby-location-diagnostics';
import type { TransportMode } from '@/components/transport-ui';
import { nearbyDefaultDistance } from '@/nearby-distance';

export const nearbyHistoryAge = 5 * 60_000;
type Mode = 'routes' | 'stops';
export type Reference = { kind: 'current'; point: Coordinates; approximate?: boolean; locatedAt: number }
  | { kind: 'landmark'; landmark: NearbyLandmark; point: Coordinates };
export type TransitRow = NearbyBusRouteGroup | NearbyStopGroup | NearbyRailwayRow | GmbNearbyResultRow | FerryNearbyRow | TramNearbyRow;
export type NearbyQuery = { reference: Reference; radius: BusSearchRadius; view: Mode; mode: TransportMode };
type Provider = 'bus' | 'mtr' | 'lightRail' | 'minibus' | 'tram' | 'ferry';
type ProviderRows = Partial<Record<Provider, TransitRow[]>>;
export type TransitSnapshot = {
  key: string; query: NearbyQuery; obtainedAt: number; busRevision: number;
  versions: Partial<Record<Provider, unknown>>;
  providers: ProviderRows; failed: Provider[]; pending: number; rows: TransitRow[];
};
type BrowseState = { sessionKey: string; reference?: Reference; radius: BusSearchRadius; customRadius?: number; mode: TransportMode; views: Record<TransportMode, Mode> };
let browseState: BrowseState | undefined;
export function readNearbyBrowseState(sessionKey: string): BrowseState | undefined {
  if (!browseState || browseState.sessionKey === sessionKey) return browseState;
  // A new navigation entry keeps geographic context, never the previous entry's filters.
  // Snapshot and shared-query caches remain keyed by the actual reference/radius/mode.
  return { ...browseState, sessionKey, mode: 'all', radius: nearbyDefaultDistance, customRadius: nearbyDefaultDistance };
}
export function rememberNearbyBrowseState(state: BrowseState) { browseState = state; }
/** Read-only reuse for traffic news; never acquires location or changes nearby filters. */
export function readNearbyNewsReference(now = Date.now()) {
  const reference = browseState?.reference;
  if (!reference || (reference.kind === 'current' && (now < reference.locatedAt || now - reference.locatedAt >= nearbyHistoryAge))) return;
  return reference;
}

const snapshots = new Map<string, TransitSnapshot>();
const busWork = new Map<string, {
  stops: ReturnType<typeof readNearbyBusStops>;
  routes?: Promise<NearbyBusRouteGroup[]>;
  expiresAt: number;
}>();
const maxEntries = 12;
const busWorkAge = 60_000;
type QueryJob = { listeners: Set<(result: TransitSnapshot) => void>; latest?: TransitSnapshot };
const jobs = new Map<string, QueryJob>();

function retain<T>(cache: Map<string, T>, key: string, value: T) {
  cache.delete(key);
  cache.set(key, value);
  if (cache.size > maxEntries) cache.delete(cache.keys().next().value!);
}
export function nearbyReferenceKey({ kind, point: { latitude, longitude } }: Reference) {
  return `${kind}:${latitude}:${longitude}`;
}
export function nearbyQueryKey(query: NearbyQuery) {
  return `${nearbyReferenceKey(query.reference)}:${query.mode}:${query.view}:${query.radius}`;
}
export function clearNearbyLocationSnapshots() {
  for (const [key, snapshot] of snapshots) if (snapshot.query.reference.kind === 'current') snapshots.delete(key);
  for (const key of busWork.keys()) if (key.startsWith('current:')) busWork.delete(key);
  // Old GPS queries cannot republish into a cache after authorization is lost.
  for (const key of jobs.keys()) if (key.startsWith('current:')) jobs.delete(key);
}
export function readNearbySnapshot(query?: NearbyQuery) {
  if (!query) return;
  const snapshot = snapshots.get(nearbyQueryKey(query));
  const age = snapshot ? Date.now() - snapshot.obtainedAt : Infinity;
  if (snapshot && age >= 0 && age < nearbyHistoryAge
      && (!snapshot.versions.bus || snapshot.busRevision === nearbyBusSourceRevision())) return snapshot;
}

export function nearbyTransitDistance(row: TransitRow) {
  if ('route' in row) return row.stop.distance;
  if (!('kind' in row)) return row.stops[0].distance;
  if (row.kind === 'nearby-railway') return row.location.distance;
  if (row.kind === 'nearby-tram-route' || row.kind === 'nearby-tram-stop') return row.station.distance;
  return row.distance ?? Infinity;
}
function busRows(query: NearbyQuery, revision: number, trace: NearbyLocationTrace): Promise<TransitRow[]> {
  const key = `${nearbyReferenceKey(query.reference)}:${query.radius}:${revision}`;
  let cached = busWork.get(key);
  if (!cached || cached.expiresAt <= Date.now()) {
    trace.mark('provider', { provider: 'bus', result: 'sql-read', count: 1 });
    const stops = readNearbyBusStops(query.reference.point, query.radius);
    cached = { stops, expiresAt: Date.now() + busWorkAge };
    retain(busWork, key, cached);
    void stops.catch(() => { if (busWork.get(key)?.stops === stops) busWork.delete(key); });
  } else {
    trace.mark('provider', { provider: 'bus', result: 'stop-query-reuse' });
  }
  if (query.view === 'stops') return cached.stops.then(groupNearbyStops);
  const work = cached;
  if (!work.routes) {
    const routes = work.stops.then(readNearbyRoutes).then(groupNearbyBusRoutes);
    work.routes = routes;
    void routes.catch(() => { if (work.routes === routes) work.routes = undefined; });
  }
  return work.routes;
}

export function watchNearbyResults(query: NearbyQuery, trace: NearbyLocationTrace, itemKey: (row: TransitRow) => string,
  listener: (result: TransitSnapshot) => void) {
  const key = nearbyQueryKey(query);
  const busRevision = nearbyBusSourceRevision();
  const jobKey = `${key}:${busRevision}`;
  const running = jobs.get(jobKey);
  if (running) {
    running.listeners.add(listener);
    if (running.latest) listener(running.latest);
    return () => { running.listeners.delete(listener); };
  }
  const job: QueryJob = { listeners: new Set([listener]) };
  jobs.set(jobKey, job);
  const { reference: { point }, radius, view, mode } = query;
  const adapters: [Provider, () => TransitRow[] | Promise<TransitRow[]>, () => unknown][] = [];
  const includes = (provider: Provider) => mode === 'all' || mode === provider;
  if (includes('bus')) {
    const sources = prepareNearbyBusIndex(trace);
    adapters.push(['bus', () => sources.then(() => busRows(query, busRevision, trace)), async () => ({
      stops: await sources, routesCapturedAt: view === 'routes' ? await prepareNearbyRouteIndex() : undefined,
    })]);
  }
  if (includes('mtr')) adapters.push(['mtr', () => nearbyRailwayRows(point, radius, view, 'mtr'), () => railwayGeoSource.fetchedAt]);
  if (includes('lightRail')) adapters.push(['lightRail', () => nearbyRailwayRows(point, radius, view, 'lightRail'), () => railwayGeoSource.fetchedAt]);
  if (includes('minibus')) adapters.push(['minibus', () => nearbyGmbRows(point, radius, view), gmbNearbySnapshotDate]);
  if (tramFeatureEnabled && includes('tram')) adapters.push(['tram', () => nearbyTramRows(point, radius, view), () => tramSource.files['STOP_TRAM.xml'].sha256]);
  if (hkkfPreviewEnabled && includes('ferry')) {
    adapters.push(['ferry', () => require('@/hkkf-nearby-preview').nearbyHkkfRows(point, radius, view),
      () => require('../assets/data/hkkf-preview.json').capturedOn + ':' + require('@/td-ferries').tdFerryDate]);
  }
  let remaining = adapters.length;
  const old = snapshots.get(key);
  const canReuse = old && Date.now() - old.obtainedAt < nearbyHistoryAge;
  const providers: ProviderRows = {};
  const failed: Provider[] = [];
  const versions: TransitSnapshot['versions'] = {};
  function publish() {
    if (jobs.get(jobKey) !== job) return;
    const started = Date.now();
    const parts = Object.values(providers);
    const rows = mode === 'all'
      ? parts.flat().map(row => ({ row, distance: nearbyTransitDistance(row), key: itemKey(row) }))
        .sort((a, b) => a.distance - b.distance || ('route' in a.row && 'route' in b.row
          ? compareNearbyBusGroups(a.row, b.row) : a.key.localeCompare(b.key))).map(({ row }) => row)
      : parts[0] ?? [];
    trace.mark('aggregate', { durationMs: Date.now() - started, count: rows.length });
    const result = { key, query, obtainedAt: Date.now(), busRevision, versions: { ...versions },
      providers: { ...providers }, failed: [...failed], pending: remaining, rows };
    job.latest = result;
    if (!remaining) {
      jobs.delete(jobKey);
      // A failed source doesn't discard the successfully queried providers.
      if (parts.length && job.listeners.size) retain(snapshots, key, result);
    }
    for (const receive of job.listeners) receive(result);
  }
  // Batch the synchronous offline completions in one publish. SQLite can finish separately.
  let scheduled = false;
  function enqueuePublish() {
    if (scheduled) return;
    scheduled = true;
    void Promise.resolve().then(() => { scheduled = false; publish(); });
  }
  for (const [provider, load, version] of adapters) {
    const started = Date.now();
    const timer = setTimeout(() => finish(), 12_000);
    let finished = false;
    function finish(rows?: TransitRow[], dataVersion?: unknown) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (rows) { providers[provider] = rows; versions[provider] = dataVersion; }
      else failed.push(provider);
      remaining--;
      trace.mark('provider', { provider, durationMs: Date.now() - started, result: rows ? 'ready' : 'failed', count: rows?.length });
      enqueuePublish();
    }
    if (canReuse && old.providers[provider] && (provider !== 'bus' || old.busRevision === busRevision)) {
      finish(old.providers[provider], old.versions[provider]);
      continue;
    }
    void Promise.resolve().then(load).then(async rows => finish(rows, await version())).catch(() => finish());
  }
  return () => { job.listeners.delete(listener); };
}
