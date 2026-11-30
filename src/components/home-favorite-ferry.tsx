import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';

import { savedBusStyles } from '@/components/saved-bus-ui';
import { AppText, Icon } from '@/components/ui';
import type { FerryFavorite } from '@/ferry-favorites';
import { hkkfRouteHref } from '@/global-search-navigation';
import { hkkfDirection, hkkfPierDisplayName, hkkfRouteName } from '@/hkkf-data';
import { homeFerrySchedule } from '@/home-ferry-schedule';
import { hkkfTimetables } from '@/hkkf-timetable-cache';
import { useHkkfTimetableRecord } from '@/hkkf-timetable-hooks';
import { useLanguage } from '@/language';
import { colors, radius, space, touchTarget } from '@/theme';

export function HomeFavoriteFerry({ favorite, now }: { favorite: FerryFavorite; now: number }) {
  const { copy: { ferry }, locale } = useLanguage();
  const router = useRouter();
  const { width, fontScale } = useWindowDimensions();
  const stack = width < 360 || fontScale > 1.25;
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
  return (
    <Pressable accessibilityRole="button" onPress={() => router.push(href)}
      style={({ pressed }) => [savedBusStyles.card, styles.card, pressed && styles.pressed]}>
      <View style={[styles.summary, stack && styles.stack]}>
        <View style={styles.identity}>
          <View style={styles.badge}><Icon name="ferry" size={18} /></View>
          <View style={styles.copy}>
            <AppText variant="homeCardTitle">{route}</AppText>
            {!!to && <AppText variant="detail">{ferry.directionTo(to)}</AppText>}
            <AppText variant="caption" tone="muted">{ferry.from} · {from}</AppText>
          </View>
        </View>
        {next && <View style={[styles.schedule, stack && styles.stackedTime]}>
          <AppText variant="caption" tone="muted">{ferry.homeScheduled}</AppText>
          <AppText variant="title" tone="primary" style={styles.time}>{next.time}</AppText>
          <AppText variant="caption" tone="muted" style={styles.right}>{ferry.departureIn(Math.ceil((next.at - now) / 60_000))}</AppText>
        </View>}
        {!stack && <Icon name="chevron.right" size={12} color={colors.muted} />}
      </View>
      {!next && <AppText variant="detail" tone="muted">{status}</AppText>}
      {!!cached.issue && <AppText variant="caption" tone="muted">{ferry.scheduleUpdateFailed}</AppText>}
      {next?.lastSailing && <AppText variant="caption" tone="muted">{ferry.lastSailing}</AppText>}
      {routeId === 4 && <AppText variant="caption" tone="muted">{ferry.heiLingRestriction}</AppText>}
    </Pressable>
  );
}

export async function refreshHomeFerryTimetables(favorites: readonly FerryFavorite[], manual: boolean, signal?: AbortSignal) {
  await Promise.allSettled(favorites.map(({ routeId, directionId }) => hkkfTimetables.refresh(routeId, directionId, manual, signal)));
}

const styles = StyleSheet.create({
  card: { minHeight: touchTarget, padding: space.md, gap: space.xs },
  summary: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  stack: { flexDirection: 'column', alignItems: 'stretch' },
  identity: { flexGrow: 1, flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm, minWidth: 0 },
  badge: { width: 32, height: 32, borderRadius: radius.control, backgroundColor: colors.tint,
    justifyContent: 'center', alignItems: 'center' },
  copy: { flex: 1, minWidth: 0, gap: space.xs },
  schedule: { maxWidth: '48%', alignItems: 'flex-end', flexShrink: 0 },
  stackedTime: { maxWidth: '100%' },
  time: { textAlign: 'right', fontVariant: ['tabular-nums'] },
  right: { textAlign: 'right' },
  pressed: { backgroundColor: colors.pressed },
});
