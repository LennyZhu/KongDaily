import type { SQLiteDatabase } from 'expo-sqlite';

import metadata from '../assets/data/fehd-restaurants-manifest.json';
import type { Facility, FacilityMarker, NearbyFacility } from '@/facilities';
import { facilityViewportBounds, facilityViewportKey, type FacilityViewport } from '@/facility-browse';
import { distanceBetween, isNearHongKong, type Coordinates } from '@/nearby-bus-data';
import { searchQuery } from '@/search-normalization';

export const restaurantSource = metadata;
export type RestaurantSearch = { facilities: Facility[]; total: number };
type Payload = { payload: string };
let database: SQLiteDatabase | undefined;
let opening: Promise<SQLiteDatabase> | undefined;
let status: 'idle' | 'loading' | 'ready' | 'error' = 'idle';
const listeners = new Set<() => void>();
const records = new Map<string, Facility>();
const searches = new Map<string, Promise<RestaurantSearch>>();
export type RestaurantMapData = { items: NearbyFacility[]; clusters: Extract<FacilityMarker, { kind: 'cluster' }>[]; total: number };
export const restaurantViewportPointLimit = 600;
export const restaurantListPageSize = 60;
const geographic = new Map<string, Promise<RestaurantMapData>>();
const listPages = new Map<string, Promise<RestaurantListPage>>();
export type RestaurantListPage = { items: NearbyFacility[]; total: number; hasMore: boolean };
export const restaurantStatus = () => status;
export const subscribeRestaurants = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
function publish(next: typeof status) { status = next; listeners.forEach(listener => listener()); }

/** Imported lazily to a separate versioned asset DB, never to kongdaily.db. No catalogue network request. */
export function ensureRestaurants() {
  if (database) return Promise.resolve(database);
  return opening ??= (async () => {
    publish('loading');
    const { importDatabaseFromAssetAsync, openDatabaseAsync } = await import('expo-sqlite');
    const name = `fehd-restaurants-${metadata.sha256.slice(0, 12)}.db`;
    await importDatabaseFromAssetAsync(name, { assetId: require('../assets/data/fehd-restaurants.db') });
    const db = await openDatabaseAsync(name);
    try {
      await db.execAsync('PRAGMA query_only=ON;');
      const row = await db.getFirstAsync<{ count: number }>('SELECT count(*) AS count FROM restaurants');
      if (row?.count !== metadata.recordCount) throw Error('Restaurant snapshot count mismatch');
      database = db; publish('ready'); return db;
    } catch (error) { await db.closeAsync(); throw error; }
  })().catch(error => { opening = undefined; publish('error'); throw error; });
}

function remember({ payload }: Payload) {
  const row = JSON.parse(payload) as Facility & { coordinateReview?: { epdId?: string; geoAddress?: string; reviewed: string } };
  const facility: Facility = { ...row, source: metadata.source, category: 'restaurants', sourceUrl: metadata.datasetUrl,
    sourceName: row.coordinateReview?.geoAddress ? {
      'zh-HK': `食環署／空間數據共享平台 · 位置參考數字政策辦公室地址查找服務的樓宇座標（${row.coordinateReview.reviewed} 核對），未必是店舖入口`,
      en: `FEHD / CSDI Portal · Approximate building location from the Digital Policy Office Address Lookup Service (checked ${row.coordinateReview.reviewed}). The shop entrance may differ.`,
    } : row.coordinateReview ? {
      'zh-HK': `食環署／空間數據共享平台 · 位置參考環保署同一舖位的回收點（${row.coordinateReview.reviewed} 核對），未必是入口`,
      en: `FEHD / CSDI Portal · Approximate location from an EPD collection point in the same shop (checked ${row.coordinateReview.reviewed}). The entrance may differ.`,
    } : { 'zh-HK': '食物環境衞生署／空間數據共享平台', en: 'FEHD / CSDI Portal' },
    updatedAt: metadata.snapshotDate, coordinateUpdatedAt: row.coordinateReview ? undefined : metadata.spatialRevisionDate,
    typeName: metadata.typeLabels[row.officialType as keyof typeof metadata.typeLabels] };
  records.set(facility.officialId, facility);
  if (records.size > 1024) records.delete(records.keys().next().value!);
  return facility;
}

/** A single indexed lookup after the lazy asset opens; keeps legacy identity consumers synchronous. */
export function findRestaurant(licence: string): Facility | undefined {
  if (!/^\d{10}$/.test(licence)) return;
  const cached = records.get(licence);
  if (cached) return cached;
  const row = database?.getFirstSync<Payload>('SELECT payload FROM restaurants WHERE licence=?', licence);
  return row ? remember(row) : undefined;
}

function bounded<T>(cache: Map<string, Promise<T>>, key: string, run: () => Promise<T>, limit = 24) {
  const previous = cache.get(key);
  if (previous) return previous;
  const request = run().catch(error => { cache.delete(key); throw error; });
  cache.set(key, request);
  if (cache.size > limit) cache.delete(cache.keys().next().value!);
  return request;
}

export function restaurantTokens(input: string) {
  const query = searchQuery(input.slice(0, 80));
  const tokens = new Set<string>();
  for (const word of query.foldedWords) {
    const chars = [...word];
    if (chars.length === 1 && /\p{Script=Han}/u.test(word)) tokens.add('g' + chars[0].codePointAt(0)!.toString(16));
    for (let i = 0; i + 1 < chars.length; i++) tokens.add('g' + chars[i].codePointAt(0)!.toString(16) + 'z' + chars[i+1].codePointAt(0)!.toString(16));
  }
  return { query, match: [...tokens].join(' AND ') };
}

export function searchRestaurants(input: string, requestedLimit = 30): Promise<RestaurantSearch> {
  const { query, match } = restaurantTokens(input);
  const limit = Math.min(60, Math.max(1, Math.floor(requestedLimit)));
  if (!query.text || !match) return Promise.resolve({ facilities: [], total: 0 });
  return bounded(searches, `${query.folded}:${limit}`, async () => {
    const db = await ensureRestaurants();
    // FTS narrows by indexed n-grams; instr validates full words before counting/limiting.
    const filters = query.foldedWords.map(() => 'instr(r.search_text,?)>0').join(' AND ');
    const from = `FROM restaurant_search JOIN restaurants r ON r.id=restaurant_search.rowid
      WHERE restaurant_search MATCH ? AND ${filters}`;
    const params = [match, ...query.foldedWords];
    const total = await db.getFirstAsync<{ count: number }>(`SELECT count(*) AS count ${from}`, ...params);
    const rows = await db.getAllAsync<Payload>(`SELECT r.payload ${from}
      ORDER BY CASE WHEN instr(char(10)||r.names||char(10),char(10)||?||char(10))>0 THEN 0
        WHEN instr(char(10)||r.names,char(10)||?)>0 THEN 1 WHEN instr(r.names,?)>0 THEN 2 ELSE 3 END,r.licence LIMIT ?`,
    ...params, query.folded, query.folded, query.folded, limit);
    return { facilities: rows.map(remember), total: total?.count ?? 0 };
  });
}

function nearbyRow(row: Payload, reference: Coordinates): NearbyFacility[] {
  const facility = remember(row);
  if (!facility.coordinate || !isNearHongKong(facility.coordinate)) return [];
  return [{ id: JSON.stringify([facility.source, facility.officialId]), facility: { ...facility, coordinate: facility.coordinate },
    distance: distanceBetween(reference, facility.coordinate) }];
}

/** Bounds always describe the camera; reference is only used for honest distance labels. */
export function readRestaurantViewport(region: FacilityViewport, reference: Coordinates, selectedLicence?: string): Promise<RestaurantMapData> {
  const bounds = facilityViewportBounds(region);
  if (!bounds.length || !isNearHongKong(reference)) return Promise.resolve({ items: [], clusters: [], total: 0 });
  return bounded(geographic, `${facilityViewportKey(region)}:${reference.latitude}:${reference.longitude}:${selectedLicence ?? ''}`, async () => {
    const db = await ensureRestaurants();
    const where = bounds.map(() => '(g.latitude>=? AND g.latitude<=? AND g.longitude>=? AND g.longitude<=?)').join(' OR ');
    const params = bounds.flatMap(b => [b.south, b.north, b.west, b.east]);
    const count = await db.getFirstAsync<{ n: number }>(`SELECT count(*) n FROM restaurant_geo g WHERE ${where}`, ...params);
    const total = count?.n ?? 0;
    if (total <= restaurantViewportPointLimit) {
      const rows = await db.getAllAsync<Payload>(`SELECT r.payload FROM restaurant_geo g JOIN restaurants r ON r.id=g.id
        WHERE ${where} ORDER BY g.id LIMIT ?`, ...params, restaurantViewportPointLimit);
      return { items: rows.flatMap(row => nearbyRow(row, reference)), clusters: [], total };
    }
    const selected = selectedLicence ? await db.getFirstAsync<Payload & { id: number }>(
      `SELECT r.id,r.payload FROM restaurants r JOIN restaurant_geo g ON r.id=g.id WHERE r.licence=? AND (${where})`, selectedLicence, ...params) : null;
    const south = bounds[0].south, north = bounds[0].north, west = Math.min(...bounds.map(b => b.west)), east = Math.max(...bounds.map(b => b.east));
    type Cell = { id: number; n: number; latitude: number; longitude: number };
    // At most 8×8 cells: only aggregate coordinates cross the bridge, never 17k payloads.
    const cells = await db.getAllAsync<Cell>(`WITH cells AS (SELECT min(g.id) id,count(*) n
      FROM restaurant_geo g WHERE (${where}) AND g.id<>?
      GROUP BY min(7,CAST((g.latitude-?)/? AS INTEGER)),min(7,CAST((g.longitude-?)/? AS INTEGER)))
      SELECT cells.id,cells.n,g.latitude,g.longitude FROM cells JOIN restaurant_geo g ON g.id=cells.id`,
    ...params, selected?.id ?? -1, south, Math.max((north-south)/8, 1e-10), west, Math.max((east-west)/8, 1e-10));
    return { items: selected ? nearbyRow(selected, reference) : [], total,
      clusters: cells.map(cell => ({ kind: 'cluster', id: `restaurant-cell:${cell.id}`, count: cell.n,
        coordinate: { latitude: cell.latitude, longitude: cell.longitude },
        zoomRegion: { latitude: cell.latitude, longitude: cell.longitude,
          latitudeDelta: region.latitudeDelta/2, longitudeDelta: region.longitudeDelta/2 } })) };
  }, 4);
}

/** No radius cut-off: exact spherical ranking in SQLite, then one bounded page of payloads. */
export function readRestaurantList(reference: Coordinates, requestedOffset = 0): Promise<RestaurantListPage> {
  if (!isNearHongKong(reference)) return Promise.resolve({ items: [], total: 0, hasMore: false });
  const offset = Number.isSafeInteger(requestedOffset) && requestedOffset >= 0 ? requestedOffset : 0;
  return bounded(listPages, `${reference.latitude}:${reference.longitude}:${offset}`, async () => {
    const db = await ensureRestaurants(), radians = Math.PI/180;
    const rows = await db.getAllAsync<Payload>(`WITH nearest AS (
      SELECT g.id, pow(sin((g.latitude-?)*?/2),2)+cos(?)*cos(g.latitude*?)*pow(sin((g.longitude-?)*?/2),2) score
      FROM restaurant_geo g ORDER BY score,g.id LIMIT ? OFFSET ?
    ) SELECT r.payload FROM nearest n JOIN restaurants r ON r.id=n.id ORDER BY n.score,n.id`,
    reference.latitude, radians, reference.latitude*radians, radians, reference.longitude, radians, restaurantListPageSize, offset);
    return { items: rows.flatMap(row => nearbyRow(row, reference)), total: metadata.coordinateCount,
      hasMore: offset+rows.length < metadata.coordinateCount };
  }, 6);
}
