import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { savedBusStyles } from '@/components/saved-bus-ui';
import { AppText, Icon } from '@/components/ui';
import { tramStopHref } from '@/global-search-navigation';
import { useHomeEtaRegistration, type RegisterHomeEtaRefresh } from '@/home-eta-refresh';
import { useLanguage } from '@/language';
import { formatHongKongTime } from '@/next-train-time';
import { colors, radius, space, touchTarget } from '@/theme';
import { useTramEta } from '@/tram-eta-hooks';
import { tramEtaDestinations, type TramEtaTarget } from '@/tram-eta-mapping';
import { tramFavoriteTarget, type TramFavorite } from '@/tram-favorite-identity';
import { tramEtaPreviewEnabled } from '@/tram-feature';
import { resolveTramDestination } from '@/tram-realtime-data';
import { getTramStop, getTramStopServiceStatus } from '@/tram-static';

function HomeTramArrivals({ target, registerRefresh }: {
  target: TramEtaTarget; registerRefresh: RegisterHomeEtaRefresh;
}) {
  const { copy: { tram: { towards, eta } }, locale } = useLanguage();
  const { result, loading, refresh } = useTramEta(target, { manualOnly: true });
  useHomeEtaRegistration(registerRefresh, refresh);
  const predictions = result?.status === 'ready' ? result.entries.filter(entry =>
    entry.status === 'live' || entry.status === 'due' || entry.status === 'arrived' || entry.status === 'scheduledDeparture').slice(0, 3) : [];
  if (!predictions.length) {
    const message = loading ? eta.loading : !result ? eta.pullToRefresh : result.status === 'stale' ? eta.stale
      : result.status === 'unreliable' ? eta.unreliable : result.reason === 'timeout' ? eta.timeout
        : result.reason === 'rateLimited' ? eta.rateLimited
          : result.status === 'ready' || result.status === 'noForecast' ? eta.noForecast : eta.unavailable;
    return <AppText variant="caption" tone="muted" accessibilityLiveRegion="polite">{message}</AppText>;
  }
  const occurrences = new Map<string, number>();
  return <View style={styles.arrivals}>{predictions.map(entry => {
    const identity = JSON.stringify([entry.sourceType, entry.destinationCode ?? entry.destination, entry.arrivalAt, entry.scheduledDepartureAt]);
    const occurrence = occurrences.get(identity) ?? 0;
    occurrences.set(identity, occurrence + 1);
    const destination = entry.destinationCode && resolveTramDestination(entry.destinationCode, tramEtaDestinations);
    const name = (destination ? destination.name[locale] : entry.destination) || eta.unreliable;
    let time: string;
    if (entry.status === 'scheduledDeparture') {
      const scheduled = formatHongKongTime(entry.scheduledDepartureAt!);
      const sameDay = scheduled.slice(0, 10) === formatHongKongTime(result!.receivedAt).slice(0, 10);
      time = `${eta.scheduled} ${sameDay ? scheduled.slice(11) : scheduled}`;
    } else time = entry.status === 'due' ? eta.due : entry.status === 'arrived' ? eta.arrived : eta.minutes(entry.minutes!);
    const realtime = entry.status === 'due' || entry.status === 'live';
    return <View key={`${identity}:${occurrence}`} style={styles.prediction} accessible>
      <AppText variant="detail" style={styles.destination}>{towards(name)}</AppText>
      <AppText variant={realtime ? 'homeCardTitle' : 'detail'} tone={entry.status === 'arrived' ? 'muted' : 'primary'} style={styles.time}>{time}</AppText>
    </View>;
  })}</View>;
}

export function HomeFavoriteTram({ favorite, registerRefresh }: {
  favorite: TramFavorite; registerRefresh: RegisterHomeEtaRefresh;
}) {
  const { copy, locale } = useLanguage();
  const { tram } = copy;
  const router = useRouter();
  const stop = getTramStop(favorite.stopId);
  const closed = getTramStopServiceStatus(favorite.stopId)?.serviceStatus === 'temporarily_closed';
  const bound = tramFavoriteTarget(favorite);
  const name = stop?.localizedStopNames[locale];
  const eastbound = bound?.direction === 'eastbound';
  const directionInName = locale === 'en'
    ? (eastbound ? /\beast[\s-]*bound\b/i : /\bwest[\s-]*bound\b/i).test(name ?? '')
    : (name ?? '').includes(eastbound ? tram.eastbound : tram.westbound);
  const direction = bound && !directionInName ? (eastbound ? tram.eastbound : tram.westbound) : undefined;
  const summary = bound ? [bound.locCode, direction].filter(Boolean).join(' · ') : tram.boardingStop;
  return <Pressable accessibilityRole={stop ? 'button' : undefined} disabled={!stop}
    onPress={() => router.push(tramStopHref(favorite.stopId))}
    style={({ pressed }) => [savedBusStyles.card, styles.card, pressed && styles.pressed]}>
    <View style={styles.heading}>
      <View style={styles.badge}><Icon name="tram" size={18} /></View>
      <View style={styles.copy}>
        <AppText variant="homeCardTitle">{name ?? tram.unavailable}</AppText>
        {stop && <AppText variant="caption" tone="muted">{copy.transport.modes.tram}{closed ? '' : ` · ${summary}`}</AppText>}
      </View>
      {stop && <View style={styles.chevron}><Icon name="chevron.right" size={12} color={colors.muted} /></View>}
    </View>
    {stop && <View style={styles.body}>{closed ? <AppText variant="detail" tone="error">{tram.status.temporarily_closed}</AppText>
      : tramEtaPreviewEnabled && bound ? <HomeTramArrivals target={bound} registerRefresh={registerRefresh} />
        : <AppText variant="caption" tone="muted">{tram.eta.homeUnsupported}</AppText>}</View>}
  </Pressable>;
}

const styles = StyleSheet.create({
  card: { minHeight: touchTarget, padding: space.md, gap: space.sm },
  heading: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  badge: { width: 32, height: 32, borderRadius: radius.control, backgroundColor: colors.tint, justifyContent: 'center', alignItems: 'center' },
  copy: { flex: 1, minWidth: 0 },
  chevron: { alignSelf: 'flex-start', marginTop: space.xs },
  body: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: space.sm },
  arrivals: { gap: space.xs },
  prediction: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', columnGap: space.sm },
  destination: { flexGrow: 1, flexShrink: 1 },
  time: { flexShrink: 1, textAlign: 'right', fontVariant: ['tabular-nums'] },
  pressed: { backgroundColor: colors.pressed },
});
