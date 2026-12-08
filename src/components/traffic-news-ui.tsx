import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppText, Icon } from '@/components/ui';
import { useLanguage } from '@/language';
import { useTrafficNews } from '@/traffic-news-hooks';
import type { TrafficNewsState } from '@/traffic-news-store';
import type { TrafficNews } from '@/traffic-news';
import { formatHongKongTime } from '@/next-train-time';
import { colors, radius, space, touchTarget } from '@/theme';

export function HomeTrafficNews() {
  const { state, unread } = useTrafficNews();
  return <HomeTrafficNewsContent state={state} unread={unread} />;
}
export function HomeTrafficNewsContent({ state, unread }: { state: TrafficNewsState; unread: readonly TrafficNews[] }) {
  const { copy } = useLanguage(), text = copy.trafficNews;
  const router = useRouter();
  if (!unread.length || !state.snapshot) return null;
  const cached = state.failure ? text.cached(formatHongKongTime(state.snapshot.clock.wall)) : undefined;
  return <Pressable accessibilityRole="button" accessibilityLabel={[text.title, text.newAlerts(unread.length), cached].filter(Boolean).join(' · ')}
    onPress={() => router.push('/traffic-news')} style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
    <View style={styles.row}>
      <Icon name="megaphone" size={18} />
      <View style={styles.heading}>
        <AppText variant="detail" style={styles.title}>{text.title}</AppText>
        <AppText variant="caption" tone="primary" style={styles.count}>{unread.length}</AppText>
        {!!cached && <AppText variant="tab" tone="error" style={styles.count}>{text.cachedShort}</AppText>}
      </View>
      <Icon name="chevron.right" size={13} />
    </View>
  </Pressable>;
}
export function TrafficNewsShortcut() {
  const { active } = useTrafficNews();
  const { copy } = useLanguage(), text = copy.trafficNews;
  const router = useRouter();
  return <Pressable accessibilityRole="button" accessibilityLabel={`${text.title}${active.length ? ' · ' + text.count(active.length) : ''}`}
    onPress={() => router.push('/traffic-news')} style={({ pressed }) => [styles.shortcut, pressed && styles.pressed]}>
    <Icon name="megaphone" size={20} />
    {active.length > 0 && <AppText variant="caption" tone="primary">{active.length}</AppText>}
  </Pressable>;
}
const styles = StyleSheet.create({
  card: { minHeight: touchTarget, justifyContent: 'center', padding: space.sm, backgroundColor: colors.surface, borderRadius: radius.control, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  heading: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.xs },
  title: { flexBasis: 0, flexGrow: 1, flexShrink: 1, minWidth: 120, fontWeight: '700' },
  count: { flexShrink: 1, maxWidth: '100%' },
  shortcut: { minHeight: touchTarget, minWidth: touchTarget, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.xs },
  pressed: { opacity: 0.72 },
});
