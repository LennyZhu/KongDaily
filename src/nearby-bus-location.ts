import * as Location from 'expo-location';

import { isNearHongKong, type Coordinates } from '@/nearby-bus-data';
import { nearbyLocationTrace, type NearbyLocationTrace } from '@/nearby-location-diagnostics';

export type NearbyLocationIssue = 'denied' | 'blocked' | 'timeout' | 'imprecise' | 'outside' | 'unavailable';
export type NearbyPosition = { kind: 'position'; point: Coordinates; accuracy: number; timestamp: number; approximate: boolean };
export type NearbyLocationResult = NearbyPosition | { kind: NearbyLocationIssue | 'cancelled' };
type Permission = Awaited<ReturnType<typeof Location.getForegroundPermissionsAsync>>;
const locationTimeout = 12_000;
const searchAccuracy = 150;
const recentPositionAge = 10_000;
const recentPositionAccuracy = 50;

// One ephemeral entry in the existing shared service. No persistence or location history.
let recent: NearbyPosition | undefined;
let foregroundPrompt: ReturnType<typeof Location.requestForegroundPermissionsAsync> | undefined;
let requestedUndeterminedPermission = false;
let checks: Promise<{ services: boolean; permission: Permission } | undefined> | undefined;
let recentLookup: Promise<NearbyPosition | undefined> | undefined;
let requestId = 0;
type Flight = { id: number; approximate: boolean; consumers: Set<symbol>; promise: Promise<NearbyLocationResult>; finish: (result: NearbyLocationResult) => void };
let current: Flight | undefined;

function bounded<T>(promise: Promise<T>, milliseconds: number): Promise<T | undefined> {
  return new Promise(resolve => {
    const timer = setTimeout(() => resolve(undefined), milliseconds);
    void promise.then(value => { clearTimeout(timer); resolve(value); }, () => { clearTimeout(timer); resolve(undefined); });
  });
}
function approximatePermission(permission: Permission) {
  return permission.ios?.accuracy === 'reduced' || permission.android?.accuracy === 'coarse';
}
function position(value: Location.LocationObject, approximate: boolean): NearbyLocationResult {
  if (!value?.coords) return { kind: 'unavailable' };
  const { latitude, longitude, accuracy } = value.coords;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || !Number.isFinite(value.timestamp)
      || value.timestamp > Date.now() || Date.now() - value.timestamp > recentPositionAge) return { kind: 'unavailable' };
  const point = { latitude, longitude };
  if (!isNearHongKong(point)) return { kind: 'outside' };
  if (accuracy === null || !Number.isFinite(accuracy) || accuracy < 0 || accuracy > searchAccuracy) return { kind: 'imprecise' };
  return { kind: 'position', point, accuracy, timestamp: value.timestamp, approximate: approximate || accuracy > recentPositionAccuracy };
}
function reusable(value?: NearbyPosition): value is NearbyPosition {
  const age = value ? Date.now() - value.timestamp : Infinity;
  return !!value && !value.approximate && age >= 0 && age <= recentPositionAge && value.accuracy <= recentPositionAccuracy;
}
async function permissionChecks(trace: NearbyLocationTrace) {
  if (!checks) {
    const start = Date.now();
    const pending = bounded(Promise.all([
      Location.hasServicesEnabledAsync().then(services => {
        trace.mark('services', { durationMs: Date.now() - start, result: services ? 'enabled' : 'disabled' });
        return services;
      }),
      Location.getForegroundPermissionsAsync().then(permission => {
        trace.mark('permission', { durationMs: Date.now() - start, result: permission.granted ? 'granted' : 'not-granted' });
        return permission;
      }),
    ]).then(([services, permission]) => ({ services, permission })), locationTimeout)
      .finally(() => { if (checks === pending) checks = undefined; });
    checks = pending;
  }
  return checks;
}

function invalidate() {
  recent = undefined;
  current?.finish({ kind: 'cancelled' });
}
export function resetNearbyLocationAuthorization() {
  checks = undefined;
  recentLookup = undefined;
  invalidate();
}
async function readRecent(trace: NearbyLocationTrace) {
  if (reusable(recent)) { trace.mark('recent', { result: 'memory', durationMs: 0 }); return recent; }
  recent = undefined;
  if (!recentLookup) {
    const start = Date.now();
    const pending = bounded(Promise.resolve().then(() => Location.getLastKnownPositionAsync({ maxAge: recentPositionAge, requiredAccuracy: recentPositionAccuracy })), 300)
      .then(value => {
        const result = value ? position(value, false) : undefined;
        const valid = result?.kind === 'position' && reusable(result) ? result : undefined;
        trace.mark('recent', { durationMs: Date.now() - start, result: valid ? 'system' : 'miss' });
        return valid;
      }).finally(() => { if (recentLookup === pending) recentLookup = undefined; });
    recentLookup = pending;
  }
  return recentLookup;
}
function currentPosition(permission: Permission, trace: NearbyLocationTrace, deadline: number): Flight {
  if (current && current.approximate !== approximatePermission(permission)) invalidate();
  if (current) { trace.mark('current-join', { requestId: current.id }); return current; }
  let resolve!: (value: NearbyLocationResult) => void;
  const flight: Flight = { id: ++requestId, approximate: approximatePermission(permission), consumers: new Set(), promise: new Promise(done => { resolve = done; }), finish };
  const start = Date.now();
  let finished = false;
  const timer = setTimeout(() => finish({ kind: 'timeout' }), Math.max(1, deadline - Date.now()));
  function finish(result: NearbyLocationResult) {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    if (current === flight) current = undefined;
    trace.mark('current-end', { requestId: flight.id, durationMs: Date.now() - start, result: result.kind });
    resolve(result);
  }
  current = flight;
  trace.mark('current-start', { requestId: flight.id, count: 1 });
  // Balanced fits nearby discovery; retain the existing 150m acceptance limit, not a relaxed cache threshold.
  void Promise.resolve().then(() => Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced })).then(value => {
    if (finished) return;
    const result = position(value, approximatePermission(permission));
    if (result.kind === 'position' && flight.consumers.size && reusable(result)) recent = result;
    finish(result);
  }, () => finish({ kind: 'unavailable' }));
  return flight;
}
function consume(flight: Flight, signal: AbortSignal) {
  return new Promise<NearbyLocationResult>(resolve => {
    const consumer = Symbol();
    let done = false;
    const finish = (result: NearbyLocationResult) => {
      if (done) return;
      done = true;
      flight.consumers.delete(consumer);
      signal.removeEventListener('abort', cancel);
      resolve(result);
    };
    const cancel = () => finish({ kind: 'cancelled' });
    flight.consumers.add(consumer);
    signal.addEventListener('abort', cancel);
    if (signal.aborted) cancel();
    void flight.promise.then(finish);
  });
}

// Every caller revalidates authorization before cache use; simultaneous callers share checks and the native fix.
export async function locateNearbyBusStops(signal: AbortSignal, allowPermissionPrompt: boolean | 'undetermined' = true,
  reuseRecentPosition = false, trace = nearbyLocationTrace('location'), onAuthorized?: (approximate: boolean) => void): Promise<NearbyLocationResult> {
  const controller = new AbortController();
  const deadline = Date.now() + locationTimeout;
  return new Promise(resolve => {
    let finished = false;
    const timer = setTimeout(() => finish({ kind: 'timeout' }), locationTimeout);
    const cancel = () => finish({ kind: 'cancelled' });
    function finish(result: NearbyLocationResult) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      controller.abort();
      trace.mark('end', { result: result.kind });
      resolve(result);
    }
    signal.addEventListener('abort', cancel);
    if (signal.aborted) { cancel(); return; }
    const active = () => !controller.signal.aborted;
    void (async (): Promise<NearbyLocationResult> => {
      const checked = await permissionChecks(trace);
      if (!active()) return { kind: 'cancelled' };
      if (!checked) return { kind: 'timeout' };
      let { permission } = checked;
      if (!checked.services) { invalidate(); return { kind: 'unavailable' }; }
      if (!permission.granted) {
        invalidate();
        if (!permission.canAskAgain) return { kind: 'blocked' };
        const initial = allowPermissionPrompt === 'undetermined';
        if (!allowPermissionPrompt || (initial && (permission.status !== 'undetermined'
            || (requestedUndeterminedPermission && !foregroundPrompt)))) return { kind: 'denied' };
        if (permission.status === 'undetermined') requestedUndeterminedPermission = true;
        foregroundPrompt ??= Location.requestForegroundPermissionsAsync().finally(() => { foregroundPrompt = undefined; });
        permission = await foregroundPrompt;
        if (!active()) return { kind: 'cancelled' };
        if (!permission.granted) return { kind: initial && !permission.canAskAgain ? 'blocked' : 'denied' };
      }
      const approximate = approximatePermission(permission);
      onAuthorized?.(approximate);
      if (approximate) recent = undefined;
      else if (reuseRecentPosition) {
        const cached = await readRecent(trace);
        if (!active()) return { kind: 'cancelled' };
        if (cached) { recent = cached; trace.mark('position', { result: 'recent' }); return cached; }
      }
      const value = await consume(currentPosition(permission, trace, deadline), controller.signal);
      if (value.kind === 'position') trace.mark('position', { result: value.approximate ? 'approximate' : 'current' });
      return value;
    })().then(finish, () => finish({ kind: active() ? 'unavailable' : 'cancelled' }));
  });
}
