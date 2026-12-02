import { useEffect, useSyncExternalStore } from 'react';
import type { SQLiteDatabase } from 'expo-sqlite';

import { getDatabase } from '@/database';
import { tramFavorite, tramFavoriteOptions, type TramFavorite } from '@/tram-favorite-identity';
import { tramFeatureEnabled } from '@/tram-feature';
import { forgetDeletedHomePin, pinSavedHomeService, publishHomePins, queueTransportFavoriteWrite } from '@/home-transport-pins';

type State = { items: TramFavorite[]; status: 'loading' | 'ready' | 'error' };
const hidden: State = { items: [], status: 'ready' };
let snapshot: State = { items: [], status: 'loading' };
let loading: Promise<void> | undefined;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
const getSnapshot = () => tramFeatureEnabled ? snapshot : hidden;

function publish(next: State) {
  snapshot = next;
  for (const listener of listeners) listener();
}

async function readFavorites(db: SQLiteDatabase) {
  const rows = await db.getAllAsync<{ id: string; stop_id: number; boarding_key: string }>(
    'SELECT id, stop_id, boarding_key FROM tram_favorites ORDER BY created_at DESC, id',
  );
  return rows.flatMap(({ id, stop_id, boarding_key }) => {
    const favorite = tramFavorite(stop_id, boarding_key);
    return favorite.id === id ? [favorite] : [];
  });
}

export function loadTramFavorites() {
  if (!tramFeatureEnabled || snapshot.status === 'ready') return Promise.resolve();
  if (loading) return loading;
  loading = queueTransportFavoriteWrite(async () => {
    if (snapshot.status === 'ready') return;
    publish({ ...snapshot, status: 'loading' });
    try { publish({ items: await readFavorites(await getDatabase()), status: 'ready' }); }
    catch { publish({ ...snapshot, status: 'error' }); }
  }).finally(() => { loading = undefined; });
  return loading;
}

export function useTramFavorites() {
  const state = useSyncExternalStore(subscribe, getSnapshot);
  useEffect(() => { void loadTramFavorites(); }, []);
  return state;
}

export function setTramFavorite(favorite: TramFavorite, saved: boolean, pinToHome = false) {
  return queueTransportFavoriteWrite(async () => {
    if (!tramFeatureEnabled || favorite.mode !== 'tram' || !Number.isSafeInteger(favorite.stopId)
        || favorite.stopId <= 0 || typeof favorite.boardingKey !== 'string'
        || tramFavorite(favorite.stopId, favorite.boardingKey).id !== favorite.id) return 'failed';
    try {
      const db = await getDatabase();
      let home: Awaited<ReturnType<typeof pinSavedHomeService>> | undefined;
      let items: TramFavorite[] = [];
      await db.withExclusiveTransactionAsync(async (transaction) => {
        if (saved) {
          const exists = await transaction.getFirstAsync('SELECT 1 FROM tram_favorites WHERE id = ?', favorite.id);
          if (!exists && !tramFavoriteOptions(favorite.stopId).some(option => option.id === favorite.id)) {
            throw new Error('Invalid tram boarding identity');
          }
          await transaction.runAsync(
            'INSERT INTO tram_favorites (id, stop_id, boarding_key, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO NOTHING',
            favorite.id, favorite.stopId, favorite.boardingKey, Date.now(),
          );
          if (pinToHome) home = await pinSavedHomeService(transaction, favorite);
        } else await transaction.runAsync('DELETE FROM tram_favorites WHERE id = ?', favorite.id);
        items = await readFavorites(transaction);
      });
      if (!saved) forgetDeletedHomePin(favorite);
      publish({ status: 'ready', items });
      if (home) publishHomePins(home.pins);
      return home?.outcome ?? 'ok';
    } catch { return 'failed'; }
  });
}
