import { BusFeedError, requestBusJson } from '@/bus-data';
import type { EtaEntry, EtaLocale, EtaSnapshot, EtaTarget } from '@/bus-eta';
import { mtrBusPattern, mtrBusPatterns } from '@/mtr-bus-static';

export const mtrBusEtaEndpoint = 'https://rt.data.gov.hk/v1/transport/mtr/bus/getSchedule';
type Reading = { payload: Record<string, unknown>; receivedAt: number; refreshAfter: number };
function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}
function integer(value: unknown) {
  const result = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  return Number.isSafeInteger(result) && result >= 0 ? result : undefined;
}
const clean = (value: unknown) => typeof value === 'string' ? value.replace(/<br\s*\/?\s*>/gi, '\n').trim() : '';

export function createMtrBusClient({ request = (number: string, locale: EtaLocale, signal: AbortSignal) =>
  requestBusJson('mtrBus', mtrBusEtaEndpoint, signal, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ language: locale === 'en' ? 'en' : 'zh', routeName: number }) }), now = Date.now } = {}) {
  const cache = new Map<string, Reading>();
  const pending = new Map<string, { controller: AbortController; consumers: Set<symbol>; promise: Promise<Reading> }>();
  let blockedUntil = 0;
  return function read(number: string, locale: EtaLocale, signal: AbortSignal): Promise<Reading> {
    if (signal.aborted) return Promise.reject(new BusFeedError('network'));
    if (!mtrBusPatterns.some(pattern => pattern.number === number)) return Promise.reject(new BusFeedError('invalid'));
    const key = JSON.stringify([number, locale]), time = now(), cached = cache.get(key);
    if (cached && time >= cached.receivedAt && time < cached.refreshAfter) return Promise.resolve(cached);
    if (time < blockedUntil) return Promise.reject(new BusFeedError('http', 429));
    let work = pending.get(key);
    if (!work) {
      const controller = new AbortController(), consumers = new Set<symbol>();
      const promise = request(number, locale, controller.signal).then(value => {
        const payload = record(value);
        if (!payload || payload.routeName !== number || !Array.isArray(payload.busStop)
          || (payload.status !== '0' && payload.status !== '1')) throw new BusFeedError('invalid');
        const receivedAt = now();
        const interval = integer(payload.appRefreshTimeInSecond) ?? 60;
        const reading = { payload, receivedAt, refreshAfter: receivedAt + Math.max(60, interval) * 1000 };
        if (!controller.signal.aborted) {
          cache.delete(key); cache.set(key, reading);
          while (cache.size > 12) cache.delete(cache.keys().next().value!);
        }
        return reading;
      }).catch(error => {
        if (error instanceof BusFeedError && error.status === 429) blockedUntil = now() + 60_000;
        throw error;
      }).finally(() => { if (pending.get(key)?.controller === controller) pending.delete(key); });
      work = { controller, consumers, promise }; pending.set(key, work);
    }
    const shared = work, consumer = Symbol(); shared.consumers.add(consumer);
    return new Promise<Reading>((resolve, reject) => {
      let active = true;
      const detach = () => { active = false; signal.removeEventListener('abort', abort); shared.consumers.delete(consumer); };
      const abort = () => {
        if (!active) return;
        detach(); reject(new BusFeedError('network'));
        if (!shared.consumers.size) { shared.controller.abort(); if (pending.get(key) === shared) pending.delete(key); }
      };
      signal.addEventListener('abort', abort);
      shared.promise.then(value => { if (active) { detach(); resolve(value); } }, error => { if (active) { detach(); reject(error); } });
      if (signal.aborted) abort();
    });
  };
}

export const readMtrBusSchedule = createMtrBusClient();

export function mtrBusDeparture(target: EtaTarget) {
  const pattern = mtrBusPattern(target);
  return !!pattern && !pattern.circular && pattern.stops[0]?.id === target.stopId && pattern.stops[0]?.seq === target.stopSeq;
}

export function parseMtrBusEta(target: Extract<EtaTarget, { source: 'mtrBus' }>, value: unknown, receivedAt: number): EtaSnapshot {
  const payload = record(value), pattern = mtrBusPattern(target);
  if (!payload || payload.routeName !== target.number || !Array.isArray(payload.busStop)
    || (payload.status !== '0' && payload.status !== '1')) throw new BusFeedError('invalid');
  const row = payload.busStop.map(record).find(stop => stop?.busStopId === target.stopId);
  const message = [...new Set([clean(payload.routeStatusRemarkTitle), clean(payload.routeStatusRemarkContent),
    clean(payload.routeStatusRemarkFooterRemark), clean(row?.busStopStatusRemarkTitle),
    clean(row?.busStopStatusRemarkContent), clean(row?.busStopRemark), clean(payload.footerRemarks)].filter(Boolean))].join('\n') || undefined;
  const rawTime = clean(payload.routeStatusTime).replace(/\//g, '-');
  const generatedAt = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(rawTime) ? Date.parse(rawTime.replace(' ', 'T') + ':00+08:00') : receivedAt;
  const base = { target, receivedAt, generatedAt: Number.isFinite(generatedAt) ? generatedAt : receivedAt, message };
  const validVisit = pattern?.stops.some(stop => stop.id === target.stopId && stop.seq === target.stopSeq);
  if (!validVisit || (pattern?.stops.filter(stop => stop.id === target.stopId).length ?? 0) !== 1) {
    return { ...base, entries: [], match: 'unmatched' };
  }
  // status=0 also means an alert: the live official sample carries usable buses plus a testing warning.
  // Suspension is stop-specific; an empty/error response remains empty without inventing forecasts.
  if (!row || row.isSuspended !== '0') return { ...base, entries: [], match: 'empty' };
  if (!Array.isArray(row.bus)) throw new BusFeedError('invalid');
  const departure = mtrBusDeparture(target), entries: EtaEntry[] = [];
  for (const value of row.bus) {
    const bus = record(value);
    if (!bus || bus.lineRef !== target.lineRef || (bus.isScheduled !== '0' && bus.isScheduled !== '1')) continue;
    const seconds = integer(departure ? bus.departureTimeInSecond : bus.arrivalTimeInSecond);
    const description = clean(departure ? bus.departureTimeText : bus.arrivalTimeText);
    if (seconds === undefined || seconds === 108000 || !Number.isSafeInteger(receivedAt + seconds * 1000)
      || /已離開|已离开|departed|暫無|暂停|無服務|no service|n\/a|^[-–—]+$/i.test(description)) continue;
    // Empty first-stop arrival text is not a live arrival. Use only its actual departure field.
    if (!description && seconds === 0) continue;
    entries.push({ arrivalAt: receivedAt + seconds * 1000, generatedAt: base.generatedAt, destination: pattern!.destination,
      remark: clean(bus.busRemark) ? { zh: clean(bus.busRemark), en: clean(bus.busRemark) } : undefined,
      mtrBus: { kind: departure ? 'departure' : 'arrival', scheduled: bus.isScheduled === '1', lineRef: target.lineRef,
        busId: clean(bus.busId) || undefined } });
  }
  return { ...base, entries, match: entries.length ? 'matched' : 'empty' };
}
