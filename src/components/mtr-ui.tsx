import { useHomeTransitRouter } from '@/home-transit-intent';
import { Keyboard, Pressable, StyleSheet, View } from 'react-native';

import { compactRoute, NearbyRouteSummary } from '@/components/nearby-route-summary';
import { AppText, Icon } from '@/components/ui';
import { useLanguage } from '@/language';
import { findMtrLine, mtrName, type MtrEntry, type MtrLineCode, type MtrStation } from '@/mtr-static';
import { railwayDirection } from '@/railway-directions';
import { colors, radius, space, touchTarget } from '@/theme';

export function MtrEntryRow({ entry, sequence, lineCode, directionId, nearby, selected }: {
  entry: MtrEntry; sequence?: number; lineCode?: MtrLineCode;
  directionId?: string; selected?: boolean;
  nearby?: { boarding: MtrStation; distance: string; range: string; entrance: boolean; forecast?: React.ReactNode };
}) {
  const { copy, locale } = useLanguage();
  const router = useHomeTransitRouter();
  const isLine = entry.kind === 'mtr-line';
  const alternateName = mtrName(entry, locale === 'en' ? 'zh-HK' : 'en');
  const lines = isLine ? [] : entry.memberships.flatMap(({ lineCode }) => {
    const line = findMtrLine(lineCode);
    return line ? [mtrName(line, locale)] : [];
  });
  const type = isLine ? copy.mtr.lineType : copy.mtr.stationType;
  const direction = !isLine && lineCode ? railwayDirection({ mode: 'mtr', lineId: lineCode, stationId: entry.id, directionId }) : undefined;

  return (
    <Pressable accessibilityRole="button" accessibilityState={selected ? { selected: true } : undefined} onPress={() => {
      Keyboard.dismiss();
      router.push({
        pathname: '/mtr/[kind]',
        params: { kind: isLine ? 'line' : 'station', code: entry.id, ...(!isLine && lineCode ? { line: lineCode } : {}),
          ...(isLine && nearby ? { boardingStation: nearby.boarding.id } : {}),
          ...(direction ? { direction: direction.id } : {}) },
      });
    }} style={({ pressed }) => [styles.row, selected && styles.selected, nearby && isLine && compactRoute, pressed && styles.pressed]}>
      {sequence === undefined
        ? <Icon name={isLine ? 'tram.fill.tunnel' : 'mappin'} size={18} />
        : <AppText variant="caption" tone="primary">{sequence}</AppText>}
      <View style={styles.copy}>
        {nearby && isLine ? <NearbyRouteSummary title={mtrName(entry, locale)} subtitle={entry.id}
          boarding={mtrName(nearby.boarding, locale)} distance={nearby.range} entrance={nearby.entrance}
          spoken={copy.transport.boardingAt(mtrName(nearby.boarding, locale)) + ' · ' + nearby.distance} /> : <>
          <AppText variant="caption" tone="primary">{type} · {entry.id}</AppText>
          <AppText variant="homeCardTitle">{mtrName(entry, locale)}</AppText>
          <AppText variant="detail" tone="muted">{alternateName}</AppText>
          {lines.length > 0 && <AppText variant="detail" tone="muted">{lines.join(' · ')}</AppText>}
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
