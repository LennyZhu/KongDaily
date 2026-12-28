import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { busTimetableMaxAge, type Pack, type ServiceCalendar, type TimetableDay } from '@/bus-timetable';

const origin = 'https://kongdaily-site.vercel.app/bus/v1/';
const day = 86_400_000;
const retry = 3_600_000;
const catalogues = ['nearby-stop-routes.json', 'mtr-bus-static.json', 'bus-service-mapping.json'];
type Manifest = { format: number; updatedOn: string; network: string[]; bytes: number; sha256: string; services: number; records: number };
type Cache = { getItem(key: string): Promise<string | null>; setItem(key: string, value: string): Promise<void> };
type Options = { seed: Pack; storage: Cache; publish(pack: Pack): void; onFailure?(failed: boolean): void; clock?: () => number; request?: typeof fetch };

function check(valid: unknown): asserts valid {
  if (!valid) throw Error('Rejected bus timetable update');
}
function validDate(value: string) {
  return typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value);
}
function compactDate(value: string) {
  return typeof value === 'string' && /^\d{8}$/.test(value) && validDate(value.slice(0,4)+'-'+value.slice(4,6)+'-'+value.slice(6));
}
function verifyManifest(m: Manifest, seed: Pack, now: number) {
  check(m.format === 1 && validDate(m.updatedOn));
  const age = now - Date.parse(m.updatedOn + 'T00:00:00+08:00');
  check(age >= 0 && age < busTimetableMaxAge);
  check(Array.isArray(m.network) && m.network.length === catalogues.length
    && catalogues.every((file,i) => m.network[i] === seed.sha256[file]));
  check(Number.isInteger(m.bytes) && m.bytes > 0 && m.bytes <= 2_000_000 && /^[a-f0-9]{64}$/.test(m.sha256));
  // An unexpectedly large drop requires a release review, never a partial replacement.
  check(Number.isInteger(m.records) && m.records >= Object.keys(seed.records).length * 0.9
    && Number.isInteger(m.services) && m.services >= Object.keys(seed.services).length * 0.9);
}
function calendar(c: ServiceCalendar) {
  check(Array.isArray(c.exceptions) && Array.isArray(c.week) && c.week.length === 7 && c.week.every(v => v === 0 || v === 1));
  check((compactDate(c.start) && compactDate(c.end) && c.start <= c.end)
    || (c.start === '' && c.end === '' && c.week.every(v => !v) && c.exceptions.length));
  const seen = new Set<string>();
  for (const [date,flag] of c.exceptions) {
    check(compactDate(date) && !seen.has(date) && (flag === 1 || flag === 2));
    seen.add(date);
  }
}
function seconds(n: number) { return Number.isInteger(n) && n >= 0 && n < 48 * 3600; }
function validateDays(days: Record<string,TimetableDay>, calendars: Pack['calendars']) {
  check(!Array.isArray(days) && Object.keys(days).length);
  for (const [id, d] of Object.entries(days)) {
    check(Object.hasOwn(calendars,id) && Array.isArray(d.fixed) && Array.isArray(d.frequency) && (d.fixed.length || d.frequency.length));
    check(d.fixed.every(seconds) && d.frequency.every(f => Array.isArray(f) && f.length === 3
      && f.every(seconds) && f[0] < f[1] && f[2] > 0));
  }
}

async function decode(m: Manifest, body: string, seed: Pack): Promise<Pack> {
  check(typeof body === 'string' && body.length <= m.bytes);
  const bytes = utf8ToBytes(body);
  check(bytes.length === m.bytes);
  const hash = sha256.create();
  for (let offset = 0; offset < bytes.length; offset += 65536) {
    hash.update(bytes.subarray(offset, offset+65536));
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  check(bytesToHex(hash.digest()) === m.sha256);
  const { updatedOn, rows, calendars } = JSON.parse(body);
  check(!Array.isArray(calendars) && updatedOn === m.updatedOn && Array.isArray(rows) && rows.length === m.services);
  for (const [id,c] of Object.entries(calendars)) {
    check(/^\d+$/.test(id));
    calendar(c as ServiceCalendar);
  }
  const services: Pack['services'] = {}, records: Pack['records'] = {};
  const directions = new Set<string>();
  for (const [key, signature, mode, special, tdRoutes, schedule] of rows) {
    const profile = seed.services[key];
    check(typeof key === 'string' && Object.hasOwn(seed.services,key) && !Object.hasOwn(services,key)
      && Number.isInteger(signature) && signature === profile.signature);
    check(['R','T','A','N','NT'].includes(mode) && ['0','1','2','3'].includes(special)
      && Array.isArray(tdRoutes) && tdRoutes.length && tdRoutes.every(id => typeof id === 'string' && /^\d+$/.test(id)));
    services[key] = { ...profile, mode, special, tdRoutes };
    if (schedule === null) continue;
    const [td,days,partial] = schedule;
    const base = seed.records[key];
    // Never import a URL, destination or new operator mapping from the network.
    check(base && JSON.stringify(base.td) === JSON.stringify(td) && tdRoutes.includes(td[1]) && typeof partial === 'boolean');
    const direction = JSON.stringify([JSON.parse(key)[0],td[1],td[2]]);
    check(!directions.has(direction));
    directions.add(direction);
    validateDays(days, calendars);
    records[key] = { ...base, mode, special, days, partial };
  }
  check(directions.size === m.records);
  return { ...seed, updatedOn, serviceUpdatedOn: updatedOn, calendars, services, records };
}

export function createTimetableSync({seed, storage, publish, onFailure, clock = Date.now, request = fetch}: Options) {
  let current = seed, hydrated = false, next = 0;
  let pending: Promise<void> | undefined;
  let active: AbortController | undefined;
  const cacheKey = 'verified-v1';
  const gateKey = 'retry-' + seed.updatedOn + '-' + seed.sha256[catalogues[0]];

  async function read(path: string, limit: number, signal: AbortSignal) {
    const url = origin + path;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancel: () => void = () => {};
    const interrupted = new Promise<never>((_, reject) => {
      cancel = () => { reject(Error('Interrupted timetable request')); controller.abort(); };
      signal.addEventListener('abort', cancel);
      timer = setTimeout(cancel, 12000);
    });
    try {
      check(!signal.aborted);
      const result = (async () => {
        const response = await request(url, { signal: controller.signal, redirect: 'error', credentials: 'omit', headers: { 'Cache-Control': 'no-cache' } });
        check(response.status === 200 && (!response.url || response.url === url) && !response.redirected
          && /^application\/json\b/i.test(response.headers.get('content-type') ?? '')
          && Number(response.headers.get('content-length')) <= limit);
        const text = await response.text();
        check(text.length <= limit);
        return text;
      })();
      return await Promise.race([result, interrupted]);
    } finally {
      signal.removeEventListener('abort', cancel);
      clearTimeout(timer);
    }
  }

  async function run(signal: AbortSignal) {
    if (!hydrated) {
      let damaged = false;
      const stored = await storage.getItem(cacheKey);
      if (stored) {
        try {
          const {manifest,body} = JSON.parse(stored);
          if (manifest.updatedOn > seed.updatedOn) {
            verifyManifest(manifest,seed,clock());
            current = await decode(manifest,body,seed);
            publish(current);
          }
        } catch { damaged = true; }
      }
      const raw = Number(await storage.getItem(gateKey));
      const gate = Math.abs(raw);
      if (!damaged && gate > clock() && gate <= clock()+day) {
        next = gate;
        onFailure?.(raw < 0);
      }
      hydrated = true;
    }
    if (signal.aborted || clock() < next) return;
    next = clock() + retry;
    let failed = true;
    try {
      const manifest: Manifest = JSON.parse(await read('manifest.json',4096,signal));
      verifyManifest(manifest,seed,clock());
      if (manifest.updatedOn > current.updatedOn) {
        const body = await read('timetable.json',manifest.bytes,signal);
        const candidate = await decode(manifest,body,seed);
        check(!signal.aborted);
        await storage.setItem(cacheKey,JSON.stringify({manifest,body}));
        current = candidate;
        publish(current);
      }
      next = clock() + day;
      failed = false;
    } finally {
      if (signal.aborted) next = 0;
      else {
        onFailure?.(failed);
        // Negative deadlines retain the offline indication across restarts.
        await storage.setItem(gateKey,String(failed ? -next : next));
      }
    }
  }
  function refresh(): Promise<void> {
    if (pending) return active?.signal.aborted ? pending.then(refresh) : pending;
    if (clock() < next && next <= clock()+day) return Promise.resolve();
    if (next > clock()+day) next = 0;
    active = new AbortController();
    pending = run(active.signal).catch(() => {
      // Keep the last verified snapshot, including its original expiry.
      if (!hydrated) { next = clock() + retry; onFailure?.(true); }
    }).finally(() => { pending = undefined; active = undefined; });
    return pending;
  }
  return { refresh, pause: () => active?.abort() };
}
