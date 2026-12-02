import { Pressable, StyleSheet, View } from 'react-native';
import { AppText, Icon } from '@/components/ui';
import { useLanguage } from '@/language';
import { formatHongKongTime } from '@/next-train-time';
import { colors, radius, space, touchTarget } from '@/theme';
import { useTramEta } from '@/tram-eta-hooks';
import { tramEtaPreviewEnabled } from '@/tram-feature';
import { tramEtaDestinations, type TramEtaTarget } from '@/tram-eta-mapping';
import { resolveTramDestination } from '@/tram-realtime-data';

type ArrivalContext = 'stop' | 'route';

function StopArrivals({ target, context }: { target: TramEtaTarget; context: ArrivalContext }) {
  const { copy: { tram }, locale } = useLanguage();
  const labels = tram.eta;
  const { result, loading, refresh } = useTramEta(target);
  const status = result?.status;
  const message = loading ? labels.loading : status === 'stale' ? labels.stale : status === 'unreliable' ? labels.unreliable
    : result?.reason === 'timeout' ? labels.timeout : result?.reason === 'rateLimited' ? labels.rateLimited
      : status === 'noForecast' ? labels.noForecast : status && status !== 'ready' ? labels.unavailable : undefined;
  const showStaleSummary = status === 'stale' && !loading;
  const receivedDay = result ? formatHongKongTime(result.receivedAt).slice(0, 10) : '';
  const time = (at: number) => {
    const text = formatHongKongTime(at);
    return text.slice(0, 10) === receivedDay ? text.slice(11) : text;
  };
  // Identity belongs to the source forecast, not its rounded minute value or list position.
  // Identical source records still get separate occurrence keys; these are not vehicle IDs.
  const occurrences = new Map<string, number>();
  return <View style={styles.panel}>
    <View style={styles.heading}>
      <View style={styles.copy}>
        <AppText variant="title" accessibilityRole="header">{context === 'stop' ? labels.stopTitle : labels.title}</AppText>
        <AppText variant="detail">{labels.stopCode(target.locCode)} · {target.direction === 'eastbound' ? tram.eastbound : tram.westbound}</AppText>
      </View>
      <Pressable onPress={refresh} disabled={loading} accessibilityRole="button" accessibilityLabel={labels.refresh}
        accessibilityState={{ disabled: loading, busy: loading }} style={styles.refresh}>
        <Icon name="arrow.clockwise" size={18} color={loading ? colors.muted : colors.primary} />
      </Pressable>
    </View>
    {context === 'route' && <AppText variant="caption" tone="muted">{labels.scope}</AppText>}
    {message && <AppText variant="detail" tone="muted" accessibilityLiveRegion="polite">{message}</AppText>}
    {!!result?.entries.length && <View>{result.entries.map((entry, i) => {
      const identity = JSON.stringify([entry.sourceType, entry.destinationCode ?? entry.destination, entry.arrivalAt, entry.scheduledDepartureAt]);
      const occurrence = occurrences.get(identity) ?? 0;
      occurrences.set(identity, occurrence + 1);
      const destination = entry.destinationCode && resolveTramDestination(entry.destinationCode, tramEtaDestinations);
      const name = destination ? destination.name[locale] : entry.destination;
      const outdated = status === 'stale' || status === 'unreliable' || entry.status === 'stale';
      const emphasize = !outdated && (entry.status === 'live' || entry.status === 'due');
      const text = outdated ? labels.stale : entry.status === 'live' ? labels.minutes(entry.minutes!)
        : entry.status === 'due' ? labels.due : entry.status === 'arrived' ? labels.arrived
          : entry.status === 'scheduledDeparture' ? `${labels.scheduled} ${time(entry.scheduledDepartureAt!)}` : labels.unreliable;
      const destinationText = name ? tram.towards(name) : labels.unreliable;
      const rowStatus = entry.status === 'unreliable' ? labels.unreliable : labels.stale;
      return <View key={`${identity}:${occurrence}`} style={[styles.row, i > 0 && styles.divider,
        i === 0 && styles.firstPrediction, i === result.entries.length - 1 && styles.lastPrediction]} accessible
        accessibilityLabel={showStaleSummary ? `${destinationText} · ${rowStatus}` : undefined}>
        <AppText variant="body" style={styles.copy}>{destinationText}</AppText>
        <AppText variant={emphasize ? 'title' : 'detail'} tone={emphasize ? 'primary' : 'muted'} style={styles.time}>{showStaleSummary ? '—' : text}</AppText>
      </View>;
    })}</View>}
    {result && result.entries.length > 0 && <AppText variant="caption" tone="muted">{labels.received(time(result.receivedAt))} · {locale === 'en' ? 'Hong Kong time' : '香港時間'}</AppText>}
    <AppText variant="caption" tone="muted">{labels.source} · {labels.reference}</AppText>
  </View>;
}
export function TramArrivals({ targets, context }: { targets: readonly TramEtaTarget[]; context: ArrivalContext }) {
  const { copy: { tram } } = useLanguage();
  if (!tramEtaPreviewEnabled) return null;
  if (!targets.length) return <AppText variant="detail" tone="muted">{tram.eta.unsupported}</AppText>;
  // Each independently verified binding has its own identity. Never select the first bucket implicitly.
  return <View style={styles.group}>{targets.map(target => <StopArrivals key={target.key} target={target} context={context} />)}</View>;
}
const styles = StyleSheet.create({
  group: { gap: space.md },
  panel: { gap: space.xs, padding: space.lg, borderRadius: radius.card, backgroundColor: colors.surface,
    borderColor: colors.border, borderWidth: StyleSheet.hairlineWidth },
  heading: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  copy: { flex: 1, minWidth: 0 },
  refresh: { minWidth: touchTarget, minHeight: touchTarget, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'flex-start', flexWrap: 'wrap', gap: space.sm, paddingVertical: space.xs },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  firstPrediction: { paddingTop: 0 },
  lastPrediction: { paddingBottom: 0 },
  time: { flexShrink: 1, textAlign: 'right' },
});
