import { useCallback, useSyncExternalStore } from 'react';

import type { HkkfDirectionId, HkkfRouteId } from '@/hkkf-data';
import { hkkfTimetables } from '@/hkkf-timetable-cache';
import { useNextTrainReading } from '@/next-train-hooks';
import { nextTrainClock } from '@/next-train-time';

export function useHkkfTimetableRecord(route: HkkfRouteId, bound: HkkfDirectionId) {
  const get = useCallback(() => hkkfTimetables.get(route, bound), [route, bound]);
  return useSyncExternalStore(hkkfTimetables.subscribe, get, get);
}

export function useHkkfTimetable(route: HkkfRouteId, bound: HkkfDirectionId, manual = true) {
  const state = useHkkfTimetableRecord(route, bound);
  const read = useCallback(async (signal: AbortSignal) => {
    await hkkfTimetables.refresh(route, bound, manual, signal);
    const receivedAt = nextTrainClock();
    return { payload: undefined, receivedAt, serverNow: receivedAt.wall, retryAt: Infinity };
  }, [route, bound, manual]);
  // Reuse foreground/focus clock and refresh lifecycle; no timetable polling timer.
  const { now, refresh } = useNextTrainReading(`table:${route}:${bound}`, read);
  return { ...state, now, refresh };
}
