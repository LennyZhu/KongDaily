import { useHomeTransitRouter } from '@/home-transit-intent';
import { Keyboard, Pressable, StyleSheet, View } from 'react-native';

import { compactRoute, NearbyRouteSummary } from '@/components/nearby-route-summary';
import { AppText, Icon } from '@/components/ui';
import { useLanguage } from '@/language';
import { findLightRailStop, type LightRailEntry, type LightRailPattern, type LightRailStop } from '@/light-rail-static';
import { railwayDirection } from '@/railway-directions';
import { colors, radius, space, touchTarget } from '@/theme';

export function lightRailEndpoints(pattern: LightRailPattern, locale: 'zh-HK' | 'en') {
  const first = findLightRailStop(pattern.visits[0]?.stopId);
  const last = findLightRailStop(pattern.visits.at(-1)?.stopId);
  if (first && last) return locale === 'en' ? `${first.en} → ${last.en}` : `${first.zh} → ${last.zh}`;
}

export function LightRailEntryRow({ entry, sequence, nearby, selected, routeId, directionId }: {
  entry: LightRailEntry; sequence?: number; selected?: boolean; nearby?: { boarding: LightRailStop; distance: string; range: string; entrance: boolean; forecast?: React.ReactNode }; routeId?: string; directionId?: string;
}) {
  const { copy, locale } = useLanguage();
  const router = useHomeTransitRouter();
  const labels = copy.lightRail;
  const isRoute = entry.kind === 'light-rail-route';
  const title = isRoute ? labels.route(entry.id) : locale === 'en' ? entry.en : entry.zh;
  const detail = isRoute ? (entry.circular ? labels.circular : lightRailEndpoints(entry.patterns[0], locale))
    : locale === 'en' ? entry.zh : entry.en;
  const reverse = nearby && isRoute && !entry.circular && entry.patterns.some(pattern =>
    pattern.visits[0]?.stopId === entry.patterns[0].visits.at(-1)?.stopId &&
    pattern.visits.at(-1)?.stopId === entry.patterns[0].visits[0]?.stopId);
  const direction = !isRoute && routeId ? railwayDirection({ mode: 'light_rail', lineId: routeId, stationId: entry.id, directionId }) : undefined;

  return (
    <Pressable accessibilityRole="button" accessibilityState={selected ? { selected: true } : undefined} onPress={() => {
      Keyboard.dismiss();
      router.push({ pathname: '/light-rail/[kind]', params: {
        kind: isRoute ? 'route' : 'stop', id: entry.id,
        ...(isRoute && nearby ? { boardingStop: nearby.boarding.id } : {}),
        ...(!isRoute && routeId && entry.routes.includes(routeId) ? { route: routeId } : {}),
        ...(direction ? { direction: direction.id } : {}),
      } });
    }} style={({ pressed }) => [styles.row, selected && styles.selected, nearby && isRoute && compactRoute, pressed && styles.pressed]}>
      {sequence === undefined
        ? <Icon name={isRoute ? 'train.side.front.car' : 'mappin'} size={18} />
        : <AppText variant="caption" tone="primary">{sequence}</AppText>}
      <View style={styles.copy}>
        {nearby && isRoute ? <NearbyRouteSummary title={title} subtitle={reverse ? detail?.replace('→', '↔') : detail}
          boarding={locale === 'en' ? nearby.boarding.en : nearby.boarding.zh} distance={nearby.range} entrance={nearby.entrance}
          spoken={copy.transport.boardingAt(locale === 'en' ? nearby.boarding.en : nearby.boarding.zh) + ' · ' + nearby.distance} /> : <>
          <AppText variant="caption" tone="primary">{isRoute ? labels.routeType : labels.stopType}</AppText>
          <AppText variant="homeCardTitle">{title}</AppText>
          {!!detail && <AppText variant="detail" tone="muted">{detail}</AppText>}
          {!isRoute && <AppText variant="detail" tone="muted">{labels.servedBy(entry.routes.join(' · '))}</AppText>}
          {nearby && <AppText variant="caption" tone="primary">{nearby.distance}</AppText>}
        </>}
        {nearby?.forecast}
      </View>
      <Icon name="chevron.right" color={colors.muted} size={13} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: touchTarget, padding: space.md, flexDirection: 'row', alignItems: 'center', gap: space.sm,
    backgroundColor: colors.surface, borderRadius: radius.media,
    borderColor: colors.border, borderWidth: StyleSheet.hairlineWidth,
  },
  copy: { flex: 1, minWidth: 0, gap: space.xs },
  selected: { backgroundColor: colors.tint, borderColor: colors.primary },
  pressed: { opacity: 0.76 },
});
