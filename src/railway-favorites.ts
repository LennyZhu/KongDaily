import type { SQLiteDatabase } from 'expo-sqlite';
import { getDatabase } from '@/database';
import { forgetDeletedHomePin, homePinKey, pinSavedHomeService, publishHomePins, queueTransportFavoriteWrite, readHomePins, replaceHomePins, waitForTransportFavoriteWrites } from '@/home-transport-pins';
import { railwayDirection } from '@/railway-directions';
import { findLightRailRoute, findLightRailStop } from '@/light-rail-static';
import { findMtrLine, findMtrStation } from '@/mtr-static';

export type RailwayMode = 'mtr' | 'light_rail';
// Missing directionId is exclusively the pre-v13 compatibility identity.
export type RailwayFavoriteIdentity = { mode: RailwayMode; lineId: string; stationId: string; directionId?: string };
type Names = { zh: string; en: string };
export type RailwayFavorite = RailwayFavoriteIdentity & {
  id: string;
  lineSnapshot: Names;
  stationSnapshot: Names;
  createdAt: number;
  updatedAt: number;
};
type FavoriteRow = {
  mode: RailwayMode; line_id: string; station_id: string; direction_id: string;
  line_zh_snapshot: string; line_en_snapshot: string; station_zh_snapshot: string; station_en_snapshot: string;
  created_at: number; updated_at: number;
};

export function railwayFavoriteId(identity: RailwayFavoriteIdentity) {
  return `railway_favorite:${homePinKey(identity)}`;
}

export function resolveRailwayService(identity: RailwayFavoriteIdentity) {
  const { mode, lineId, stationId } = identity;
  if (identity.directionId && !railwayDirection(identity)) return;
  if (mode === 'mtr') {
    const line = findMtrLine(lineId);
    const station = findMtrStation(stationId);
    if (line && station?.memberships.some(({ lineCode }) => lineCode === line.id)) {
      return { line: { zh: line.zh, en: line.en }, station: { zh: station.zh, en: station.en } };
    }
  } else if (mode === 'light_rail') {
    const route = findLightRailRoute(lineId);
    const station = findLightRailStop(stationId);
    if (route && station?.routes.includes(route.id)) {
      return { line: { zh: route.id, en: route.id }, station: { zh: station.zh, en: station.en } };
    }
  }
}

export function railwayFavoriteHref(identity: RailwayFavoriteIdentity) {
  if (!resolveRailwayService(identity)) return;
  return identity.mode === 'mtr'
    ? { pathname: '/mtr/[kind]' as const, params: { kind: 'station', code: identity.stationId, line: identity.lineId,
      ...(identity.directionId ? { direction: identity.directionId } : {}) } }
    : { pathname: '/light-rail/[kind]' as const, params: { kind: 'stop', id: identity.stationId, route: identity.lineId,
      ...(identity.directionId ? { direction: identity.directionId } : {}) } };
}

export function setRailwayFavorite(identity: RailwayFavoriteIdentity, saved: boolean, pinToHome = false) {
  return queueTransportFavoriteWrite(async () => {
    const database = await getDatabase();
    const { mode, lineId, stationId } = identity;
    if (!saved) {
      // Removal still works when a static service has disappeared.
      await database.runAsync('DELETE FROM railway_favorites WHERE mode = ? AND line_id = ? AND station_id = ? AND direction_id = ?', mode, lineId, stationId, identity.directionId ?? 'legacy');
      forgetDeletedHomePin(identity);
      return;
    }
    const service = resolveRailwayService(identity);
    if (!service || !railwayDirection(identity)) throw new Error('Unavailable railway service direction');
    const now = Date.now();
    let home: Awaited<ReturnType<typeof pinSavedHomeService>> | undefined;
    let items: RailwayFavorite[] = [];
    await database.withExclusiveTransactionAsync(async (transaction) => {
      await transaction.runAsync(`INSERT INTO railway_favorites (
        mode, line_id, station_id, direction_id, line_zh_snapshot, line_en_snapshot, station_zh_snapshot, station_en_snapshot, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(mode, line_id, station_id, direction_id) DO NOTHING`,
      mode, lineId, stationId, identity.directionId!, service.line.zh, service.line.en, service.station.zh, service.station.en, now, now);
      if (pinToHome) home = await pinSavedHomeService(transaction, identity);
      items = await listRailwayFavorites(transaction);
    });
    if (home) publishHomePins(home.pins);
    return { outcome: home?.outcome ?? 'ok' as const, items };
  });
}

export async function listRailwayFavorites(db?: SQLiteDatabase): Promise<RailwayFavorite[]> {
  if (!db) await waitForTransportFavoriteWrites();
  const database = db ?? await getDatabase();
  const rows = await database.getAllAsync<FavoriteRow>('SELECT * FROM railway_favorites ORDER BY created_at DESC, mode, line_id, station_id, direction_id');
  return rows.map((row) => {
    const identity = { mode: row.mode, lineId: row.line_id, stationId: row.station_id,
      ...(row.direction_id === 'legacy' ? {} : { directionId: row.direction_id }) };
    return {
      ...identity, id: railwayFavoriteId(identity),
      lineSnapshot: { zh: row.line_zh_snapshot, en: row.line_en_snapshot },
      stationSnapshot: { zh: row.station_zh_snapshot, en: row.station_en_snapshot },
      createdAt: row.created_at, updatedAt: row.updated_at,
    };
  });
}

// Explicit user action only. Merge an already-saved direction without consuming another pin.
export function convertLegacyRailwayFavorite(identity: RailwayFavoriteIdentity) {
  return queueTransportFavoriteWrite(async () => {
    if (!railwayDirection(identity) || !resolveRailwayService(identity)) throw new Error('Unavailable railway direction');
    const database = await getDatabase();
    let items: RailwayFavorite[] = [];
    let pins: Awaited<ReturnType<typeof readHomePins>> = [];
    await database.withExclusiveTransactionAsync(async (transaction) => {
      const { mode, lineId, stationId, directionId } = identity;
      const legacy = await transaction.getFirstAsync<FavoriteRow>(
        "SELECT * FROM railway_favorites WHERE mode = ? AND line_id = ? AND station_id = ? AND direction_id = 'legacy'", mode, lineId, stationId);
      if (!legacy) throw new Error('Legacy favorite no longer exists');
      await transaction.runAsync(`INSERT INTO railway_favorites
        (mode, line_id, station_id, direction_id, line_zh_snapshot, line_en_snapshot, station_zh_snapshot, station_en_snapshot, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(mode, line_id, station_id, direction_id) DO NOTHING`,
      mode, lineId, stationId, directionId!, legacy.line_zh_snapshot, legacy.line_en_snapshot,
      legacy.station_zh_snapshot, legacy.station_en_snapshot, legacy.created_at, Date.now());
      pins = await readHomePins(transaction);
      const oldKey = homePinKey({ mode, lineId, stationId });
      const targetKey = homePinKey(identity);
      const oldIndex = pins.findIndex((pin) => homePinKey(pin) === oldKey);
      // If both are pinned, the old favorite's position wins, preserving unrelated relative order.
      if (oldIndex >= 0) pins = pins.flatMap((pin, index) => index === oldIndex ? [identity]
        : homePinKey(pin) === targetKey ? [] : [pin]);
      await replaceHomePins(transaction, pins);
      await transaction.runAsync("DELETE FROM railway_favorites WHERE mode = ? AND line_id = ? AND station_id = ? AND direction_id = 'legacy'", mode, lineId, stationId);
      items = await listRailwayFavorites(transaction);
    });
    publishHomePins(pins);
    return items;
  });
}
