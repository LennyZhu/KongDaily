import type { ReactNode } from 'react';
import { View } from 'react-native';

import { HomeTransitCard, HomeTransitRow, homeTransitStyles } from '@/components/home-transit-card';
import { AppText } from '@/components/ui';
import { tramStopHref } from '@/global-search-navigation';
import { useHomeEtaRegistration, type RegisterHomeEtaRefresh } from '@/home-eta-refresh';
import { useLanguage } from '@/language';
import { formatHongKongTime } from '@/next-train-time';
import { useTramEta } from '@/tram-eta-hooks';
import { tramEtaDestinations, type TramEtaTarget } from '@/tram-eta-mapping';
import { tramFavoriteTarget, type TramFavorite } from '@/tram-favorite-identity';
import { tramEtaEnabled } from '@/tram-feature';
import { resolveTramDestination } from '@/tram-realtime-data';
import { getTramStop, getTramStopServiceStatus } from '@/tram-static';

function HomeTramArrivals({ target, registerRefresh, heading }: {
  target: TramEtaTarget; registerRefresh: RegisterHomeEtaRefresh; heading?: ReactNode;
}) {
  const { copy: { tram: { towards, eta } }, locale } = useLanguage();
  const { result, loading, refresh } = useTramEta(target);
  useHomeEtaRegistration(registerRefresh, refresh);
  const predictions = result?.status === 'ready' ? result.entries.filter(entry =>
    entry.status === 'live' || entry.status === 'due' || entry.status === 'arrived' || entry.status === 'scheduledDeparture').slice(0, 3) : [];
  if (!predictions.length) {
    const message = loading ? eta.loading : !result ? eta.pullToRefresh : result.status === 'stale' ? eta.stale
      : result.status === 'unreliable' ? eta.unreliable : result.reason === 'timeout' ? eta.timeout
        : result.reason === 'rateLimited' ? eta.rateLimited
          : result.status === 'ready' || result.status === 'noForecast' ? eta.noForecast : eta.unavailable;
    return <>{heading && <HomeTransitRow information={heading} />}
      <AppText variant="caption" tone="muted" accessibilityLiveRegion="polite">{message}</AppText></>;
  }
  const occurrences = new Map<string, number>();
  return <>{predictions.map((entry, index) => {
    const identity = JSON.stringify([entry.sourceType, entry.destinationCode ?? entry.destination, entry.arrivalAt, entry.scheduledDepartureAt]);
    const occurrence = occurrences.get(identity) ?? 0;
    occurrences.set(identity, occurrence + 1);
    const destination = entry.destinationCode && resolveTramDestination(entry.destinationCode, tramEtaDestinations);
    const name = (destination ? destination.name[locale] : entry.destination) || eta.unreliable;
    let time: string;
    if (entry.status === 'scheduledDeparture') {
      const scheduled = formatHongKongTime(entry.scheduledDepartureAt!);
      const sameDay = scheduled.slice(0, 10) === formatHongKongTime(result!.receivedAt).slice(0, 10);
      time = `${eta.scheduled} ${sameDay ? scheduled.slice(11) : scheduled}`;
    } else time = entry.status === 'due' ? eta.due : entry.status === 'arrived' ? eta.arrived : eta.minutes(entry.minutes!);
    const realtime = entry.status === 'due' || entry.status === 'live';
    return <View key={`${identity}:${occurrence}`} accessible>
      <HomeTransitRow information={<>
        {index === 0 && heading}
        <AppText variant="detail">{towards(name)}</AppText>
      </>} forecast={<AppText variant={realtime ? 'title' : 'detail'}
        tone={entry.status === 'arrived' ? 'muted' : 'primary'} style={homeTransitStyles.time}>{time}</AppText>} />
    </View>;
  })}</>;
}

export function HomeFavoriteTram({ favorite, registerRefresh }: {
  favorite: TramFavorite; registerRefresh: RegisterHomeEtaRefresh;
}) {
  const { copy, locale } = useLanguage();
  const { tram } = copy;
  const stop = getTramStop(favorite.stopId);
  const closed = getTramStopServiceStatus(favorite.stopId)?.serviceStatus === 'temporarily_closed';
  const bound = tramFavoriteTarget(favorite);
  const name = stop?.localizedStopNames[locale];
  const eastbound = bound?.direction === 'eastbound';
  const directionInName = locale === 'en'
    ? (eastbound ? /\beast[\s-]*bound\b/i : /\bwest[\s-]*bound\b/i).test(name ?? '')
    : (name ?? '').includes(eastbound ? tram.eastbound : tram.westbound);
  const direction = bound && !directionInName ? (eastbound ? tram.eastbound : tram.westbound) : undefined;
  const summary = bound ? [bound.locCode, direction].filter(Boolean).join(' · ') : tram.boardingStop;
  const heading = <>
    <AppText variant="homeCardTitle">{name ?? tram.unavailable}</AppText>
    {stop && <AppText variant="caption" tone="muted">{copy.transport.modes.tram}{closed ? '' : ` · ${summary}`}</AppText>}
  </>;
  return <HomeTransitCard href={stop ? tramStopHref(favorite.stopId) : undefined} icon="tram">
    {stop && !closed && tramEtaEnabled && bound
      ? <HomeTramArrivals target={bound} registerRefresh={registerRefresh} heading={heading} />
      : <>
        <HomeTransitRow information={heading} />
        {stop && (closed ? <AppText variant="detail" tone="error">{tram.status.temporarily_closed}</AppText>
          : <AppText variant="caption" tone="muted">{tram.eta.homeUnsupported}</AppText>)}
      </>}
  </HomeTransitCard>;
}
