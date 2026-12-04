import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, View } from 'react-native';

import { AppText, EmptyState, Filters, Icon, PageHeading, Screen } from '@/components/ui';
import { tramRouteHref, tramStopHref } from '@/global-search-navigation';
import { useLanguage } from '@/language';
import { colors, radius, space, touchTarget } from '@/theme';
import { tramDirectionLabel } from '@/tram-direction';
import { TramFavoriteAction, TramStopFavoriteActions } from '@/components/tram-favorite-action';
import { tramFavoriteForVisit } from '@/tram-favorite-identity';
import { useHomeTransitRouter } from '@/home-transit-intent';
import { TramArrivals } from '@/components/tram-arrivals';
import { tramEtaTargets, tramEtaVisit } from '@/tram-eta-mapping';
import { tramEtaEnabled, tramFeatureEnabled } from '@/tram-feature';
import {
  getTramRoute, getTramStop, getTramStopServiceStatus, getTramVisitsForStop, getTramBoardingVisitsForStop, tramNoticeAttribution, tramSource,
  type TramDirection, type TramRoute, type TramStop, type TramStopServiceStatus, type TramVisit,
} from '@/tram-static';

function parseId(value: unknown) {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) return undefined;
  const id = Number(value);
  return Number.isSafeInteger(id) ? id : undefined;
}

function OfficialLink({ label, url, mapLink = false }: { label: string; url: string; mapLink?: boolean }) {
  const { copy } = useLanguage();
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={mapLink ? label : undefined}
      accessibilityHint={copy.compliance.externalLink} style={[styles.action, mapLink && styles.mapAction]}
      onPress={() => { void Linking.openURL(url).catch(() => Alert.alert(copy.compliance.linkFailed)); }}>
      <Icon name={mapLink ? 'mappin' : 'arrow.up.right'} size={14} />
      <AppText variant="detail" tone="primary" style={styles.fit}>{label}</AppText>
      {mapLink && <Icon name="arrow.up.right" size={12} />}
    </Pressable>
  );
}

function SourceCard({ serviceLink }: { serviceLink?: { label: string; url: string } }) {
  const { copy: { tram }, locale } = useLanguage();
  return (
    <View style={styles.panel}>
      <AppText variant="title" accessibilityRole="header">{tram.source}</AppText>
      <AppText variant="detail" tone="muted">{tram.dataDate(tramSource.sourceUpdatedAt.slice(0, 10))}</AppText>
      <AppText variant="detail" tone="muted">{tramEtaEnabled ? tram.eta.staticNote : tram.staticStopNote}</AppText>
      <OfficialLink label={tramSource.attribution[locale]} url={tramSource.dataset} />
      {serviceLink && <OfficialLink {...serviceLink} />}
    </View>
  );
}

function StopNames({ stop }: { stop: TramStop }) {
  const { locale } = useLanguage();
  return (
    <>
      <AppText variant="homeCardTitle">{stop.localizedStopNames[locale]}</AppText>
      <AppText variant="detail" tone="muted">{stop.localizedStopNames[locale === 'en' ? 'zh-HK' : 'en']}</AppText>
    </>
  );
}

function ServiceNotice({ status, title }: { status: TramStopServiceStatus; title?: string }) {
  const { copy: { tram }, locale } = useLanguage();
  const closed = status.serviceStatus === 'temporarily_closed';
  return (
    <View style={styles.panel}>
      <AppText variant="title" tone={closed ? 'error' : 'text'} accessibilityRole={closed ? 'alert' : undefined}>
        {title ?? tram.status[status.serviceStatus]}
      </AppText>
      {status.notice && <>
        <AppText variant="detail">{status.notice.description[locale]}</AppText>
        <AppText variant="caption" tone="muted">{tramNoticeAttribution[locale]} · {tram.checkedOn(status.notice.checkedOn)}</AppText>
        <OfficialLink label={tram.officialNotice} url={status.notice.url} />
      </>}
    </View>
  );
}

function TramRouteDetail({ route, initialDirection, selectedVisit }: {
  route: TramRoute; initialDirection: TramDirection; selectedVisit?: TramVisit;
}) {
  const { copy: { tram }, locale } = useLanguage();
  const router = useHomeTransitRouter();
  const plainRouter = useRouter();
  const [direction, setDirection] = useState(initialDirection);
  const { visits } = direction;
  const selected = selectedVisit?.directionId === direction.directionId ? selectedVisit : undefined;
  const favorite = selected && tramFavoriteForVisit(selected);
  const selectedEta = selected && tramEtaEnabled ? tramEtaVisit(selected) : undefined;
  const closed = [...new Set(visits.map(({ stopId }) => stopId))].flatMap((stopId) => {
    const status = getTramStopServiceStatus(stopId);
    return status?.serviceStatus === 'temporarily_closed' ? [{ stopId, status }] : [];
  });

  return (
    <Screen hasHeader>
      <View style={styles.section}>
        <View style={styles.routeHeading}>
          <AppText variant="display" accessibilityRole="header">{route.localizedRouteNames[locale]}</AppText>
          <AppText variant="detail" tone="muted">{route.localizedRouteNames[locale === 'en' ? 'zh-HK' : 'en']}</AppText>
        </View>
        <Filters options={route.directions.map((bound) => [String(bound.directionId), tramDirectionLabel(bound, tram, locale)] as const)}
          selected={String(direction.directionId)} onSelect={(id) => {
            const bound = route.directions.find(({ directionId }) => String(directionId) === id);
            if (bound) setDirection(bound);
          }} />
        <View style={styles.panel}>
          <AppText variant="caption" tone="muted">{tram.from}</AppText>
          <AppText variant="title">{visits[0].stop.localizedStopNames[locale]}</AppText>
          <AppText variant="caption" tone="muted">{tram.to}</AppText>
          <AppText variant="title">{visits[visits.length - 1].stop.localizedStopNames[locale]}</AppText>
        </View>
      </View>
      {closed.map(({ stopId, status }) => <ServiceNotice key={stopId} status={status}
        title={stopId === 99313 ? tram.shekTongTsuiClosure : undefined} />)}
      {selected && <View style={[styles.panel, styles.selected]}>
        {favorite ? <TramFavoriteAction favorite={favorite} stop={selected.stop} leading={
          <AppText variant="detail" tone="primary" style={styles.selectedLabel}>{tram.chosenStop} · {selected.stopSequence}</AppText>
        } /> : <AppText variant="detail" tone="primary">{tram.chosenStop} · {selected.stopSequence}</AppText>}
        <StopNames stop={selected.stop} />
      </View>}
      {selected && tramEtaEnabled && <TramArrivals key={selected.key} targets={selectedEta ? [selectedEta] : []} context="route" />}
      <View style={styles.section}>
        <AppText variant="homeHeading" accessibilityRole="header">{tram.sequence}</AppText>
        <View style={styles.list}>
          {visits.map(({ key, stop, stopId, stopSequence, pickDrop }, index) => {
            const state = getTramStopServiceStatus(stopId)?.serviceStatus ?? 'unknown';
            return (
              <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected: key === selected?.key }}
                style={({ pressed }) => [styles.row, index > 0 && styles.divider, key === selected?.key && styles.selected, pressed && styles.pressed]}
                onPress={() => (pickDrop === 1 || state === 'temporarily_closed' ? plainRouter : router).push(tramStopHref(stopId))}>
                <AppText variant="detail" tone="muted" style={styles.order}>{stopSequence}</AppText>
                <View style={styles.rowCopy}>
                  <StopNames stop={stop} />
                  {state === 'temporarily_closed' && <AppText variant="caption" tone="error">{tram.status.temporarily_closed}</AppText>}
                  {state !== 'temporarily_closed' && pickDrop !== 3
                    && <AppText variant="caption" tone="muted">{tram.pickDrop[pickDrop]}</AppText>}
                </View>
                <Icon name="chevron.right" size={13} color={colors.muted} />
              </Pressable>
            );
          })}
        </View>
      </View>
      <SourceCard />
    </Screen>
  );
}

function TramStopDetail({ stop }: { stop: TramStop }) {
  const { copy: { tram }, locale } = useLanguage();
  const router = useHomeTransitRouter();
  const plainRouter = useRouter();
  const status = getTramStopServiceStatus(stop.stopId) ?? { serviceStatus: 'unknown' };
  const serviceLink = status.serviceStatus === 'active' && status.notice ? {
    label: stop.stopId === 99313 ? tram.serviceResumptionNotice : tram.officialNotice,
    url: status.notice.url,
  } : undefined;
  const boarding = status.serviceStatus === 'temporarily_closed' ? [] : getTramBoardingVisitsForStop(stop.stopId);
  const otherVisits = getTramVisitsForStop(stop.stopId).filter((visit) => !boarding.includes(visit));
  function visitRows(visits: readonly TramVisit[]) {
    return visits.map((visit, index) => {
      const route = getTramRoute(visit.routeId);
      const direction = route?.directions.find(({ directionId }) => directionId === visit.directionId);
      if (!route || !direction) return null;
      const terminus = direction.visits[direction.visits.length - 1].stop.localizedStopNames[locale];
      const canBoard = boarding.includes(visit);
      const affected = [direction.routeTermini.fromStopId, direction.routeTermini.toStopId]
        .some((id) => getTramStopServiceStatus(id)?.serviceStatus === 'temporarily_closed');
      return (
        <Pressable key={visit.key} accessibilityRole="button"
          accessibilityLabel={`${canBoard ? tram.boardingRoutes : tram.visitInformation} · ${route.localizedRouteNames[locale]} · ${tramDirectionLabel(direction, tram, locale)} · ${tram.towards(terminus)} · ${status.serviceStatus === 'temporarily_closed' ? tram.closedBoarding : tram.pickDrop[visit.pickDrop]}${affected ? ` · ${tram.affectedTerminus}` : ''}`}
          onPress={() => (canBoard ? router : plainRouter).push(tramRouteHref(route.routeId, visit))}
          style={({ pressed }) => [styles.row, index > 0 && styles.divider, pressed && styles.pressed]}>
          <View style={styles.rowCopy}>
            <AppText variant="homeCardTitle">{route.localizedRouteNames[locale]}</AppText>
            <AppText variant="detail">{tramDirectionLabel(direction, tram, locale)} · {tram.towards(terminus)}</AppText>
            <AppText variant="caption" tone="muted">{canBoard ? tram.pickDrop[visit.pickDrop]
              : status.serviceStatus === 'temporarily_closed' ? tram.viewVisit : `${tram.pickDrop[visit.pickDrop]} · ${tram.viewVisit}`}</AppText>
            {affected && <AppText variant="caption" tone="muted">{tram.affectedTerminus}</AppText>}
          </View>
          <Icon name="chevron.right" size={13} color={colors.muted} />
        </Pressable>
      );
    });
  }
  return (
    <Screen hasHeader>
      <View style={styles.stopIntro}>
        <PageHeading title={stop.localizedStopNames[locale]} description={stop.localizedStopNames[locale === 'en' ? 'zh-HK' : 'en']} />
        <TramStopFavoriteActions stop={stop} mapAction={
          <OfficialLink mapLink label={tram.openMap} url={`https://maps.apple.com/?ll=${stop.latitude},${stop.longitude}&q=${encodeURIComponent(stop.localizedStopNames[locale])}`} />
        } />
        {status.serviceStatus === 'temporarily_closed' && <ServiceNotice status={status} />}
        {tramEtaEnabled && status.serviceStatus !== 'temporarily_closed' && <TramArrivals targets={tramEtaTargets(stop.stopId)} context="stop" />}
      </View>
      <View style={styles.section}>
        <AppText variant="homeHeading" accessibilityRole="header">{tram.boardingRoutes}</AppText>
        <View style={styles.list}>
          {boarding.length ? visitRows(boarding) : <AppText variant="detail" tone="muted" style={styles.empty}>
            {status.serviceStatus === 'temporarily_closed' ? tram.closedBoarding : tram.noBoarding}
          </AppText>}
        </View>
      </View>
      {otherVisits.length > 0 && <View style={styles.section}>
        <AppText variant="homeHeading" accessibilityRole="header">{tram.visitInformation}</AppText>
        <AppText variant="detail" tone="muted">{tram.notBoardingAdvice}</AppText>
        <View style={styles.list}>{visitRows(otherVisits)}</View>
      </View>}
      <SourceCard serviceLink={serviceLink} />
    </Screen>
  );
}

export default function TramScreen() {
  const params = useLocalSearchParams();
  const { copy: { tram } } = useLanguage();
  if (!tramFeatureEnabled) return <Screen hasHeader><EmptyState icon="tram" title={tram.notOpen} /></Screen>;
  const id = parseId(params.id);
  if (id !== undefined && params.kind === 'stop') {
    const stop = getTramStop(id);
    if (stop) return <TramStopDetail stop={stop} />;
  }
  if (id !== undefined && params.kind === 'route') {
    const route = getTramRoute(id);
    if (route) {
      const direction = route.directions.find(({ directionId }) => String(directionId) === params.directionId) ?? route.directions[0];
      const selected = String(direction.directionId) === params.directionId
        ? direction.visits.find(({ stopSequence, stopId }) => String(stopSequence) === params.stopSequence && String(stopId) === params.stopId)
        : undefined;
      return <TramRouteDetail key={`${id}:${direction.directionId}:${selected?.key ?? ''}`}
        route={route} initialDirection={direction} selectedVisit={selected} />;
    }
  }
  return <Screen hasHeader><EmptyState icon="tram" title={tram.unavailable} /></Screen>;
}

const styles = StyleSheet.create({
  stopIntro: { gap: space.sm },
  routeHeading: { gap: space.xs },
  section: { gap: space.md },
  panel: { gap: space.sm, padding: space.lg, borderRadius: radius.card, backgroundColor: colors.surface,
    borderColor: colors.border, borderWidth: StyleSheet.hairlineWidth },
  list: { borderRadius: radius.card, backgroundColor: colors.surface, borderColor: colors.border,
    borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  row: { minHeight: touchTarget, minWidth: touchTarget, flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md },
  rowCopy: { flex: 1, minWidth: 0, gap: space.xs },
  order: { minWidth: 24, fontVariant: ['tabular-nums'] },
  divider: { borderTopColor: colors.border, borderTopWidth: StyleSheet.hairlineWidth },
  pressed: { backgroundColor: colors.pressed },
  selected: { backgroundColor: colors.tint },
  action: { minHeight: touchTarget, minWidth: touchTarget, flexDirection: 'row', alignItems: 'center', gap: space.sm },
  mapAction: { marginStart: 'auto', maxWidth: '100%' },
  selectedLabel: { flexGrow: 1, flexShrink: 1 },
  fit: { flexShrink: 1 },
  empty: { padding: space.md },
});
