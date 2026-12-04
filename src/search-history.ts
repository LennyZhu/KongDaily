import { foldSearchText, normalizeSearchText } from '@/search-normalization';

export const searchHistoryLimit = 30;
export const searchHistoryPreviewLimit = 8;
const storageKey = 'global-search-history:v1';

export type SearchHistoryEntry = Readonly<{ key: string; query: string; lastUsedAt: number }>;
type HistoryState = Readonly<{ items: readonly SearchHistoryEntry[]; status: 'idle' | 'ready' | 'error' }>;
type Storage = {
  getItem(key: string): Promise<string | null>;
  // Expo SQLite KV runs the update function inside an exclusive transaction.
  setItem(key: string, update: (previous: string | null) => string): Promise<void>;
};

// Generated from OpenCC's complete multi-value character dictionary, including
// valid unchanged traditional forms such as 余 / 斗 / 几. No place-name exceptions.
const ambiguousForms = new Set<string>(require('../assets/data/search-history-ambiguities.json').characters);

export function searchHistoryKey(query: string) {
  const normalized = normalizeSearchText(query);
  if (!/\p{Script=Han}/u.test(normalized)) return normalized;
  return [...normalized].map((char) => {
    const folded = foldSearchText(char);
    return ambiguousForms.has(folded) || [...folded].length !== 1 ? char : folded;
  }).join('');
}

function immutable(items: readonly SearchHistoryEntry[]) {
  return Object.freeze(items.map((item) => Object.freeze({ ...item })));
}

function decode(raw: string | null): readonly SearchHistoryEntry[] {
  if (raw === null) return immutable([]);
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || !('version' in parsed) || parsed.version !== 1
      || !('items' in parsed) || !Array.isArray(parsed.items)) throw Error('Unsupported search history');
  const entries = parsed.items.map((item: unknown): SearchHistoryEntry => {
    if (!item || typeof item !== 'object' || !('query' in item) || typeof item.query !== 'string'
        || !item.query.trim() || !('lastUsedAt' in item) || typeof item.lastUsedAt !== 'number'
        || !Number.isSafeInteger(item.lastUsedAt) || item.lastUsedAt < 0) throw Error('Invalid search history');
    const query = item.query.trim();
    return { key: searchHistoryKey(query), query, lastUsedAt: item.lastUsedAt };
  }).sort((a, b) => b.lastUsedAt - a.lastUsedAt);
  const keys = new Set<string>();
  return immutable(entries.filter(({ key }) => {
    if (keys.has(key)) return false;
    keys.add(key);
    return true;
  }).slice(0, searchHistoryLimit));
}

export function createSearchHistoryStore({ storage, now = Date.now }: { storage: Storage; now?: () => number }) {
  let state: HistoryState = Object.freeze({ items: immutable([]), status: 'idle' });
  let queue = Promise.resolve();
  let loading: Promise<boolean> | undefined;
  const listeners = new Set<() => void>();
  function publish(items: readonly SearchHistoryEntry[], status: HistoryState['status']) {
    state = Object.freeze({ items: immutable(items), status });
    listeners.forEach((listener) => listener());
  }
  function enqueue(operation: () => Promise<boolean>) {
    const task = queue.then(operation);
    queue = task.then(() => {});
    return task;
  }
  function load() {
    if (loading) return loading;
    loading = enqueue(async () => {
      try {
        publish(decode(await storage.getItem(storageKey)), 'ready');
        return true;
      } catch {
        publish(state.items, 'error');
        return false;
      }
    }).finally(() => { loading = undefined; });
    return loading;
  }
  function change(update: (previous: string | null) => readonly SearchHistoryEntry[]) {
    return enqueue(async () => {
      try {
        let next: readonly SearchHistoryEntry[] | undefined;
        await storage.setItem(storageKey, (previous) => {
          next = update(previous);
          return JSON.stringify({ version: 1, items: next });
        });
        if (!next) throw Error('Search history update was not applied');
        publish(next, 'ready');
        return true;
      } catch {
        publish(state.items, 'error');
        return false;
      }
    });
  }
  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    load,
    remember(input: string) {
      const query = input.trim();
      if (!query) return Promise.resolve(true);
      const key = searchHistoryKey(query);
      return change((raw) => {
        const previous = decode(raw);
        // Same-millisecond submissions retain event order; a clock rollback cannot reorder a new search behind old ones.
        const lastUsedAt = Math.max(Math.floor(now()), previous[0]?.lastUsedAt ?? 0);
        if (!Number.isSafeInteger(lastUsedAt) || lastUsedAt < 0) throw Error('Invalid search time');
        return immutable([{ key, query, lastUsedAt }, ...previous.filter((entry) => entry.key !== key)].slice(0, searchHistoryLimit));
      });
    },
    remove(key: string) { return change((raw) => decode(raw).filter((entry) => entry.key !== key)); },
    // Only replace our one namespaced key, never clear the database or other storage.
    clear() { return change(() => []); },
  };
}
