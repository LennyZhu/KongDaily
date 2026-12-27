import { useEffect, useSyncExternalStore } from 'react';
import type { SQLiteDatabase } from 'expo-sqlite';

import { tdService } from '@/td-ferries';
import { getDatabase } from '@/database';
import { isHkkfDirection, isHkkfRouteId, type HkkfDirectionId, type HkkfRouteId } from '@/hkkf-data';
import { hkkfPreviewEnabled } from '@/hkkf-preview';
import { forgetDeletedHomePin, pinSavedHomeService, publishHomePins, queueTransportFavoriteWrite } from '@/home-transport-pins';

export function ferryFavorite(routeId: HkkfRouteId, directionId: HkkfDirectionId) {
  return { mode: 'ferry' as const, id: `hkkf:route:${routeId}:${directionId}`, operatorId: 'hkkf' as const, routeId, directionId };
}

export type HkkfFavorite = ReturnType<typeof ferryFavorite>;
export function tdFavorite(service: NonNullable<ReturnType<typeof tdService>>, directionId: string) {
  return { mode: 'ferry' as const, id: `${service.operator}:route:${service.id}:${directionId}`, operatorId: service.operator, routeId: service.id, directionId };
}
export type FerryFavorite = HkkfFavorite | ReturnType<typeof tdFavorite>;
function resolveFavorite(operator: string, route: number, direction: string): FerryFavorite | undefined {
  if (operator === 'hkkf') return isHkkfRouteId(route) && isHkkfDirection(direction) ? ferryFavorite(route,direction) : undefined;
  const service = tdService(operator, String(route), direction);
  return service && tdFavorite(service,direction);
}
type State = { items: FerryFavorite[]; status: 'loading' | 'ready' | 'error' };
const hidden: State = { items: [], status: 'ready' };
let snapshot: State = { items: [], status: 'loading' };
let loading: Promise<void> | undefined;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
const getSnapshot = () => hkkfPreviewEnabled ? snapshot : hidden;

function publish(next: State) {
  snapshot = next;
  for (const listener of listeners) listener();
}

async function readFavorites(db: SQLiteDatabase) {
  const rows = await db.getAllAsync<{ id: string; operator_id: string; route_id: number; direction_id: string }>(
    'SELECT id, operator_id, route_id, direction_id FROM ferry_favorites ORDER BY created_at DESC, id',
  );
  return rows.flatMap(({ id, operator_id, route_id, direction_id }) => {
    const favorite = resolveFavorite(operator_id, route_id, direction_id);
    return favorite?.id === id ? [favorite] : [];
  });
}

export function loadFerryFavorites() {
  if (!hkkfPreviewEnabled || snapshot.status === 'ready') return Promise.resolve();
  if (loading) return loading;
  loading = queueTransportFavoriteWrite(async () => {
    if (snapshot.status === 'ready') return;
    publish({ ...snapshot, status: 'loading' });
    try { publish({ items: await readFavorites(await getDatabase()), status: 'ready' }); }
    catch { publish({ ...snapshot, status: 'error' }); }
  }).finally(() => { loading = undefined; });
  return loading;
}

export function useFerryFavorites() {
  const state = useSyncExternalStore(subscribe, getSnapshot);
  useEffect(() => { void loadFerryFavorites(); }, []);
  return state;
}

export function setFerryFavorite(favorite: FerryFavorite, saved: boolean, pinToHome = false) {
  return queueTransportFavoriteWrite(async () => {
    if (!hkkfPreviewEnabled || favorite.mode !== 'ferry' || resolveFavorite(favorite.operatorId, favorite.routeId, favorite.directionId)?.id !== favorite.id) return 'failed';
    try {
      const db = await getDatabase();
      let home: Awaited<ReturnType<typeof pinSavedHomeService>> | undefined;
      let items: FerryFavorite[] = [];
      await db.withExclusiveTransactionAsync(async (transaction) => {
        if (saved) {
          await transaction.runAsync(
            'INSERT INTO ferry_favorites (id, operator_id, route_id, direction_id, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING',
            favorite.id, favorite.operatorId, favorite.routeId, favorite.directionId, Date.now(),
          );
          if (pinToHome) home = await pinSavedHomeService(transaction, favorite);
        } else await transaction.runAsync('DELETE FROM ferry_favorites WHERE id = ?', favorite.id);
        items = await readFavorites(transaction);
      });
      if (!saved) forgetDeletedHomePin(favorite);
      publish({ status: 'ready', items });
      if (home) publishHomePins(home.pins);
      return home?.outcome ?? 'ok';
    } catch { return 'failed'; }
  });
}
