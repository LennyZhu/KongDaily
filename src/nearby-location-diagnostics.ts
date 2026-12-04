// Development console only: timings, counters and fixed labels; never coordinates or search text.
type Stage = 'enter' | 'feedback' | 'services' | 'permission' | 'recent' | 'current-start' | 'current-join'
  | 'current-end' | 'position' | 'facilities' | 'camera-request' | 'map-ready' | 'camera-settled' | 'end'
  | 'index' | 'provider' | 'aggregate' | 'snapshot' | 'first-results' | 'complete-results' | 'network' | 'refresh-complete';
type Detail = { durationMs?: number; requestId?: number; count?: number; result?: string; provider?: string };
export type NearbyLocationTrace = { mark: (stage: Stage, detail?: Detail) => void };
let traceId = 0;
let transportNavigationStarted: number | undefined;
export function markNearbyTransportNavigation() {
  if (typeof __DEV__ !== 'undefined' && __DEV__) transportNavigationStarted = Date.now();
}
export function takeNearbyTransportNavigationDuration() {
  const started = transportNavigationStarted;
  transportNavigationStarted = undefined;
  const duration = started === undefined ? undefined : Date.now() - started;
  return duration !== undefined && duration >= 0 && duration < 30_000 ? duration : undefined;
}
export function nearbyLocationTrace(scope: 'facilities' | 'transport' | 'location'): NearbyLocationTrace {
  const enabled = typeof __DEV__ !== 'undefined' && __DEV__;
  const id = enabled ? ++traceId : 0;
  const started = Date.now();
  return { mark(stage, detail = {}) {
    if (!enabled) return;
    console.debug('[NearbyLocation]', { scope, id, stage, elapsedMs: Date.now() - started, ...detail });
  } };
}
