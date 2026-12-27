import { BusFeedError, requestBusJson } from '@/bus-data';
import { routePlaceName, type RouteName } from '@/bus-routes';
import type { RouteStopIdentity } from '@/bus-stops';
import type { Messages } from '@/i18n';
import { isLongWinJoint, isUniqueCitybusVisit, jointEtaDestinationMatches, jointEtaTargets } from '@/bus-service-mapping';
import type { BusSource } from '@/bus-routes';
import { mtrBusEtaEndpoint, parseMtrBusEta, readMtrBusSchedule } from '@/mtr-bus-eta';

export type EtaTarget = RouteStopIdentity & { stopId: string; stopSeq: number; repeatedStop?: boolean };
export type EtaLocale = 'zh-HK' | 'en';

export type EtaEntry = {
  arrivalAt?: number;
  generatedAt?: number;
  destination?: RouteName;
  remark?: RouteName;
  etaSequence?: number;
  operator?: BusSource;
  company?: 'KMB' | 'LWB' | 'CTB';
  serviceTarget?: EtaTarget;
  showDestination?: boolean;
  mtrBus?: { kind: 'arrival' | 'departure'; scheduled: boolean; lineRef: string; busId?: string };
  nlb?: { variant?: string; departed?: boolean; noGPS?: 0 | 1; wheelChair?: boolean };
};

export type EtaSnapshot = {
  target: EtaTarget;
  match: 'matched' | 'empty' | 'unmatched';
  entries: EtaEntry[];
  generatedAt?: number;
  receivedAt: number;
  message?: string;
  operatorErrors?: { source: BusSource; kind: BusFeedError['kind']; status?: number }[];
  refreshAfter?: number;
};

export const etaMaxAge = 120_000;

export function readEtaTarget(params: Record<string, string | string[] | undefined>): EtaTarget | undefined {
  const { source, number, stopId, stopSeq, direction, serviceType, nlbRouteId } = params;
  if (typeof number !== 'string' || !/^[A-Z0-9]{1,12}$/.test(number)
    || typeof stopId !== 'string' || typeof stopSeq !== 'string' || !/^\d+$/.test(stopSeq)) return;
  const seq = Number(stopSeq);
  if (!Number.isSafeInteger(seq) || seq < 1) return;
  const stop = { number, stopId, stopSeq: seq };

  if (source === 'nlb') {
    if (typeof nlbRouteId !== 'string' || !/^\d+$/.test(nlbRouteId) || !/^\d+$/.test(stopId)) return;
    return { ...stop, source, routeId: nlbRouteId, repeatedStop: params.repeatedStop === '1' };
  }
  if (direction !== 'outbound' && direction !== 'inbound') return;
  if (source === 'mtrBus' && typeof params.mtrReferenceId === 'string' && /^[A-Z0-9-]+$/.test(params.mtrReferenceId)
    && typeof params.mtrLineRef === 'string' && /^[A-Z0-9_]+$/.test(params.mtrLineRef) && /^[A-Za-z0-9_-]+$/.test(stopId)) {
    return { ...stop, source, direction, referenceId: params.mtrReferenceId, lineRef: params.mtrLineRef, repeatedStop: params.repeatedStop === '1' };
  }
  if (source === 'citybus' && /^\d{6}$/.test(stopId)) return { ...stop, source, direction };
  if (source === 'kmbLwb' && /^[A-F0-9]{16}$/i.test(stopId) && typeof serviceType === 'string'
    && /^\d+$/.test(serviceType)) return { ...stop, source, direction, serviceType };
}

export function etaUrl(target: EtaTarget, locale: EtaLocale) {
  if (target.source === 'mtrBus') return mtrBusEtaEndpoint;
  const stop = encodeURIComponent(target.stopId);
  const number = encodeURIComponent(target.number);
  if (target.source === 'kmbLwb') {
    return `https://data.etabus.gov.hk/v1/transport/kmb/eta/${stop}/${number}/${encodeURIComponent(target.serviceType)}`;
  }
  if (target.source === 'citybus') {
    return `https://rt.data.gov.hk/v2/transport/citybus/eta/CTB/${stop}/${number}`;
  }
  const routeId = encodeURIComponent(target.routeId);
  return `https://rt.data.gov.hk/v2/transport/nlb/stop.php?action=estimatedArrivals&routeId=${routeId}&stopId=${stop}&language=${locale === 'en' ? 'en' : 'zh'}`;
}

function record(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new BusFeedError('invalid');
  return value as Record<string, unknown>;
}

function positiveInteger(value: unknown) {
  const number = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  if (typeof number === 'number' && Number.isSafeInteger(number) && number > 0) return number;
}

function text(value: unknown) {
  return typeof value === 'string' ? value.replace(/<br\s*\/?\s*>/gi, '\n').trim() : '';
}

function bilingual(zh: unknown, en: unknown) {
  const name = { zh: text(zh), en: text(en) };
  return name.zh || name.en ? name : undefined;
}

function binary(value: unknown) {
  if (value === 0 || value === 1) return value;
}

function flag(value: unknown) {
  const bit = binary(value);
  return bit === undefined ? undefined : bit === 1;
}

function timestamp(value: unknown, hongKongLocal = false) {
  if (value === null || value === undefined || value === '') return;
  const match = typeof value === 'string'
    && /^(\d{4})-(\d{2})-(\d{2})[T ]([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d+)?(Z|[+-]\d{2}:\d{2})?$/.exec(value);
  if (!match || (!match[6] && !hongKongLocal)) throw new BusFeedError('invalid');
  const [, year, month, day, , , zone] = match;
  const calendar = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  const time = Date.parse(match[0].replace(' ', 'T') + (zone ? '' : '+08:00'));
  if (calendar.getUTCMonth() !== Number(month) - 1 || calendar.getUTCDate() !== Number(day)
    || !Number.isFinite(time)) throw new BusFeedError('invalid');
  return time;
}

function parseNlbEta(payload: Record<string, unknown>) {
  const data = payload.estimatedArrivals;
  if (data !== undefined && !Array.isArray(data)) throw new BusFeedError('invalid');
  if (payload.message !== undefined && typeof payload.message !== 'string') throw new BusFeedError('invalid');
  // An unavailable route/stop pair can return an empty object with HTTP 200.
  if (data === undefined && payload.message === undefined && Object.keys(payload).length > 0) {
    throw new BusFeedError('invalid');
  }

  const entries: EtaEntry[] = (data ?? []).map((value) => {
    const row = record(value);
    return {
      arrivalAt: timestamp(row.estimatedArrivalTime, true),
      generatedAt: timestamp(row.generateTime, true),
      nlb: {
        variant: text(row.routeVariantName) || undefined,
        departed: flag(row.departed),
        // Preserve the provider value. Its name and documented meaning differ.
        noGPS: binary(row.noGPS),
        wheelChair: flag(row.wheelChair),
      },
    };
  });
  return { entries, message: text(payload.message) || undefined };
}

function parseDirectionalEta(target: Exclude<EtaTarget, { source: 'nlb' }>, data: unknown[]) {
  const entries: EtaEntry[] = [];
  const existing = new Map<string, number>();
  for (const value of data) {
    const row = record(value);
    const seq = positiveInteger(row.seq);
    const serviceType = positiveInteger(row.service_type);
    if (typeof row.route !== 'string' || (row.dir !== 'I' && row.dir !== 'O') || !seq
      || (target.source === 'citybus' ? typeof row.stop !== 'string' || row.co !== 'CTB'
        : !serviceType || (row.co !== 'KMB' && row.co !== 'LWB'))) throw new BusFeedError('invalid');
    // The KMB stop-specific endpoint identifies the stop in its URL and may omit it in the row.
    if (row.route !== target.number || row.dir !== (target.direction === 'outbound' ? 'O' : 'I')
      || (seq !== target.stopSeq && !(target.source === 'citybus' && isUniqueCitybusVisit(target)))
      || (row.stop !== undefined && row.stop !== target.stopId)
      || (target.source === 'kmbLwb' && serviceType !== Number(target.serviceType))) continue;

    const entry: EtaEntry = {
      company: row.co as 'KMB' | 'LWB' | 'CTB',
      arrivalAt: timestamp(row.eta),
      generatedAt: timestamp(row.data_timestamp),
      destination: bilingual(row.dest_tc, row.dest_en),
      remark: bilingual(row.rmk_tc, row.rmk_en),
      etaSequence: positiveInteger(row.eta_seq),
    };

    // Distinct ETA sequence numbers can legitimately share the same arrival time.
    if (entry.etaSequence !== undefined && entry.arrivalAt !== undefined) {
      const key = JSON.stringify([entry.etaSequence, entry.arrivalAt, entry.destination]);
      const index = existing.get(key);
      if (index !== undefined) {
        const old = entries[index];
        const newest = (entry.generatedAt ?? 0) >= (old.generatedAt ?? 0) ? entry : old;
        entries[index] = { ...newest, remark: newest.remark ?? old.remark ?? entry.remark };
        continue;
      }
      existing.set(key, entries.length);
    }
    entries.push(entry);
  }
  if (target.source === 'citybus' && new Set(entries.map(entry => JSON.stringify(entry.destination))).size > 1) {
    return entries.map(entry => ({ ...entry, showDestination: true }));
  }
  return entries;
}

export function parseEta(target: EtaTarget, value: unknown, receivedAt = Date.now()): EtaSnapshot {
  if (target.source === 'mtrBus') return parseMtrBusEta(target, value, receivedAt);
  const payload = record(value);
  if (target.source === 'nlb') {
    const { entries, message } = parseNlbEta(payload);
    return { target, entries, message, receivedAt, generatedAt: latestTimestamp(entries), match: entries.length ? 'matched' : 'empty' };
  }
  if (!Array.isArray(payload.data)) throw new BusFeedError('invalid');
  const entries = parseDirectionalEta(target, payload.data);
  // KMB null ETA rows can carry an older timestamp even when the response was just generated.
  const predictions = target.source === 'kmbLwb' ? entries.filter((entry) => entry.arrivalAt !== undefined) : entries;
  return {
    target, entries, receivedAt,
    generatedAt: latestTimestamp(predictions) ?? timestamp(payload.generated_timestamp),
    match: entries.length ? 'matched' : payload.data.length ? 'unmatched' : 'empty',
  };
}

function latestTimestamp(entries: EtaEntry[]) {
  return entries.reduce<number | undefined>((latest, entry) => entry.generatedAt === undefined
    ? latest : Math.max(latest ?? entry.generatedAt, entry.generatedAt), undefined);
}

export type OperatorEtaResult = { target: EtaTarget; snapshot?: EtaSnapshot; error?: BusFeedError };
const operatorBackoff = new Map<BusSource, number>();

export async function requestEtaJson(source: BusSource, url: string, signal: AbortSignal, timeoutMs?: number) {
  if (Date.now() < (operatorBackoff.get(source) ?? 0)) throw new BusFeedError('http', 429);
  try { return await requestBusJson(source, url, signal, undefined, timeoutMs); }
  catch (error) {
    if (error instanceof BusFeedError && error.status === 429) operatorBackoff.set(source, Date.now() + 60_000);
    throw error;
  }
}

export function mergeJointEta(target: EtaTarget, results: OperatorEtaResult[], receivedAt = Date.now()): EtaSnapshot {
  const snapshots = results.flatMap(result => result.snapshot ? [result.snapshot] : []);
  if (!snapshots.length) throw results.find(result => result.error)?.error ?? new BusFeedError('network');
  const entries = snapshots.flatMap(snapshot => snapshot.entries
    .filter(entry => entry.arrivalAt === undefined || jointEtaDestinationMatches(snapshot.target, entry.destination))
    .map(entry => ({ ...entry, operator: snapshot.target.source, serviceTarget: snapshot.target, showDestination: true })))
    .sort((a, b) => (a.arrivalAt ?? Infinity) - (b.arrivalAt ?? Infinity));
  return { target, entries, receivedAt,
    generatedAt: Math.max(...snapshots.map(snapshot => snapshot.generatedAt ?? snapshot.receivedAt)),
    match: entries.length ? 'matched' : snapshots.some(snapshot => snapshot.match !== 'empty') ? 'unmatched' : 'empty',
    operatorErrors: results.flatMap(result => result.error ? [{ source: result.target.source,
      kind: result.error.kind, status: result.error.status }] : []),
  };
}

/** Fetch only the selected real boarding choice and explicitly reviewed partner visits. */
export async function fetchEta(target: EtaTarget, url: string, signal: AbortSignal) {
  if (target.source === 'mtrBus') {
    // locale is supplied separately by the hook/station job; old callers default to Traditional Chinese.
    return fetchMtrBusEta(target, 'zh-HK', signal);
  }
  // Settle individual boarding requests before the 10s manual retry window.
  const timeoutMs = 8_000;
  const targets = jointEtaTargets(target);
  if (targets.length === 1) return parseEta(target, await requestEtaJson(target.source, url, signal, timeoutMs));
  const results = await Promise.all(targets.map(async (member): Promise<OperatorEtaResult> => {
    try {
      const memberUrl = member === target ? url : etaUrl(member, 'zh-HK'); // Directional operators have no locale URL parameter.
      return { target: member, snapshot: parseEta(member, await requestEtaJson(member.source, memberUrl, signal, timeoutMs)) };
    } catch (error) {
      return { target: member, error: error instanceof BusFeedError ? error : new BusFeedError('network') };
    }
  }));
  return mergeJointEta(target, results);
}

export async function fetchMtrBusEta(target: Extract<EtaTarget, { source: 'mtrBus' }>, locale: EtaLocale, signal: AbortSignal) {
  const reading = await readMtrBusSchedule(target.number, locale, signal);
  return { ...parseMtrBusEta(target, reading.payload, reading.receivedAt), refreshAfter: reading.refreshAfter };
}

export function etaIsStale(snapshot: EtaSnapshot, now: number, generatedAt = snapshot.generatedAt) {
  return now - Math.min(generatedAt ?? snapshot.receivedAt, snapshot.receivedAt) >= etaMaxAge;
}

export function fallbackNlbEtaText(snapshot: EtaSnapshot, previous: EtaSnapshot) {
  const { target } = snapshot;
  if (target.source !== 'nlb' || previous.target.source !== 'nlb' || target.routeId !== previous.target.routeId
    || target.stopId !== previous.target.stopId || etaIsStale(previous, snapshot.receivedAt)) return snapshot;
  const entries = snapshot.entries;
  // Reuse text from the other locale only when the provider returned the same identifiable departures.
  const times = entries.map((entry) => entry.arrivalAt);
  if (!entries.length || entries.length !== previous.entries.length || new Set(times).size !== entries.length
    || entries.some((entry, index) => entry.arrivalAt === undefined || entry.arrivalAt !== previous.entries[index].arrivalAt
      || entry.nlb?.departed !== previous.entries[index].nlb?.departed)) return snapshot;
  return {
    ...snapshot,
    message: snapshot.message ?? previous.message,
    entries: entries.map((entry, index) => entry.nlb?.variant ? entry
      : { ...entry, nlb: { ...entry.nlb, variant: previous.entries[index].nlb?.variant } }),
  };
}

export function etaMinutes(arrivalAt: number, now: number) {
  const remaining = arrivalAt - now;
  if (remaining < 0) return;
  return remaining <= 60_000 ? 0 : Math.ceil(remaining / 60_000);
}

export function validEtaPredictions(snapshot: EtaSnapshot, now: number) {
  if (etaIsStale(snapshot, now)) return [];
  return snapshot.entries
    .flatMap((entry) => {
      if (entry.arrivalAt === undefined || etaIsStale(snapshot, now, entry.generatedAt)) return [];
      const minutes = etaMinutes(entry.arrivalAt, now);
      return minutes === undefined ? [] : [{ ...entry, arrivalAt: entry.arrivalAt, minutes }];
    })
    .sort((a, b) => a.arrivalAt - b.arrivalAt);
}

export function etaOperatorName(entry: EtaEntry | undefined, copy?: Messages['busEta']) {
  // The shared KMB/LWB endpoint reports co=KMB even on TD-confirmed Long Win journeys.
  if (entry?.operator === 'kmbLwb' && entry.serviceTarget && isLongWinJoint(entry.serviceTarget.number)) {
    return copy?.operatorNames.LWB ?? 'LWB';
  }
  return entry?.operator ? entry.company ? copy?.operatorNames[entry.company] ?? entry.company
    : copy?.operatorSources[entry.operator] ?? entry.operator : '';
}

export function etaCompactTag(entry: EtaEntry | undefined, copy: Messages['busEta']) {
  return [etaOperatorName(entry, copy), entry?.mtrBus?.scheduled && copy.scheduledShort].filter(Boolean).join(' · ');
}

export function etaEntryNotes(entry: EtaEntry, locale: EtaLocale, copy?: Messages['busEta']) {
  return [etaOperatorName(entry, copy),
    entry.mtrBus?.kind === 'departure' && copy?.mtrDeparture,
    entry.mtrBus?.scheduled && copy?.mtrScheduled,
    entry.showDestination && entry.destination && routePlaceName(entry.destination, locale),
    entry.remark && routePlaceName(entry.remark, locale), entry.nlb?.variant].filter(Boolean).join(' · ');
}

export function describeEta(snapshot: EtaSnapshot | undefined, error: BusFeedError | undefined, now: number,
  loading: boolean, locale: EtaLocale, copy: Messages['busEta']) {
  const stale = snapshot && etaIsStale(snapshot, now);
  const upcoming = snapshot ? validEtaPredictions(snapshot, now) : [];
  const notices = snapshot && !stale ? [...new Set([
    snapshot.message,
    ...snapshot.entries.filter((entry) => entry.arrivalAt === undefined && (!!entry.remark || !!entry.nlb?.variant)
      && (snapshot.target.source !== 'kmbLwb' || !etaIsStale(snapshot, now, entry.generatedAt)))
      .map((entry) => etaEntryNotes(entry, locale, copy)),
  ].filter((message): message is string => Boolean(message)))] : [];
  const status = stale ? copy.stale
    : !snapshot ? error && !loading ? copy.failed : copy.loading
      : snapshot.match === 'unmatched' ? copy.unmatched
        : notices.length ? copy.remarksOnly : copy.empty;
  const errorText = error?.status === 429 ? copy.rateLimited
    : error?.kind === 'json' || error?.kind === 'empty' ? copy.errors.invalid
      : error ? copy.errors[error.kind]
        : snapshot?.operatorErrors?.map(failure => copy.operatorFailed(copy.operatorSources[failure.source])).join(' · ') || undefined;
  const time = snapshot && new Date(snapshot.generatedAt ?? snapshot.receivedAt).toLocaleString(locale, {
    timeZone: 'Asia/Hong_Kong', dateStyle: 'short', timeStyle: 'medium', hourCycle: 'h23',
  });
  const updateText = time ? snapshot?.generatedAt === undefined ? copy.checked(time) : copy.updated(time) : undefined;
  return { upcoming, notices, status, errorText, updateText };
}
