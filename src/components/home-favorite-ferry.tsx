
import { HomeTransitCard, HomeTransitRow, homeTransitStyles } from '@/components/home-transit-card';
import { AppText } from '@/components/ui';
import { tdReferenceOnly, pathText, tdService, tdPlan, tdOperators } from '@/td-ferries';
import type { HkkfFavorite, FerryFavorite } from '@/ferry-favorites';
import { hkkfRouteHref } from '@/global-search-navigation';
import { hkkfDirection, hkkfPierDisplayName, hkkfRouteName } from '@/hkkf-data';
import { homeFerrySchedule } from '@/home-ferry-schedule';
import { hkkfTimetables } from '@/hkkf-timetable-cache';
import { useHkkfTimetableRecord } from '@/hkkf-timetable-hooks';
import { useLanguage } from '@/language';

export function HomeFavoriteFerry({ favorite, now }: { favorite: FerryFavorite; now: number }) {
  const { locale } = useLanguage();
  if (favorite.operatorId === 'hkkf') return <HomeHkkf favorite={favorite} now={now} />;
  const { operatorId, routeId, directionId } = favorite;
  const service = tdService(operatorId,String(routeId),directionId);
  const pattern = service?.patterns.find(p => p.id === directionId);
  const href = hkkfRouteHref(operatorId,String(routeId),directionId);
  if (!service || !pattern || !href) return null;
  const plan = tdPlan(pattern,now,locale);
  return <HomeTransitCard href={href} icon="ferry">
    <HomeTransitRow information={<>
      <AppText variant="homeCardTitle">{service.name[locale]}</AppText>
      <AppText variant="detail">{pathText(pattern,locale)}</AppText>
      <AppText variant="caption" tone="muted">{tdOperators[operatorId][locale]}</AppText>
      {!plan && <AppText variant="detail">{tdReferenceOnly(now)
        ? (locale === 'en' ? 'Check the official timetable' : '請查閱官方時間表')
        : (locale === 'en' ? 'View timetable and service details' : '查看時間表及服務詳情')}</AppText>}
    </>} forecast={plan && <>
      <AppText variant="caption">{plan.label}</AppText>
      <AppText variant="title" tone="primary">{plan.value}</AppText>
    </>} />
  </HomeTransitCard>;
}

function HomeHkkf({ favorite, now }: { favorite: HkkfFavorite; now: number }) {
  const { copy: { ferry }, locale } = useLanguage();
  const { operatorId, routeId, directionId } = favorite;
  const cached = useHkkfTimetableRecord(routeId, directionId);
  const href = hkkfRouteHref(operatorId, String(routeId), directionId);
  if (!href) return null;
  const direction = hkkfDirection(routeId, directionId);
  const from = hkkfPierDisplayName(direction.originPierId)?.[locale];
  const to = hkkfPierDisplayName(direction.destinationPierId)?.[locale];
  const route = hkkfRouteName(routeId)[locale];
  const today = homeFerrySchedule(favorite, now, cached.record);
  const next = today.kind === 'ready' ? today.next : undefined;
  const status = today.kind === 'expired' ? ferry.offlineExpired : today.kind === 'ended' ? ferry.ended
    : today.kind === 'calendarUnknown' ? ferry.calendarUnknown : ferry.noDepartures;
  return <HomeTransitCard href={href} icon="ferry">
    <HomeTransitRow information={<>
      <AppText variant="homeCardTitle">{route}</AppText>
      {!!to && <AppText variant="detail">{ferry.directionTo(to)}</AppText>}
      <AppText variant="caption" tone="muted">{ferry.from} · {from}</AppText>
    </>} forecast={next && <>
      <AppText variant="caption" tone="muted" style={homeTransitStyles.time}>{ferry.homeScheduled}</AppText>
      <AppText variant="title" tone="primary" style={homeTransitStyles.time}>{next.time}</AppText>
      <AppText variant="caption" tone="muted" style={homeTransitStyles.time}>{ferry.departureIn(Math.ceil((next.at - now) / 60_000))}</AppText>
    </>} />
    {!next && <AppText variant="detail" tone="muted">{status}</AppText>}
    {!!cached.issue && <AppText variant="caption" tone="muted">{ferry.scheduleUpdateFailed}</AppText>}
    {next?.lastSailing && <AppText variant="caption" tone="muted">{ferry.lastSailing}</AppText>}
    {routeId === 4 && <AppText variant="caption" tone="muted">{ferry.heiLingRestriction}</AppText>}
  </HomeTransitCard>;
}

export async function refreshHomeFerryTimetables(favorites: readonly FerryFavorite[], manual: boolean, signal?: AbortSignal) {
  await Promise.allSettled(favorites.filter((f): f is HkkfFavorite => f.operatorId === 'hkkf').map(({ routeId, directionId }) => hkkfTimetables.refresh(routeId, directionId, manual, signal)));
}
