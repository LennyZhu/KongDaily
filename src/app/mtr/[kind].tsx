import { useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, View, type ScrollViewInstance } from 'react-native';

import { MtrEntryRow } from '@/components/mtr-ui';
import { ForecastCard as MtrForecastCard, MtrNextTrains } from '@/components/mtr-next-trains';
import { AppText, EmptyState, Filters, Icon, PageHeading, Screen } from '@/components/ui';
import { useLanguage } from '@/language';
import { mtrForecastSource, supportsMtrForecast } from '@/mtr-realtime';
import { findMtrLine, findMtrStation, mtrName, mtrSource, type MtrLine, type MtrStation } from '@/mtr-static';
import { railwayPatternDirection } from '@/railway-directions';
import { space, touchTarget } from '@/theme';

export default function MtrDetailsScreen() {
  const { kind, code, line, direction, boardingStation } = useLocalSearchParams();
  const { copy, locale } = useLanguage();
  const scrollRef = useRef<ScrollViewInstance>(null);
  const entry = kind === 'line' ? findMtrLine(code) : kind === 'station' ? findMtrStation(code) : undefined;

  if (!entry) {
    return <Screen hasHeader><EmptyState icon="tram.fill.tunnel" title={copy.mtr.unavailable} /></Screen>;
  }
  const station = findMtrStation(boardingStation);
  const boarding = entry.kind === 'mtr-line' && station?.memberships.some(m => m.lineCode === entry.id) ? station : undefined;
  const lineContext = line === undefined || typeof line === 'string' ? line : '';

  return (
    <Screen hasHeader contentStyle={styles.section} scrollRef={scrollRef}>
      {entry.kind === 'mtr-line' ? (
        <>
          <PageHeading title={mtrName(entry, locale)} description={mtrName(entry, locale === 'en' ? 'zh-HK' : 'en')} />
          <MtrLineStations key={JSON.stringify([entry.id, boarding?.id])} line={entry} boarding={boarding} />
        </>
      ) : (
        <>
          <MtrNextTrains key={JSON.stringify([entry.id, lineContext, direction])} station={entry} initialLine={lineContext}
            initialDirection={typeof direction === 'string' ? direction : undefined} scrollRef={scrollRef} />
          <View style={styles.rows}>
            {entry.supplemental && <AppText variant="detail" tone="muted">{copy.mtr.racecourse}</AppText>}
            <AppText variant="homeHeading" accessibilityRole="header">{copy.mtr.lines}</AppText>
            {entry.memberships.map(({ lineCode }) => {
              const membership = findMtrLine(lineCode);
              return membership && <MtrEntryRow key={lineCode} entry={membership} />;
            })}
          </View>
        </>
      )}
      <MtrSources forecast={entry.kind === 'mtr-station' || !!boarding} racecourse={entry.kind === 'mtr-station' && entry.supplemental} />
    </Screen>
  );
}

function MtrLineStations({ line, boarding }: { line: MtrLine; boarding?: MtrStation }) {
  const { copy, locale } = useLanguage();
  const service = boarding && { mode: 'mtr' as const, lineId: line.id, stationId: boarding.id };
  const [direction, setDirection] = useState(() => {
    const initial = service && line.patterns.find(p => p.stations.slice(0, -1).includes(service.stationId)
      && railwayPatternDirection(service, p.direction));
    return (initial ?? line.patterns[0])?.direction;
  });
  const pattern = line.patterns.find((item) => item.direction === direction);
  const directionId = service && pattern && pattern.stations.slice(0, -1).includes(service.stationId)
    ? railwayPatternDirection(service, pattern.direction) : undefined;
  const racecourse = line.id === 'EAL' ? findMtrStation('RAC') : undefined;

  const options = line.patterns.flatMap(({ direction, stations }) => {
    const first = findMtrStation(stations[0]);
    const last = findMtrStation(stations[stations.length - 1]);
    return first && last ? [[direction, `${mtrName(first, locale)} → ${mtrName(last, locale)}`] as const] : [];
  });

  return (
    <View style={styles.rows}>
      <AppText variant="homeHeading" accessibilityRole="header">{copy.mtr.stationOrder}</AppText>
      {pattern ? (
        <>
          <Filters options={options} selected={pattern.direction} onSelect={setDirection} />
          {boarding && service && (directionId || boarding.supplemental) && <>
            <AppText variant="homeCardTitle" tone="primary" accessibilityRole="header">
              {copy.transport.boardingAt(mtrName(boarding, locale))}
              {!directionId && (locale === 'en' ? ' · All directions' : ' · 全部方向')}
            </AppText>
            {supportsMtrForecast(line.id, boarding.id)
              ? <MtrForecastCard station={boarding.id} line={line.id} autoRefresh patternId={pattern.direction}
                  directionService={directionId ? { ...service, directionId } : undefined} />
              : <AppText variant="detail" tone="muted">{copy.mtr.nextTrains.unsupported}</AppText>}
          </>}
          {pattern.stations.map((code, index) => {
            const station = findMtrStation(code);
            return station && <MtrEntryRow key={code} entry={station} sequence={index + 1} lineCode={line.id}
              selected={!!directionId && boarding?.id === code}
              directionId={railwayPatternDirection({ mode: 'mtr', lineId: line.id, stationId: code }, pattern.direction)} />;
          })}
        </>
      ) : <EmptyState icon="tram.fill.tunnel" title={copy.mtr.noDirectory} />}
      {racecourse && (
        <>
          <AppText variant="homeHeading" accessibilityRole="header">{copy.mtr.specialStations}</AppText>
          <AppText variant="detail" tone="muted">{copy.mtr.racecourse}</AppText>
          <MtrEntryRow entry={racecourse} lineCode={line.id} selected={boarding?.id === racecourse.id} />
        </>
      )}
    </View>
  );
}

function MtrSources({ forecast, racecourse }: { forecast: boolean; racecourse: boolean }) {
  const { copy } = useLanguage();
  const links = [
    [copy.mtr.dataset, mtrSource.resource],
    [copy.mtr.terms, 'https://data.gov.hk/en/terms-and-conditions'],
  ];
  if (forecast) links.push([copy.mtr.nextTrains.dataset, mtrForecastSource]);
  if (racecourse) links.push(
    [copy.mtr.racecourseDictionary, mtrSource.racecourseCodeSource],
    [copy.mtr.serviceHours, mtrSource.racecourseHours],
  );

  return (
    <View style={styles.rows}>
      <AppText variant="homeHeading" accessibilityRole="header">{copy.mtr.source}</AppText>
      <AppText variant="detail" tone="muted">{copy.mtr.attribution}</AppText>
      <AppText variant="detail" tone="muted">{copy.mtr.offlineUpdated(mtrSource.resourceUpdatedOn)}</AppText>
      <AppText variant="detail" tone="muted">{copy.mtr.snapshotDate(mtrSource.fetchedOn)}</AppText>
      <AppText variant="detail" tone="muted">{copy.mtr.disclaimer}</AppText>
      {racecourse && <AppText variant="detail" tone="muted">{copy.mtr.racecourseSourceNote}</AppText>}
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
