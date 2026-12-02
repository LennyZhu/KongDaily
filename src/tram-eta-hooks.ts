import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { nextTrainClock } from '@/next-train-time';
import { tramEtaClient } from '@/tram-eta';
import { currentTramEta, tramEtaPolicy, type TramEtaReading } from '@/tram-eta-client';
import { tramEtaEnabled, tramFeatureCapabilities } from '@/tram-feature';
import type { TramEtaTarget } from '@/tram-eta-mapping';

export function useTramEta(target: TramEtaTarget, { client = tramEtaClient,
  autoRefresh = tramFeatureCapabilities.automaticEta, enabled = tramEtaEnabled, clock = nextTrainClock,
}: { client?: typeof tramEtaClient; autoRefresh?: boolean; enabled?: boolean; clock?: typeof nextTrainClock } = {}) {
  const [value, setValue] = useState<{ key: string; reading: TramEtaReading }>();
  const [loading, setLoading] = useState(false);
  const [now, setNow] = useState(clock);
  const active = useRef(false);
  const current = useRef<{ controller: AbortController; completion: Promise<void> } | undefined>(undefined);
  const refresh = useCallback((force = true) => {
    if (!enabled || !active.current) return;
    if (current.current) return current.current.completion;
    const controller = new AbortController();
    setLoading(true);
    const completion = client.read(target, { signal: controller.signal, force }).then(reading => {
      if (controller.signal.aborted || !active.current || current.current?.controller !== controller) return;
      setValue({ key: target.key, reading });
      setNow(clock());
    }).finally(() => {
      if (current.current?.controller !== controller) return;
      current.current = undefined;
      if (active.current) setLoading(false);
    });
    current.current = { controller, completion };
    return completion;
  }, [client, clock, enabled, target]);
  useFocusEffect(useCallback(() => {
    if (!enabled) return;
    let ticker: ReturnType<typeof setInterval> | undefined;
    let next = 0;
    function pause() {
      active.current = false; clearInterval(ticker);
      current.current?.controller.abort(); current.current = undefined;
    }
    function resume(query: boolean) {
      if (active.current) return;
      active.current = true; client.setActive(true); setLoading(false); setNow(clock());
      if (query) void refresh(false)?.catch(() => undefined);
      next = clock().monotonic + tramEtaPolicy.refreshMs;
      ticker = setInterval(() => {
        const time = clock(); setNow(time);
        if (autoRefresh && time.monotonic >= next) { next = time.monotonic + tramEtaPolicy.refreshMs; void refresh(false)?.catch(() => undefined); }
      }, 1000);
    }
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') resume(autoRefresh); // A normal read reuses the Provider's fresh cache.
      else { pause(); client.setActive(false); setLoading(false); }
    });
    if (AppState.currentState === 'active') resume(true);
    return () => { subscription.remove(); pause(); };
  }, [enabled, client, autoRefresh, clock, refresh]));
  const refreshManually = useCallback(() => refresh(true)?.catch(() => undefined), [refresh]);
  const local = enabled && value?.key === target.key ? currentTramEta(value.reading, now) : undefined;
  const cached = enabled ? client.peek(target) : undefined;
  const result = cached && (!local || cached.receivedAt > local.receivedAt) ? cached : local;
  return { result, loading: enabled && loading, refresh: refreshManually };
}
