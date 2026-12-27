import { AppText } from '@/components/ui';
import { Departure } from '@/components/nearby-departures';
import type { FerryDirection } from '@/ferry-data';
import { isHkkfDirection, isHkkfRouteId, type HkkfDirectionId, type HkkfRouteId } from '@/hkkf-data';
import { useHkkfTimetable } from '@/hkkf-timetable-hooks';
import { homeFerrySchedule } from '@/home-ferry-schedule';
import { ferryFavorite } from '@/ferry-favorites';
import { useHomeFerryClock } from '@/home-ferry-clock';
import { useLanguage } from '@/language';
import { tdPlan, tdReferenceOnly, tdService } from '@/td-ferries';

function HkkfDeparture({route,bound}: {route: HkkfRouteId; bound: HkkfDirectionId}) {
  const {locale,copy: {ferry}} = useLanguage();
  const {record,now,busy} = useHkkfTimetable(route,bound,false);
  const today = homeFerrySchedule(ferryFavorite(route,bound), now.wall, record);
  if (today.kind === 'ready') return <Departure label={ferry.homeScheduled+' '+today.next.time}
    value={ferry.departureIn(Math.ceil((today.next.at-now.wall)/60000))} />;
  return busy ? null : <AppText variant="caption" tone="muted">{today.kind === 'expired' ? (locale === 'en' ? 'Timetable expired' : '時間表已過期')
    : today.kind === 'ended' ? ferry.ended : today.kind === 'noTimetable' ? ferry.noDepartures
    : today.kind === 'missing' ? (locale === 'en' ? 'Check the official timetable' : '請查閱官方時間表') : ferry.calendarUnknown}</AppText>;
}

function ScheduledDeparture({direction}: {direction: FerryDirection}) {
  const {copy: {ferry}, locale} = useLanguage();
  const now = useHomeFerryClock(true);
  const service = tdService(direction.operatorId,direction.operatorRouteId,direction.directionId);
  const pattern = service?.patterns.find(p => p.id === direction.directionId);
  const plan = pattern && tdPlan(pattern,now,locale);
  if (!plan) return <AppText variant="caption" tone="muted">{tdReferenceOnly(now)
    ? (locale === 'en' ? 'Check the official timetable' : '請查閱官方時間表')
    : (locale === 'en' ? 'See sailing arrangements' : '查看航班安排')}</AppText>;
  return typeof plan.minutes === 'number' ? <Departure label={ferry.homeScheduled+' '+plan.value}
    value={ferry.departureIn(plan.minutes)} /> : <Departure label={plan.label} value={plan.value} />;
}

export function FerryDeparturePreview({direction}: {direction: FerryDirection}) {
  if (direction.operatorId !== 'hkkf') return <ScheduledDeparture direction={direction} />;
  const id = Number(direction.operatorRouteId);
  return isHkkfRouteId(id) && isHkkfDirection(direction.directionId)
    ? <HkkfDeparture route={id} bound={direction.directionId} /> : null;
}
