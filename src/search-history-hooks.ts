import { useFocusEffect } from 'expo-router';
import { SQLiteStorage } from 'expo-sqlite/kv-store';
import { useCallback, useSyncExternalStore } from 'react';

import { createSearchHistoryStore } from '@/search-history';

// Same KV mechanism as timetable persistence, with a separate user-history file.
// Constructing SQLiteStorage does not open a database; this is loaded by Search only.
const persistence = new SQLiteStorage('global-search-history.db');
const history = createSearchHistoryStore({ storage: persistence });

export function useGlobalSearchHistory() {
  const snapshot = useSyncExternalStore(history.subscribe, history.getSnapshot);
  useFocusEffect(useCallback(() => { void history.load(); }, []));
  return { ...snapshot, remember: history.remember, remove: history.remove, clear: history.clear };
}
