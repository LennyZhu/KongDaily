import { routeStopKey, type RouteStop, type RouteStopIdentity } from '@/bus-stops';
import { etaIsStale, validEtaPredictions, type EtaSnapshot } from '@/bus-eta';
import type { BusFeedError } from '@/bus-data';
import type { RouteName } from '@/bus-routes';
import { limitedServiceTimetable } from '@/bus-limited-service';
import { isHongKongPublicHoliday } from '@/hong-kong-public-holidays';
import type { Messages } from '@/i18n';

export type ServiceCalendar = { week: number[]; start: string; end: string; exceptions: [string, number][] };
export type TimetableDay = { fixed: number[]; frequency: [number, number, number][] };
export type BusTimetable = { td: [string, string, string]; number: string; signature: number; destination: string[];
  mode: string; special: string; days: Record<string, TimetableDay>; partial: boolean; links: { zh?: string; en?: string } };
export type BusServiceProfile = { mode: string; special: string; destination: string[]; destinationAliases?: string[][]; signature?: number; tdRoutes?: string[]; proof?: string };
export type Pack = { sha256: Record<string,string>; services: Record<string, BusServiceProfile>; serviceUpdatedOn: string; updatedOn: string; calendars: Record<string, ServiceCalendar>; records: Record<string, BusTimetable>;
  links: Record<string, { zh?: string; en?: string }>; credit: string; sources: { xml: string; gtfs: string } };
let data: Pack | undefined;
export function busTimetableData() { return data ??= require('../assets/data/bus-timetables.json') as Pack; }
const listeners = new Set<() => void>();
export const timetableInUse = () => listeners.size > 0;
export const timetableRevision = () => revision;
let revision = 0;
let downloaded = false;
let updateFailed = false;
function notifyTimetables() {
  revision++;
  for (const listener of listeners) listener();
}
export function setTimetableFailure(failed: boolean) {
  if (failed === updateFailed) return;
  updateFailed = failed;
  notifyTimetables();
}
let onUse: (() => void) | undefined;
export function registerTimetableCheck(check?: () => void) {
  onUse = check;
  if (listeners.size) check?.();
}
export function observeTimetables(listener: () => void) {
  listeners.add(listener);
  onUse?.();
  return () => { listeners.delete(listener); };
}
export function publishTimetables(pack: Pack) {
  if (pack.updatedOn <= busTimetableData().updatedOn) return;
  data = pack;
  downloaded = true;
  updateFailed = false;
  notifyTimetables();
}
export const busTimetableMaxAge = 45 * 86400000;
export function hongKongServiceDate(now = Date.now()) { return new Date(now + 8 * 3600000).toISOString().slice(0, 10); }
export function shiftServiceDate(day: string, offset: number) { return new Date(Date.parse(day + 'T00:00:00Z') + offset * 86400000).toISOString().slice(0, 10); }
export function timetableTimestamp(day: string, seconds: number) { return Date.parse(day + 'T00:00:00+08:00') + seconds * 1000; }
export function calendarServes(calendar: ServiceCalendar, day: string) {
  const compact = day.replace(/-/g, '');
  const exception = calendar.exceptions.find(([date]) => date === compact);
  if (exception) return exception[1] === 1;
  return compact >= calendar.start && compact <= calendar.end && calendar.week[(new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7] === 1;
}
export function serviceWeekday(day: string) { return (new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7; }
function destinationMatches(destination: RouteName, expected: string[]) {
  const normalized = (name: string) => name.normalize('NFKC').toLowerCase().replace(/[\s()]/g, '');
  return !!(destination.zh || destination.en)
    && (!destination.zh || normalized(destination.zh) === normalized(expected[0]))
    && (!destination.en || normalized(destination.en) === normalized(expected[1]));
}
export function timetableStopSignature(stops: readonly Pick<RouteStop, 'seq' | 'id'>[]) {
  let hash = 2166136261;
  for (const char of JSON.stringify(stops.map(stop => [stop.seq, stop.id]))) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
  return hash;
}
export function readBusTimetable(identity: RouteStopIdentity, context?: { stops?: readonly RouteStop[]; destination?: RouteName }, now = Date.now()) {
  const pack = busTimetableData(), record = pack.records[routeStopKey(identity)];
  const fallback = pack.links[identity.source + ':' + identity.number];
  const links = { ...fallback, ...record?.links };
  const pdf = limitedServiceTimetable(identity);
  if (pdf) links.zh = links.en = pdf;
  const age = now - Date.parse(pack.updatedOn + 'T00:00:00+08:00');
  const destination = context?.destination;
  const profile = pack.services[routeStopKey(identity)];
  const aliases = profile?.signature === record?.signature && record && JSON.stringify(profile?.destination) === JSON.stringify(record.destination)
    ? profile?.destinationAliases ?? [] : [];
  const sameDestination = !destination || (record && [record.destination, ...aliases].some(name => destinationMatches(destination, name)));
  const status = age < 0 || age >= busTimetableMaxAge ? 'stale'
    : !record ? 'missing'
      : context?.stops && timetableStopSignature(context.stops) !== record.signature ? 'changed'
        : !sameDestination ? 'changed' : 'available';
  return { status, record: status === 'available' ? record : undefined, links, updatedOn: pack.updatedOn, downloaded, updateFailed, pack };
}
export type BusServiceKind = 'daysOrHours' | 'days' | 'hours' | 'daysHours' | 'night' | 'nightHours' | 'allDay';
export function readBusService(identity: RouteStopIdentity, context?: { stops?: readonly RouteStop[]; destination?: RouteName }, now = Date.now()) {
  const pack = busTimetableData(), profile = pack.services[routeStopKey(identity)];
  const age = now - Date.parse(pack.serviceUpdatedOn + 'T00:00:00+08:00');
  if (!profile || age < 0 || age >= busTimetableMaxAge) return;
  if (profile.signature !== undefined && context?.stops && timetableStopSignature(context.stops) !== profile.signature) return;
  const destination = context?.destination;
  if (destination
    && ![profile.destination, ...profile.destinationAliases ?? []].some(name => destinationMatches(destination, name))) return;
  return profile;
}
export function xmlBusServiceKind(profile: Pick<BusServiceProfile, 'mode' | 'special'>): BusServiceKind | undefined {
  if (profile.mode === 'A') return 'allDay';
  if (profile.mode === 'NT') return 'nightHours';
  if (profile.mode === 'N') return 'night';
  if (profile.mode === 'T' || profile.special === '1' || profile.special === '3') return 'daysOrHours';
}
export function calendarDateRange(calendar: ServiceCalendar) {
  const endDefault = calendar.end === '20991231';
  const startDefault = ['', '00000000', '19000101', '19700101', '20200101'].includes(calendar.start);
  return { start: endDefault && startDefault ? '' : calendar.start, end: endDefault ? '' : calendar.end };
}
// Only describe a recurring holiday rule when the existing official holiday snapshot
// and every holiday in the timetable revision year agree. Exceptions still control each date.
const holidayRules = new WeakMap<ServiceCalendar, 'included' | 'excluded' | null>();
const holidayYears = new Map<number, string[]>();
export function calendarHolidayRule(calendar: ServiceCalendar) {
  if (holidayRules.has(calendar)) return holidayRules.get(calendar) ?? undefined;
  const year = Number(busTimetableData().updatedOn.slice(0, 4));
  let holidays = holidayYears.get(year);
  if (!holidays) {
    holidays = [];
    for (let day = `${year}-01-01`; day < `${year + 1}-01-01`; day = shiftServiceDate(day, 1)) {
      const holiday = isHongKongPublicHoliday(day);
      if (holiday === undefined) { holidayRules.set(calendar, null); return; }
      if (holiday) holidays.push(day);
    }
    holidayYears.set(year, holidays);
  }
  const valid = holidays.length > 0 && holidays.every(day => day.replace(/-/g, '') >= calendar.start && day.replace(/-/g, '') <= calendar.end);
  const rule = !valid ? undefined : holidays.every(day => calendarServes(calendar, day)) ? 'included'
    : holidays.every(day => !calendarServes(calendar, day)) ? 'excluded' : undefined;
  holidayRules.set(calendar, rule ?? null);
  return rule;
}
export function calendarLabel(calendar: ServiceCalendar, text: Messages['busTimetable']) {
  const common = text.calendarLabels[calendar.week.join('') as keyof typeof text.calendarLabels];
  const label = common || calendar.week.flatMap((active, i) => active ? [text.weekdays[i]] : []).join(text.daySeparator) || text.specific;
  const holiday = calendarHolidayRule(calendar);
  return holiday === 'included' && calendar.week.some(value => !value) ? text.withHolidays(label)
    : holiday === 'excluded' ? text.exceptHolidays(label) : label;
}
export function serviceDaysSummary(record: BusTimetable, text: Messages['busTimetable'], calendars = busTimetableData().calendars) {
  if (record.partial) return;
  const services = Object.keys(record.days).map(id => calendars[id]);
  if (!services.length || services.some(calendar => !calendar || calendarDateRange(calendar).start || calendarDateRange(calendar).end
    || calendar.exceptions.some(([day, type]) => {
      const date = `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`;
      return isHongKongPublicHoliday(date) !== true && type !== (calendar.week[serviceWeekday(date)] ? 1 : 2);
    }))) return;
  const rules = services.map(calendarHolidayRule);
  if (rules.some(rule => !rule)) return;
  const week = Array.from({ length: 7 }, (_, i) => Number(services.some(calendar => calendar.week[i] === 1)));
  const holiday = rules.some(rule => rule === 'included') ? 'included' : 'excluded';
  if (week.every(Boolean) && holiday === 'included') return;
  const common = text.calendarLabels[week.join('') as keyof typeof text.calendarLabels];
  const label = common || week.flatMap((active, i) => active ? [text.weekdays[i]] : []).join(text.daySeparator);
  if (!label) return;
  return text.onlyDays(holiday === 'included' ? text.withHolidays(label) : text.exceptHolidays(label));
}
export function serviceDateStatus(record: BusTimetable | undefined, day: string, calendars = busTimetableData().calendars) {
  if (!record) return 'unknown';
  const services = Object.entries(record.days).filter(([, schedule]) => schedule.fixed.length || schedule.frequency.length).map(([id]) => calendars[id]);
  if (services.some(calendar => calendar && calendarServes(calendar, day))) return 'serves';
  const compact = day.replace(/-/g, '');
  return record.partial || !services.length || services.some(calendar => !calendar
    || (!calendar.exceptions.some(([date]) => date === compact) && (compact < calendar.start || compact > calendar.end))) ? 'unknown' : 'noService';
}
const serviceKinds = new WeakMap<BusTimetable, BusServiceKind | null>();
export function busServiceKind(record: BusTimetable, calendars = busTimetableData().calendars): BusServiceKind | undefined {
  const cacheable = calendars === busTimetableData().calendars;
  if (cacheable && serviceKinds.has(record)) return serviceKinds.get(record) ?? undefined;
  if (record.mode === 'A') return 'allDay';
  if (record.mode === 'NT') return 'nightHours';
  if (record.mode === 'N') return 'night';
  if (record.mode !== 'T' && record.special !== '1' && record.special !== '3') return;
  const week = Array.from({ length: 7 }, (_, i) => Object.keys(record.days).some(id => calendars[id]?.week[i] === 1));
  const services = Object.keys(record.days).flatMap(id => calendars[id] ? [calendars[id]] : []);
  const exceptionDates = new Set(services.flatMap(calendar => calendar.exceptions?.map(([day]) => day) ?? []));
  const excludedDates = [...exceptionDates].some(day => services.every(calendar => !calendarServes(calendar, `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`)));
  const boundedDates = services.length > 0 && services.every(calendar => calendar.start && calendar.end && calendar.start !== '20200101' && calendar.end !== '20991231');
  const days = week.some(value => !value) || excludedDates || boundedDates;
  const fullDay = Object.values(record.days).every(day => !day.fixed.length && day.frequency.some(([start, end]) => start === 0 && end >= 86400));
  const kind = days ? fullDay ? 'days' : 'daysHours' : 'hours';
  if (cacheable) serviceKinds.set(record, kind);
  return kind;
}
export function busTimeText(seconds: number, copy: Messages['busTimetable']) {
  const days = Math.floor(seconds / 86400), remaining = seconds % 86400;
  const clock = `${String(Math.floor(remaining / 3600)).padStart(2, '0')}:${String(Math.floor(remaining % 3600 / 60)).padStart(2, '0')}`;
  return clock + (days ? ` ${copy.nextDay(days)}` : '');
}
export function serviceWindow(record: BusTimetable, serviceDate?: string, calendars = busTimetableData().calendars) {
  const days = Object.entries(record.days).filter(([id]) => !serviceDate || (calendars[id] && calendarServes(calendars[id], serviceDate))).map(([, schedule]) => schedule);
  const times = days.flatMap(day => [...day.fixed, ...day.frequency.flatMap(([start, end]) => [start, end])]);
  return times.length ? [Math.min(...times), Math.max(...times)] : undefined;
}
export function serviceWindowVaries(record: BusTimetable) {
  return new Set(Object.values(record.days).map(schedule => {
    const times = [...schedule.fixed, ...schedule.frequency.flatMap(([start, end]) => [start, end])];
    return times.length ? JSON.stringify([Math.min(...times), Math.max(...times)]) : '';
  })).size > 1;
}
export function hideLimitedEmptyEta(identity: RouteStopIdentity, snapshot: EtaSnapshot | undefined, error: BusFeedError | undefined, now: number,
  destination?: RouteName) {
  if (!snapshot || error || snapshot.operatorErrors?.length || etaIsStale(snapshot, now) || validEtaPredictions(snapshot, now).length) return false;
  const profile = readBusService(identity, { destination }, now);
  const kind = profile && xmlBusServiceKind(profile);
  return !!kind && kind !== 'allDay';
}
