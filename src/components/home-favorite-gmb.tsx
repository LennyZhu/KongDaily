import { useCallback } from 'react';

import { GmbForecastRows } from '@/components/gmb-status';
import { HomeTransitCard, HomeTransitRow } from '@/components/home-transit-card';
import { AppText } from '@/components/ui';
import { gmbEtaView } from '@/gmb-data';
import type { GmbFavorite } from '@/gmb-favorites';
import { gmbRouteHref } from '@/global-search-navigation';
import { useHomeEtaRegistration, type RegisterHomeEtaRefresh } from '@/home-eta-refresh';
import { readPinnedGmbEta } from '@/home-gmb-eta';
import { useLanguage } from '@/language';
import { useNextTrainReading } from '@/next-train-hooks';

export function HomeFavoriteGmb({ favorite, registerRefresh }: { favorite: GmbFavorite; registerRefresh?: RegisterHomeEtaRefresh }) {
  const { copy, locale } = useLanguage();
  const stop = copy.minibus.stopLabel(favorite.stopSeq, favorite.stopName[locale]);
  const direction = copy.gmbFavorites.towards(favorite.destination[locale]);
  const routeCaption = `${copy.saved.categories.minibus} · ${copy.minibus.regions[favorite.region]}`;
  const { routeId, routeSeq, stopId, stopSeq } = favorite;
  const read = useCallback((signal: AbortSignal) => readPinnedGmbEta({ routeId, routeSeq, stopId, stopSeq }, signal),
    [routeId, routeSeq, stopId, stopSeq]);
  const { reading, now, busy, refresh } = useNextTrainReading(favorite.id, read, undefined, true);
  useHomeEtaRegistration(registerRefresh, refresh);
  const payload = reading?.payload;
  const view = reading && payload?.kind === 'eta' ? gmbEtaView({ ...reading, payload: payload.eta }, now)
    : !reading && busy === false ? { kind: 'invalidResponse' } as const : undefined;

  const hasTime = view?.kind === 'forecast' && !!view.entries[0] && view.entries[0].kind !== 'notice';
  const forecast = payload?.kind === 'changed' || payload?.kind === 'ambiguous' ? (
    <AppText variant="detail" tone="muted" accessibilityLiveRegion="polite">
      {payload.kind === 'changed' ? copy.minibus.visitChanged : copy.minibus.etaAmbiguous}
    </AppText>
  ) : <GmbForecastRows view={view} first={payload?.kind === 'eta' && payload.first} compact />;

  return <HomeTransitCard href={gmbRouteHref(routeId, routeSeq, favorite)} icon="bus.fill" route={favorite.routeCode}>
    <HomeTransitRow information={<>
      <AppText variant="caption" tone="muted">{routeCaption}</AppText>
      <AppText variant="homeCardTitle">{stop}</AppText>
      <AppText variant="detail">{direction}</AppText>
    </>} forecast={hasTime && forecast} />
    {!hasTime && forecast}
  </HomeTransitCard>;
}
