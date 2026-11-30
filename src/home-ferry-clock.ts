import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { AppState } from 'react-native';

import { useHomeEtaRegistration, type RegisterHomeEtaRefresh } from '@/home-eta-refresh';

export function useHomeFerryClock(enabled: boolean, register: RegisterHomeEtaRefresh) {
  const [now, setNow] = useState(Date.now);
  const update = useCallback(() => { setNow(Date.now()); return undefined; }, []);
  useHomeEtaRegistration(enabled ? register : undefined, update);
  useFocusEffect(useCallback(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    function sync(state: string | null) {
      clearInterval(timer);
      if (state && state !== 'active') return;
      update();
      timer = setInterval(update, 10_000);
    }
    sync(AppState.currentState);
    const listener = AppState.addEventListener('change', sync);
    return () => { clearInterval(timer); listener.remove(); };
  }, [enabled, update]));
  return now;
}
