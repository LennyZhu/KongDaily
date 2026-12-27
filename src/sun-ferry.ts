import type { FerryArrival, FerryDirection, FerryReading } from '@/ferry-data';
import { ferryReaders } from '@/hkkf-client';
import { formatHongKongTime, parseHongKongTime } from '@/next-train-time';
import { tdDirection, tdNext, tdService, type Pattern, type Service } from '@/td-ferries';

// Only audited point-to-point pier pairs. Never substitute a through sailing
// or use a reversed code to forecast a vessel at the boarding pier.
const codes: Record<string, string> = {
  '7005-1-101102-101101': 'CECC', '7005-2-101101-101102': 'CCCE',
  '7006-1-101108-101107': 'CEMW', '7006-2-101107-101108': 'MWCE',
  '7019-1-101110-101111': 'NPHH', '7019-2-101111-101110': 'HHNP',
  '7020-1-101110-101112': 'NPKC', '7020-2-101112-101110': 'KCNP',
};
export function sunCode(s: Service, p: Pattern) {
  if (s.operator !== 'sunFerry' || p.boarding || p.path.length !== 2 ||
      !s.patterns.includes(p) || p.id.split('-').slice(2).join('-') !== p.path.join('-')) return;
  return codes[p.id];
}

function stamp(raw: unknown) {
  if (typeof raw !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+08:00$/.test(raw)) return;
  return parseHongKongTime(raw.slice(0,19).replace('T',' '));
}
function minutes(raw: unknown) {
  if (typeof raw !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(raw)) return;
  return Number(raw.slice(0,2))*60 + Number(raw.slice(3));
}

function parse(body: string, code: string, direction: FerryDirection, p: Pattern) {
  const result = JSON.parse(body);
  const generatedAt = stamp(result?.generated_timestamp);
  if (result?.type !== 'ETA' || generatedAt === undefined || !Array.isArray(result.data)) throw Error('Invalid ETA');
  const data: FerryArrival[] = [];
  const remarks = new Map<string, { 'zh-HK': string; en: string }>();
  const midnight = Math.floor((generatedAt+28800000)/86400000)*86400000-28800000;
  const variants = ['CECC','CCCE','CEMW','MWCE'].includes(code) ? [code,code+'H'] : [code];
  let matched = false;
  for (const row of result.data) {
    if (!variants.includes(row?.routecode)) continue;
    const updated = stamp(row.date_timestamp ?? row.data_timestamp);
    if (updated === undefined || (row.data_timestamp != null && updated !== stamp(row.data_timestamp)) ||
        updated > generatedAt || generatedAt-updated >= 120000) continue;
    matched = true;
    const zh = typeof row.rmk_tc === 'string' ? row.rmk_tc.trim() : '';
    const en = typeof row.rmk_en === 'string' ? row.rmk_en.trim() : '';
    if (zh || en) remarks.set(zh+'\n'+en, { 'zh-HK': zh || en, en: en || zh });
    const from = minutes(row.depart_time), to = minutes(row.eta);
    if (from === undefined || to === undefined) continue;
    // HH:mm carries no date. Require a unique plausible trip around the feed
    // timestamp. Cross-date trips also need a matching HK service calendar.
    const duration = (to-from+1440)%1440;
    if (!duration || duration > 120) continue;
    const departure = midnight + from*60000 - (midnight+from*60000 > generatedAt ? 86400000 : 0);
    const arrivalAt = departure + duration*60000;
    if (arrivalAt < generatedAt || departure > updated) continue;
    if ((departure < midnight || arrivalAt >= midnight+86400000) && tdNext(p,departure) !== from) continue;
    data.push({ kind: 'liveArrival', direction, destinationPierId: direction.destinationPierId,
      arrivalAt, sessionDate: formatHongKongTime(departure).slice(0,10), sessionTime: row.depart_time });
  }
  if (!matched && result.data.length) throw Error('Unverified direction or timestamp');
  data.sort((a,b) => a.arrivalAt-b.arrivalAt);
  return { data, generatedAt, remarks: [...remarks.values()] };
}

export function createSunReader(options: Parameters<typeof ferryReaders>[1] = {}) {
  const { resource, sample } = ferryReaders('https://www.sunferry.com.hk/eta/?route=',options);
  const read = resource<readonly FerryArrival[]>('operatorLive','application/json',60000,60000);
  return (direction: FerryDirection, signal?: AbortSignal): Promise<FerryReading<readonly FerryArrival[]>> => {
    const s = tdService(direction.operatorId,direction.operatorRouteId,direction.directionId);
    const p = s?.patterns.find(p => p.id === direction.directionId);
    const code = s && p && sunCode(s,p);
    if (!code || !p || !s) return Promise.resolve(sample<never>({kind:'invalidInput'},Infinity));
    const canonical = tdDirection(s,p);
    if (direction.originPierId !== canonical.originPierId || direction.destinationPierId !== canonical.destinationPierId ||
        direction.routeId !== canonical.routeId) return Promise.resolve(sample<never>({kind:'mappingMismatch'},Infinity));
    return read(code, body => parse(body,code,canonical,p),signal);
  };
}
export const readSunEta = createSunReader({ enabled: process.env.EXPO_PUBLIC_SUN_FERRY_DISABLED !== '1' });
