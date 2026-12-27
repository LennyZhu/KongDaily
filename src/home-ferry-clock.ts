import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { useHomeEtaRegistration, type RegisterHomeEtaRefresh } from '@/home-eta-refresh';

export function useHomeFerryClock(enabled: boolean, register?: RegisterHomeEtaRefresh, refreshTables?: (manual: boolean, signal?: AbortSignal) => Promise<void>) {
  const [now, setNow] = useState(Date.now);
  const observer = useRef<AbortController | undefined>(undefined);
  const update = useCallback(() => { setNow(Date.now()); return undefined; }, []);
  const pull = useCallback(() => { update(); return observer.current ? refreshTables?.(true, observer.current.signal) : undefined; }, [update, refreshTables]);
  useHomeEtaRegistration(enabled ? register : undefined, pull);
  useFocusEffect(useCallback(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    let serviceDay = Math.floor((Date.now() + 8 * 3_600_000) / 86_400_000);
    function tick() {
      update();
      const day = Math.floor((Date.now() + 8 * 3_600_000) / 86_400_000);
      if (day !== serviceDay) {
        serviceDay = day;
        void refreshTables?.(false, observer.current?.signal);
      }
    }
    function sync(state: string | null | undefined) {
      clearInterval(timer);
      observer.current?.abort();
      observer.current = undefined;
      if (state && state !== 'active') return;
      observer.current = new AbortController();
      update();
      void refreshTables?.(false, observer.current.signal);
      serviceDay = Math.floor((Date.now() + 8 * 3_600_000) / 86_400_000);
      timer = setInterval(tick, 10_000);
    }
    sync(AppState.currentState);
    const listener = AppState.addEventListener('change', sync);
    return () => { clearInterval(timer); observer.current?.abort(); observer.current = undefined; listener.remove(); };
  }, [enabled, update, refreshTables]));
  return now;
}
