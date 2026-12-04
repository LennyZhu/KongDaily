
import { HomeTransitCard, HomeTransitRow, homeTransitStyles } from '@/components/home-transit-card';
import { AppText } from '@/components/ui';
import type { FerryFavorite } from '@/ferry-favorites';
import { hkkfRouteHref } from '@/global-search-navigation';
import { hkkfDirection, hkkfPierDisplayName, hkkfRouteName } from '@/hkkf-data';
import { homeFerrySchedule } from '@/home-ferry-schedule';
import { hkkfTimetables } from '@/hkkf-timetable-cache';
import { useHkkfTimetableRecord } from '@/hkkf-timetable-hooks';
import { useLanguage } from '@/language';

export function HomeFavoriteFerry({ favorite, now }: { favorite: FerryFavorite; now: number }) {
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
  await Promise.allSettled(favorites.map(({ routeId, directionId }) => hkkfTimetables.refresh(routeId, directionId, manual, signal)));
}
