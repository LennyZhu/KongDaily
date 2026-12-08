import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { AppState } from 'react-native';
import { trafficNewsStore, trafficNewsView } from '@/traffic-news-store';

export function useTrafficNews() {
  const [state, setState] = useState(trafficNewsStore.getState);
  const [active, setActive] = useState(false);
  useFocusEffect(useCallback(() => {
    let release: (() => void) | undefined;
    const unsubscribe = trafficNewsStore.subscribe(() => setState(trafficNewsStore.getState()));
    function resume() { if (!release) { setActive(true); release = trafficNewsStore.acquire(); } setState(trafficNewsStore.getState()); }
    function pause() { release?.(); release = undefined; setActive(false); }
    const app = AppState.addEventListener('change', value => { if (value === 'active') resume(); else pause(); });
    if (AppState.currentState === 'active' || AppState.currentState == null) resume();
    return () => { pause(); unsubscribe(); app.remove(); };
  }, []));
  return { state, ...trafficNewsView(state), focused: active, refresh: trafficNewsStore.refresh };
}
