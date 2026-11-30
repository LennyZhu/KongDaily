// Search-only forms: never use these as record IDs, labels, saved input or route codes.
export function normalizeSearchText(input: string) {
  return input.normalize('NFKC').trim().replace(/\s+/gu, ' ').replace(/[‘’]/gu, "'").toLowerCase();
}

let converter: ((input: string) => string) | undefined;
const forms = new Map<string, string>();
const queries = new Map<string, SearchQuery>();
const formLimit = 512;
const queryLimit = 128;

function boundedSet<T>(cache: Map<string, T>, key: string, value: T, limit: number) {
  cache.delete(key);
  cache.set(key, value);
  if (cache.size > limit) cache.delete(cache.keys().next().value!);
  return value;
}

export function foldSearchText(input: string) {
  const text = normalizeSearchText(input);
  if (!/\p{Script=Han}/u.test(text)) return text;
  const cached = forms.get(text);
  if (cached !== undefined) return cached;
  // One-way folding handles many-to-one / one-to-many script relationships without
  // expanding speculative aliases. Only the small T→S preset is bundled; no native or network API.
  converter ??= (require('opencc-js/t2cn') as typeof import('opencc-js/t2cn')).Converter({ from: 'hk', to: 'cn' });
  return boundedSet(forms, text, converter(text), formLimit);
}

export type SearchQuery = Readonly<{ text: string; words: readonly string[]; folded: string; foldedWords: readonly string[]; han: boolean }>;
export function searchQuery(input: string): SearchQuery {
  const text = normalizeSearchText(input);
  const cached = queries.get(text);
  if (cached) return cached;
  const folded = foldSearchText(text);
  return boundedSet(queries, text, Object.freeze({ text, words: Object.freeze(text.split(' ')), folded,
    foldedWords: Object.freeze(folded.split(' ')), han: /\p{Script=Han}/u.test(text) }), queryLimit);
}

export type SearchFields = Readonly<{ names: readonly string[]; fields: readonly string[] }>;
export function indexSearchFields(names: readonly (string | undefined)[], extra: readonly (string | undefined)[] = []): SearchFields {
  const primary = [...new Set(names.map((name) => normalizeSearchText(name ?? '')).filter(Boolean))];
  return Object.freeze({ names: Object.freeze(primary), fields: Object.freeze([...new Set([
    ...primary, ...extra.map((name) => normalizeSearchText(name ?? '')).filter(Boolean),
  ])]) });
}

// Index owners replace an entry when the source changes; obsolete forms are garbage-collected.
// English/number matching needs no folded fields; an owner may explicitly prewarm its async index.
const foldedIndexes = new WeakMap<SearchFields, SearchFields>();
function foldedIndex(index: SearchFields) {
  let cached = foldedIndexes.get(index);
  if (!cached) {
    cached = { names: index.names.map(foldSearchText), fields: index.fields.map(foldSearchText) };
    foldedIndexes.set(index, cached);
  }
  return cached;
}

export function warmSearchFields(index: SearchFields) { foldedIndex(index); }

function anyName(names: readonly string[], text: string, prefix: boolean) {
  for (let i = 0; i < names.length; i++) if (prefix ? names[i].startsWith(text) : names[i] === text) return true;
  return false;
}

function containsName(names: readonly string[], text: string, terms: readonly string[], words: boolean) {
  for (let i = 0; i < names.length; i++) {
    if (!words) { if (names[i].includes(text)) return true; continue; }
    let matched = true;
    for (let j = 0; j < terms.length; j++) if (!names[i].includes(terms[j])) { matched = false; break; }
    if (matched) return true;
  }
  return false;
}

function acrossFields(fields: readonly string[], terms: readonly string[]) {
  for (let i = 0; i < terms.length; i++) {
    let matched = false;
    for (let j = 0; j < fields.length; j++) if (fields[j].includes(terms[i])) { matched = true; break; }
    if (!matched) return false;
  }
  return true;
}

export type SearchRank = 0 | 1 | 2 | 3 | 4;
export function rankSearchFields(index: SearchFields, query: SearchQuery, options?: { words?: boolean; details?: boolean }): SearchRank | undefined {
  if (!query.text) return;
  const words = options?.words ?? true;
  const details = options?.details ?? true;
  if (anyName(index.names, query.text, false)) return 0;
  const folded = query.han ? foldedIndex(index) : undefined;
  if (folded && anyName(folded.names, query.folded, false)) return 1;
  if (anyName(index.names, query.text, true) || (folded && anyName(folded.names, query.folded, true))) return 2;
  if (containsName(index.names, query.text, query.words, words)
    || (folded && containsName(folded.names, query.folded, query.foldedWords, words))) return 3;
  if (details && (acrossFields(index.fields, query.words) || folded && acrossFields(folded.fields, query.foldedWords))) return 4;
}
