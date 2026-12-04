import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui';
import { useLanguage } from '@/language';
import type { NearbyLocationIssue } from '@/nearby-bus-location';
import { colors, radius, space, touchTarget } from '@/theme';

export function NearbyLocationFeedback({ slow, issue, locating = true, onRetry, onChoose, onSettings }: {
  slow: boolean; locating?: boolean; issue?: NearbyLocationIssue; onRetry: () => void; onChoose: () => void; onSettings?: () => void;
}) {
  const { copy } = useLanguage();
  const labels = copy.location;
  const pending = locating && !issue;
  return <View style={styles.status} accessibilityLiveRegion="polite">
    {pending && <ActivityIndicator color={colors.primary} />}
    <AppText variant="detail" tone="muted" accessibilityRole={issue ? 'alert' : undefined}>
      {!pending ? labels.unavailable : slow ? labels.slow : labels.finding}
    </AppText>
    {issue && <AppText variant="caption" tone="muted">{copy.nearbyBus.issues[issue]}</AppText>}
    <View style={styles.actions}>
      {!pending && <Pressable accessibilityRole="button" onPress={onRetry} style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
        <AppText variant="detail" tone="primary" style={styles.actionText}>{labels.retry}</AppText>
      </Pressable>}
      <Pressable accessibilityRole="button" onPress={onChoose} style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
        <AppText variant="detail" tone="primary" style={styles.actionText}>{labels.choose}</AppText>
      </Pressable>
      {issue === 'blocked' && onSettings && <Pressable accessibilityRole="button" onPress={onSettings} style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
        <AppText variant="detail" tone="primary" style={styles.actionText}>{copy.transport.openSettings}</AppText>
      </Pressable>}
    </View>
  </View>;
}
const styles = StyleSheet.create({
  status: { padding: space.lg, gap: space.sm, alignItems: 'center', maxWidth: '100%' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.sm },
  actionText: { flexShrink: 1 },
  pressed: { backgroundColor: colors.pressed },
  action: { minWidth: touchTarget, minHeight: touchTarget, maxWidth: '100%', justifyContent: 'center',
    paddingHorizontal: space.md, borderRadius: radius.control, backgroundColor: colors.tint },
});
