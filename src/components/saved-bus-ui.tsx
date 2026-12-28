import { useBusTimetables } from '@/use-bus-timetables';
import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { useBusEta } from '@/bus-eta-hooks';
import { describeEta, etaEntryNotes, etaCompactTag } from '@/bus-eta';
import { mtrBusDeparture } from '@/mtr-bus-eta';
import { favoriteEtaHref, type BusFavorite } from '@/bus-favorites';
import { routePlaceName } from '@/bus-routes';
import { busServiceKind, busTimeText, readBusService, readBusTimetable, serviceDaysSummary, serviceWindow, serviceWindowVaries, xmlBusServiceKind } from '@/bus-timetable';
import { AppText, Icon, type IconName } from '@/components/ui';
import { useHomeEtaRegistration, type RegisterHomeEtaRefresh } from '@/home-eta-refresh';
import type { Messages } from '@/i18n';
import { useLanguage } from '@/language';
import { colors, radius, space, touchTarget } from '@/theme';

// Presentation only: keep the original provider notes in ETA details and source data.
const routineEtaNotes = new Set([
  '預計抵站時間會受實際交通狀況影響，請提早到達巴士站候車',
  '預定班次根據總站開出時間表計算，實際開出時間可因車務安排調節',
  'Actual arrival time can be affected by traffic conditions, please wait at the bus stop in advance',
  'Scheduled arrival time is calculated from timetable, actual departure time may change subject to operational adjustment',
]);

function homeEtaNote(note: string | undefined) {
  return note?.split(/\r?\n/).filter((line) => !routineEtaNotes.has(line.trim().replace(/[。.]$/, ''))).join('\n').trim();
}

function homeBusServiceStatus({ target, destination }: BusFavorite, now: number, text: Messages['busTimetable']) {
  if (!destination?.zh && !destination?.en) return;
  const context = { destination };
  const { record } = readBusTimetable(target, context, now);
  const profile = readBusService(target, context, now);
  const kind = (record && !record.partial && busServiceKind(record)) || (profile && xmlBusServiceKind(profile));
  const days = record && serviceDaysSummary(record, text);
  const includeKind = kind && (!days || kind === 'night' || kind === 'nightHours' || kind === 'allDay');
  const label = [includeKind && text.kinds[kind], days].filter(Boolean).join(' · ');
  if (!label || !record || record.partial || kind === 'allDay') return label;

  const window = serviceWindow(record);
  if (!window) return label;
  const formatWindow = serviceWindowVaries(record) ? text.overallWindow : text.window;
  return label + ' · ' + formatWindow(busTimeText(window[0], text), busTimeText(window[1], text));
}

export function FavoriteBusRow({ favorite, destination, trailing, children, emptyEtaStatus, compact = false, showServiceInfo = true }: {
  favorite: BusFavorite;
  destination?: string;
  trailing?: ReactNode;
  children?: ReactNode;
  emptyEtaStatus?: ReactNode;
  compact?: boolean;
  showServiceInfo?: boolean;
}) {
  const router = useRouter();
  const { copy, locale } = useLanguage();
  const { target } = favorite;
  const stop = routePlaceName(favorite.station, locale) || copy.busDetail.unavailableName;
  const to = destination || routePlaceName(favorite.destination, locale);
  const direction = target.source === 'nlb' ? copy.busDetail.routeOptions : copy.bus.directions[target.direction];
  const operator = copy.bus.sources[target.source];

  return (
    <Pressable accessibilityRole="button" onPress={() => router.push(favoriteEtaHref(favorite))}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <View style={styles.line}>
        <View style={styles.badge}><Icon name="bus" color={colors.onPrimary} size={17} /></View>
        {!compact && <AppText variant="section" style={styles.route}>{target.number}</AppText>}
        <View style={[styles.copy, compact && styles.compactCopy]}>
          <AppText variant="homeCardTitle">{compact ? `${target.number} · ${stop}` : stop}</AppText>
          <AppText variant="detail">{to ? copy.busDetail.towards(to) : direction}</AppText>
          {emptyEtaStatus}
          {!emptyEtaStatus && mtrBusDeparture(target) && <AppText variant="brandSubtitle" tone="muted">{copy.busEta.mtrDeparture}</AppText>}
          {showServiceInfo && <AppText variant="brandSubtitle" tone="muted">
            {operator} · {copy.busDetail.stopOrder(target.stopSeq)}
            {target.source === 'kmbLwb' && target.serviceType !== '1' ? ` · ${copy.bus.service(target.serviceType)}` : ''}
          </AppText>}
          {!emptyEtaStatus && !showServiceInfo && target.source === 'kmbLwb' && target.serviceType !== '1' &&
            <AppText variant="brandSubtitle" tone="muted">{copy.bus.service(target.serviceType)}</AppText>}
          {compact && children}
        </View>
        {trailing}
        {!compact && <Icon name="chevron.right" color={colors.muted} size={12} />}
      </View>
      {!compact && children}
    </Pressable>
  );
}

export function HomeFavoriteBus({ favorite, unavailable, registerRefresh }: {
  favorite: BusFavorite; unavailable: boolean; registerRefresh?: RegisterHomeEtaRefresh;
}) {
  // Each row is keyed by its complete stop-visit ID, so order changes preserve the active ETA request.
  useBusTimetables(!unavailable);
  const [target] = useState(favorite.target);
  const { copy, locale } = useLanguage();
  const { fontScale } = useWindowDimensions();
  const { snapshot, error, now, loading, refresh } = useBusEta(target, locale, !unavailable);
  useHomeEtaRegistration(unavailable ? undefined : registerRefresh, refresh);
  const eta = copy.busEta;
  const view = describeEta(snapshot, error, now, loading, locale, eta);
  const [next, later] = unavailable ? [] : view.upcoming;
  const to = next?.destination && routePlaceName(next.destination, locale);
  const countdown = (minutes: number) => minutes === 0 ? eta.due : `${eta.minutes.prefix}${minutes}${eta.minutes.suffix}`;
  const notices = view.notices.map(homeEtaNote).filter(Boolean);
  const note = unavailable ? undefined : notices[0] || (next && homeEtaNote(etaEntryNotes(next, locale, eta)));
  const updating = loading && !!snapshot && !error && !unavailable;
  const errorText = unavailable ? undefined : view.errorText;
  const updateText = next && errorText ? view.updateText : undefined;
  const stale = view.status === eta.stale;
  let emptyStatus = view.status;
  if (!next) {
    if (unavailable) emptyStatus = copy.busFavorites.unavailable;
    else if (errorText) emptyStatus = stale ? errorText + ' · ' + eta.stale : errorText;
    else if (!stale && note) emptyStatus = note.replace(/\s+/g, ' ');
    else if (!stale && (snapshot?.match === 'empty' || snapshot?.match === 'matched')) {
      emptyStatus = homeBusServiceStatus(favorite, now, copy.busTimetable) || (updating ? eta.refreshing : eta.empty);
    }
  }

  return (
    <View style={savedBusStyles.card}>
      <FavoriteBusRow favorite={favorite} showServiceInfo={false} destination={to} emptyEtaStatus={!next && (
        <AppText variant="brandSubtitle" tone={errorText ? 'error' : 'muted'}
          numberOfLines={fontScale > 1.2 ? undefined : 1} ellipsizeMode="tail" accessibilityLabel={emptyStatus}>
          {emptyStatus}
        </AppText>
      )} trailing={next && (
        <View style={styles.arrivals}>
          <AppText variant="title" tone="primary" style={styles.countdown}>
            {`${countdown(next.minutes)}${etaCompactTag(next, eta) ? ` · ${etaCompactTag(next, eta)}` : ''}`}
          </AppText>
          {later && <AppText variant="brandSubtitle" tone="muted" style={styles.countdown}>
            {`${countdown(later.minutes)}${etaCompactTag(later, eta) ? ` · ${etaCompactTag(later, eta)}` : ''}`}
          </AppText>}
        </View>
      )}>
        {next && (note || errorText || updateText || updating) && (
          <View style={styles.etaStatus}>
            {note && <AppText variant="brandSubtitle" tone="muted">{note}</AppText>}
            {errorText && <AppText variant="brandSubtitle" tone="error">{errorText}</AppText>}
            {updating && <AppText variant="brandSubtitle" tone="muted">{eta.refreshing}</AppText>}
            {updateText && <AppText variant="caption" tone="muted">{updateText}</AppText>}
          </View>
        )}
      </FavoriteBusRow>
    </View>
  );
}

export function FavoriteAction({ label, icon, onPress, disabled, destructive, selected, accessibilityLabel }: {
  label: string;
  icon: IconName;
  onPress: () => void;
  disabled?: boolean;
  destructive?: boolean;
  selected?: boolean;
  accessibilityLabel?: string;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} disabled={disabled}
      accessibilityState={{ disabled, ...(selected === undefined ? {} : { selected }) }} onPress={onPress}
      style={({ pressed }) => [styles.action, disabled && styles.disabled, pressed && styles.pressed]}>
      <Icon name={icon} size={14} color={destructive ? colors.error : colors.primary} />
      <AppText variant="caption" tone={destructive ? 'error' : 'primary'} style={styles.actionLabel}>{label}</AppText>
    </Pressable>
  );
}

export const savedBusStyles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface, borderRadius: radius.media, overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border,
  },
});

const styles = StyleSheet.create({
  row: { padding: space.md, minHeight: touchTarget, gap: space.sm },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  badge: {
    height: 32, width: 32, borderRadius: radius.control, backgroundColor: colors.primary,
    alignItems: 'center', justifyContent: 'center',
  },
  route: { flexShrink: 1 },
  copy: { flex: 1, minWidth: 56, gap: space.xs },
  compactCopy: { minWidth: 0 },
  arrivals: { maxWidth: '33%', alignItems: 'flex-end', gap: space.xs },
  countdown: { textAlign: 'right', fontVariant: ['tabular-nums'] },
  etaStatus: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: space.sm, gap: space.xs },
  action: {
    minHeight: touchTarget, maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: space.xs,
    paddingHorizontal: space.sm, paddingVertical: space.xs, borderRadius: radius.control, backgroundColor: colors.tint,
  },
  actionLabel: { flexShrink: 1 },
  disabled: { opacity: 0.5 },
  pressed: { backgroundColor: colors.pressed },
});
