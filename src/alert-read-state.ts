import { getDatabase } from '@/database';

export type AlertReadMarks = Record<string, { version: string; readAt: number }>;
export type AlertIdentity = { key: string; version: string };
export const alertReadPolicy = { days: 30, limit: 256, chars: 2_100_000 };
export function pruneAlertReadMarks(input: AlertReadMarks, now: number): AlertReadMarks {
  const records = Object.entries(input).filter(([key, entry]) => key.length <= 256 && entry && typeof entry.version === 'string'
    && Number.isFinite(entry.readAt) && entry.readAt <= now && now - entry.readAt < alertReadPolicy.days * 86400000)
    .sort((a, b) => b[1].readAt - a[1].readAt);
  const kept: AlertReadMarks = {}; let size = 0, count = 0;
  for (const [key, entry] of records) {
    const cost = key.length + entry.version.length + 80;
    if (count >= alertReadPolicy.limit || size + cost > alertReadPolicy.chars) continue;
    kept[key] = entry; size += cost; count++;
  }
  return kept;
}
/** One bounded, namespaced metadata row; no user-settings or database schema changes. */
export function createAlertReadStore(topic: 'traffic' | 'weather', { clock = Date.now,
  load = async (): Promise<AlertReadMarks> => {
    const db = await getDatabase();
    const row = await db.getFirstAsync<{ payload: string }>('SELECT payload FROM weather_cache WHERE api_type = ? AND language = ?', `kongdaily:alerts:${topic}:read:v1`, 'zh-HK');
    if (!row) return {};
    const value: unknown = JSON.parse(row.payload);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid read state');
    return value as AlertReadMarks;
  }, save = async (marks: AlertReadMarks, now: number) => {
    const db = await getDatabase();
    await db.runAsync(`INSERT INTO weather_cache(api_type, language, update_time, fetched_at, payload) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(api_type, language) DO UPDATE SET update_time=excluded.update_time, fetched_at=excluded.fetched_at, payload=excluded.payload`,
    `kongdaily:alerts:${topic}:read:v1`, 'zh-HK', now, now, JSON.stringify(marks));
  },
} = {}) {
  let state = { ready: false, failure: false, marks: {} as AlertReadMarks }, hydration: Promise<void> | undefined;
  let writes = Promise.resolve(); const listeners = new Set<() => void>();
  function change(patch: Partial<typeof state>) { state = { ...state, ...patch }; listeners.forEach(notify => notify()); }
  function persist(marks: AlertReadMarks) {
    const now = clock();
    writes = writes.catch(() => {}).then(() => save(marks, now)).then(() => change({ failure: false }), () => change({ failure: true }));
    return writes;
  }
  function hydrate() {
    return hydration ??= load().then(marks => {
      const trimmed = pruneAlertReadMarks(marks, clock()); change({ ready: true, marks: trimmed });
      if (JSON.stringify(trimmed) !== JSON.stringify(marks)) return persist(trimmed);
    }, () => change({ ready: true, failure: true }));
  }
  function mark(items: readonly AlertIdentity[]) {
    if (!state.ready) return;
    const marks = { ...state.marks }; let changed = false;
    for (const item of items) if (marks[item.key]?.version !== item.version) { marks[item.key] = { version: item.version, readAt: clock() }; changed = true; }
    if (changed) { const trimmed = pruneAlertReadMarks(marks, clock()); change({ marks: trimmed }); return persist(trimmed); }
  }
  function forget(keys: readonly string[]) {
    if (!state.ready || !keys.some(key => Object.hasOwn(state.marks, key))) return;
    const marks = { ...state.marks }; keys.forEach(key => delete marks[key]); change({ marks }); return persist(marks);
  }
  return { getState: () => state, hydrate, mark, forget,
    subscribe(notify: () => void) { listeners.add(notify); return () => { listeners.delete(notify); }; } };
}
export const trafficAlertReads = createAlertReadStore('traffic');
export const weatherAlertReads = createAlertReadStore('weather');
