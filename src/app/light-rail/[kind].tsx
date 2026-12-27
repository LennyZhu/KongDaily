import { useLocalSearchParams } from 'expo-router';
import { useRef, useState, type RefObject } from 'react';
import { Alert, Linking, Pressable, StyleSheet, View, type ScrollViewInstance } from 'react-native';

import { LightRailNextTrains } from '@/components/light-rail-next-trains';
import { LightRailEntryRow, lightRailEndpoints } from '@/components/light-rail-ui';
import { RailwayStationHeading } from '@/components/railway-favorite-action';
import { RailwayDirectionChoice } from '@/components/railway-direction-choice';
import { railwayDirection, railwayDirectionLabel, railwayPatternDirection } from '@/railway-directions';
import { AppText, EmptyState, Filters, Icon, PageHeading, Screen } from '@/components/ui';
import { useLanguage } from '@/language';
import { lightRailForecastSource } from '@/light-rail-realtime';
import { findLightRailRoute, findLightRailStop, lightRailSource, type LightRailRoute, type LightRailStop } from '@/light-rail-static';
import { space, touchTarget } from '@/theme';

export default function LightRailDetailsScreen() {
  const { kind, id, route, direction, boardingStop } = useLocalSearchParams();
  const { copy } = useLanguage();
  const scrollRef = useRef<ScrollViewInstance>(null);
  const labels = copy.lightRail;
  const entry = kind === 'route' ? findLightRailRoute(id) : kind === 'stop' ? findLightRailStop(id) : undefined;
  if (!entry) return <Screen hasHeader><EmptyState icon="train.side.front.car" title={labels.unavailable} /></Screen>;

  const isRoute = entry.kind === 'light-rail-route';
  const station = isRoute ? findLightRailStop(boardingStop) : undefined;
  const boarding = station?.routes.includes(entry.id) ? station : undefined;
  return (
    <Screen hasHeader contentStyle={styles.section} scrollRef={scrollRef}>
      {isRoute && <PageHeading title={labels.route(entry.id)} description={entry.circular ? labels.circular : undefined} />}
      {!isRoute && <LightRailStationServices key={JSON.stringify([entry.id, route, direction])} station={entry}
        initialRoute={typeof route === 'string' ? route : undefined}
        initialDirection={typeof direction === 'string' ? direction : undefined} scrollRef={scrollRef} />}
      {isRoute ? <LightRailRouteStops key={JSON.stringify([entry.id, boarding?.id])} route={entry} boarding={boarding} /> : (
        <View style={styles.rows}>
          <AppText variant="homeHeading" accessibilityRole="header">{labels.lines}</AppText>
          {entry.routes.map((id) => {
            const route = findLightRailRoute(id);
            return route && <LightRailEntryRow key={id} entry={route} />;
          })}
        </View>
      )}
      <LightRailSources forecast={!isRoute || !!boarding} />
    </Screen>
  );
}

function LightRailStationServices({ station, initialRoute, initialDirection, scrollRef }: {
  station: LightRailStop; initialRoute?: string; initialDirection?: string; scrollRef?: RefObject<ScrollViewInstance | null>;
}) {
  const { copy, locale } = useLanguage();
  const [route, selectRoute] = useState(station.routes.includes(initialRoute ?? '') ? initialRoute
    : station.routes.length === 1 ? station.routes[0] : undefined);
  const service = { mode: 'light_rail' as const, lineId: route ?? '', stationId: station.id };
  const inherited = initialRoute === route ? railwayDirection({ ...service, directionId: initialDirection }) : undefined;
  const [direction, selectDirection] = useState(inherited?.id);
  const [focused, setFocused] = useState(Boolean(inherited));
  const selectedDirection = railwayDirection({ ...service, directionId: direction });
  const directionService = focused && selectedDirection ? { ...service, directionId: selectedDirection.id } : undefined;
  const chooserY = useRef(0);
  return (
    <>
      <View style={styles.rows}>
        <RailwayStationHeading title={locale === 'en' ? station.en : station.zh} description={locale === 'en' ? station.zh : station.en}
          context={directionService && `${copy.lightRail.route(route!)} · ${railwayDirectionLabel(selectedDirection!, locale, copy.mtr.nextTrains.towards)}`}
          identity={selectedDirection ? { ...service, directionId: selectedDirection.id } : undefined}
          chooseHint={route ? copy.railwayFavorites.chooseDirection : copy.railwayFavorites.chooseRoute}
          onChooseService={() => scrollRef?.current?.scrollTo({ y: chooserY.current, animated: false })} />
        <AppText variant="detail" tone="muted">{copy.lightRail.stopId(station.id)}</AppText>
      </View>
      <View style={styles.rows} onLayout={({ nativeEvent }) => { chooserY.current = nativeEvent.layout.y; }}>
        {initialDirection && !inherited && !direction && route === initialRoute &&
          <AppText variant="detail" tone="muted">{copy.railwayFavorites.invalidDirection}</AppText>}
        {!directionService && <AppText variant="homeHeading" accessibilityRole="header">{copy.railwayFavorites.service}</AppText>}
        {!directionService && <Filters options={station.routes.map((id) => [id, copy.lightRail.route(id)])} selected={route ?? ''}
          onSelect={(id) => { setFocused(false); selectDirection(undefined); selectRoute(id); }} />}
        {!directionService && route && <RailwayDirectionChoice key={route} service={service} selected={direction} onSelect={selectDirection} />}
        {!route && <AppText variant="detail" tone="muted">{copy.railwayFavorites.chooseRoute}</AppText>}
        <LightRailNextTrains stationId={station.id} selectedRoute={route}
          {...(directionService ? { directionService, onViewAll: () => setFocused(false) } : {})} />
      </View>
    </>
  );
}

function LightRailRouteStops({ route, boarding }: { route: LightRailRoute; boarding?: LightRailStop }) {
  const { copy, locale } = useLanguage();
  const labels = copy.lightRail;
  const service = boarding && { mode: 'light_rail' as const, lineId: route.id, stationId: boarding.id };
  const [direction, setDirection] = useState(() => {
    const initial = service && route.patterns.find(item => railwayPatternDirection(service, item.direction)
      && item.visits.slice(0, -1).some(visit => visit.stopId === service.stationId));
    return (initial ?? route.patterns[0]).direction;
  });
  const directionId = service && railwayPatternDirection(service, direction);
  const pattern = route.patterns.find((candidate) => candidate.direction === direction);
  const options = route.patterns.map((item) => [
    item.direction,
    route.circular ? labels.segment(item.direction) : lightRailEndpoints(item, locale) ?? labels.direction(item.direction),
  ] as const);

  return (
    <View style={styles.rows}>
      <AppText variant="homeHeading" accessibilityRole="header">{labels.stationOrder}</AppText>
      {route.circular && <AppText variant="detail" tone="muted">{labels.circularNote}</AppText>}
      <Filters options={options} selected={direction} onSelect={setDirection} />
      {boarding && service && directionId && <>
        <AppText variant="homeCardTitle" tone="primary" accessibilityRole="header">
          {copy.transport.boardingAt(locale === 'en' ? boarding.en : boarding.zh)}
        </AppText>
        <LightRailNextTrains stationId={boarding.id} selectedRoute={route.id} autoRefresh
          directionService={{ ...service, directionId }} />
      </>}
      {pattern?.visits.map(({ stopId, sequence }, index) => {
        const stop = findLightRailStop(stopId);
        // The same station may occur more than once in a published direction.
        return stop && <LightRailEntryRow key={`${direction}:${sequence}`} entry={stop} sequence={sequence} routeId={route.id}
          selected={!!directionId && boarding?.id === stopId && index < pattern.visits.length - 1}
          directionId={railwayPatternDirection({ mode: 'light_rail', lineId: route.id, stationId: stopId }, direction)} />;
      })}
    </View>
  );
}

function LightRailSources({ forecast }: { forecast: boolean }) {
  const { copy, locale } = useLanguage();
  const labels = copy.lightRail;
  const links = [
    [labels.dataset, lightRailSource.resource],
    [labels.timetable, lightRailSource.timetable[locale]],
    [copy.mtr.terms, 'https://data.gov.hk/en/terms-and-conditions'],
  ];
  if (forecast) links.push([labels.nextTrains.dataset, lightRailForecastSource]);

  return (
    <View style={styles.rows}>
      <AppText variant="homeHeading" accessibilityRole="header">{copy.mtr.source}</AppText>
      <AppText variant="detail" tone="muted">{copy.mtr.attribution}</AppText>
      <AppText variant="detail" tone="muted">{copy.mtr.offlineUpdated(lightRailSource.resourceUpdatedOn)}</AppText>
      <AppText variant="detail" tone="muted">{labels.coverage}</AppText>
      {forecast && <AppText variant="detail" tone="muted">{copy.mtr.forecastDisclaimer}</AppText>}
      {links.map(([label, url]) => (
        <Pressable key={url} accessibilityRole="link" accessibilityHint={copy.compliance.externalLink}
          onPress={() => { void Linking.openURL(url).catch(() => Alert.alert(copy.compliance.linkFailed)); }}
          style={({ pressed }) => [styles.link, pressed && styles.pressed]}>
          <AppText variant="detail" tone="primary" style={styles.linkText}>{label}</AppText>
          <Icon name="arrow.up.right" size={13} />
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: space.xl },
  rows: { gap: space.sm },
  link: { minHeight: touchTarget, flexDirection: 'row', alignItems: 'center', gap: space.sm },
  linkText: { flexShrink: 1 },
  pressed: { opacity: 0.76 },
});
