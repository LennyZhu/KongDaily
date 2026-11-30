import { SQLiteStorage } from 'expo-sqlite/kv-store';

import { hkkfPreviewClient } from '@/hkkf-preview';
import { createHkkfTimetableStore } from '@/hkkf-timetable-store';
import { nextTrainClock } from '@/next-train-time';

// Disposable provider cache in its own KV database. The user database remains v14.
const persistence = new SQLiteStorage('hkkf-timetables.db');
export const hkkfTimetables = createHkkfTimetableStore({
  seed: require('../assets/data/hkkf-preview.json'),
  storage: {
    getItem: (key) => persistence.getItem(key),
    setItem(key, value) {
      // The SDK performs this read/replace in an exclusive transaction. A late disk
      // completion cannot overwrite a newer verified update from another request.
      const next = JSON.parse(value) as { fetchedAt: number };
      return persistence.setItem(key, (previous) => {
        if (previous) {
          try {
            const old = JSON.parse(previous) as { fetchedAt?: number };
            if (typeof old.fetchedAt === 'number' && old.fetchedAt > next.fetchedAt && old.fetchedAt <= Date.now()) return previous;
          } catch { /* A valid update replaces corrupt disposable cache data. */ }
        }
        return value;
      });
    },
  },
  async read(route, bound) {
    if (hkkfPreviewClient) return hkkfPreviewClient.readTimetable(route, bound);
    const receivedAt = nextTrainClock();
    return { payload: { kind: 'unavailable' }, receivedAt, serverNow: receivedAt.wall, retryAt: Infinity };
  },
});
