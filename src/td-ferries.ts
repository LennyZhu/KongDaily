import type { FerryDirection, FerryName, FerryOperatorId, FerryPierId, FerryRoute } from '@/ferry-data';

type Operator = Exclude<FerryOperatorId, 'hkkf'>;
type Schedule = { times: number[]; bands: [number, number, number][] };
export type Pattern = { id: string; path: string[]; boarding: number; days: Record<string, Schedule>; fare?: string };
export type Service = { operator: Operator; id: number; name: FerryName; anchor: string; patterns: Pattern[] };
type Calendar = { week: string; start: string; end: string; exceptions: Record<string, number> };
type Pier = { name: FerryName; latitude: number; longitude: number };
const data: { date: string; routes: Service[]; piers: Record<string, Pier>; days: Record<string, Calendar> } =
  require('../assets/data/td-ferries.json');
const name = (zh: string, en: string) => ({ 'zh-HK': zh, en });
export const tdOperators: Record<Operator, FerryName> = {
  star: name('天星小輪', 'Star Ferry'), sunFerry: name('新渡輪', 'Sun Ferry'), fortuneFerry: name('富裕小輪', 'Fortune Ferry'),
  coral: name('珊瑚海船務', 'Coral Sea Ferry'), tsuiWah: name('翠華船務', 'Tsui Wah Ferry'),
  chuenKee: name('全記渡', 'Chuen Kee Ferry'), discovery: name('愉景灣航運', 'Discovery Bay Transportation'),
  pengChau: name('坪洲街渡', 'Peng Chau Kai To'), parkIsland: name('珀麗灣客運', 'Park Island Transport'),
};
export const tdFerryDate = data.date;
export const tdFerryCredit = name('香港特別行政區政府運輸署 · DATA.GOV.HK（大廟灣碼頭位置由地政總署提供）',
  'Transport Department, HKSAR Government · DATA.GOV.HK. Joss House Bay pier location by Lands Department.');
export function tdService(operator?: string, id?: string, direction?: string) {
  return data.routes.find(s => s.operator === operator && String(s.id) === id &&
    (direction === undefined || s.patterns.some(p => p.id === direction)));
}
export function tdLink(service: Service, locale: keyof FerryName) {
  return 'https://www.td.gov.hk/' + (locale === 'en' ? 'en' : 'tc') +
    '/transport_in_hong_kong/public_transport/ferries/service_details/index.html' + (service.anchor ? '#' + service.anchor : '');
}
export function tdPier(id: FerryPierId) {
  return data.piers[id.split(':')[2]];
}
export function pathText(p: Pattern, locale: keyof FerryName) {
  const path = p.path.slice(p.boarding).map(id => data.piers[id].name[locale]).join(' → ');
  if (!p.boarding) return path;
  const start = data.piers[p.path[0]].name[locale];
  return path + (locale === 'en' ? ' (sailing from '+start+')' : '（'+start+'始發）');
}
export function tdDirection(s: Service, p: Pattern): FerryDirection {
  return { operatorId: s.operator, operatorRouteId: String(s.id), routeId: `${s.operator}:route:${s.id}`,
    directionId: p.id, originPierId: `${s.operator}:pier:${p.path[p.boarding]}`,
    destinationPierId: `${s.operator}:pier:${p.path[p.path.length-1]}`,
    name: name(pathText(p,'zh-HK'), pathText(p,'en')) };
}
export const tdRoutes: FerryRoute[] = data.routes.map(s => ({
  operatorId: s.operator, operatorRouteId: String(s.id), routeId: `${s.operator}:route:${s.id}`,
  name: s.name, directions: s.patterns.map(p => tdDirection(s,p)),
}));
export function tdClock(minutes: number, locale: keyof FerryName) {
  return (minutes >= 1440 ? locale === 'en' ? 'Next day ' : '翌日 ' : '') +
    String(Math.floor(minutes/60)%24).padStart(2,'0') + ':' + String(minutes%60).padStart(2,'0');
}
export function tdDayLabel(id: string, locale: keyof FerryName) {
  const days = locale === 'en' ? ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'] : [...'一二三四五六日'];
  const week = data.days[id].week;
  const label = week === '1111111' ? name('每日','Daily') : week === '1111100' ? name('星期一至五','Mon–Fri') :
    week === '1111110' ? name('星期一至六','Mon–Sat') :
    name('星期','');
  return label[locale] + (['1111111','1111100','1111110'].includes(week) ? '' :
    days.filter((_,i) => week[i]==='1').join(locale==='en'?', ':'、')) +
    (Object.values(data.days[id].exceptions).includes(1) ? name('及公眾假期',' and public holidays')[locale] :
      Object.values(data.days[id].exceptions).includes(2) ? name('（公眾假期除外）',' (except public holidays)')[locale] : '');
}
// Application freshness policy, not an official service end date.
const snapshotStart = Date.parse(data.date+'T00:00:00+08:00');
export function tdReferenceOnly(now: number) {
  return now < snapshotStart || now >= snapshotStart + 30*86400000;
}

const dayMs = 86_400_000;
function hkMidnight(now: number) {
  return Math.floor((now+28_800_000)/dayMs)*dayMs-28_800_000;
}
function serves(id: string, base: number) {
  const date = new Date(base+28_800_000);
  const key = date.toISOString().slice(0,10).replace(/-/g,'');
  const d = data.days[id];
  if (d.exceptions[key]) return d.exceptions[key] === 1;
  return key >= d.start && key <= d.end && d.week[(date.getUTCDay()+6)%7] === '1';
}

// Include previous-day 24:xx and tomorrow's fixed departures, never estimate intermediate calls.
export function tdNext(p: Pattern, now: number) {
  if (tdReferenceOnly(now)) return;
  const midnight = hkMidnight(now);
  let next = Infinity;
  for (const base of [midnight-dayMs,midnight,midnight+dayMs]) {
    for (const [id, schedule] of Object.entries(p.days)) {
      if (!serves(id,base)) continue;
      for (const t of schedule.times) {
        const at=base+t*60000;
        if (at>=now && at<midnight+2*dayMs && !tdReferenceOnly(at)) next=Math.min(next,at);
      }
    }
  }
  if (Number.isFinite(next)) return (next-midnight)/60000;
}

export function tdPlan(p: Pattern, now: number, locale: keyof FerryName) {
  if (tdReferenceOnly(now)) return;
  const midnight = hkMidnight(now);
  const tables = tdTables(p);
  for (const base of [midnight-dayMs,midnight]) {
    const minute = (now-base)/60000;
    for (const {id,day} of tables) {
      if (!serves(id,base)) continue;
      const band = day.bands.find(([from,to]) => from <= minute && minute < to);
      if (!band) continue;
      const range = String(band[2]/60) + (band[3]>band[2] ? '–'+band[3]/60 : '');
      return { label: name('現時計劃班距','Scheduled frequency now')[locale],
        value: name('每 '+range+' 分鐘','Every '+range+' min')[locale] };
    }
  }
  const next = tdNext(p,now);
  if (next !== undefined) return { label: name('下一班計劃開航','Next scheduled departure')[locale],
    value: tdClock(next,locale), minutes: Math.ceil((midnight+next*60000-now)/60000) };
}

// Weekday supplements must be combined with Mon–Sat base sailings, not shown
// as if the supplement were the complete weekday schedule.
export function tdTables(p: Pattern) {
  const ids = Object.keys(p.days);
  const split = ids.includes('319') && (ids.includes('287') || ids.includes('288'));
  const display = split ? ['287','288',...ids.filter(id => !['319','287','288'].includes(id))] : ids;
  return display.map(id => {
    const sources = [p.days[id]];
    if (split && (id === '287' || id === '288')) sources.push(p.days['319']);
    const times = [...new Set(sources.flatMap(s => s?.times ?? []))].sort((a,b) => a-b);
    const bands: [number,number,number,number][] = [];
    for (const [start,end,sec] of sources.flatMap(s => s?.bands ?? []).sort((a,b) => a[0]-b[0])) {
      const prev = bands[bands.length-1];
      // Compact adjacent headways into ranges, never bridge a service gap.
      if (prev && prev[1] === start && Math.max(prev[3],sec)-Math.min(prev[2],sec)<=120) {
        prev[1]=end;
        prev[2]=Math.min(prev[2],sec);
        prev[3]=Math.max(prev[3],sec);
      } else bands.push([start,end,sec,sec]);
    }
    return {id,day:{times,bands}};
  }).filter(({day}) => day.times.length || day.bands.length);
}
