/** ETA1 offline contracts only. No network, UI, source snapshot or production capability changes. */
export type OperatorDirection = 'eastbound' | 'westbound';
export type OperatorStop = Readonly<{
  key: string; locCode: string; queryDirection: OperatorDirection; declaredDirection: string;
  name: Readonly<{ 'zh-HK': string; en: string }>; latitude: number; longitude: number;
}>;
export type BoardingVisit = Readonly<{ key: string; stopId: number; pickDrop: 1 | 2 | 3 }>;
export type CrosswalkEntry = Readonly<{
  tdStopId: number; status: 'verified' | 'ambiguous' | 'unmapped' | 'closed'; reason: string;
  bindings: readonly Readonly<{ operatorKey: string; boardingVisitKeys: readonly string[] }>[];
}>;
export type TramCrosswalk = Readonly<{
  schemaVersion: 1; staticSourceVersion: string; operatorSha256: string;
  operatorStops: readonly OperatorStop[]; entries: readonly CrosswalkEntry[];
}>;
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected object');
  return value as Record<string, unknown>;
}
function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error('Expected array');
  return value;
}
function string(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error('Expected nonempty string');
  return value;
}
function direction(value: unknown): OperatorDirection {
  if (value !== 'eastbound' && value !== 'westbound') throw new Error('Invalid query direction');
  return value;
}
function coordinate(value: unknown, limit: number): number {
  if (typeof value !== 'number' && typeof value !== 'string') throw new Error('Invalid coordinate');
  if (typeof value === 'string' && !value.trim()) throw new Error('Invalid coordinate');
  const n = Number(value);
  if (!Number.isFinite(n) || Math.abs(n) > limit) throw new Error('Invalid coordinate');
  return n;
}
function stop(value: unknown): OperatorStop {
  const row = object(value), name = object(row.name);
  const queryDirection = direction(row.queryDirection), locCode = string(row.locCode);
  if (!/^[A-Z0-9_]+$/.test(locCode) || row.key !== `hkt:stop:${queryDirection}:${locCode}`) throw new Error('Invalid operator identity');
  return Object.freeze({ key: row.key as string, queryDirection, locCode,
    declaredDirection: string(row.declaredDirection), name: Object.freeze({ 'zh-HK': string(name['zh-HK']), en: string(name.en) }),
    latitude: coordinate(row.latitude, 90), longitude: coordinate(row.longitude, 180) });
}
/** A bucket is a query parameter, not proof that a loop or terminus travels in that direction. */
export function parseTramOperatorDirectory(input: unknown): readonly OperatorStop[] {
  const root = object(input);
  if (root.success !== true) throw new Error('Directory unavailable');
  const stations = object(object(root.data).stations), result: OperatorStop[] = [], keys = new Set<string>();
  for (const queryDirection of ['westbound', 'eastbound'] as const) {
    for (const item of list(stations[queryDirection])) {
      const r = object(item);
      const parsed = stop({ key: `hkt:stop:${queryDirection}:${string(r.loc_code)}`, queryDirection,
        locCode: r.loc_code, declaredDirection: r.direction,
        name: { 'zh-HK': r.t_chinese_name, en: r.english_name }, latitude: r.latitude, longitude: r.longitude });
      if (keys.has(parsed.key)) throw new Error('Duplicate operator query identity');
      keys.add(parsed.key); result.push(parsed);
    }
  }
  return Object.freeze(result);
}
/** Validates the reviewed artifact against the current repository and directory, never guesses a replacement. */
export function validateTramCrosswalk(input: unknown, context: Readonly<{
  staticSourceVersion: string; operatorSha256: string; stops: readonly number[];
  visits: readonly BoardingVisit[]; operatorStops: readonly OperatorStop[];
  closedStopIds: readonly number[];
}>): TramCrosswalk {
  const root = object(input);
  if (root.schemaVersion !== 1 || root.staticSourceVersion !== context.staticSourceVersion ||
    root.operatorSha256 !== context.operatorSha256) throw new Error('Crosswalk source/version mismatch');
  const operators = list(root.operatorStops).map(stop), expected = new Map(context.operatorStops.map(stop).map(o => [o.key, o]));
  if (operators.length !== expected.size || new Set(operators.map(o => o.key)).size !== operators.length) throw new Error('Directory identity mismatch');
  for (const o of operators) {
    if (JSON.stringify(o) !== JSON.stringify(expected.get(o.key))) throw new Error('Directory evidence mismatch');
  }
  const visits = new Map(context.visits.map(v => [v.key, v])), stopIds = new Set(context.stops);
  const seen = new Set<number>(), claimed = new Set<string>(), entries: CrosswalkEntry[] = [];
  for (const raw of list(root.entries)) {
    const e = object(raw), id = e.tdStopId;
    if (typeof id !== 'number' || !stopIds.has(id) || seen.has(id)) throw new Error('Unknown/duplicate TD identity');
    seen.add(id);
    const status = e.status;
    if (status !== 'verified' && status !== 'ambiguous' && status !== 'unmapped' && status !== 'closed') throw new Error('Unknown verification status');
    if (context.closedStopIds.includes(id) && status !== 'closed') throw new Error('Closure cannot be lifted by a crosswalk');
    const usedVisits = new Set<string>();
    const bindings = list(e.bindings).map(rawBinding => {
      const b = object(rawBinding), operatorKey = string(b.operatorKey);
      if (status !== 'verified' || !expected.has(operatorKey) || claimed.has(operatorKey)) throw new Error('Unsafe/duplicate operator binding');
      claimed.add(operatorKey);
      const keys = list(b.boardingVisitKeys).map(string);
      if (!keys.length) throw new Error('Binding without a boarding visit');
      for (const key of keys) {
        const v = visits.get(key);
        if (!v || v.stopId !== id || v.pickDrop === 1 || usedVisits.has(key)) throw new Error('Invalid boarding reference');
        usedVisits.add(key);
      }
      return Object.freeze({ operatorKey, boardingVisitKeys: Object.freeze(keys) });
    });
    if (status === 'verified' && !bindings.length) throw new Error('Verified entry has no binding');
    entries.push(Object.freeze({ tdStopId: id, status, reason: string(e.reason), bindings: Object.freeze(bindings) }));
  }
  if (seen.size !== stopIds.size) throw new Error('Incomplete TD review');
  return Object.freeze({ schemaVersion: 1, staticSourceVersion: context.staticSourceVersion,
    operatorSha256: context.operatorSha256, operatorStops: Object.freeze(operators), entries: Object.freeze(entries) });
}
export function resolveTramBoardingVisit(crosswalk: TramCrosswalk, visit: BoardingVisit): OperatorStop | undefined {
  if (visit.pickDrop === 1) return undefined;
  const entry = crosswalk.entries.find(e => e.tdStopId === visit.stopId);
  if (entry?.status !== 'verified') return undefined;
  const binding = entry.bindings.find(b => b.boardingVisitKeys.includes(visit.key));
  return crosswalk.operatorStops.find(o => o.key === binding?.operatorKey);
}
/** Operator values have no timezone suffix. The measured samples agree with Hong Kong local time. */
export function parseTramHongKongTime(value: unknown): number | undefined {
  if (typeof value !== 'string') return undefined;
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(value);
  if (!m) return undefined;
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number);
  if (y < 2000 || mo < 1 || mo > 12 || d < 1 || h > 23 || mi > 59 || s > 59) return undefined;
  const local = Date.UTC(y, mo - 1, d, h, mi, s), round = new Date(local);
  if (round.getUTCFullYear() !== y || round.getUTCMonth() !== mo - 1 || round.getUTCDate() !== d) return undefined;
  return local - 8 * 3600_000;
}
export type TramEtaEntry = Readonly<{
  status: 'live' | 'due' | 'arrived' | 'scheduledDeparture' | 'stale' | 'unreliable';
  sourceType?: 'ACTUAL' | 'SCHEDULED'; destinationCode?: string; destination?: string;
  arrivalAt?: number; scheduledDepartureAt?: number; minutes?: number;
  routeStations: readonly string[];
  // No route ID: destination or debug.route_code does not establish a six-route identity.
}>;
export type TramEtaResult = Readonly<{
  status: 'ready' | 'noForecast' | 'unavailable' | 'requestFailed' | 'stale' | 'unreliable';
  receivedAt: number; sourceGeneratedAt: undefined; entries: readonly TramEtaEntry[];
  reason?: string;
}>;
export type TramEtaContext = Readonly<{
  locCode: string; direction: OperatorDirection; receivedAt: number; now: number;
  failure?: 'network' | 'timeout' | 'cancelled'; httpStatus?: number;
}>;
/** Deliberately catches malformed payloads. No invalid value is coerced into a zero-minute ETA. */
export function normalizeTramEta(input: unknown, context: TramEtaContext): TramEtaResult {
  const result = (status: TramEtaResult['status'], entries: readonly TramEtaEntry[] = [], reason?: string): TramEtaResult =>
    Object.freeze({ status, receivedAt: context.receivedAt, sourceGeneratedAt: undefined, entries: Object.freeze(entries), reason });
  if (context.failure) return result('requestFailed', [], context.failure);
  if (context.httpStatus !== undefined && (context.httpStatus < 200 || context.httpStatus >= 300))
    return result(context.httpStatus === 503 ? 'unavailable' : 'requestFailed', [], `HTTP ${context.httpStatus}`);
  if (!Number.isFinite(context.now) || !Number.isFinite(context.receivedAt) || context.now < context.receivedAt - 5000)
    return result('unreliable', [], 'Device clock/receipt time invalid');
  if (context.now - context.receivedAt > 90_000) return result('stale', [], 'Receipt age exceeds 90 seconds');
  try {
    const root = object(typeof input === 'string' ? JSON.parse(input) : input);
    if (root.success === false) return result('unavailable', [], 'Source reports unavailable');
    if (root.success !== true) throw new Error('Missing success envelope');
    const data = object(root.data);
    if (data.current_station !== context.locCode || data.direction !== context.direction) throw new Error('Station/direction mismatch');
    const rows = list(data.etas);
    if (!rows.length) return result('noForecast');
    const entries = rows.map((raw): TramEtaEntry => {
      try {
        const r = object(raw), destinationCode = string(r.destination_code), destination = string(r.destination);
        const path = list(r.route_stations).map(string);
        if (!path.length || path[0] !== context.locCode) throw new Error('Unreliable current-station path');
        const base = { destinationCode, destination, routeStations: Object.freeze(path) };
        const type = r.eta_type;
        if (type !== 'ACTUAL' && type !== 'SCHEDULED') return Object.freeze({ ...base, status: 'unreliable' });
        const arrived = r.arriving_in === 'ARRIVED';
        const n = typeof r.arriving_in === 'number' ? r.arriving_in :
          typeof r.arriving_in === 'string' && /^\d+$/.test(r.arriving_in) ? Number(r.arriving_in) : NaN;
        const time = parseTramHongKongTime(type === 'ACTUAL' ? r.estimated_arrival_time : r.estimated_dep_time);
        if (time === undefined || (!arrived && (!Number.isSafeInteger(n) || n < 0))) return Object.freeze({ ...base, status: 'unreliable', sourceType: type });
        const secondsFromReceipt = (time - context.receivedAt) / 1000;
        // Engineering guard, not a claim about the upstream timestamp's generation time.
        if (arrived && (type !== 'ACTUAL' || Math.abs(secondsFromReceipt) > 60)) return Object.freeze({ ...base, status: 'unreliable', sourceType: type });
        if (!arrived && Math.abs(secondsFromReceipt - n * 60) > 90) return Object.freeze({ ...base, status: 'unreliable', sourceType: type });
        const timeFields = type === 'ACTUAL' ? { arrivalAt: time } : { scheduledDepartureAt: time };
        if (time < context.now - (arrived ? 60_000 : 0)) return Object.freeze({ ...base, ...timeFields, status: 'stale', sourceType: type });
        return Object.freeze({ ...base, ...timeFields, sourceType: type,
          status: type === 'SCHEDULED' ? (arrived ? 'unreliable' : 'scheduledDeparture') : arrived ? 'arrived' : n === 0 ? 'due' : 'live',
          // ARRIVED remains an explicit observation; do not invent a numerical countdown.
          ...(arrived ? {} : { minutes: Math.max(0, Math.ceil((time - context.now) / 60_000)) }) });
      } catch { return Object.freeze({ status: 'unreliable', routeStations: Object.freeze([]) }); }
    });
    if (entries.every(e => e.status === 'unreliable')) return result('unreliable', entries, 'No reliably parsed forecasts');
    if (entries.every(e => e.status === 'stale' || e.status === 'unreliable')) return result('stale', entries);
    return result('ready', entries);
  } catch (error) { return result('unreliable', [], error instanceof Error ? error.message : 'Invalid response'); }
}
/** A known destination labels a forecast; it never establishes a static route assignment. */
export function resolveTramDestination(code: string, destinations: readonly Readonly<{
  code: string; name: Readonly<{ 'zh-HK': string; en: string }>;
}>[]) {
  const destination = destinations.find(d => d.code === code);
  return destination ? Object.freeze({ code, name: Object.freeze({ ...destination.name }), scope: 'station' as const }) : undefined;
}

/** Future filtering contract, not a route classifier. A full independently reviewed operator path is
 * required. Current special termini/branch crosswalk gaps intentionally leave these proofs absent.
 * Equal destination, a partial route_stations suffix or debug.route_code is insufficient.
 */
export function evaluateTramRouteCompatibility(entry: TramEtaEntry, proof: Readonly<{
  destinationCodes: readonly string[]; fullOperatorPath?: readonly string[];
}>): 'pathCompatible' | 'stationOnly' {
  if (!['live', 'due', 'arrived', 'scheduledDeparture'].includes(entry.status) ||
    !entry.destinationCode || !proof.destinationCodes.includes(entry.destinationCode) ||
    !proof.fullOperatorPath || proof.fullOperatorPath.length < 2 ||
    entry.routeStations.length !== proof.fullOperatorPath.length) return 'stationOnly';
  return entry.routeStations.every((code, i) => code === proof.fullOperatorPath![i]) ? 'pathCompatible' : 'stationOnly';
}
