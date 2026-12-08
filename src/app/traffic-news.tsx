import { useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, Linking, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText, Filters, Icon } from '@/components/ui';
import { useLanguage } from '@/language';
import { formatHongKongTime } from '@/next-train-time';
import { readNearbyNewsReference } from '@/nearby-transit-results';
import { useTrafficNews } from '@/traffic-news-hooks';
import { trafficNewsStore } from '@/traffic-news-store';
import { filterTrafficNews, trafficText, type TrafficNews } from '@/traffic-news';
import { colors, homeLayout, radius, space, touchTarget } from '@/theme';

export default function TrafficNewsScreen() {
  const { copy, locale } = useLanguage(), text = copy.trafficNews;
  const { state, fresh, focused, refresh, active } = useTrafficNews();
  const [query, setQuery] = useState('');
  const [nearby, setNearby] = useState<'all' | 'nearby'>('all');
  const reference = readNearbyNewsReference(state.now.wall);
  const messages = state.snapshot?.messages;
  const rows = useMemo(() => filterTrafficNews(messages ?? [], query, reference?.point, nearby === 'nearby'), [messages, query, reference, nearby]);
  useEffect(() => {
    if (focused && fresh && !state.failure && !state.loading) void trafficNewsStore.markPresented(rows);
  }, [focused, fresh, rows, state.failure, state.loading, state.readReady]);
  const official = `https://www.td.gov.hk/${locale === 'en' ? 'en' : 'tc'}/special_news/spnews.htm`;
  const updated = state.snapshot && formatHongKongTime(state.snapshot.clock.wall);
  return <SafeAreaView edges={['left', 'right', 'bottom']} style={styles.screen}>
    <FlatList data={nearby === 'nearby' && !reference ? [] : rows} keyExtractor={message => message.key} keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.list} refreshing={state.loading} onRefresh={() => { void refresh(); }}
      renderItem={({ item }) => <TrafficNewsCard message={item} />}
      ListHeaderComponent={<View style={styles.header}>
        <View style={styles.row}>
          <AppText variant="homeCardTitle" style={styles.grow}>{fresh ? text.count(active.length) : text.title}</AppText>
          <Pressable accessibilityRole="button" accessibilityState={{ busy: state.loading, disabled: state.loading }} disabled={state.loading}
            onPress={() => { void refresh(); }} style={styles.action}>
            <Icon name="arrow.clockwise" size={16} /><AppText variant="detail" tone="primary">{state.loading ? text.refreshing : text.refresh}</AppText>
          </Pressable>
        </View>
        <TextInput value={query} onChangeText={setQuery} accessibilityLabel={text.search} placeholder={text.search}
          placeholderTextColor={colors.muted} style={styles.search} clearButtonMode="while-editing" />
        <Filters options={[[ 'all', text.all ], [ 'nearby', text.nearby ]]} selected={nearby} onSelect={setNearby} />
        {nearby === 'nearby' && <AppText variant="caption" tone="muted">{reference
          ? text.reference(reference.kind === 'landmark' ? copy.nearbyBus.landmarks[reference.landmark] : text.currentLocation) : text.noPosition}</AppText>}
        <AppText variant="caption" tone="muted">{text.missingPoints}</AppText>
        {!state.snapshot && !state.failure && <AppText variant="detail" accessibilityLiveRegion="polite">{text.loading}</AppText>}
        {!!state.failure && <AppText variant="detail" tone="error" accessibilityRole="alert">{fresh && updated ? text.cached(updated) : text.failed}</AppText>}
        {state.snapshot && !fresh && <AppText variant="detail" tone="error" accessibilityRole="alert">{text.expired}</AppText>}
        {!!updated && <AppText variant="caption" tone="muted">{text.checked(updated)}</AppText>}
        {fresh && !state.failure && active.length === 0 && !messages?.some(message => message.status === 'UNKNOWN')
          && <AppText variant="detail">{text.empty}</AppText>}
        {messages?.some(message => message.status === 'CLOSED') && <AppText variant="caption" tone="muted">{text.closedNote}</AppText>}
        {messages?.some(message => message.status === 'UNKNOWN') && <AppText variant="caption" tone="muted">{text.unknownNote}</AppText>}
        {state.readFailure && <AppText variant="caption" tone="error">{text.readFailed}</AppText>}
      </View>}
      ListEmptyComponent={fresh && messages?.length && (nearby !== 'nearby' || reference) ? <AppText variant="detail" tone="muted">{text.noMatches}</AppText> : undefined}
      ListFooterComponent={<View style={styles.footer}>
        <Pressable accessibilityRole="link" onPress={() => { void Linking.openURL(official).catch(() => Alert.alert(text.linkFailed)); }} style={styles.action}>
          <AppText variant="detail" tone="primary" style={styles.shrink}>{text.official}</AppText><Icon name="arrow.up.right" size={14} />
        </Pressable>
        <AppText variant="caption" tone="muted">{text.source}</AppText>
        <AppText variant="caption" tone="muted">{text.credit}</AppText>
      </View>} />
  </SafeAreaView>;
}
export function TrafficNewsCard({ message }: { message: TrafficNews }) {
  const { copy, locale } = useLanguage(), text = copy.trafficNews;
  const [expandedVersion, setExpanded] = useState<string>();
  const expanded = expandedVersion === message.version;
  const content = trafficText(message.content, locale);
  const officialStatus = message.status === 'UNKNOWN'
    ? [text.statuses.UNKNOWN, message.officialStatus.zh, message.officialStatus.en].filter(Boolean).join(' · ')
    : trafficText(message.officialStatus, locale) || text.statuses[message.status];
  const place = [message.district, message.location, message.direction, message.near, message.between].map(pair => trafficText(pair, locale)).filter(Boolean).join(' · ');
  return <View style={styles.card}>
    <Pressable accessibilityRole="button" accessibilityState={{ expanded }} accessibilityHint={expanded ? text.collapse : text.expand}
      onPress={() => setExpanded(expanded ? undefined : message.version)} style={styles.message}>
      <View style={styles.row}>
        <AppText variant="homeCardTitle" style={styles.grow}>{[trafficText(message.heading, locale), trafficText(message.detail, locale)].filter(Boolean).join(' · ')}</AppText>
        <Icon name={expanded ? 'chevron.up' : 'chevron.down'} size={13} />
      </View>
      <AppText variant="caption" tone="primary">{text.status(officialStatus)}</AppText>
      {!!place && <AppText variant="caption" tone="muted">{place}</AppText>}
      <AppText variant="detail" numberOfLines={expanded ? undefined : 3}>{content}</AppText>
      <AppText variant="caption" tone="muted">{text.announced(formatHongKongTime(message.announcedAt))}</AppText>
    </Pressable>
    {!!message.point && <Pressable accessibilityRole="link" onPress={() => {
      const point = message.point!;
      void Linking.openURL(`https://maps.apple.com/?ll=${point.latitude},${point.longitude}&q=${encodeURIComponent(trafficText(message.location, locale) || text.title)}`)
        .catch(() => Alert.alert(text.mapFailed));
    }} style={styles.action}><Icon name="map" size={16} /><AppText variant="detail" tone="primary">{text.map}</AppText></Pressable>}
  </View>;
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  list: { padding: homeLayout.gutter, gap: space.sm, paddingBottom: space.section },
  header: { gap: space.sm, marginBottom: space.sm }, footer: { gap: space.sm, marginTop: space.md },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  grow: { flex: 1, minWidth: 0, flexShrink: 1 }, shrink: { flexShrink: 1 },
  search: { minHeight: touchTarget, padding: space.sm, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, borderRadius: radius.control, color: colors.text, backgroundColor: colors.surface, fontSize: 17 },
  card: { borderRadius: radius.card, backgroundColor: colors.surface, padding: space.md, gap: space.xs },
  message: { gap: space.xs, minHeight: touchTarget },
  action: { minHeight: touchTarget, minWidth: touchTarget, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: space.xs },
});
