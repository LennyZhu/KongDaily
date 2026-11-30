import type { FerryReading, FerryTimetable } from '@/ferry-data';
import { hkkfDirection, hkkfSource, type HkkfDirectionId, type HkkfRouteId } from '@/hkkf-data';
import { parseHongKongTime } from '@/next-train-time';

export type HkkfTableRecord = {
  format: 1; table: FerryTimetable; origin: 'bundle' | 'download';
  fetchedAt: number | null; capturedOn: string | null; validatedAt: number;
  // The official CSV exposes neither a version date nor an effective-date range.
  officialUpdatedAt: null; effectiveDates: null; contentVersion: string; sourceUrl: string;
};
export type HkkfTableState = {
  record: HkkfTableRecord; hydrated: boolean; busy: boolean;
  issue?: 'network' | 'timeout' | 'rateLimited' | 'http' | 'invalidResponse' | 'mappingMismatch'
    | 'unavailable' | 'storage' | 'cancelled' | 'invalidInput';
};
type Storage = { getItem(key: string): Promise<string | null>; setItem(key: string, value: string): Promise<void> };
type Reader = (route: HkkfRouteId, bound: HkkfDirectionId) => Promise<FerryReading<FerryTimetable>>;
const day = 86_400_000;
const cooldown = 15 * 60_000;
const keyFor = (route: HkkfRouteId, bound: HkkfDirectionId) => `hkkf:route:${route}:${bound}`;
const hkDay = (at: number) => Math.floor((at + 8 * 3_600_000) / day);

export function hkkfTableExpired(record: HkkfTableRecord, now: number) {
  const acquired = record.fetchedAt ?? record.validatedAt;
  return !Number.isFinite(now) || now < acquired || hkDay(now) - hkDay(acquired) >= 7;
}

function contentVersion(table: FerryTimetable) {
  // Content identity, not a publisher version or security signature.
  let hash = 2166136261;
  for (const char of JSON.stringify(table)) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return `local-${(hash >>> 0).toString(16)}`;
}

/** Fail closed when an operator changes the meaning of conditions we have not verified. */
export function validateHkkfTable(table: FerryTimetable, baseline: FerryTimetable) {
  if (!table || JSON.stringify(table.direction) !== JSON.stringify(baseline.direction)
      || table.notes?.en !== baseline.notes.en || table.notes?.['zh-HK'] !== baseline.notes['zh-HK']
      || !Array.isArray(table.entries) || table.entries.length > 500) throw Error('Unverified direction or service conditions');
  const identities = new Set<string>();
  for (const entry of table.entries) {
    if (entry.kind !== 'scheduledDeparture' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(entry.time)
        || !['mondayToSaturday', 'sundayOrPublicHoliday'].includes(entry.dayType)
        || !['regular', 'saturdayOnly', 'optional'].includes(entry.rule)
        || (entry.dayOffset !== 0 && entry.dayOffset !== 1) || typeof entry.marker !== 'string'
        || typeof entry.lastSailing !== 'boolean'
        || (entry.freight !== undefined && !['limited', 'advanceBooking', 'restricted'].includes(entry.freight))
        || (entry.onwardService !== undefined && entry.onwardService !== true)) throw Error('Unverified sailing');
    // Reuse the already audited parser's interpretation of all marker/time/day combinations.
    const audited = baseline.entries.find((known) => known.dayType === entry.dayType
      && known.marker === entry.marker && known.dayOffset === entry.dayOffset);
    if (!audited || audited.rule !== entry.rule || audited.freight !== entry.freight
        || audited.onwardService !== entry.onwardService || audited.lastSailing !== entry.lastSailing) throw Error('Unverified marker');
    const identity = `${entry.dayType}:${entry.dayOffset}:${entry.time}`;
    if (identities.has(identity)) throw Error('Duplicate sailing');
    identities.add(identity);
  }
  for (const dayType of ['mondayToSaturday', 'sundayOrPublicHoliday']) {
    if (!table.entries.some((entry) => entry.dayType === dayType && entry.rule === 'regular')) throw Error('Incomplete day type');
  }
}

class DeadlineError extends Error {}
function deadline<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([promise, new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new DeadlineError('Storage/request timeout')), ms);
  })]).finally(() => clearTimeout(timer));
}

export function createHkkfTimetableStore({ seed, storage, read, now = Date.now, storageTimeoutMs = 3_000, requestTimeoutMs = 10_000 }: {
  seed: { capturedOn: string; timetables: Record<string, FerryTimetable> };
  storage: Storage; read: Reader; now?: () => number; storageTimeoutMs?: number; requestTimeoutMs?: number;
}) {
  const states = new Map<string, HkkfTableState>();
  const hydration = new Map<string, Promise<void>>();
  const pending = new Map<string, Promise<void>>();
  const retryAt = new Map<string, number>();
  const listeners = new Set<() => void>();
  const capturedAt = parseHongKongTime(seed.capturedOn + ' 00:00:00');
  if (capturedAt === undefined) throw Error('Invalid seed date');

  function get(route: HkkfRouteId, bound: HkkfDirectionId) {
    const key = keyFor(route, bound);
    let state = states.get(key);
    if (!state) {
      const table = seed.timetables[key];
      if (!table || JSON.stringify(table.direction) !== JSON.stringify(hkkfDirection(route, bound))) throw Error('Missing seed direction');
      validateHkkfTable(table, table);
      state = { hydrated: false, busy: false, record: { format: 1, table, origin: 'bundle',
        fetchedAt: null, capturedOn: seed.capturedOn, validatedAt: capturedAt!,
        officialUpdatedAt: null, effectiveDates: null, contentVersion: contentVersion(table),
        sourceUrl: `${hkkfSource.api}/opendata/time_table/${route}/${bound}` } };
      states.set(key, state);
    }
    return state;
  }
  function publish(route: HkkfRouteId, bound: HkkfDirectionId, patch: Partial<HkkfTableState>) {
    states.set(keyFor(route, bound), { ...get(route, bound), ...patch });
    listeners.forEach((listener) => listener());
  }
  function hydrate(route: HkkfRouteId, bound: HkkfDirectionId): Promise<void> {
    const key = keyFor(route, bound);
    if (get(route, bound).hydrated) return Promise.resolve();
    const task = hydration.get(key);
    if (task) return task;
    const load = (async () => {
      try {
        const raw = await deadline(storage.getItem(key), storageTimeoutMs);
        if (raw) {
          if (raw.length > 250_000) throw Error('Oversized cache');
          const cached: HkkfTableRecord = JSON.parse(raw);
          const initial = get(route, bound).record;
          validateHkkfTable(cached.table, initial.table);
          if (cached.format !== 1 || cached.sourceUrl !== initial.sourceUrl
              || cached.origin !== 'download' || cached.capturedOn !== null
              || cached.officialUpdatedAt !== null || cached.effectiveDates !== null
              || !Number.isFinite(cached.fetchedAt) || !Number.isFinite(cached.validatedAt)
              || cached.fetchedAt === null || cached.fetchedAt > cached.validatedAt
              || cached.validatedAt > now() || cached.fetchedAt < 0
              || cached.contentVersion !== contentVersion(cached.table)) throw Error('Invalid cache metadata');
          if (cached.fetchedAt >= (initial.fetchedAt ?? initial.validatedAt)) publish(route, bound, { record: cached });
        }
      } catch { publish(route, bound, { issue: 'storage' }); }
      finally { publish(route, bound, { hydrated: true }); }
    })();
    hydration.set(key, load);
    return load;
  }
  async function refresh(route: HkkfRouteId, bound: HkkfDirectionId, manual = false, signal?: AbortSignal) {
    if (signal?.aborted) return;
    await hydrate(route, bound);
    // Cancelling one observer must not abort another observer's shared download.
    // But a request not yet started must not launch after its page has left.
    if (signal?.aborted) return;
    const key = keyFor(route, bound);
    const existing = pending.get(key);
    if (existing) return existing;
    const record = get(route, bound).record;
    if (now() < (retryAt.get(key) ?? 0)) return;
    if (!manual && !hkkfTableExpired(record, now()) && hkDay(now()) === hkDay(record.fetchedAt ?? record.validatedAt)) return;
    const request = (async () => {
      publish(route, bound, { busy: true });
      retryAt.set(key, now() + 60_000);
      try {
        const reading = await deadline(read(route, bound), requestTimeoutMs);
        const { payload } = reading;
        if (payload.kind !== 'ready') {
          retryAt.set(key, now() + Math.max(60_000, reading.retryAt - reading.receivedAt.monotonic));
          publish(route, bound, { issue: payload.kind });
          return;
        }
        const baseline = seed.timetables[key];
        validateHkkfTable(payload.data, baseline);
        if (payload.source.url !== record.sourceUrl || payload.source.kind !== 'operatorTimetable'
            || !Number.isFinite(payload.source.fetchedAt) || payload.source.fetchedAt > now()
            || payload.source.fetchedAt < (record.fetchedAt ?? record.validatedAt)) throw Error('Invalid acquisition date');
        const table: FerryTimetable = JSON.parse(JSON.stringify(payload.data));
        const next: HkkfTableRecord = { format: 1, table, origin: 'download', capturedOn: null, fetchedAt: payload.source.fetchedAt,
          validatedAt: now(), officialUpdatedAt: null, effectiveDates: null,
          sourceUrl: record.sourceUrl, contentVersion: contentVersion(table) };
        try { await deadline(storage.setItem(key, JSON.stringify(next)), storageTimeoutMs); }
        catch { publish(route, bound, { issue: 'storage' }); return; }
        // Publish only after the single atomic KV write has succeeded.
        publish(route, bound, { record: next, issue: undefined });
        retryAt.set(key, now() + cooldown);
      } catch (error) { publish(route, bound, { issue: error instanceof DeadlineError ? 'timeout' : 'invalidResponse' }); }
      finally { publish(route, bound, { busy: false }); }
    })().finally(() => pending.delete(key));
    pending.set(key, request);
    return request;
  }
  return { get, hydrate, refresh, subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; } };
}
