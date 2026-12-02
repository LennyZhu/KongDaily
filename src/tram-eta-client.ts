import { nextTrainClock, type NextTrainClock } from '@/next-train-time';
import { normalizeTramEta, type TramEtaResult } from '@/tram-realtime-data';
import type { TramEtaTarget } from '@/tram-eta-mapping';

export const tramEtaPolicy = Object.freeze({ refreshMs: 45_000, freshMs: 20_000, lifetimeMs: 90_000, timeoutMs: 12_000, cacheLimit: 64 });
export type TramEtaReading = Readonly<{ result: TramEtaResult; clock: NextTrainClock }>;
/** Age with a monotonic clock, and reject rather than hide a significant wall-clock discontinuity. */
export function currentTramEta(reading: TramEtaReading, now: NextTrainClock): TramEtaResult {
  const elapsed = now.monotonic - reading.clock.monotonic;
  if (!Number.isFinite(elapsed) || elapsed < 0 || Math.abs(now.wall - reading.clock.wall - elapsed) > 5000)
    return { ...reading.result, status: 'unreliable', entries: [], reason: 'clock' };
  if (elapsed >= tramEtaPolicy.lifetimeMs) return { ...reading.result, status: 'stale', reason: 'age' };
  const reference = reading.clock.wall + elapsed;
  const entries = reading.result.entries.map(entry => {
    const time = entry.arrivalAt ?? entry.scheduledDepartureAt;
    if (time === undefined || entry.status === 'unreliable' || entry.status === 'stale') return entry;
    if (time < reference - (entry.status === 'arrived' ? 60_000 : 0)) return { ...entry, status: 'stale' as const };
    return entry.status === 'arrived' ? entry : { ...entry, minutes: Math.max(0, Math.ceil((time - reference) / 60_000)) };
  });
  return { ...reading.result, entries, status: entries.length && entries.every(e => e.status === 'stale' || e.status === 'unreliable') ? 'stale' : reading.result.status };
}
type Consumer = { finish: (reading: TramEtaReading) => void };
type Flight = { controller: AbortController; consumers: Set<Consumer>; timer?: ReturnType<typeof setTimeout>; finished: boolean; started: boolean };
export function createTramEtaClient({ enabled = false, request = fetch, clock = nextTrainClock,
  isAllowed = (_target: TramEtaTarget) => false, timeoutMs = tramEtaPolicy.timeoutMs,
  cacheLimit = tramEtaPolicy.cacheLimit, random = Math.random,
}: { enabled?: boolean; request?: typeof fetch; clock?: () => NextTrainClock;
  isAllowed?: (target: TramEtaTarget) => boolean; timeoutMs?: number; cacheLimit?: number; random?: () => number } = {}) {
  if (!Number.isInteger(cacheLimit) || cacheLimit < 1 || cacheLimit > 64 || !Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error('Invalid tram ETA resource limits');
  const cache = new Map<string, TramEtaReading>(), pending = new Map<string, Flight>();
  let retryAt = 0, failures = 0, active = true, blocked = false;
  function failure(reason: string, status: TramEtaResult['status'] = 'requestFailed'): TramEtaReading {
    const now = clock();
    return { clock: now, result: { status, reason, receivedAt: now.wall, sourceGeneratedAt: undefined, entries: [] } };
  }
  function cacheUsable(reading: TramEtaReading, fresh: boolean) {
    const now = clock(), age = now.monotonic - reading.clock.monotonic;
    return age >= 0 && age < (fresh ? tramEtaPolicy.freshMs : tramEtaPolicy.lifetimeMs) &&
      Math.abs(now.wall - reading.clock.wall - age) <= 5000;
  }
  function backoff() {
    failures = Math.min(5, failures + 1);
    retryAt = Math.max(retryAt, clock().monotonic + Math.min(300_000, 30_000 * 2 ** (failures - 1)) + random() * 1000);
  }
  function complete(key: string, flight: Flight, value: TramEtaReading, remember = false) {
    if (flight.finished || pending.get(key) !== flight) return;
    flight.finished = true;
    clearTimeout(flight.timer); pending.delete(key);
    if (remember) {
      cache.delete(key); cache.set(key, value);
      while (cache.size > cacheLimit) cache.delete(cache.keys().next().value!);
    }
    for (const consumer of [...flight.consumers]) consumer.finish(value);
    flight.consumers.clear();
  }
  async function download(target: TramEtaTarget, flight: Flight) {
    const valid = () => !flight.finished && pending.get(target.key) === flight && active;
    try {
      const response = await request(`https://api.hktramways.com/api/v1/tram-eta/${target.locCode}/${target.direction}`,
        { signal: flight.controller.signal, credentials: 'omit', headers: { Accept: 'application/json' } });
      if (!valid()) return;
      if (response.status === 401 || response.status === 403) {
        blocked = true;
        for (const [key, other] of [...pending]) {
          complete(key, other, failure('access', 'unavailable')); other.controller.abort();
        }
        return;
      }
      if (response.status === 429) {
        const hint = response.headers.get('retry-after')?.trim() ?? '';
        const serverDate = Date.parse(response.headers.get('date') ?? '');
        const reference = Number.isFinite(serverDate) ? serverDate : clock().wall;
        const wait = /^\d{1,9}$/.test(hint) ? Number(hint) * 1000 : Date.parse(hint) - reference;
        backoff();
        if (Number.isFinite(wait) && wait > 0) retryAt = Math.max(retryAt, clock().monotonic + wait);
        complete(target.key, flight, failure('rateLimited')); return;
      }
      if (response.status !== 200) {
        backoff(); complete(target.key, flight, failure(`HTTP ${response.status}`, response.status === 503 ? 'unavailable' : 'requestFailed')); return;
      }
      // The same total timer remains active while waiting for the complete response body.
      const body = await response.text();
      if (!valid()) return;
      if (body.length > 200_000) throw new Error('Response too large');
      const received = clock();
      const result = normalizeTramEta(body, { locCode: target.locCode, direction: target.direction, receivedAt: received.wall, now: received.wall });
      if (result.status === 'ready' || result.status === 'noForecast') {
        failures = 0; complete(target.key, flight, { clock: received, result }, true);
      } else { backoff(); complete(target.key, flight, { clock: received, result }); }
    } catch {
      if (!valid()) return;
      backoff(); complete(target.key, flight, failure('network'));
    }
  }
  return {
    read(target: TramEtaTarget, { signal, force = false }: { signal?: AbortSignal; force?: boolean } = {}): Promise<TramEtaReading> {
      if (signal?.aborted) return Promise.resolve(failure('cancelled'));
      if (!enabled || !active || blocked || !target || !isAllowed(target)) return Promise.resolve(failure('disabled', 'unavailable'));
      const cached = cache.get(target.key);
      if (cached && !cacheUsable(cached, false)) cache.delete(target.key);
      if (cached && !force && cacheUsable(cached, true)) {
        cache.delete(target.key); cache.set(target.key, cached); return Promise.resolve(cached);
      }
      let flight = pending.get(target.key);
      if (!flight && clock().monotonic < retryAt) return Promise.resolve(failure('rateLimited'));
      // Manual refresh bypasses freshness, but not per-key minimum spacing or global cooling.
      if (!flight && cached && cacheUsable(cached, true)) return Promise.resolve(cached);
      if (!flight) {
        flight = { controller: new AbortController(), consumers: new Set(), finished: false, started: false };
        pending.set(target.key, flight);
        const owned = flight;
        owned.timer = setTimeout(() => {
          if (owned.finished) return;
          backoff(); complete(target.key, owned, failure('timeout')); owned.controller.abort();
        }, timeoutMs);
      }
      const owned = flight;
      const promise = new Promise<TramEtaReading>(resolve => {
        const abort = () => {
          consumer.finish(failure('cancelled'));
          if (!owned.consumers.size && !owned.finished) {
            complete(target.key, owned, failure('cancelled')); owned.controller.abort();
          }
        };
        const consumer: Consumer = { finish(value) {
          owned.consumers.delete(consumer); signal?.removeEventListener('abort', abort); resolve(value);
        } };
        owned.consumers.add(consumer); signal?.addEventListener('abort', abort, { once: true });
      });
      if (!owned.started) {
        owned.started = true; void download(target, owned);
      }
      return promise;
    },
    peek(target: TramEtaTarget) {
      if (!enabled || blocked || !isAllowed(target)) return undefined;
      const recent = cache.get(target.key);
      return recent ? currentTramEta(recent, clock()) : undefined;
    },
    setActive(value: boolean) {
      active = value;
      if (!value) for (const [key, flight] of [...pending]) {
        complete(key, flight, failure('cancelled')); flight.controller.abort();
      }
    },
    diagnostics: () => ({ cacheSize: cache.size, pending: pending.size, retryAt, blocked }),
  };
}
