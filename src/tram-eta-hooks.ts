import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { nextTrainClock } from '@/next-train-time';
import { tramEtaClient } from '@/tram-eta';
import { currentTramEta, tramEtaPolicy, type TramEtaReading } from '@/tram-eta-client';
import { tramEtaPreviewEnabled, tramPreviewCapabilities } from '@/tram-feature';
import type { TramEtaTarget } from '@/tram-eta-mapping';

export function useTramEta(target: TramEtaTarget, { client = tramEtaClient,
  autoRefresh = tramPreviewCapabilities.automaticEta, enabled = tramEtaPreviewEnabled, clock = nextTrainClock,
}: { client?: typeof tramEtaClient; autoRefresh?: boolean; enabled?: boolean; clock?: typeof nextTrainClock } = {}) {
  const [value, setValue] = useState<{ key: string; reading: TramEtaReading }>();
  const [loading, setLoading] = useState(false);
  const [now, setNow] = useState(clock);
  const active = useRef(false), current = useRef<AbortController | undefined>(undefined);
  const refresh = useCallback((force = true) => {
    if (!enabled || !active.current || current.current) return;
    const controller = new AbortController(); current.current = controller;
    setLoading(true);
    void client.read(target, { signal: controller.signal, force }).then(reading => {
      if (controller.signal.aborted || !active.current || current.current !== controller) return;
      setValue({ key: target.key, reading }); setNow(clock());
    }).finally(() => {
      if (current.current !== controller) return;
      current.current = undefined;
      if (active.current) setLoading(false);
    });
  }, [client, clock, enabled, target]);
  useFocusEffect(useCallback(() => {
    if (!enabled) return;
    let ticker: ReturnType<typeof setInterval> | undefined;
    let next = 0;
    function pause() {
      active.current = false; clearInterval(ticker);
      current.current?.abort(); current.current = undefined;
    }
    function resume(query: boolean) {
      if (active.current) return;
      active.current = true; client.setActive(true); setLoading(false); setNow(clock());
      if (query) refresh(false);
      next = clock().monotonic + tramEtaPolicy.refreshMs;
      ticker = setInterval(() => {
        const time = clock(); setNow(time);
        if (autoRefresh && time.monotonic >= next) { next = time.monotonic + tramEtaPolicy.refreshMs; refresh(false); }
      }, 1000);
    }
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') resume(false); // Foreground updates the clock; manual preview does not poll.
      else { pause(); client.setActive(false); setLoading(false); }
    });
    if (AppState.currentState === 'active') resume(true);
    return () => { subscription.remove(); pause(); };
  }, [enabled, client, autoRefresh, clock, refresh]));
  return { result: enabled && value?.key === target.key ? currentTramEta(value.reading, now) : undefined,
    loading: enabled && loading, refresh: () => refresh(true) };
}
