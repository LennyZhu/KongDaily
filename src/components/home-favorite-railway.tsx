import { StyleSheet, View } from 'react-native';

import { HomeTransitCard, HomeTransitRow, homeTransitStyles } from '@/components/home-transit-card';
import { lightRailTimeText } from '@/components/light-rail-next-trains';
import { AppText } from '@/components/ui';
import { useHomeEtaRegistration, type RegisterHomeEtaRefresh } from '@/home-eta-refresh';
import { homeLightRailPreview, homeMtrPreview } from '@/home-railway-eta';
import { useLanguage } from '@/language';
import { useLightRailNextTrains } from '@/light-rail-next-train-hooks';
import type { LightRailTrain } from '@/light-rail-realtime';
import { useMtrNextTrains } from '@/mtr-next-train-hooks';
import { findMtrStation, mtrName } from '@/mtr-static';
import { railwayFavoriteHref, resolveRailwayService, type RailwayFavorite } from '@/railway-favorites';
import { railwayDirection, railwayDirectionLabel } from '@/railway-directions';
import { colors, space } from '@/theme';

type HomeRailwayProps = { favorite: RailwayFavorite; registerRefresh?: RegisterHomeEtaRefresh };
type ArrivalTime = { text: string; second: boolean; trainLength?: LightRailTrain['trainLength'] };
type Arrival = { key: string; direction: string; platform?: string; context?: string; note?: string; times: ArrivalTime[] };

// Only identical boarding information can share the two ETA slots. Other destinations/platforms stay labelled separately.
function pairArrivals(arrivals: Arrival[]) {
  const groups: Arrival[] = [];
  for (const arrival of arrivals) {
    const previous = groups.at(-1);
    if (previous?.key === arrival.key) previous.times.push(...arrival.times);
    else groups.push({ ...arrival, times: [...arrival.times] });
  }
  return groups;
}

export function HomeFavoriteRailway({ favorite, registerRefresh }: HomeRailwayProps) {
  const { copy } = useLanguage();
  if (!resolveRailwayService(favorite)) return <RailwayCard favorite={favorite} notice={copy.railwayFavorites.unavailable} />;
  return favorite.mode === 'mtr' ? <HomeMtrFavorite favorite={favorite} registerRefresh={registerRefresh} />
    : <HomeLightRailFavorite favorite={favorite} registerRefresh={registerRefresh} />;
}

function HomeMtrFavorite({ favorite, registerRefresh }: HomeRailwayProps) {
  const { copy, locale } = useLanguage();
  const { lineId, stationId } = favorite;
  const { reading, now, busy, refresh } = useMtrNextTrains(lineId, stationId, true);
  useHomeEtaRegistration(registerRefresh, refresh);
  const view = reading ? homeMtrPreview(reading, now, favorite) : undefined;
  const kind = view?.kind ?? (busy === false ? 'failed' : 'loading');
  const labels = copy.mtr.nextTrains;
  const notice = kind === 'ready' ? undefined : kind === 'empty' && favorite.directionId ? copy.railwayFavorites.noDirectionPredictions
    : { ...labels, ...copy.homeRailway.status }[kind];
  const arrivals = view?.kind === 'ready' ? pairArrivals(view.groups.flatMap(({ direction, trains }) => trains.map((train, index) => {
    const destination = findMtrStation(train.destination);
    const name = destination?.memberships.some(({ lineCode }) => lineCode === lineId)
      ? mtrName(destination, locale) : labels.unknownDestination(train.destination);
    return { key: JSON.stringify([direction, train.destination, train.platform, train.timeType, train.viaRacecourse]),
      direction: copy.homeRailway.towards(name),
      times: [{ text: train.minutes === 0 ? labels.due : labels.minutes(train.minutes), second: index > 0 }],
      platform: train.platform ? copy.homeRailway.platform(train.platform) : undefined,
      context: [train.timeType !== 'estimate' && labels[train.timeType], train.viaRacecourse && labels.viaRacecourse]
        .filter(Boolean).join(' · ') };
  }))) : [];
  return <RailwayCard favorite={favorite} notice={notice} arrivals={arrivals}
    extra={view && 'delayed' in view && view.delayed ? labels.delayed : undefined} />;
}

function HomeLightRailFavorite({ favorite, registerRefresh }: HomeRailwayProps) {
  const { copy, locale } = useLanguage();
  const { reading, now, busy, refresh } = useLightRailNextTrains(favorite.stationId, true);
  useHomeEtaRegistration(registerRefresh, refresh);
  const view = reading ? homeLightRailPreview(reading, now, favorite.lineId, favorite) : undefined;
  const labels = copy.lightRail.nextTrains;
  const kind = view?.kind ?? (busy === false ? 'failed' : 'loading');
  const notice = kind === 'ready' ? undefined : kind === 'empty' ? favorite.directionId ? copy.railwayFavorites.noDirectionPredictions : copy.homeRailway.noMatching
    : { ...labels, ...copy.homeRailway.status }[kind];
  const arrivals = view?.kind === 'ready' ? pairArrivals(view.platforms.flatMap(({ id, trains }) => trains.map((train, index) => ({
    key: JSON.stringify([id, train.route.code, train.destination, train.event, train.remark]), direction: copy.homeRailway.towards(
      (locale === 'en' ? train.destination.en ?? train.destination.zh : train.destination.zh ?? train.destination.en) ?? labels.unknownDestination),
    times: [{ text: lightRailTimeText(train, labels), second: index > 0, trainLength: train.trainLength }],
    platform: copy.homeRailway.platform(String(id)),
    context: train.event !== 'arrival' ? labels[train.event] : undefined,
    note: locale === 'en' ? train.remark.en ?? train.remark.zh : train.remark.zh ?? train.remark.en,
  })))) : [];
  return <RailwayCard favorite={favorite} notice={notice} arrivals={arrivals}
    extra={view?.kind === 'ready' && view.hasMore ? copy.homeRailway.morePredictions : undefined} />;
}

function RailwayCard({ favorite, notice, arrivals = [], extra }: {
  favorite: RailwayFavorite; notice?: string; arrivals?: readonly Arrival[]; extra?: string;
}) {
  const { copy, locale } = useLanguage();
  const names = resolveRailwayService(favorite) ?? { line: favorite.lineSnapshot, station: favorite.stationSnapshot };
  const nameKey = locale === 'en' ? 'en' : 'zh';
  const line = favorite.mode === 'mtr' ? names.line[nameKey] : favorite.lineId;
  const mode = copy.saved.categories[favorite.mode === 'mtr' ? 'mtr' : 'lightRail'];
  const direction = railwayDirection(favorite);
  const single = arrivals.length === 1 ? arrivals[0] : undefined;
  const timeLabel = ({ text, second, trainLength }: ArrivalTime) => {
    const eta = copy.homeRailway[second ? 'secondEta' : 'firstEta'](text);
    return trainLength ? `${eta} · ${copy.homeRailway.trainLength[trainLength]}` : eta;
  };
  const forecast = (arrival: Arrival) => arrival.times.map(time => {
    const { text, second, trainLength } = time;
    const key = second ? 'second' : 'first';
    const tone = second ? 'muted' : 'primary';
    const label = <AppText key={key} variant={second ? 'detail' : 'title'} tone={tone}
      accessibilityLabel={timeLabel(time)} style={trainLength ? [homeTransitStyles.time, styles.etaText] : homeTransitStyles.time}>
      {text}
    </AppText>;
    if (!trainLength) return label;
    return <View key={key} style={styles.etaWithCars}>
      <LightRailCars length={trainLength} color={colors[tone]} />
      {label}
    </View>;
  });
  const legacy = !favorite.directionId ? copy.railwayFavorites.legacyLabel : undefined;
  // iOS can read the whole Pressable as one element. Explicitly keep each ETA beside its own consist.
  const accessibilityLabel = arrivals.some(({ times }) => times.some(({ trainLength }) => trainLength))
    ? [`${mode} ${line}`, names.station[nameKey], legacy, ...arrivals.flatMap(arrival => [
      boardingLabel(arrival), ...arrival.times.map(timeLabel), arrival.note,
    ]), extra].filter(Boolean).join('. ') : undefined;
  return <HomeTransitCard href={railwayFavoriteHref(favorite)}
    icon={favorite.mode === 'mtr' ? 'tram.fill.tunnel' : 'train.side.front.car'} accessibilityLabel={accessibilityLabel}>
    <HomeTransitRow fitForecast information={<>
      <AppText variant="homeCardTitle">{names.station[nameKey]}</AppText>
      <AppText variant="caption" tone="primary">{mode} · {line}</AppText>
      {single && <BoardingInfo arrival={single} />}
      {!!notice && direction && <AppText variant="detail">{railwayDirectionLabel(direction, locale, copy.homeRailway.towards)}</AppText>}
      {!!legacy && <AppText variant="caption" tone="muted">{legacy}</AppText>}
    </>} forecast={single && forecast(single)} />
    {single?.note && <AppText variant="caption" tone="muted">{single.note}</AppText>}
    {!single && arrivals.map(arrival => <View key={arrival.key} accessible>
      <HomeTransitRow fitForecast information={<BoardingInfo arrival={arrival} />} forecast={forecast(arrival)} />
      {arrival.note && <AppText variant="caption" tone="muted">{arrival.note}</AppText>}
    </View>)}
    {!!notice && <AppText variant="detail" tone="muted">{notice}</AppText>}
    {!!extra && <AppText variant="caption" tone="muted">{extra}</AppText>}
  </HomeTransitCard>;
}

function boardingLabel({ direction, platform, context }: Arrival) {
  return [direction, platform, context].filter(Boolean).join(' · ');
}

function BoardingInfo({ arrival }: { arrival: Arrival }) {
  return <View accessible accessibilityLabel={boardingLabel(arrival)}
    style={styles.boarding}>
    <AppText variant="detail" style={styles.direction}>{arrival.direction}</AppText>
    {!!arrival.platform && <AppText variant="detail" style={styles.platform}>· {arrival.platform}</AppText>}
    {!!arrival.context && <AppText variant="detail" style={styles.direction}>· {arrival.context}</AppText>}
  </View>;
}

function LightRailCars({ length, color }: { length: 1 | 2; color: string }) {
  const car = <View style={styles.car}>
    <View style={[styles.carBody, { borderColor: color }]}>
      <View style={[styles.carWindow, { backgroundColor: color }]} />
      <View style={[styles.carWindow, { backgroundColor: color }]} />
    </View>
    <View style={styles.carWheels}>
      <View style={[styles.carWheel, { backgroundColor: color }]} />
      <View style={[styles.carWheel, { backgroundColor: color }]} />
    </View>
  </View>;
  return <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={styles.cars}>
    {car}
    {length === 2 && <View style={[styles.coupler, { backgroundColor: color }]} />}
    {length === 2 && car}
  </View>;
}

const styles = StyleSheet.create({
  boarding: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: space.xs, rowGap: space.xs },
  direction: { flexShrink: 1, minWidth: 0, maxWidth: '100%' },
  platform: { flexShrink: 0, maxWidth: '100%' },
  etaWithCars: { flexDirection: 'row', alignItems: 'center', gap: space.xs, maxWidth: '100%' },
  etaText: { flexShrink: 1, minWidth: 0 },
  cars: { width: 24, height: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', flexShrink: 0 },
  car: { width: 11, height: 10 },
  carBody: { width: 11, height: 8, borderRadius: 2, borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-evenly' },
  carWindow: { width: 3, height: 2, borderRadius: 0.5 },
  carWheels: { height: 2, flexDirection: 'row', justifyContent: 'space-around' },
  carWheel: { width: 2, height: 2, borderRadius: 1 },
  coupler: { width: 2, height: 1 },
});
