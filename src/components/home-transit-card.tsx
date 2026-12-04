import { useRouter, type Href } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';

import { savedBusStyles } from '@/components/saved-bus-ui';
import { AppText, Icon, type IconName } from '@/components/ui';
import { colors, radius, space, touchTarget } from '@/theme';

// Home presentation only. Each consumer keeps its existing ETA hook and detail identity.
export function HomeTransitCard({ href, icon, route, accessibilityLabel, children }: {
  href?: Href; icon: IconName; route?: string; accessibilityLabel?: string; children: ReactNode;
}) {
  const router = useRouter();
  return <Pressable accessibilityRole={href ? 'button' : undefined} accessibilityLabel={accessibilityLabel} disabled={!href}
    onPress={() => href && router.push(href)}
    style={({ pressed }) => [savedBusStyles.card, styles.card, pressed && styles.pressed]}>
    <View style={styles.leading}>
      <View style={styles.badge}><Icon name={icon} size={18} /></View>
      {route && <AppText variant="caption" tone="primary" style={styles.route}>{route}</AppText>}
    </View>
    <View style={styles.content}>{children}</View>
    {href && <Icon name="chevron.right" size={12} color={colors.muted} />}
  </Pressable>;
}

export function HomeTransitRow({ information, forecast, fitForecast = false }: {
  information: ReactNode; forecast?: ReactNode; fitForecast?: boolean;
}) {
  const { fontScale } = useWindowDimensions();
  return <View style={styles.row}>
    <View style={[styles.information, { flexBasis: 112 * fontScale }, fitForecast && styles.remainingInformation]}>{information}</View>
    {forecast && <View style={[styles.forecast, fitForecast ? styles.fittedForecast : { flexBasis: 88 * fontScale }]}>{forecast}</View>}
  </View>;
}

export const homeTransitStyles = StyleSheet.create({
  time: { textAlign: 'right', fontVariant: ['tabular-nums'] },
});

const styles = StyleSheet.create({
  card: { minHeight: touchTarget, padding: space.md, flexDirection: 'row', alignItems: 'center', gap: space.sm },
  leading: { minWidth: 32, maxWidth: '22%', flexShrink: 1, alignItems: 'center', gap: space.xs },
  badge: { width: 32, height: 32, borderRadius: radius.control, backgroundColor: colors.tint,
    alignItems: 'center', justifyContent: 'center' },
  route: { textAlign: 'center' },
  content: { flex: 1, minWidth: 0, gap: space.xs },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  information: { flexGrow: 2, flexShrink: 1, minWidth: 0, maxWidth: '100%', gap: space.xs },
  forecast: { flexGrow: 1, flexShrink: 1, minWidth: 0, maxWidth: '100%', alignItems: 'flex-end', gap: space.xs },
  // Railway opt-in: ETA keeps its intrinsic width; all remaining space goes to station information.
  remainingInformation: { flexGrow: 1, flexShrink: 0 },
  fittedForecast: { flexGrow: 0, flexShrink: 0, flexBasis: 'auto' },
  pressed: { backgroundColor: colors.pressed },
});
