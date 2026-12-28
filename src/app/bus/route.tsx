import { useBusTimetables } from '@/use-bus-timetables';
import { BusServiceHint, BusTimetableSheet } from '@/components/bus-timetable';
import { HomeTransitPinAction, useHomeTransitSave } from '@/components/home-transit-save';
import { useHomeTransitRouter } from '@/home-transit-intent';
import { useLocalSearchParams, useNavigation, useRoute } from 'expo-router';
import { useEffect, useMemo, useRef, useState, type Ref } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View, type ScrollViewInstance, type ViewInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { findBusRouteFamily } from '@/bus-data';
import { useBusEta } from '@/bus-eta-hooks';
import { describeEta, etaIsStale, etaOperatorName, readEtaTarget } from '@/bus-eta';
import { useBusStopFavorite } from '@/bus-favorite-hooks';
import { busStopEtaHref, describeBusVisit, type BusVisitSummary } from '@/bus-favorites';
import { busRouteMapHref } from '@/bus-route-map';
import { routePlaceName } from '@/bus-routes';
import { busDetailChoices, describeBusVariants, readBusVariantEvidence, transferBusBoarding,
  type BoardingTransfer, type BusVariantEvidence } from '@/bus-route-variants';
import { useRouteSequences, useRouteStopNames, type SequenceState } from '@/bus-stop-hooks';
import {
  routeStopKey, stopVisitKey,
  type RouteSequenceChoice, type RouteStop,
} from '@/bus-stops';
import { BusAction } from '@/components/bus-ui';
import { AppText, EmptyState, Icon, Screen } from '@/components/ui';
import { useLanguage } from '@/language';
import { useRouteStopRecommendation } from '@/route-stop-recommendation';
import { colors, homeLayout, radius, space, touchTarget } from '@/theme';
import { jointOperatorKey, jointRouteEvidence } from '@/bus-service-mapping';
import { mtrBusDeparture } from '@/mtr-bus-eta';

type RouteFamily = NonNullable<Awaited<ReturnType<typeof findBusRouteFamily>>>;
type SequenceEntry = RouteSequenceChoice & { key: string; state?: SequenceState };
type RouteSelection = {
  routeKey?: string;
  stop?: { routeKey: string; visit?: string };
  transfer?: BoardingTransfer;
};
type BoardingParams = { stopId?: string; stopSeq?: string; direction?: string };
const etaPreviewDelay = 350;

// Settings lives outside the bus stack. Remember the last route during a language change.
let lastRouteSelection: { id: string; locale: string; value: RouteSelection } | undefined;

export default function RouteDetailsScreen() {
  const { routeId, stopId, stopSeq, direction } = useLocalSearchParams<BoardingParams & { routeId?: string }>();
  const { key: screenKey } = useRoute();
  const routes = useNavigation().getState()?.routes;
  const fromSearch = routes?.[routes.findIndex((screen) => screen.key === screenKey) - 1]?.name === 'search';
  const id = typeof routeId === 'string' ? routeId : '';
  const key = JSON.stringify([id, stopId, stopSeq, direction]);
  return <RouteLoader key={key} id={id} boarding={{ stopId, stopSeq, direction }} fromSearch={fromSearch} />;
}

function RouteLoader({ id, boarding, fromSearch }: { id: string; boarding: BoardingParams; fromSearch: boolean }) {
  const { copy } = useLanguage();
  const router = useHomeTransitRouter();
  const [family, setFamily] = useState<RouteFamily | null>();
  const fromNearby = typeof boarding.stopId === 'string' && typeof boarding.stopSeq === 'string';

  useEffect(() => {
    let active = true;
    void findBusRouteFamily(id, fromNearby).then(
      (result) => { if (active) setFamily(result ?? null); },
      () => { if (active) setFamily(null); },
    );
    return () => { active = false; };
  }, [id, fromNearby]);

  if (family === undefined) {
    return <Screen hasHeader><RouteLoading label={copy.busDetail.loadingSequence} /></Screen>;
  }
  if (family === null) {
    return (
      <Screen hasHeader>
        <EmptyState icon="exclamationmark.circle" title={copy.busDetail.loadFailed} detail={copy.busDetail.routeChanged} />
        <BusAction label={fromSearch ? copy.search.backToSearch : copy.busDetail.backToSearch} onPress={() => {
          if (router.canGoBack()) router.back();
          else router.replace('/bus');
        }} />
      </Screen>
    );
  }
  return <RouteDetails family={family} boarding={boarding} fromSearch={fromSearch} />;
}

function RouteDetails({ family, boarding, fromSearch }: { family: RouteFamily; boarding: BoardingParams; fromSearch: boolean }) {
  useBusTimetables();
  const { copy, locale } = useLanguage();
  const router = useHomeTransitRouter();
  const detail = copy.busDetail;
  const bus = copy.bus;
  const base = family.selected;
  const hasBoardingParams = boarding.stopId !== undefined || boarding.stopSeq !== undefined;
  const scroll = useRef<ScrollViewInstance>(null);
  const scrollContent = useRef<ViewInstance>(null);
  const recommendedRow = useRef<ViewInstance>(null);
  const [etaCooldowns] = useState(() => new Map<string, number>());
  const allChoices = useMemo(() => busDetailChoices(family.routes), [family.routes]);
  const baseChoice = allChoices.find(choice => choice.catalogueRoute?.id === base.id
    && (base.source !== 'citybus' || choice.identity.source === 'citybus' && choice.identity.direction === boarding.direction));
  const [evidence, setEvidence] = useState<BusVariantEvidence>();
  const [choosingVariant, setChoosingVariant] = useState(false);
  useEffect(() => {
    let active = true;
    void readBusVariantEvidence().then(value => { if (active) setEvidence(value); }, () => {});
    return () => { active = false; };
  }, []);
  const [selection, setSelection] = useState<RouteSelection>(() => {
    const target = readEtaTarget({
      ...boarding, source: base.source, number: base.number,
      direction: base.source === 'kmbLwb' || base.source === 'mtrBus' ? base.direction : boarding.direction,
      serviceType: base.serviceType, nlbRouteId: base.source === 'nlb' ? base.routeId : undefined,
      mtrReferenceId: base.source === 'mtrBus' ? base.referenceId : undefined,
      mtrLineRef: base.source === 'mtrBus' ? base.lineRef : undefined,
    });
    if (target) {
      return {
        routeKey: routeStopKey(target),
        stop: { routeKey: routeStopKey(target), visit: stopVisitKey(target, { id: target.stopId, seq: target.stopSeq }) },
      };
    }
    const remembered = lastRouteSelection;
    if (base.source === 'citybus' && !fromSearch && remembered?.id === base.id && remembered.locale !== locale
      && allChoices.some(choice => routeStopKey(choice.identity) === remembered.value.routeKey)) {
      return remembered.value;
    }
    return {
      routeKey: baseChoice ? routeStopKey(baseChoice.identity)
        : fromSearch ? undefined : allChoices[0] && routeStopKey(allChoices[0].identity),
    };
  });
  const { stop: explicitStop } = selection;

  useEffect(() => {
    if (!fromSearch) lastRouteSelection = { id: base.id, locale, value: selection };
  }, [base.id, fromSearch, locale, selection]);

  const choices = useMemo(() => base.source === 'citybus' ? allChoices
    : allChoices.filter(choice => routeStopKey(choice.identity) === selection.routeKey),
  [allChoices, base.source, selection.routeKey]);
  const { sequences, retry: retrySequence } = useRouteSequences(choices);
  const entries = choices.map((choice): SequenceEntry => {
    const key = routeStopKey(choice.identity);
    return { ...choice, key, state: sequences[key] };
  });
  const available = entries.filter(({ state }) => (state?.snapshot?.stops.length ?? 0) > 0);
  const pending = ({ state }: SequenceEntry) => !state || state.loading;
  const preferred = entries.find(entry => entry.key === selection.routeKey);
  // CTB directory entries have no bound. Only this legacy directory case may choose an available direction.
  const current = base.source === 'citybus' && !preferred?.catalogueRoute && !hasBoardingParams && !fromSearch
    ? (preferred && (pending(preferred) || available.includes(preferred)) ? preferred : available[0] ?? entries.find(pending))
    : preferred;
  const sequence = current?.state?.snapshot;
  const direction = current?.identity.source === 'nlb' ? undefined : current?.identity.direction;
  const directionChoices = base.source === 'citybus' ? available : allChoices.filter((choice, index) => {
    const bound = choice.identity.source === 'nlb' ? undefined : choice.identity.direction;
    return bound !== undefined && allChoices.findIndex(other =>
      other.identity.source !== 'nlb' && other.identity.direction === bound) === index;
  });
  const chooseDirection = base.source === 'citybus' && !current && available.length > 0;
  const showDirections = directionChoices.length > 1 || chooseDirection;
  const variantChoices = allChoices.filter(choice => choice.identity.source === 'nlb'
    || (choice.identity.source !== 'citybus' && choice.identity.direction === direction));
  const variantRoutes = useMemo(() => variantChoices.flatMap(choice => choice.catalogueRoute ? [choice.catalogueRoute] : []),
    [allChoices, direction]);
  const descriptionEvidence = useMemo(() => {
    if (!evidence && !sequence) return;
    const merged = new Map(evidence);
    if (current?.catalogueRoute && sequence) {
      const stopNames = new Map(merged.get(current.key)?.stops.map(stop => [stop.id, stop.name]));
      merged.set(current.key, { destination: current.catalogueRoute.destination,
        stops: sequence.stops.map(stop => stop.name ? stop : { ...stop, name: stopNames.get(stop.id) }) });
    }
    return merged;
  }, [evidence, current?.key, current?.catalogueRoute, sequence]);
  const descriptions = useMemo(() => describeBusVariants(variantRoutes, descriptionEvidence, locale, detail),
    [variantRoutes, descriptionEvidence, locale, detail]);
  const currentDescription = current?.catalogueRoute && descriptions.get(current.catalogueRoute.id)?.label;
  const explicitForCurrent = explicitStop?.routeKey === current?.key ? explicitStop : undefined;
  const transferred = current && sequence && selection.transfer
    ? transferBusBoarding(selection.transfer, current.identity, sequence.stops) : undefined;
  const transferredVisit = current && transferred ? stopVisitKey(current.identity, transferred) : undefined;
  const selectionLost = !!sequence && (!!selection.transfer && !transferred
    || !!explicitForCurrent?.visit && !sequence.stops.some(stop =>
      stopVisitKey(current!.identity, stop) === explicitForCurrent.visit));
  const recommendationIdentity = current?.identity;
  const recommendationStops = sequence?.stops;
  const canRecommend = !hasBoardingParams && !selection.stop && !selection.transfer && current?.state?.loading === false;
  const recommendationTarget = useMemo(() => {
    if (canRecommend && recommendationIdentity && recommendationStops && recommendationStops.length > 1) {
      return { identity: recommendationIdentity, stops: recommendationStops };
    }
  }, [canRecommend, recommendationIdentity, recommendationStops]);
  const { recommendation, requestLocation } = useRouteStopRecommendation(recommendationTarget);
  const automatic = recommendation?.kind === 'found' ? recommendation : undefined;
  const selectedVisit = explicitForCurrent?.visit ?? transferredVisit ?? automatic?.visit;
  const nlbRoute = current?.catalogueRoute?.source === 'nlb' ? current.catalogueRoute : undefined;
  const nlbNameOnly = nlbRoute && (!routePlaceName(nlbRoute.origin, locale) || !routePlaceName(nlbRoute.destination, locale));

  const stopIds = useMemo(() => {
    if (base.source === 'nlb') return [];
    const stops = sequence?.stops ?? [];
    const endpoints = base.source === 'citybus' ? choices.flatMap(({ identity }) => {
      const list = sequences[routeStopKey(identity)]?.snapshot?.stops;
      return list?.length ? [list[0].id, list[list.length - 1].id] : [];
    }) : [];
    const priority = stops.length ? [stops[0].id, stops[stops.length - 1].id] : [];
    return [...new Set([...priority, ...endpoints, ...stops.map((stop) => stop.id)])];
  }, [base.source, choices, sequence, sequences]);
  const { names, retry: retryNames } = useRouteStopNames(base.source === 'nlb' ? undefined : base.source, stopIds);

  function stopName(stop: RouteStop) {
    if (stop.name) return routePlaceName(stop.name, locale) || detail.unavailableName;
    const value = names[stop.id];
    if (value?.snapshot) return routePlaceName(value.snapshot.stop.name, locale);
    return value?.error ? detail.unavailableName : detail.loadingName;
  }

  function destination(entry: RouteSequenceChoice & { state?: SequenceState }) {
    if (entry.catalogueRoute) return routePlaceName(entry.catalogueRoute.source === 'citybus'
      ? entry.catalogueRoute.display?.destination ?? entry.catalogueRoute.destination : entry.catalogueRoute.destination, locale);
    const last = entry.state?.snapshot?.stops.at(-1);
    const name = last && names[last.id]?.snapshot?.stop.name;
    return name && routePlaceName(name, locale);
  }

  function directionLabel(entry: RouteSequenceChoice & { state?: SequenceState }) {
    if (entry.identity.source === 'nlb') {
      return entry.catalogueRoute?.source === 'nlb' ? routePlaceName(entry.catalogueRoute.routeName, locale) : detail.routeOptions;
    }
    const name = destination(entry);
    return name ? detail.towards(name) : bus.directions[entry.identity.direction];
  }

  function endpoint(entry: SequenceEntry | undefined, end: 'origin' | 'destination') {
    if (entry?.catalogueRoute) return routePlaceName(entry.catalogueRoute.source === 'citybus'
      ? entry.catalogueRoute.display?.[end] ?? entry.catalogueRoute[end] : entry.catalogueRoute[end], locale);
    const stops = entry?.state?.snapshot?.stops;
    const stop = end === 'origin' ? stops?.[0] : stops?.at(-1);
    if (stop) return stopName(stop);
    return entry && pending(entry) ? detail.loadingName : detail.unavailableName;
  }

  const failures = entries.filter(({ state }) => state?.error);
  const partialFailureTitle = base.source === 'nlb' ? bus.updateFailed : detail.partialDirections;
  const missingNames = stopIds.map((id) => names[id]?.error).filter(Boolean);
  const showSaved = sequence && sequence.stops.length > 0 && (current.state?.fromCache || current.state?.error);
  const hasStops = (sequence?.stops.length ?? 0) > 0;
  const picked = current && sequence?.stops.find((stop) => stopVisitKey(current.identity, stop) === selectedVisit);
  const mapRouteId = current?.catalogueRoute?.id ?? (current?.identity.source === 'citybus' ? base.id : undefined);
  const [showTimetable, setShowTimetable] = useState(false);
  const timetableDestination = current?.catalogueRoute?.source === 'citybus'
    ? current.catalogueRoute.display?.destination ?? current.catalogueRoute.destination : current?.catalogueRoute?.destination;

  function selectChoice(choice: RouteSequenceChoice, preserveBoarding: boolean) {
    const routeKey = routeStopKey(choice.identity);
    if (routeKey === current?.key) return;
    setSelection({
      routeKey,
      stop: { routeKey },
      transfer: preserveBoarding && current && sequence && picked
        ? { identity: current.identity, stops: sequence.stops, stop: picked } : undefined,
    });
    setChoosingVariant(false);
  }

  function scrollToRecommendation() {
    const row = recommendedRow.current;
    const content = scrollContent.current;
    if (!row || !content) return;
    row.measureLayout(content, (_, y) => {
      if (recommendedRow.current === row) scroll.current?.scrollTo({ y: Math.max(0, y - space.sm), animated: true });
    });
  }

  const visit = useMemo(() => {
    if (!current || !picked || !sequence) return;
    const station = picked.name ?? names[picked.id]?.snapshot?.stop.name;
    const last = sequence.stops.at(-1);
    const to = (current.catalogueRoute?.source === 'citybus' ? current.catalogueRoute.display?.destination : undefined)
      ?? current.catalogueRoute?.destination ?? (last && names[last.id]?.snapshot?.stop.name);
    return describeBusVisit(current.identity, picked, sequence.stops, station, {
      zh: to?.zh || nlbRoute?.routeName.zh || '', en: to?.en || nlbRoute?.routeName.en || '',
    });
  }, [current?.identity, current?.catalogueRoute, picked, sequence, names, nlbRoute]);

  return (
    <SafeAreaView style={styles.screen} edges={['left', 'right', 'bottom']}>
      <ScrollView ref={scroll} innerViewRef={scrollContent}
        contentContainerStyle={styles.content} contentInsetAdjustmentBehavior="never">
        <View style={styles.card}>
          <View style={styles.routeHeader}>
            <View style={styles.busBadge}><Icon name="bus" color={colors.onPrimary} size={25} /></View>
            <AppText variant="moduleTitle" accessibilityRole="header" style={styles.grow}>{base.number}</AppText>
            <AppText variant="detail" tone="muted" style={styles.source}>
              {current?.catalogueRoute && jointRouteEvidence(current.catalogueRoute) ? bus[jointOperatorKey(base.number)] : bus.sources[base.source]}
            </AppText>
          </View>
          {fromSearch && base.source === 'citybus' && !current ? (
            <AppText variant="homeCardTitle">
              {[routePlaceName(base.origin, locale), routePlaceName(base.destination, locale)].filter(Boolean).join(' – ')}
            </AppText>
          ) : nlbNameOnly ? (
            <AppText variant="homeCardTitle">{routePlaceName(nlbRoute.routeName, locale)}</AppText>
          ) : (
            <View style={styles.endpoints}>
              <View style={styles.grow}>
                <AppText variant="caption" tone="muted">{bus.origin}</AppText>
                <AppText variant="homeCardTitle">{endpoint(current, 'origin')}</AppText>
              </View>
              <Icon name="arrow.right" size={16} />
              <View style={styles.grow}>
                <AppText variant="caption" tone="muted">{bus.destination}</AppText>
                <AppText variant="homeCardTitle">{endpoint(current, 'destination')}</AppText>
              </View>
            </View>
          )}
          <View style={styles.routeMeta}>
            {current && current.identity.source !== 'nlb' && (
              <AppText variant="caption" tone="primary">{bus.directions[current.identity.direction]}</AppText>
            )}
            {nlbRoute?.special && <AppText variant="caption" tone="muted">{bus.specialRoute}</AppText>}
            {nlbRoute?.overnight && <AppText variant="caption" tone="muted">{bus.overnightRoute}</AppText>}
            {current?.catalogueRoute?.source === 'mtrBus' && current.catalogueRoute.circular
              && <AppText variant="caption" tone="muted">{routePlaceName(current.catalogueRoute.routeName, locale)}</AppText>}
          </View>

        </View>

        {showDirections && (
          <View style={styles.segments} accessibilityRole="radiogroup" accessibilityLabel={detail.directions}>
            {directionChoices.map(choice => {
              const selected = choice.identity.source !== 'nlb' && choice.identity.direction === direction;
              const key = routeStopKey(choice.identity);
              return <RouteOption key={key} label={directionLabel(selected && current ? current : choice)} selected={selected}
                onPress={() => { if (!selected) selectChoice(choice, false); }} />;
            })}
          </View>
        )}
        {variantChoices.length > 1 && current && (
          <View style={styles.section}>
            <AppText variant="caption" tone="muted" accessibilityRole="header">{detail.variantHeading}</AppText>
            <Pressable accessibilityRole="button" accessibilityLabel={`${detail.selectVariant} · ${currentDescription ?? ''}`}
              accessibilityState={{ expanded: choosingVariant }} onPress={() => setChoosingVariant(value => !value)}
              style={({ pressed }) => [styles.variantDisclosure, pressed && styles.pressed]}>
              <AppText variant="detail" style={styles.grow}>{currentDescription}</AppText>
              <Icon name={choosingVariant ? 'chevron.up' : 'chevron.down'} size={13} />
            </Pressable>
            {choosingVariant && (
              <View style={styles.variantList} accessibilityRole="radiogroup" accessibilityLabel={detail.selectVariant}>
                {variantChoices.map(choice => {
                  const key = routeStopKey(choice.identity);
                  const label = choice.catalogueRoute && descriptions.get(choice.catalogueRoute.id)?.label;
                  return <RouteOption key={key} label={label ?? detail.routeOptions} selected={key === current.key}
                    onPress={() => { selectChoice(choice, true); setChoosingVariant(false); }} compact />;
                })}
              </View>
            )}
          </View>
        )}
        {current && <BusServiceHint identity={current.identity} destination={timetableDestination} stops={sequence?.stops} />}
        {showTimetable && current && <BusTimetableSheet key={current.key} identity={current.identity}
          destination={timetableDestination} stops={sequence?.stops} onClose={() => setShowTimetable(false)} />}
        {selectionLost && <AppText variant="detail" tone="muted" accessibilityLiveRegion="polite">{detail.variantStopChanged}</AppText>}

        {showSaved && (
          <AppText variant="brandSubtitle" tone="muted">
            {detail.cached(new Date(sequence.fetchedAt).toLocaleString(locale, {
              dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Hong_Kong',
            }))}
          </AppText>
        )}
        {entries.some(({ state }) => state?.changed) && <AppText variant="detail" tone="muted">{detail.sequenceUpdated}</AppText>}
        {failures.length > 0 && (
          <View style={styles.notice}>
            <AppText variant="homeCardTitle" accessibilityRole="alert">
              {available.length ? partialFailureTitle : detail.loadFailed}
            </AppText>
            {failures.map((entry) => (
              <AppText key={entry.key} variant="detail" tone="muted">
                {directionLabel(entry)} · {entry.identity.source === 'citybus' && entry.state?.error?.status === 429 ? detail.rateLimited
                  : bus.failureReasons[entry.state?.error?.kind ?? 'network']}
              </AppText>
            ))}
            <BusAction label={bus.retry} onPress={retrySequence} />
          </View>
        )}

        <View style={styles.section}>
          <View style={styles.listHeading}>
            <View style={styles.listTitle}>
              <AppText variant="homeHeading" accessibilityRole="header" style={styles.headingText}>{detail.stops}</AppText>
              {sequence && sequence.stops.length > 0 && (
                <AppText variant="caption" tone="muted" style={styles.headingText}>{detail.stopCount(sequence.stops.length)}</AppText>
              )}
            </View>
            {current && <View style={styles.headingActions}>
              <Pressable accessibilityRole="button" accessibilityLabel={copy.busTimetable.title}
                onPress={() => setShowTimetable(true)} style={({ pressed }) => [styles.routeMapAction, pressed && styles.pressed]}>
                <Icon name="clock" size={16} /><AppText variant="detail" tone="primary" style={styles.headingText}>{copy.busTimetable.title}</AppText>
              </Pressable>
            {hasStops && mapRouteId && (
              <Pressable accessibilityRole="button" accessibilityLabel={copy.busMap.open}
                onPress={() => router.push(busRouteMapHref(mapRouteId, current.identity, picked))}
                style={({ pressed }) => [styles.routeMapAction, pressed && styles.pressed]}>
                <Icon name="map" size={16} />
                <AppText variant="detail" tone="primary" style={styles.headingText}>{copy.busMap.title}</AppText>
              </Pressable>
            )}
            </View>}
          </View>
          {hasStops && (
            <View style={styles.stopHint}>
              <Icon name="hand.tap" size={15} color={colors.muted} />
              <AppText variant="brandSubtitle" tone="muted" style={styles.grow}>{detail.selectStopHint}</AppText>
            </View>
          )}
          {recommendation && (
            <RouteLocationHint recommendation={recommendation}
              name={picked ? stopName(picked) : undefined} onRequest={requestLocation} onScroll={scrollToRecommendation} />
          )}
          {current && sequence && sequence.stops.length > 0 ? (
            <View style={styles.timeline}>
              {sequence.stops.map((stop, index) => {
                const key = stopVisitKey(current.identity, stop);
                const first = index === 0;
                const last = index === sequence.stops.length - 1;
                const label = first ? detail.first : last ? detail.last : undefined;
                const selected = selectedVisit === key;
                return (
                  <TimelineRow
                    key={key} number={stop.seq} name={stopName(stop)} terminal={label}
                    note={stop.someDeparturesOnly ? detail.someDeparturesOnly : undefined}
                    first={first} last={last} selected={selected}
                    rowRef={automatic && selected ? recommendedRow : undefined}
                    accessibilityHint={selected ? detail.clearStopSelection : detail.previewStopHint}
                    onPress={() => setSelection((previous) => {
                      const previousVisit = previous.stop?.routeKey === current.key
                        ? previous.stop.visit ?? transferredVisit : automatic?.visit;
                      return {
                        ...previous,
                        transfer: undefined,
                        stop: { routeKey: current.key, visit: previousVisit === key ? undefined : key },
                      };
                    })}
                  />
                );
              })}
            </View>
          ) : chooseDirection ? (
            <AppText variant="detail" tone="muted">{copy.search.chooseDirection}</AppText>
          ) : (current ? pending(current) : fromSearch && entries.some(pending)) ? (
            <RouteLoading label={detail.loadingSequence} />
          ) : !failures.length ? (
            <EmptyState icon="bus" title={detail.noStops} detail={base.source === 'nlb' ? undefined : detail.routeChanged} />
          ) : null}
          {missingNames.length > 0 && (
            <View style={styles.notice}>
              <AppText variant="detail" tone="muted">
                {missingNames.some((error) => error?.status === 429) ? detail.rateLimited : detail.partialNames}
              </AppText>
              <BusAction label={bus.retry} onPress={retryNames} />
            </View>
          )}
        </View>
      </ScrollView>
      {visit && picked && current ? (
        <SelectedStopCard key={selectedVisit} visit={visit} name={stopName(picked)}
          direction={directionLabel(current)} cooldowns={etaCooldowns} />
      ) : hasStops ? (
        <View style={[styles.selection, styles.selectionPrompt]}>
          <Icon name="mappin" size={18} />
          <AppText variant="detail" tone="muted" style={styles.grow}>{detail.selectStopPrompt}</AppText>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

function RouteLocationHint({ recommendation, name, onRequest, onScroll }: {
  recommendation: NonNullable<ReturnType<typeof useRouteStopRecommendation>['recommendation']>;
  name?: string;
  onRequest: () => void;
  onScroll: () => void;
}) {
  const { copy } = useLanguage();
  const labels = copy.busDetail.nearbyStop;
  if (recommendation.kind === 'permission' || recommendation.kind === 'found') {
    const found = recommendation.kind === 'found';
    return (
      <Pressable accessibilityRole="button" onPress={found ? onScroll : onRequest}
        accessibilityHint={found ? labels.showOnList : undefined}
        style={({ pressed }) => [styles.locationHint, pressed && styles.pressed]}>
        <Icon name={found ? 'mappin' : 'location'} size={16} />
        <View style={styles.grow}>
          <AppText variant="caption" tone="primary">{found ? labels.selected : labels.find}</AppText>
          <AppText variant="brandSubtitle" tone="muted">
            {found ? labels.distance(name ?? copy.busDetail.unavailableName, Math.round(recommendation.distance)) : labels.description}
          </AppText>
        </View>
        <Icon name={found ? 'chevron.down' : 'chevron.right'} size={12} />
      </Pressable>
    );
  }

  const loading = recommendation.kind === 'loading';
  return (
    <View style={styles.locationHint} accessibilityLiveRegion="polite">
      {loading ? <ActivityIndicator size="small" color={colors.primary} /> : <Icon name="info.circle" size={15} color={colors.muted} />}
      <AppText variant="brandSubtitle" tone="muted" style={styles.grow}>{labels.status[recommendation.kind]}</AppText>
    </View>
  );
}

function SelectedStopCard({ visit, name, direction, cooldowns }: {
  visit: BusVisitSummary;
  name: string;
  direction: string;
  cooldowns: Map<string, number>;
}) {
  // The visit key remounts this card, including the delay and request state, when the selected stop changes.
  const [target] = useState(visit.target);
  const [ready, setReady] = useState(false);
  const { copy, locale } = useLanguage();
  const router = useHomeTransitRouter();
  const eta = copy.busEta;
  const labels = copy.busFavorites;
  const favorite = useBusStopFavorite(visit);
  const homeSave = useHomeTransitSave({ mode: 'bus', visit }, favorite.saved === true);
  const favoriteAction = favorite.loading ? labels.loading : favorite.loadFailed ? `${labels.loadError} · ${copy.bus.retry}`
    : favorite.saved ? `${labels.saved} · ${labels.remove}` : `${labels.stopNotSaved} · ${labels.saveStop}`;
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), etaPreviewDelay);
    return () => clearTimeout(timer);
  }, []);

  const { snapshot, error, now, loading } = useBusEta(target, locale, ready, cooldowns);
  const view = describeEta(snapshot, error, now, loading, locale, eta);
  const [next] = view.upcoming;
  const stale = snapshot && etaIsStale(snapshot, now);
  const status = stale || !snapshot ? view.status : eta.previewEmpty;
  const updateText = stale || error ? view.updateText : undefined;

  return (
    <View style={styles.selection}>
      <View style={styles.selectionHeading}>
        <Icon name="mappin" size={22} />
        <View style={styles.grow}>
          <AppText variant="caption" tone="primary">{copy.busDetail.stopOrder(target.stopSeq)}</AppText>
          <AppText variant="homeCardTitle">{name}</AppText>
          <AppText variant="detail" tone="muted">{target.number} · {direction}</AppText>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={`${name} · ${favoriteAction}`}
          accessibilityState={{ selected: favorite.saved, busy: favorite.loading || favorite.saving, disabled: !favorite.onPress || homeSave.busy }}
          disabled={!favorite.onPress || homeSave.busy} onPress={homeSave.enabled && favorite.saved === false ? () => void homeSave.save() : favorite.onPress}
          style={({ pressed }) => [styles.stopFavorite, pressed && styles.pressed]}>
          <View aria-hidden>
            {favorite.loading || favorite.saving ? <ActivityIndicator color={colors.primary} size="small" />
              : <Icon name={favorite.loadFailed ? 'arrow.clockwise' : favorite.saved ? 'bookmark.fill' : 'bookmark'} size={16} />}
          </View>
        </Pressable>
      </View>
      <HomeTransitPinAction action={homeSave} saved={favorite.saved === true} />
      {(favorite.loadFailed || favorite.saveFailed) && (
        <AppText variant="caption" tone="error" accessibilityRole="alert">
          {favorite.loadFailed ? labels.loadError : labels.saveError}
        </AppText>
      )}
      <View style={styles.etaRow}>
        <View style={styles.etaPreview} accessibilityLiveRegion="polite">
          <AppText variant="caption" tone="muted">{mtrBusDeparture(target) ? eta.nextDeparture : eta.nextArrival}</AppText>
          {!next ? <AppText variant="detail" tone="muted">{status}</AppText>
            : next.minutes === 0 ? <AppText variant="title" tone="primary">{eta.due}</AppText> : (
              <AppText variant="detail" tone="primary">
                {eta.minutes.prefix}<AppText variant="section" tone="primary" style={styles.etaDigits}>{next.minutes}</AppText>{eta.minutes.suffix}
              </AppText>
            )}
          {!!etaOperatorName(next, eta) && <AppText variant="caption" tone="muted">{etaOperatorName(next, eta)}</AppText>}
          {next?.mtrBus && (next.mtrBus.scheduled || next.mtrBus.kind === 'departure')
            && <AppText variant="caption" tone="muted">{next.mtrBus.scheduled ? eta.mtrScheduled : eta.mtrDeparture}</AppText>}
        </View>
        <Pressable accessibilityRole="button" onPress={() => router.push(busStopEtaHref(visit))}
          style={({ pressed }) => [styles.etaLink, pressed && styles.pressed]}>
          <AppText variant="detail" tone="primary" style={styles.etaLinkText}>{eta.openAll}</AppText>
          <Icon name="chevron.right" size={13} />
        </Pressable>
      </View>
      {view.errorText && <AppText variant="brandSubtitle" tone="error">{view.errorText}</AppText>}
      {updateText && <AppText variant="brandSubtitle" tone="muted">{updateText}</AppText>}
    </View>
  );
}

function RouteOption({ label, selected, onPress, compact }: {
  label: string; selected: boolean; onPress: () => void; compact?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ checked: selected }} onPress={onPress}
      style={({ pressed }) => [styles.option, compact ? styles.variant : styles.segment,
        selected && styles.activeOption, pressed && styles.pressed]}
    >
      <AppText variant="detail" tone={selected ? 'onPrimary' : 'text'} style={styles.center}>{label}</AppText>
    </Pressable>
  );
}

function RouteLoading({ label }: { label: string }) {
  return (
    <View style={styles.loading} accessibilityRole="progressbar">
      <ActivityIndicator color={colors.primary} />
      <AppText variant="detail" tone="muted" style={styles.grow}>{label}</AppText>
    </View>
  );
}

function TimelineRow({ number, name, terminal, note, first, last, selected, rowRef, accessibilityHint, onPress }: {
  number: number; name: string; terminal?: string; note?: string; first: boolean; last: boolean; selected: boolean;
  rowRef?: Ref<ViewInstance>; accessibilityHint: string; onPress: () => void;
}) {
  return (
    <Pressable
      ref={rowRef}
      accessibilityRole="button" accessibilityState={{ selected }} accessibilityHint={accessibilityHint} onPress={onPress}
      style={({ pressed }) => [styles.stopRow, !last && styles.separator, selected && styles.selectedRow, pressed && styles.pressed]}
    >
      <View style={styles.track}>
        {!first && <View style={[styles.line, styles.above]} />}
        {!last && <View style={[styles.line, styles.below]} />}
        <View style={[styles.marker, terminal && styles.terminal, selected && styles.selectedMarker]} />
      </View>
      <AppText variant="detail" tone="muted" style={styles.sequence}>{number}</AppText>
      <View style={[styles.grow, styles.stopCopy]}>
        <AppText variant={selected ? 'homeCardTitle' : 'detail'}>{name}</AppText>
        {terminal && <AppText variant="caption" tone="muted">{terminal}</AppText>}
        {note && <AppText variant="caption" tone="muted">{note}</AppText>}
      </View>
      {selected && <Icon name="checkmark" size={15} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: homeLayout.gutter, paddingTop: space.md, paddingBottom: space.section, gap: space.md },
  card: {
    backgroundColor: colors.surface, borderRadius: radius.media, borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border, padding: space.lg, gap: space.md,
  },
  routeHeader: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  busBadge: {
    width: touchTarget, height: touchTarget, borderRadius: radius.control,
    alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary,
  },
  source: { maxWidth: '45%', textAlign: 'right' },
  endpoints: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  grow: { flex: 1, minWidth: 0 },
  routeMeta: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  section: { gap: space.sm },
  variantDisclosure: {
    minHeight: touchTarget, flexDirection: 'row', alignItems: 'center', gap: space.sm,
    padding: space.sm, borderRadius: radius.control, backgroundColor: colors.tint,
  },
  variantList: { gap: space.sm },
  segments: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, padding: space.xs, borderRadius: radius.card, backgroundColor: colors.tint },
  option: { minHeight: touchTarget, justifyContent: 'center', padding: space.sm, borderRadius: radius.control },
  variant: { width: '100%', maxWidth: '100%', backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  segment: { flexGrow: 1, flexShrink: 1, flexBasis: 140, minWidth: 0 },
  center: { textAlign: 'center' },
  activeOption: { backgroundColor: colors.primary, borderColor: colors.primary },
  listHeading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  listTitle: {
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', maxWidth: '100%',
    columnGap: space.sm, rowGap: space.xs,
  },
  headingText: { flexShrink: 1 },
  headingActions: { marginStart: 'auto', maxWidth: '100%', flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  routeMapAction: { minWidth: touchTarget, minHeight: touchTarget, maxWidth: '100%',
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.xs,
    paddingHorizontal: space.sm, paddingVertical: space.xs, borderRadius: radius.control, backgroundColor: colors.tint,
  },
  stopHint: { flexDirection: 'row', alignItems: 'flex-start', gap: space.xs },
  locationHint: {
    minHeight: touchTarget, flexDirection: 'row', alignItems: 'center', gap: space.sm,
    borderRadius: radius.control, backgroundColor: colors.tintedBackground, padding: space.sm,
  },
  timeline: {
    overflow: 'hidden', borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border, backgroundColor: colors.surface,
  },
  stopRow: { minHeight: touchTarget, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md },
  separator: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  selectedRow: { backgroundColor: colors.tintedBackground },
  pressed: { opacity: 0.76 },
  track: { width: 18, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
  line: { position: 'absolute', width: 2, backgroundColor: colors.primary },
  above: { top: 0, bottom: '50%' },
  below: { top: '50%', bottom: 0 },
  marker: { width: 10, height: 10, borderRadius: radius.pill, borderWidth: 1.5, borderColor: colors.primary, backgroundColor: colors.surface },
  terminal: { width: 13, height: 13, borderWidth: 2.5 },
  selectedMarker: { width: 16, height: 16, borderWidth: 4, backgroundColor: colors.surface },
  sequence: { minWidth: 24, fontVariant: ['tabular-nums'] },
  stopCopy: { paddingVertical: space.sm, gap: space.xs },
  notice: { padding: space.md, gap: space.xs, borderRadius: radius.card, backgroundColor: colors.tintedBackground },
  loading: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md },
  selection: {
    gap: space.sm, padding: space.md, marginHorizontal: homeLayout.gutter,
    marginBottom: space.sm, borderRadius: radius.card, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.tintedBackground,
  },
  selectionPrompt: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.sm },
  selectionHeading: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  stopFavorite: {
    alignSelf: 'flex-start', width: touchTarget, height: touchTarget, flexShrink: 0,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.tint, borderRadius: radius.control, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.primarySoft,
  },
  etaRow: {
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm, paddingTop: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border,
  },
  etaPreview: { flexBasis: 116, flexGrow: 1, minWidth: 0, gap: space.xs },
  etaDigits: { fontVariant: ['tabular-nums'] },
  etaLink: {
    flexBasis: 126, flexGrow: 1, minWidth: 0, minHeight: touchTarget, flexDirection: 'row', alignItems: 'center',
    justifyContent: 'flex-end', gap: space.sm,
  },
  etaLinkText: { flexShrink: 1, textAlign: 'right' },
});
