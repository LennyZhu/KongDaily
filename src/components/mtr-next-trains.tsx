import { useRef, useState, type RefObject } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, StyleSheet, View, type ScrollViewInstance } from 'react-native';

import { AppText, Filters, Icon } from '@/components/ui';
import { RailwayStationHeading } from '@/components/railway-favorite-action';
import { RailwayDirectionChoice } from '@/components/railway-direction-choice';
import { RailwayForecastHeading } from '@/components/railway-forecast-heading';
import { mtrDirectionView, railwayDirection, railwayDirectionLabel } from '@/railway-directions';
import type { RailwayFavoriteIdentity } from '@/railway-favorites';
import { useLanguage } from '@/language';
import { useMtrNextTrains } from '@/mtr-next-train-hooks';
import { formatHongKongTime, mtrForecastView, mtrServiceAlertUrl, supportsMtrForecast } from '@/mtr-realtime';
import { findMtrLine, findMtrStation, mtrName, type MtrStation } from '@/mtr-static';
import { colors, radius, space, touchTarget } from '@/theme';

export function MtrNextTrains({ station, initialLine, initialDirection, scrollRef }: {
  station: MtrStation; initialLine?: string; initialDirection?: string; scrollRef?: RefObject<ScrollViewInstance | null>;
}) {
  const { copy, locale } = useLanguage();
  const labels = copy.mtr.nextTrains;
  const [line, selectLine] = useState(
    station.memberships.some(({ lineCode }) => lineCode === initialLine) ? initialLine
      : station.memberships.length === 1 ? station.memberships[0].lineCode : undefined,
  );
  const service = { mode: 'mtr' as const, lineId: line ?? '', stationId: station.id };
  const inherited = initialLine === line ? railwayDirection({ ...service, directionId: initialDirection }) : undefined;
  const [direction, selectDirection] = useState(inherited?.id);
  const [focused, setFocused] = useState(Boolean(inherited));
  const selectedDirection = railwayDirection({ ...service, directionId: direction });
  const directionService = focused && selectedDirection ? { ...service, directionId: selectedDirection.id } : undefined;
  const chooserY = useRef(0);
  const options = station.memberships.flatMap(({ lineCode }) => {
    const entry = findMtrLine(lineCode);
    return entry ? [[lineCode, mtrName(entry, locale)] as const] : [];
  });

  return (
    <>
      <RailwayStationHeading title={mtrName(station, locale)} description={mtrName(station, locale === 'en' ? 'zh-HK' : 'en')}
        context={directionService && `${mtrName(findMtrLine(line)!, locale)} · ${railwayDirectionLabel(selectedDirection!, locale, labels.towards)}`}
        identity={selectedDirection ? { ...service, directionId: selectedDirection.id } : undefined}
        chooseHint={line ? copy.railwayFavorites.chooseDirection : labels.chooseLine}
        onChooseService={() => scrollRef?.current?.scrollTo({ y: chooserY.current, animated: false })} />
      <View style={styles.section} onLayout={({ nativeEvent }) => { chooserY.current = nativeEvent.layout.y; }}>
        <RailwayForecastHeading title={labels.title} onViewAll={directionService ? () => setFocused(false) : undefined} />
        {initialDirection && !inherited && !direction && line === initialLine &&
          <AppText variant="detail" tone="muted">{copy.railwayFavorites.invalidDirection}</AppText>}
        {!directionService && options.length > 1 && <Filters options={options} selected={line ?? ''}
          onSelect={(id) => { setFocused(false); selectDirection(undefined); selectLine(id); }} />}
        {!directionService && line && <RailwayDirectionChoice key={JSON.stringify(['mtr-directions', station.id, line])}
          service={service} selected={direction} onSelect={selectDirection} />}
        {line === undefined ? <AppText variant="detail" tone="muted">{labels.chooseLine}</AppText>
          : supportsMtrForecast(line, station.id) ? <ForecastCard key={JSON.stringify(['mtr-forecast', station.id, line])}
            line={line} station={station.id} directionService={directionService} />
            : <AppText variant="detail" tone="muted">{labels.unsupported}</AppText>}
      </View>
    </>
  );
}

export function ForecastCard({ line, station, directionService, autoRefresh = false, patternId }: {
  line: string; station: string; directionService?: RailwayFavoriteIdentity; autoRefresh?: boolean; patternId?: string;
}) {
  const { copy, locale } = useLanguage();
  const labels = copy.mtr.nextTrains;
  const { reading, now, busy, refresh } = useMtrNextTrains(line, station, autoRefresh);
  const view = reading ? mtrDirectionView(mtrForecastView(reading, now), directionService, patternId) : undefined;
  const disabled = busy || Boolean(reading && now.monotonic < reading.retryAt);
  const kind = view?.kind ?? 'loading';
  const notice = kind === 'ready' ? undefined : kind === 'empty' && directionService ? copy.railwayFavorites.noDirectionPredictions : labels[kind];
  const updatedAt = view && 'updatedAt' in view ? view.updatedAt : undefined;

  function destinationName(code: string) {
    const terminal = findMtrStation(code);
    return terminal?.memberships.some(({ lineCode }) => lineCode === line)
      ? mtrName(terminal, locale) : labels.unknownDestination(code);
  }

  return (
    <View style={styles.card}>
      <View style={styles.toolbar}>
        <AppText variant="caption" tone="muted" style={styles.flex}>{labels.hongKongTime}</AppText>
        <Pressable accessibilityRole="button" accessibilityLabel={labels.refresh} accessibilityState={{ disabled, busy }}
          disabled={disabled} onPress={refresh}
          style={({ pressed }) => [styles.action, (pressed || disabled) && styles.dimmed]}>
          {busy ? <ActivityIndicator size="small" color={colors.primary} /> : <Icon name="arrow.clockwise" size={15} />}
          <AppText variant="detail" tone="primary" style={styles.actionText}>{labels.refresh}</AppText>
        </Pressable>
      </View>
      {notice && (
        <AppText variant="detail" tone="muted" accessibilityLiveRegion="polite">{notice}</AppText>
      )}
      {view?.kind === 'special' && (
        <Pressable accessibilityRole="link" accessibilityHint={copy.compliance.externalLink}
          onPress={() => { void Linking.openURL(mtrServiceAlertUrl).catch(() => Alert.alert(copy.compliance.linkFailed)); }}
          style={({ pressed }) => [styles.action, pressed && styles.dimmed]}>
          <AppText variant="detail" tone="primary" style={styles.actionText}>{labels.alertLink}</AppText>
          <Icon name="arrow.up.right" size={13} />
        </Pressable>
      )}
      {view && 'delayed' in view && view.delayed && (
        <AppText variant="detail" tone="muted">{labels.delayed}</AppText>
      )}
      {view?.kind === 'ready' && view.groups.map(({ direction, trains }) => (
        <View key={direction} style={styles.group}>
          <AppText variant="homeCardTitle" accessibilityRole="header">
            {labels.towards([...new Set(trains.map(({ destination }) => destinationName(destination)))].join(labels.destinationSeparator))}
          </AppText>
          {trains.map(({ sequence, destination, time, minutes, platform, timeType, viaRacecourse }, index) => (
            <View key={sequence} style={styles.train}>
              <View style={styles.flex}>
                <AppText variant="detail">{destinationName(destination)}</AppText>
                <AppText variant="caption" tone="muted">
                  {labels[timeType]} · {formatHongKongTime(time)}
                </AppText>
                {!!platform && <AppText variant="caption" tone="muted">{labels.platform(platform)}</AppText>}
                {viaRacecourse && <AppText variant="caption" tone="muted">{labels.viaRacecourse}</AppText>}
              </View>
              <AppText variant={index === 0 ? 'homeCardTitle' : 'detail'} tone="primary" style={styles.minutes}>
                {minutes === 0 ? labels.due : labels.minutes(minutes)}
              </AppText>
            </View>
          ))}
        </View>
      ))}
      {updatedAt !== undefined && (
        <AppText variant="caption" tone="muted">{labels.updated(formatHongKongTime(updatedAt, true))}</AppText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: space.sm },
  card: {
    padding: space.md, gap: space.sm, backgroundColor: colors.surface,
    borderRadius: radius.media, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border,
  },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, alignItems: 'center' },
  flex: { flex: 1, minWidth: 0, gap: space.xs },
  action: {
    minHeight: touchTarget, minWidth: touchTarget, maxWidth: '100%', paddingHorizontal: space.sm,
    alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: space.xs,
    borderRadius: radius.control, backgroundColor: colors.tint,
  },
  actionText: { flexShrink: 1 },
  dimmed: { opacity: 0.65 },
  group: { gap: space.xs, paddingTop: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  train: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm, paddingVertical: space.xs },
  minutes: { flexShrink: 1, maxWidth: '40%', textAlign: 'right', fontVariant: ['tabular-nums'] },
});
