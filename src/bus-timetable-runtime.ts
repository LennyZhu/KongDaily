import { AppState } from 'react-native';
import { busTimetableData, publishTimetables, registerTimetableCheck, setTimetableFailure, timetableInUse } from '@/bus-timetable';
import type { createTimetableSync } from '@/bus-timetable-sync';

let sync: ReturnType<typeof createTimetableSync> | undefined;
export function installTimetableUpdates() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  function check() {
    if (timer || AppState.currentState !== 'active' || !timetableInUse()) return;
    timer = setTimeout(() => {
      timer = undefined;
      if (AppState.currentState !== 'active' || !timetableInUse()) return;
      if (!sync) {
        const { SQLiteStorage } = require('expo-sqlite/kv-store') as typeof import('expo-sqlite/kv-store');
        const { createTimetableSync } = require('@/bus-timetable-sync') as typeof import('@/bus-timetable-sync');
        sync = createTimetableSync({ seed: busTimetableData(), storage: new SQLiteStorage('bus-timetable-cache.db'), publish: publishTimetables,
          onFailure: setTimetableFailure });
      }
      void sync.refresh();
    }, 0);
  }
  registerTimetableCheck(check);
  const subscription = AppState.addEventListener('change', state => {
    if (state === 'active') check();
    else sync?.pause();
  });
  return () => {
    clearTimeout(timer);
    registerTimetableCheck(undefined);
    subscription.remove();
    sync?.pause();
  };
}
