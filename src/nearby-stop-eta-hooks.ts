import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { BusFeedError } from '@/bus-data';
import { etaManualInterval, etaPollInterval, recentBusDetail } from '@/bus-eta-hooks';
import { etaIsStale, etaMaxAge, etaUrl, fallbackNlbEtaText, type EtaLocale } from '@/bus-eta';
import type { BusSource } from '@/bus-routes';
import { fetchStationEta, stationEtaError, stationEtaJobs, type StationEtaJob, type StationEtaRecord, type StationRoute } from '@/nearby-stop-routes';

type StoredRecord = StationEtaRecord & { locale?: EtaLocale };
const maxConcurrent = 2;
const limited = new BusFeedError('http', 429);
const blockedUntil = new Map<BusSource, number>();

export function useStationEta(routes: StationRoute[], locale: EtaLocale, nearby = false) {
  const jobs = useMemo(() => stationEtaJobs(routes, locale), [routes, locale]);
  const [records, setRecords] = useState<Record<string, StoredRecord>>({});
  // The queue continues synchronously after a response, before React commits.
  const latest = useRef(records);
  const [now, setNow] = useState(Date.now);
  const [refreshAfter, setRefreshAfter] = useState(0);
  const [visibleIds, setVisibleIds] = useState<string[]>([]);
  const [running, setRunning] = useState<StationEtaJob[]>([]);
  const busy = running.length > 0;
  const refreshing = useMemo(() => new Set(running.flatMap(job => job.routes.map(route => route.id))), [running]);
  const visible = useRef(new Set<string>());
  const nextDue = useRef(new Map<string, number>());
  const lastStarted = useRef(new Map<string, number>());
  const requestAfter = useRef(0);
  const wake = useRef<((manual?: boolean) => void) | undefined>(undefined);

  const setVisible = useCallback((ids: string[]) => {
    visible.current = new Set(ids);
    setVisibleIds(ids);
    wake.current?.();
  }, []);

  useFocusEffect(useCallback(() => {
    if (jobs.length === 0) return;
    const inFlight = new Map<string, AbortController>();
    let active = false;
    let ticker: ReturnType<typeof setInterval> | undefined;

    function publish(next: typeof records) {
      latest.current = next;
      setRecords(next);
    }

    function start(job: StationEtaJob, startedAt: number, individual = false) {
      const controller = new AbortController();
      inFlight.set(job.url, controller);
      lastStarted.current.set(job.url, startedAt);
      nextDue.current.set(job.url, startedAt + etaPollInterval);
      requestAfter.current = startedAt + etaManualInterval;
      setRefreshAfter(requestAfter.current);
      setRunning(previous => [...previous, job]);

      void fetchStationEta(job, controller.signal, visible.current).then((arrivals) => {
        if (controller.signal.aborted) return;
        const next = { ...latest.current };
        const time = Date.now();
        for (const [id, record] of Object.entries(arrivals)) {
          const old = next[id];
          if (!record.snapshot) {
            next[id] = { ...old, error: record.error };
            if (record.error?.status === 429) blockedUntil.set(job.source, time + etaPollInterval);
            continue;
          }
          const snapshot = old?.snapshot && old.locale !== locale
            ? fallbackNlbEtaText(record.snapshot, old.snapshot) : record.snapshot;
          if (nearby && old?.snapshot && old.locale === locale && !etaIsStale(old.snapshot, time)
            && (etaIsStale(snapshot, time) || (snapshot.generatedAt ?? snapshot.receivedAt)
              < (old.snapshot.generatedAt ?? old.snapshot.receivedAt))) continue;
          next[id] = { ...record, snapshot, locale };
          // A newly received response may already be close to expiry.
          if (nearby && !individual && snapshot.generatedAt && !etaIsStale(snapshot, time)) {
            const expires = snapshot.generatedAt + etaMaxAge;
            nextDue.current.set(job.url, Math.min(nextDue.current.get(job.url)!,
              Math.max(startedAt + etaManualInterval, expires)));
          }
        }
        publish(next);
      }, (failure: unknown) => {
        if (controller.signal.aborted) return;
        const error = stationEtaError(failure);
        if (error.status === 429) {
          blockedUntil.set(job.source, Date.now() + etaPollInterval);
        }
        const next = { ...latest.current };
        for (const { id } of job.routes) next[id] = { ...next[id], error };
        publish(next);
      }).finally(() => {
        if (inFlight.get(job.url) !== controller) return;
        inFlight.delete(job.url);
        setNow(Date.now());
        setRunning(previous => previous.filter(item => item !== job));
        pump();
      });
    }

    function pump(manual = false) {
      const time = Date.now();
      if (!active || (manual && time < requestAfter.current)) return;
      const detail = nearby && recentBusDetail(locale, time);
      if (detail && visible.current.has(detail.id)) {
        const old = latest.current[detail.id];
        if (!old?.snapshot || old.locale !== locale || etaIsStale(old.snapshot, time)
          || (old.snapshot.receivedAt < detail.snapshot.receivedAt
            && (old.snapshot.generatedAt ?? old.snapshot.receivedAt) <= (detail.snapshot.generatedAt ?? detail.snapshot.receivedAt))) {
          publish({ ...latest.current, [detail.id]: { snapshot: detail.snapshot, locale } });
        }
      }
      const eligible = jobs.filter((job) => time >= (blockedUntil.get(job.source) ?? 0)
        && !inFlight.has(job.url) && job.routes.some(({ id }) => visible.current.has(id)));
      if (manual) {
        for (const job of eligible) {
          if (time >= (lastStarted.current.get(job.url) ?? 0) + etaManualInterval) nextDue.current.set(job.url, time);
        }
      }
      for (const job of eligible) {
        if (inFlight.size >= maxConcurrent) break;
        if (time >= (nextDue.current.get(job.url) ?? 0)) {
          start(job, time);
          continue;
        }
        // KMB's stop feed can be older than its route-specific feed. Retry
        // only stale, visible visits, in the same bounded queue. A failed or
        // equally old response cannot recursively enqueue itself.
        if (!nearby || job.source !== 'kmbLwb') continue;
        const direct = new Map<string, StationEtaJob>();
        for (const route of job.routes) {
          if (!visible.current.has(route.id)) continue;
          const record = latest.current[route.id];
          if (!record?.snapshot || record.error || !etaIsStale(record.snapshot, time)) continue;
          const url = etaUrl(route.target, locale);
          if (inFlight.has(url) || time < (nextDue.current.get(url) ?? 0)) continue;
          const exact = direct.get(url);
          if (exact) exact.routes.push(route);
          else direct.set(url, { ...job, url, routes: [route] });
        }
        for (const exact of direct.values()) {
          if (inFlight.size >= maxConcurrent) break;
          start(exact, time, true);
        }
      }
    }

    function pause() {
      active = false;
      clearInterval(ticker);
      for (const [url, controller] of inFlight) {
        controller.abort();
        nextDue.current.set(url, (lastStarted.current.get(url) ?? 0) + etaManualInterval);
      }
      inFlight.clear();
    }

    function resume() {
      if (active) return;
      active = true;
      setNow(Date.now());
      setRunning([]);
      pump();
      ticker = setInterval(() => { setNow(Date.now()); pump(); }, 1_000);
    }

    wake.current = pump;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') resume();
      else pause();
    });
    if (AppState.currentState === 'active') resume();
    return () => {
      subscription.remove();
      wake.current = undefined;
      pause();
    };
  }, [jobs, locale, nearby]));

  const rateLimits: Partial<Record<BusSource, BusFeedError>> = {};
  for (const [source, until] of blockedUntil) {
    if (now < until) rateLimits[source] = limited;
  }
  const source = routes[0]?.target.source;
  return {
    records, now, busy, refreshing, setVisible, refresh: () => wake.current?.(true),
    rateLimits, rateLimit: source && rateLimits[source],
    canRefresh: !busy && now >= refreshAfter
      && routes.some(({ id, target }) => !rateLimits[target.source] && visibleIds.includes(id)),
  };
}
