import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { nextTrainClock } from '@/next-train-time';
import { tramEtaClient } from '@/tram-eta';
import { currentTramEta, tramEtaPolicy, type TramEtaReading } from '@/tram-eta-client';
import { tramEtaPreviewEnabled, tramPreviewCapabilities } from '@/tram-feature';
import type { TramEtaTarget } from '@/tram-eta-mapping';

export function useTramEta(target: TramEtaTarget, { client = tramEtaClient,
  autoRefresh = tramPreviewCapabilities.automaticEta, enabled = tramEtaPreviewEnabled, clock = nextTrainClock, manualOnly = false,
}: { client?: typeof tramEtaClient; autoRefresh?: boolean; enabled?: boolean; clock?: typeof nextTrainClock; manualOnly?: boolean } = {}) {
  const [value, setValue] = useState<{ key: string; reading: TramEtaReading }>();
  const [loading, setLoading] = useState(false);
  const [now, setNow] = useState(clock);
  const active = useRef(false), current = useRef<AbortController | undefined>(undefined);
  const refresh = useCallback(async (force = true) => {
    if (!enabled || !active.current || current.current) return;
    const controller = new AbortController(); current.current = controller;
    setLoading(true);
    try {
      const reading = await client.read(target, { signal: controller.signal, force });
      if (controller.signal.aborted || !active.current || current.current !== controller) return;
      setValue({ key: target.key, reading });
      setNow(clock());
    } finally {
      if (current.current === controller) {
        current.current = undefined;
        if (active.current) setLoading(false);
      }
    }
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
      if (query) void refresh(false).catch(() => undefined);
      next = clock().monotonic + tramEtaPolicy.refreshMs;
      ticker = setInterval(() => {
        const time = clock(); setNow(time);
        if (!manualOnly && autoRefresh && time.monotonic >= next) { next = time.monotonic + tramEtaPolicy.refreshMs; void refresh(false).catch(() => undefined); }
      }, 1000);
    }
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') resume(false); // Foreground updates the clock; manual preview does not poll.
      else { pause(); client.setActive(false); setLoading(false); }
    });
    if (AppState.currentState === 'active') resume(!manualOnly);
    return () => { subscription.remove(); pause(); };
  }, [enabled, client, autoRefresh, clock, manualOnly, refresh]));
  const refreshManually = useCallback(() => refresh(true).catch(() => undefined), [refresh]);
  const local = enabled && value?.key === target.key ? currentTramEta(value.reading, now) : undefined;
  const cached = enabled && manualOnly ? client.peek(target) : undefined;
  const result = cached && (!local || cached.receivedAt > local.receivedAt) ? cached : local;
  return { result, loading: enabled && loading, refresh: refreshManually };
}
