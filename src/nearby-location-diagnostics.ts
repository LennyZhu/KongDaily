// Development console only: timings, counters and fixed labels; never coordinates or search text.
type Stage = 'enter' | 'feedback' | 'services' | 'permission' | 'recent' | 'current-start' | 'current-join'
  | 'current-end' | 'position' | 'facilities' | 'camera-request' | 'map-ready' | 'camera-settled' | 'end';
type Detail = { durationMs?: number; requestId?: number; count?: number; result?: string };
export type NearbyLocationTrace = { mark: (stage: Stage, detail?: Detail) => void };
let traceId = 0;
export function nearbyLocationTrace(scope: 'facilities' | 'transport' | 'location'): NearbyLocationTrace {
  const enabled = typeof __DEV__ !== 'undefined' && __DEV__;
  const id = enabled ? ++traceId : 0;
  const started = Date.now();
  return { mark(stage, detail = {}) {
    if (!enabled) return;
    console.debug('[NearbyLocation]', { scope, id, stage, elapsedMs: Date.now() - started, ...detail });
  } };
}
