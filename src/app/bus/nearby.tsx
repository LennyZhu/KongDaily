import { useHomeTransitRouter } from '@/home-transit-intent';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, FlatList, Keyboard, Linking, Pressable, StyleSheet, View, type FlatListProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { describeEta, etaEntryNotes, etaIsStale } from '@/bus-eta';
import { limitedServiceTimetable } from '@/bus-limited-service';
import { useBusCatalogue } from '@/bus-hooks';
import { busSources, normalizeBusQuery, routePlaceName, type BusRoute } from '@/bus-routes';
import { routeStopKey } from '@/bus-stops';
import { BusRouteRow } from '@/components/bus-ui';
import { GmbNearbyRouteCard, GmbNearbyStopCard } from '@/components/gmb-nearby-rows';
import { GmbSearchNotice } from '@/components/gmb-status';
import { GlobalSearchResultRow } from '@/components/global-search-result-row';
import { HkkfSearchNotice } from '@/components/hkkf-search-notice';
import { LightRailEntryRow } from '@/components/light-rail-ui';
import { MtrEntryRow } from '@/components/mtr-ui';
import { TramNearbyRouteCard, TramNearbyStopCard } from '@/components/tram-nearby-rows';
import { TransportSearch, TransportModePicker, TransportUnavailable, type TransportMode } from '@/components/transport-ui';
import { AppText, EmptyState, Icon } from '@/components/ui';
import { loadGlobalBusStops, railwaySearchResult, searchTransport, type BusStopSearchResult, type GlobalBusStopsState, type GmbRouteSearchResult, type FerryRouteSearchResult } from '@/global-search';
import { searchResultDestination } from '@/global-search-navigation';
import { gmbSearchCode } from '@/gmb-search';
import { useGmbSearch } from '@/gmb-query-hooks';
import { hkkfPreviewEnabled } from '@/hkkf-preview';
import { useHkkfRoutes } from '@/hkkf-query-hooks';
import { useLanguage } from '@/language';
import type { LightRailEntry } from '@/light-rail-static';
import type { MtrEntry } from '@/mtr-static';
import {
  kmbNearbyNeedsRefresh, prepareNearbyBusIndex, readNearbyBusStops, refreshKmbNearbyStops,
  type BusSearchRadius, type Coordinates, type NearbyBusStop,
} from '@/nearby-bus-data';
import { formatAdultBusFare, readAdultBusFare } from '@/nearby-bus-fares';
import { nearbyBusLandmarks, type NearbyLandmark } from '@/nearby-bus-landmarks';
import { gmbNearbySnapshotDate, nearbyGmbRows, searchGmbStopNames, type GmbNearbyResultRow, type GmbNearbyRouteRow, type GmbNearbyStopRow } from '@/nearby-gmb';
import type { FerryNearbyRow } from '@/nearby-hkkf';
import { locateNearbyBusStops, resetNearbyLocationAuthorization, type NearbyLocationIssue } from '@/nearby-bus-location';
import { nearbyLocationTrace } from '@/nearby-location-diagnostics';
import { nearbyTramRows, type TramNearbyRow } from '@/nearby-tram';
import { nearbyRailwayRows, type NearbyRailwayRow } from '@/nearby-railway';
import { useStationEta } from '@/nearby-stop-eta-hooks';
import { groupNearbyStops, type NearbyStopGroup } from '@/nearby-stop-groups';
import { nearbyRouteHref, readNearbyRoutes, readStationRoutes, type NearbyRoute, type StationEtaRecord, type StationRoute } from '@/nearby-stop-routes';
import { colors, floatingTab, homeLayout, radius, space, touchTarget } from '@/theme';
import { tramFeatureEnabled } from '@/tram-feature';
import type { TramRouteSearchResult, TramStopSearchResult } from '@/tram-search';
import { tramSource } from '@/tram-static';
import { useTransportListPosition } from '@/transport-list-position';

type Reference = { kind: 'current'; point: Coordinates; approximate?: boolean } | { kind: 'landmark'; landmark: NearbyLandmark; point: Coordinates };
type Results = { reference: Reference; radius: BusSearchRadius; stops?: NearbyBusStop[]; routes?: NearbyRoute[] | 'error' };
type Mode = 'routes' | 'stops';
type NearbyItem = NearbyRoute | NearbyStopGroup;
type ListItem = NearbyItem | BusRoute | MtrEntry | LightRailEntry | NearbyRailwayRow | BusStopSearchResult | GmbRouteSearchResult | FerryRouteSearchResult | GmbNearbyRouteRow | GmbNearbyStopRow | FerryNearbyRow | TramRouteSearchResult | TramStopSearchResult | TramNearbyRow;
const emptyRoutes: NearbyRoute[] = [];
const emptyStops: NearbyBusStop[] = [];
const emptySearchResults: BusRoute[] = [];
const viewability = { itemVisiblePercentThreshold: 35, minimumViewTime: 250 };
const radii = [300, 500, 1000, 2000] as const;
// Keep the 4B3 UI and coordinate snapshot out of the production dependency graph.
const ferryNearby: typeof import('@/hkkf-nearby-preview') | undefined =
  hkkfPreviewEnabled ? require('@/hkkf-nearby-preview') : undefined;

function browseKey(item: ListItem) {
  if ('kind' in item && (item.kind === 'bus_stop' || item.kind === 'gmb_route' || item.kind === 'ferry_route' || item.kind === 'tram_route' || item.kind === 'tram_stop'
    || item.kind === 'nearby-tram-route' || item.kind === 'nearby-tram-stop')) return item.key;
  if ('kind' in item && (item.kind === 'nearby-gmb-route' || item.kind === 'nearby-gmb-stop' || item.kind === 'nearby-ferry-pier' || item.kind === 'nearby-ferry-route')) return item.kind + ':' + item.id;
  if ('kind' in item && item.kind !== 'nearby-railway') return railwaySearchResult(item).key;
  if ('kind' in item) return `${item.kind}:${item.id}`;
  if ('number' in item) return `bus_route:${item.id}`;
  // A location refresh can change the recommended stop while the service stays the same.
  return 'route' in item ? routeStopKey(item.route.target) : item.id;
}

function nearbyDistance(item: NearbyItem | NearbyRailwayRow | GmbNearbyResultRow | FerryNearbyRow | TramNearbyRow) {
  if ('kind' in item && (item.kind === 'nearby-tram-route' || item.kind === 'nearby-tram-stop')) return item.station.distance;
  if ('kind' in item) return item.kind === 'nearby-railway' ? item.location.distance : item.distance ?? Infinity;
  return 'route' in item ? item.stop.distance : item.stops[0].distance;
}

export default function NearbyBusScreen({ transport = false, addFrequentRoute = false }: {
  transport?: boolean; addFrequentRoute?: boolean;
} = {}) {
  const { copy, locale } = useLanguage();
  const router = useHomeTransitRouter();
  const labels = copy.nearbyBus;
  const { bottom } = useSafeAreaInsets();
  const [reference, setReference] = useState<Reference>();
  const [referenceRevision, setReferenceRevision] = useState(0);
  const [selectedTransportMode, setTransportMode] = useState<TransportMode>(addFrequentRoute ? 'bus' : 'all');
  const tramSelectionUnavailable = selectedTransportMode === 'tram' && !tramFeatureEnabled;
  const transportMode = tramSelectionUnavailable || (selectedTransportMode === 'ferry' && !hkkfPreviewEnabled)
    ? 'all' : selectedTransportMode;
  const [focusSearchOnMount, setFocusSearchOnMount] = useState(addFrequentRoute);
  const [query, setQuery] = useState('');
  const normalizedQuery = normalizeBusQuery(query);
  const [catalogueRequested, setCatalogueRequested] = useState(false);
  const [busSearchStops, setBusSearchStops] = useState<GlobalBusStopsState>({ status: 'not_loaded' });
  const listRef = useRef<FlatList<ListItem>>(null);
  const catalogue = useBusCatalogue(transport && (catalogueRequested || (tramSelectionUnavailable && normalizedQuery.length > 0)));
  const [mode, setMode] = useState<Mode>('routes');
  const [mtrView, setMtrView] = useState<Mode>('routes');
  const [lightRailView, setLightRailView] = useState<Mode>('routes');
  const [tramView, setTramView] = useState<Mode>('routes');
  const [catalogues, setCatalogues] = useState({ tram: false, ferry: false });
  const tramCatalogue = catalogues.tram;
  const ferryCatalogue = catalogues.ferry;
  const [expandedTramStop, setExpandedTramStop] = useState<{ scope: string; key: string }>();
  const [minibusView, setMinibusView] = useState<Mode>('routes');
  const [ferryView, setFerryView] = useState<Mode>('routes');
  const [expandedFerryPier, setExpandedFerryPier] = useState<{ scope: string; id: string }>();
  const [expandedGmbStop, setExpandedGmbStop] = useState<{ scope: string; id: string }>();
  const [expandedStopGroups, setExpandedStopGroups] = useState<Set<string>>(() => new Set());
  const [radiusMeters, setRadiusMeters] = useState<BusSearchRadius>(300);
  const [pickingRadius, setPickingRadius] = useState(false);
  const [showDistanceInfo, setShowDistanceInfo] = useState(false);
  const [picking, setPicking] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locationIssue, setLocationIssue] = useState<NearbyLocationIssue>();
  const locationRequest = useRef<AbortController | null>(null);
  const locationActive = useRef(false);
  const locationTrace = useRef(nearbyLocationTrace('transport'));
  const landmarkSelected = useRef(false);

  const [index, setIndex] = useState<'loading' | 'error' | number>('loading');
  const [reload, setReload] = useState(0);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [result, setResult] = useState<Results>();

  useEffect(() => {
    let active = true;
    setIndex('loading');
    setRefreshFailed(false);
    void prepareNearbyBusIndex().then(async (sources) => {
      if (!active) return;
      setIndex(0);
      if (!kmbNearbyNeedsRefresh(sources)) return;
      try {
        await refreshKmbNearbyStops();
        if (active) setIndex(1);
      } catch {
        if (active) setRefreshFailed(true);
      }
    }, () => { if (active) setIndex('error'); });
    return () => { active = false; };
  }, [reload]);

  useEffect(() => {
    if (!reference || typeof index !== 'number') return;
    let active = true;
    const query = { reference, radius: radiusMeters };
    void readNearbyBusStops(reference.point, radiusMeters).then(async (stops) => {
      if (!active) return;
      const routes = await readNearbyRoutes(stops).catch(() => 'error' as const);
      if (active) setResult({ ...query, stops, routes });
    }, () => { if (active) setResult(query); });
    return () => { active = false; };
  }, [index, radiusMeters, reference]);

  const refreshingCurrent = transport && reference?.kind === 'current' && result?.reference.kind === 'current'
    && !!result.stops && (mode === 'stops' || Array.isArray(result.routes));
  const resultForRadius = result && result.radius === radiusMeters && (result.reference === reference || refreshingCurrent)
    ? result : undefined;
  const stops = resultForRadius?.stops ?? emptyStops;
  const showBuses = transportMode === 'all' || transportMode === 'bus';
  const tramMode = transport && transportMode === 'tram';
  const mtrMode = transport && transportMode === 'mtr';
  const lightRailMode = transport && transportMode === 'lightRail';
  const minibusMode = transport && transportMode === 'minibus';
  const ferryLabels = ferryNearby?.hkkfNearbyCopy[locale];
  const ferryMode = transport && transportMode === 'ferry' && !!ferryLabels;
  const railCopy = mtrMode ? copy.mtr : lightRailMode ? copy.lightRail : undefined;
  const searching = transport && (showBuses || Boolean(railCopy) || minibusMode || ferryMode || tramMode) && normalizedQuery.length > 0;
  const tramBrowsing = tramMode && (searching || tramCatalogue);
  const directoryMode = tramMode || ferryMode;
  const directoryBrowsing = tramBrowsing || (ferryMode && ferryCatalogue);
  const directoryLabels = tramMode ? copy.tram : ferryLabels ?? copy.tram;
  const showingNearby = showBuses || Boolean(railCopy) || minibusMode || (ferryMode && !ferryCatalogue) || (tramMode && !tramCatalogue);
  const needsNearbyLocation = showingNearby && !searching;
  const searchingBuses = searching && showBuses;
  const gmb = useGmbSearch(query, searching && (minibusMode || transportMode === 'all'), 250);
  const gmbNameSearch = minibusMode && searching && !gmbSearchCode(query);
  const gmbStops = useMemo(() => gmbNameSearch ? searchGmbStopNames(query) : [], [gmbNameSearch, query]);
  const mixedSearch = searching && transportMode === 'all';
  const ferry = useHkkfRoutes(mixedSearch);
  const searchRoutes = useMemo(() => busSources.flatMap((source) => catalogue.feeds[source]?.routes ?? []), [catalogue.feeds]);
  useEffect(() => {
    if (!searchingBuses || busSearchStops.status !== 'not_loaded') return;
    let active = true;
    void loadGlobalBusStops().then((state) => { if (active) setBusSearchStops(state); });
    return () => { active = false; };
  }, [searchingBuses, busSearchStops.status]);
  const transportMatches = useMemo(() => searchTransport(searching && !ferryMode ? normalizedQuery : '', {
    busCatalogue: catalogue, busStops: busSearchStops, gmb: gmb.state, ferry: ferry.state, surface: 'transport',
    mode: tramMode ? 'tram' : ferryMode ? 'ferry' : minibusMode ? 'minibus' : mtrMode ? 'mtr' : lightRailMode ? 'lightRail' : transportMode === 'bus' ? 'bus' : undefined,
  }), [searching, normalizedQuery, catalogue.feeds, catalogue.loading, catalogue.failed, busSearchStops, gmb.state, ferry.state, ferryMode, tramMode, minibusMode, mtrMode, lightRailMode, transportMode]);
  const busResults = transportMatches.routes.bus?.results ?? emptySearchResults;
  const stopSearch = transportMatches.stops.bus;
  const searchResults = useMemo(() => [...transportMatches.routes.results, ...transportMatches.stops.results]
    .map((result) => result.kind === 'bus_route' ? result.route : ('entry' in result) ? result.entry : result), [transportMatches]);
  const searchFailed = busSources.some((source) => catalogue.failed[source]);
  const gmbSearchIncomplete = gmb.state?.status === 'failed' || gmb.state?.status === 'partial';
  const mixedEmptyTitle = gmbSearchIncomplete || ferry.state?.status === 'failed' ? copy.search.emptyAvailable
    : searchFailed ? copy.transport.noRailMatches : copy.transport.noMatches;
  const showSearchCount = (minibusMode && gmb.state?.status === 'ready') || Boolean(railCopy) || (mixedSearch
    ? searchResults.length > 0 || (!catalogue.loading && !searchFailed)
    : searchResults.length > 0 || (searchRoutes.length > 0 && !catalogue.loading));
  const stopGroups = useMemo(() => showBuses && mode === 'stops' ? groupNearbyStops(stops) : [], [mode, showBuses, stops]);
  const routeResult = resultForRadius?.routes;
  const routeRows = showBuses && !searching && mode === 'routes' && Array.isArray(routeResult) ? routeResult : emptyRoutes;
  const view = tramMode ? tramView : ferryMode ? ferryView : minibusMode ? minibusView : mtrMode ? mtrView : lightRailMode ? lightRailView : mode;
  // During a passive refresh, All keeps offline results and the still-visible buses on one reference point.
  const nearbyReference = showBuses && resultForRadius ? resultForRadius.reference : reference;
  const railRows = useMemo(() => transport && !searching && nearbyReference
    && (transportMode === 'all' || mtrMode || lightRailMode)
    ? nearbyRailwayRows(nearbyReference.point, radiusMeters, view, mtrMode ? 'mtr' : lightRailMode ? 'lightRail' : undefined) : [],
  [transport, searching, nearbyReference, transportMode, mtrMode, lightRailMode, radiusMeters, view]);
  const showMinibuses = transport && (transportMode === 'all' || minibusMode);
  const gmbNearbyRows = useMemo(() => showMinibuses && !searching && nearbyReference
    ? nearbyGmbRows(nearbyReference.point, radiusMeters, view) : [], [showMinibuses, searching, nearbyReference, radiusMeters, view]);
  const ferryRows = useMemo(() => {
    if ((!ferryMode && transportMode !== 'all') || !ferryNearby) return [];
    if (searching && ferryMode) return ferryNearby.searchHkkfNearbyCatalogue(normalizedQuery, ferryView);
    return !searching && nearbyReference ? ferryNearby.nearbyHkkfRows(nearbyReference.point, radiusMeters, ferryMode ? ferryView : mode) : [];
  }, [ferryMode, transportMode, searching, normalizedQuery, ferryView, nearbyReference, radiusMeters, mode]);
  const ferryCatalogueRows = useMemo(() => ferryMode && ferryCatalogue && ferryNearby
    ? ferryNearby.readHkkfCatalogue(normalizedQuery, ferryView) : [], [ferryMode, ferryCatalogue, normalizedQuery, ferryView]);
  const tramNearby = useMemo(() => {
    if (!transport || !tramFeatureEnabled || searching || !nearbyReference || (transportMode !== 'all' && !tramMode)) {
      return { rows: [], failed: false };
    }
    try {
      return { rows: nearbyTramRows(nearbyReference.point, radiusMeters, view), failed: false };
    } catch {
      return { rows: [], failed: true };
    }
  }, [transport, searching, nearbyReference, transportMode, tramMode, radiusMeters, view]);
  const tramNearbyRows = tramNearby.rows;
  const nearbyRows = useMemo(() => {
    if (minibusMode) return gmbNearbyRows;
    const buses = mode === 'routes' ? routeRows : stopGroups;
    if (!transport || transportMode === 'bus') return buses;
    if (transportMode !== 'all') return railRows;
    return [...buses, ...railRows, ...gmbNearbyRows, ...ferryRows, ...tramNearbyRows]
      .sort((a, b) => nearbyDistance(a) - nearbyDistance(b) || browseKey(a).localeCompare(browseKey(b)));
  }, [transport, transportMode, mode, routeRows, stopGroups, railRows, minibusMode, gmbNearbyRows, ferryRows, tramNearbyRows]);
  const tramGroup = tramView === 'routes' ? transportMatches.routes : transportMatches.stops;
  const tramRows = tramBrowsing
    ? tramGroup.results.filter((result) => result.kind === 'tram_route' || result.kind === 'tram_stop') : tramNearbyRows;
  const rows = tramMode ? tramRows : ferryMode ? (ferryCatalogue ? ferryCatalogueRows : ferryRows)
    : gmbNameSearch ? gmbStops : searching ? searchResults : nearbyRows;
  const mixedNearby = transport && transportMode === 'all' && !searching;
  const nearbyScope = `${view}:${referenceRevision}:${radiusMeters}`;
  const contentScope = directoryBrowsing ? `catalogue:${view}` : searching ? (ferryMode ? `search:${ferryView}` : 'search') : nearbyScope;
  const listScope = transport ? `${transportMode}:${contentScope}` : nearbyScope;
  const browseScope = searching ? `${listScope}:${normalizedQuery}` : listScope;
  const { recordVisible, scrollProps } = useTransportListPosition<ListItem>(transport, browseScope, rows, listRef, browseKey);
  const etaRoutes = useMemo(() => routeRows.map(({ route }) => route), [routeRows]);
  const { records, now, rateLimits, setVisible } = useStationEta(etaRoutes, locale);
  const onViewableItemsChanged = useCallback(({ viewableItems }: Parameters<NonNullable<FlatListProps<ListItem>['onViewableItemsChanged']>>[0]) => {
    if (transport) recordVisible(viewableItems);
    setVisible(viewableItems.flatMap(({ item }) => 'route' in item ? [item.route.id] : []));
  }, [recordVisible, setVisible, transport]);

  const updateReference = useCallback((value: Reference, resetResults: boolean) => {
    if (!transport || resetResults) {
      setVisible([]);
      setPickingRadius(false);
      setReferenceRevision((revision) => revision + 1);
    }
    if (resetResults && transport) setResult(undefined);
    setReference(previous => !resetResults && transport && previous?.kind === 'current' && value.kind === 'current'
      && previous.point.latitude === value.point.latitude && previous.point.longitude === value.point.longitude
      && !!previous.approximate === !!value.approximate ? previous : value);
  }, [setVisible, transport]);

  const cancelLocation = useCallback(() => {
    locationRequest.current?.abort();
    locationRequest.current = null;
  }, []);

  const requestLocation = useCallback(async (allowPermissionPrompt: boolean) => {
    if (!locationActive.current || locationRequest.current || (!allowPermissionPrompt && landmarkSelected.current)) return;

    const controller = new AbortController();
    locationRequest.current = controller;
    locationTrace.current = nearbyLocationTrace('transport');
    locationTrace.current.mark('enter');
    setLocating(true);
    locationTrace.current.mark('feedback');
    setLocationIssue(undefined);
    if (allowPermissionPrompt) setPicking(false);
    if (!transport || allowPermissionPrompt) {
      setPickingRadius(false);
      setReference((previous) => previous?.kind === 'current' ? undefined : previous);
    }

    const location = await locateNearbyBusStops(controller.signal, !allowPermissionPrompt && transport ? 'undetermined' : allowPermissionPrompt, transport && !allowPermissionPrompt, locationTrace.current);
    if (locationRequest.current !== controller) return;
    locationRequest.current = null;
    setLocating(false);

    if (location.kind === 'position') {
      landmarkSelected.current = false;
      updateReference({ kind: 'current', point: location.point, approximate: location.approximate }, allowPermissionPrompt);
    } else if (location.kind !== 'cancelled') {
      if (transport && !allowPermissionPrompt) {
        setReference((previous) => previous?.kind === 'current' ? undefined : previous);
      }
      setLocationIssue(location.kind);
    }
  }, [transport, updateReference]);

  useFocusEffect(useCallback(() => {
    setLocating(false);
    if (!needsNearbyLocation) return;

    function resumeLocation() {
      locationActive.current = true;
      void requestLocation(false);
    }

    const subscription = AppState.addEventListener('change', (state) => {
      // iOS can become temporarily inactive while the permission prompt is open.
      if (state === 'background') {
        locationActive.current = false;
        resetNearbyLocationAuthorization();
        cancelLocation();
        setLocating(false);
      } else if (state === 'active' && !locationActive.current) {
        resumeLocation();
      }
    });
    if (AppState.currentState === 'active' || AppState.currentState == null) resumeLocation();

    return () => {
      subscription.remove();
      locationActive.current = false;
      cancelLocation();
    };
  }, [cancelLocation, needsNearbyLocation, requestLocation]));

  function updateRadius(value: BusSearchRadius) {
    setPickingRadius(false);
    if (value === radiusMeters) return;
    setVisible([]);
    setRadiusMeters(value);
  }

  function chooseLandmark(landmark: NearbyLandmark) {
    landmarkSelected.current = true;
    cancelLocation();
    setLocating(false);
    setLocationIssue(undefined);
    setPicking(false);
    updateReference({ kind: 'landmark', landmark, point: nearbyBusLandmarks[landmark] }, true);
  }

  function formatDistance(metres: number) {
    return metres < 1000 ? labels.metres(Math.round(metres)) : labels.kilometres(Math.round(metres / 100) / 10);
  }

  function openStop(stop: NearbyBusStop) {
    router.push({ pathname: '/bus/nearby/stop', params: {
      source: stop.source, stopId: stop.stop_id, distance: String(stop.distance),
    } });
  }

  function toggleStopGroup(id: string) {
    setExpandedStopGroups((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const expandedRadius = radii[radii.indexOf(radiusMeters) + 1];
  const referenceName = reference?.kind === 'landmark' ? labels.landmarkReference(labels.landmarks[reference.landmark])
    : reference ? (reference.approximate ? copy.location.approximate : labels.currentLocation) : labels.noReference;
  const range = formatDistance(radiusMeters);
  const locateAction = (
    <Pressable accessibilityRole="button" accessibilityLabel={labels.useLocation}
      accessibilityState={{ disabled: locating, busy: locating }} disabled={locating}
      onPress={() => void requestLocation(true)}
      style={({ pressed }) => [styles.locationButton, transport && styles.compactLocationAction, pressed && styles.pressed]}>
      {locating ? <ActivityIndicator size="small" color={colors.primary} /> : <Icon name="location" size={14} />}
      <AppText variant="caption" tone="primary" style={styles.shrink}>{labels.useLocation}</AppText>
    </Pressable>
  );
  const landmarkAction = (
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: picking }}
      onPress={() => setPicking((open) => !open)}
      style={({ pressed }) => [
        transport ? [styles.locationButton, styles.compactLocationAction] : styles.action, pressed && styles.pressed,
      ]}>
      <Icon name="mappin" size={15} />
      <AppText variant={transport ? 'caption' : 'detail'} tone="primary" style={transport ? styles.shrink : styles.copy}>
        {transport ? copy.transport.chooseLandmark : labels.chooseLandmark}
      </AppText>
      <Icon name={picking ? 'chevron.up' : 'chevron.down'} size={12} />
    </Pressable>
  );
  const landmarkPicker = picking && (
    <View style={styles.panel}>
      {directoryMode && <Pressable accessibilityRole="button" style={styles.landmark}
        onPress={() => {
          setPicking(false);
          setPickingRadius(false);
          setShowDistanceInfo(false);
          setCatalogues((previous) => ({ ...previous, [tramMode ? 'tram' : 'ferry']: !directoryBrowsing }));
          if (directoryBrowsing) setQuery('');
        }}>
        <AppText variant="detail" tone="primary" style={styles.copy}>
          {directoryBrowsing ? directoryLabels.browseNearby : directoryLabels.browseCatalogue}
        </AppText>
        <Icon name="chevron.right" size={12} />
      </Pressable>}
      {(!directoryMode || (!directoryBrowsing && !searching)) && Object.keys(nearbyBusLandmarks).map((key) => {
        const landmark = key as NearbyLandmark;
        const selected = reference?.kind === 'landmark' && reference.landmark === landmark;
        return (
          <Pressable key={landmark} accessibilityRole="button" accessibilityState={{ selected }}
            onPress={() => chooseLandmark(landmark)}
            style={({ pressed }) => [styles.landmark, selected && styles.selected, pressed && styles.pressed]}>
            <AppText variant="detail" style={styles.copy}>{labels.landmarks[landmark]}</AppText>
            <Icon name={selected ? 'checkmark' : 'chevron.right'} size={13} />
          </Pressable>
        );
      })}
    </View>
  );
  const directoryMenuButton = <Pressable accessibilityRole="button" accessibilityLabel={directoryLabels.moreOptions}
    accessibilityState={{ expanded: picking }} onPress={() => setPicking((open) => !open)}
    style={({ pressed }) => [styles.infoButton, pressed && styles.pressed]}>
    <Icon name="ellipsis" size={18} />
  </Pressable>;
  const locationIssueNote = locationIssue && (
    <View style={styles.note}>
      <Icon name="exclamationmark.circle" size={16} />
      <AppText variant="detail" tone="muted" accessibilityRole="alert" style={styles.copy}>{labels.issues[locationIssue]}</AppText>
    </View>
  );
  const showLocationAction = !locating && (!reference || picking || !!locationIssue);
  const distanceNote = (
    <View style={styles.note}>
      <Icon name="info.circle" color={colors.muted} size={14} />
      <View style={styles.copy}>
        <AppText variant="brandSubtitle" tone="muted">{labels.distanceNote}</AppText>
        {showBuses && <AppText variant="brandSubtitle" tone="muted">
          {mode === 'routes' ? labels.routeCoverage : labels.partialCoverage}
        </AppText>}
        {minibusMode && showDistanceInfo && (
          <AppText variant="brandSubtitle" tone="muted">{copy.minibus.snapshot(gmbNearbySnapshotDate())}</AppText>
        )}
        {ferryMode && <AppText variant="brandSubtitle" tone="muted">{ferryLabels.pierDistanceNote}</AppText>}
        {tramMode && <>
          <AppText variant="brandSubtitle" tone="muted">{copy.tram.distanceNote}</AppText>
          <AppText variant="brandSubtitle" tone="muted">{tramSource.attribution[locale]}</AppText>
          <AppText variant="brandSubtitle" tone="muted">{copy.tram.collectedOn(tramSource.files['STOP_TRAM.xml'].fetchedAt.slice(0, 10))}</AppText>
        </>}
        {(tramMode || (mixedNearby && tramNearbyRows.length > 0)) && (
          <AppText variant="brandSubtitle" tone="muted">{copy.tram.nearbyHint}</AppText>
        )}
        {transport && transportMode !== 'bus' && !minibusMode && !ferryMode && !tramMode && <>
          <AppText variant="brandSubtitle" tone="muted">{copy.transport.railDistanceNote}</AppText>
          <AppText variant="brandSubtitle" tone="muted">{copy.transport.railGeoCredit}</AppText>
        </>}
      </View>
    </View>
  );
  const radiusControl = reference && (
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: pickingRadius }}
      accessibilityLabel={transport ? copy.transport.straightLineRadius(range) : undefined}
      onPress={() => setPickingRadius((open) => !open)}
      style={[styles.radiusControl, transport && styles.transportRadiusControl]}>
      <AppText variant="caption" tone="primary" style={styles.shrink}>
        {transport ? range : labels.radius(range)}
      </AppText>
      <Icon name={pickingRadius ? 'chevron.up' : 'chevron.down'} size={11} />
    </Pressable>
  );

  function editQuery(value: string) {
    const next = normalizeBusQuery(value);
    if (next) {
      if (showBuses) setCatalogueRequested(true);
      if ((searching || ferryMode || tramMode) && next !== normalizedQuery) listRef.current?.scrollToOffset({ offset: 0, animated: false });
    }
    setQuery(value);
  }

  function selectTransport(next: TransportMode) {
    if (next === 'all' && ((tramMode && tramCatalogue) || (ferryMode && ferryCatalogue))) {
      setQuery('');
      setPicking(false);
    }
    setTransportMode(next);
    if (next !== 'all' && next !== 'bus') {
      setFocusSearchOnMount(false);
      if (next !== 'mtr' && next !== 'lightRail') Keyboard.dismiss();
    } else if (normalizedQuery) {
      setCatalogueRequested(true);
    }
  }

  const viewPicker = (showBuses || railCopy || minibusMode || ferryMode || tramMode) && <View accessibilityRole="tablist" style={[styles.segment, transport && styles.transportSegment]}>
    {(['routes', 'stops'] as const).map((option) => {
      const selected = view === option;
      const tone = selected ? (transport ? 'primary' : 'onPrimary') : (transport ? 'muted' : 'primary');
      return (
        <Pressable key={option} accessibilityRole="tab" accessibilityState={{ selected }}
          onPress={() => {
            if (selected) return;
            if (tramMode) {
              setTramView(option);
              return;
            }
            if (ferryMode) {
              setFerryView(option);
              return;
            }
            if (minibusMode) {
              setMinibusView(option);
              return;
            }
            if (mtrMode) {
              setMtrView(option);
              return;
            }
            if (lightRailMode) {
              setLightRailView(option);
              return;
            }
            setVisible([]);
            setMode(option);
          }}
          style={({ pressed }) => [styles.segmentOption, selected && (transport ? styles.transportSegmentSelected : styles.segmentSelected),
            pressed && styles.pressed]}>
          <Icon name={option === 'routes' ? (tramMode ? 'tram' : ferryMode ? 'ferry' : mtrMode ? 'tram.fill.tunnel' : lightRailMode ? 'train.side.front.car' : minibusMode ? 'bus.fill' : 'bus') : 'mappin'}
            size={16} color={colors[tone]} />
          <AppText variant="detail" tone={tone} style={styles.shrink}>
            {ferryMode ? (option === 'routes' ? ferryLabels.byRoute : ferryLabels.byPier)
              : option === 'routes' ? labels.byRoute : labels.byStop}
          </AppText>
        </Pressable>
      );
    })}
  </View>;

  const list = (
    <FlatList<ListItem>
      ref={listRef}
      key={listScope}
      {...scrollProps}
      style={transport ? [styles.screen, styles.transportScreen] : styles.screen}
      contentContainerStyle={[styles.content, transport && styles.transportContent, searchingBuses && styles.searchContent,
        { paddingBottom: bottom + space.section }]}
      contentInsetAdjustmentBehavior="never"
      automaticallyAdjustKeyboardInsets={transport}
      keyboardShouldPersistTaps={transport ? 'handled' : undefined}
      keyboardDismissMode={transport ? 'on-drag' : undefined}
      data={rows}
      keyExtractor={(item) => 'route' in item ? item.route.id : browseKey(item)}
      viewabilityConfig={viewability}
      onViewableItemsChanged={onViewableItemsChanged}
      renderItem={({ item }) => {
        if ('kind' in item && item.kind === 'nearby-tram-route') {
          return <TramNearbyRouteCard choice={item.choice} station={item.station} formatDistance={formatDistance} />;
        }
        if ('kind' in item && item.kind === 'nearby-tram-stop') {
          const expanded = expandedTramStop?.scope === browseScope && expandedTramStop.key === item.key;
          return <TramNearbyStopCard row={item} formatDistance={formatDistance} expanded={expanded}
            onToggle={() => setExpandedTramStop(expanded ? undefined : { scope: browseScope, key: item.key })} />;
        }
        if ('kind' in item && item.kind === 'nearby-ferry-route') {
          return ferryNearby ? <ferryNearby.HkkfNearbyRouteCard row={item} formatDistance={formatDistance} /> : null;
        }
        if ('kind' in item && item.kind === 'nearby-ferry-pier') {
          const expanded = expandedFerryPier?.scope === browseScope && expandedFerryPier.id === item.id;
          return ferryNearby ? <ferryNearby.HkkfNearbyPierCard row={item} formatDistance={formatDistance}
            expanded={expanded} onToggle={() => setExpandedFerryPier(expanded ? undefined : { scope: browseScope, id: item.id })} /> : null;
        }
        if ('kind' in item && item.kind === 'nearby-gmb-route') {
          return <GmbNearbyRouteCard row={item} distance={formatDistance(item.distance)} />;
        }
        if ('kind' in item && item.kind === 'nearby-gmb-stop') {
          const expanded = expandedGmbStop?.scope === browseScope && expandedGmbStop.id === item.id;
          return <GmbNearbyStopCard row={item} distance={item.distance === undefined ? undefined : formatDistance(item.distance)}
            expanded={expanded} onToggle={() => setExpandedGmbStop(expanded ? undefined : { scope: browseScope, id: item.id })} />;
        }
        if ('kind' in item && (item.kind === 'gmb_route' || item.kind === 'ferry_route' || item.kind === 'tram_route' || item.kind === 'tram_stop')) return <GlobalSearchResultRow result={item} first last onPress={() => {
          const target = searchResultDestination(item);
          if ('href' in target) {
            Keyboard.dismiss();
            router.push(target.href);
          }
        }} />;
        if ('kind' in item && item.kind === 'bus_stop') return <GlobalSearchResultRow result={item} first last onPress={() => {
          Keyboard.dismiss();
          router.push({ pathname: '/bus/nearby/stop', params: { source: item.source, stopId: item.stopId } });
        }} />;
        if ('kind' in item && item.kind === 'nearby-railway') {
          const distance = (item.location.position.kind === 'entrance' ? copy.transport.entranceDistance : copy.transport.referenceDistance)(
            formatDistance(item.location.distance));
          const row = item.boarding.kind === 'mtr-station' && (item.entry.kind === 'mtr-line' || item.entry.kind === 'mtr-station')
            ? <MtrEntryRow entry={item.entry} nearby={{ boarding: item.boarding, distance }} />
            : item.boarding.kind === 'light-rail-stop' && (item.entry.kind === 'light-rail-route' || item.entry.kind === 'light-rail-stop')
              ? <LightRailEntryRow entry={item.entry} nearby={{ boarding: item.boarding, distance }} /> : null;
          return mixedNearby ? <View style={styles.mixedRailRow}>{row}</View> : row;
        }
        if ('kind' in item) {
          const row = item.kind === 'light-rail-route' || item.kind === 'light-rail-stop'
            ? <LightRailEntryRow entry={item} /> : <MtrEntryRow entry={item} />;
          return mixedSearch ? <View style={styles.mixedRailRow}>{row}</View> : row;
        }
        if ('number' in item) {
          return <BusRouteRow copy={copy.bus} locale={locale} route={item} modeLabel={mixedSearch ? copy.transport.modes.bus : undefined} onPress={() => {
            Keyboard.dismiss();
            router.push({ pathname: '/bus/route', params: { routeId: item.id } });
          }} />;
        }
        if ('route' in item) {
          return <RouteCard recommendation={item} distance={formatDistance(item.stop.distance)}
            modeLabel={mixedNearby ? copy.transport.modes.bus : undefined}
            record={records[item.route.id]} fallbackError={rateLimits[item.route.target.source]} now={now}
            onPress={() => router.push(nearbyRouteHref(item.route.target))} />;
        }
        return <StopGroupCard group={item} expanded={expandedStopGroups.has(item.id)}
          modeLabel={mixedNearby ? copy.transport.modes.bus : undefined}
          formatDistance={formatDistance} onOpen={openStop} onToggle={() => toggleStopGroup(item.id)} />;
      }}
      ListHeaderComponent={directoryBrowsing || (ferryMode && searching) ? (
        <View style={styles.transportHeader}>
          {viewPicker}
          <View style={[styles.heading, styles.transportHeading]}>
            <AppText variant="homeHeading" accessibilityRole="header" style={styles.transportHeadingTitle}>
              {tramMode ? (tramView === 'routes' ? copy.tram.cityRoutes : copy.tram.cityStops)
                : ferryView === 'routes' ? ferryLabels!.searchRoutes : ferryLabels!.searchPiers}
            </AppText>
            <View style={styles.headingActions}>{directoryMenuButton}</View>
          </View>
          {landmarkPicker}
        </View>
      ) : searching ? (
        <View style={[styles.transportHeader, searchingBuses && styles.searchFeedback]}>
          {ferryMode && viewPicker}
          <AppText variant="homeHeading" accessibilityRole="header">
            {ferryMode ? (view === 'routes' ? ferryLabels.searchRoutes : ferryLabels.searchPiers) : minibusMode ? (gmbNameSearch ? copy.search.groups.transport_stop : copy.minibus.results) : railCopy?.results ?? (mixedSearch ? copy.transport.searchResults : copy.transport.busResults)}
          </AppText>
          <GmbSearchNotice state={gmb.state} retry={gmb.retry} />
          <HkkfSearchNotice state={ferry.state} retry={ferry.retry} />
          {(gmbNameSearch || showSearchCount) && (
            <AppText variant="detail" tone="muted">{copy.bus.resultCount(rows.length)}</AppText>
          )}
          {searchingBuses && catalogue.loading && busResults.length === 0 && <Loading label={copy.bus.loading} />}
          {searchingBuses && busSearchStops.status === 'not_loaded' && <Loading label={copy.search.stopsLoading} />}
          {searchingBuses && busSearchStops.status === 'failed' && <>
            <AppText variant="detail" tone="muted" accessibilityRole="alert">{copy.search.stopsFailed}</AppText>
            <ListAction label={copy.bus.retry} onPress={() => setBusSearchStops({ status: 'not_loaded' })} />
          </>}
          {searchingBuses && stopSearch?.hasMore && <AppText variant="detail" tone="muted">
            {copy.transport.stopSearchCount(stopSearch.results.length, stopSearch.totalMatches)}
          </AppText>}
          {searchingBuses && searchFailed && (
            <>
              <AppText variant="detail" tone="muted" accessibilityRole="alert">
                {searchRoutes.length ? copy.bus.updateFailed : copy.bus.loadFailed}
              </AppText>
              {!catalogue.loading && <ListAction label={copy.bus.retry} onPress={catalogue.retry} />}
            </>
          )}
        </View>
      ) : (
        <View style={[styles.header, transport && styles.transportHeader]}>
          {addFrequentRoute && transportMode === 'bus' && (
            <AppText variant="detail" tone="muted">{copy.transport.addFrequentHint}</AppText>
          )}
          {!transport && showBuses && <View style={[styles.panel, styles.reference]}>
            <View style={styles.referenceRow}>
              <View style={styles.copy}>
                <AppText variant="caption" tone="muted">{labels.reference}</AppText>
                <AppText variant="homeCardTitle" accessibilityLiveRegion="polite">
                  {locating ? labels.locating : referenceName}
                </AppText>
              </View>
              {locateAction}
            </View>
            {landmarkAction}
          </View>}
          {showBuses && !transport && landmarkPicker}
          {showBuses && !transport && locationIssueNote}
          {reference?.kind === 'current' && reference.approximate && <AppText variant="caption" tone="muted">{copy.location.approximateDistances}</AppText>}
          {showBuses && !transport && refreshFailed && <AppText variant="detail" tone="muted" accessibilityRole="alert">{labels.refreshFailed}</AppText>}
          {showBuses && !transport && distanceNote}
          {viewPicker}
          {showingNearby && <View style={[styles.heading, transport && styles.transportHeading]}>
            <AppText variant="homeHeading" accessibilityRole="header" style={transport ? styles.transportHeadingTitle : styles.copy}>
              {tramMode ? (view === 'routes' ? copy.tram.nearbyRoutes : copy.tram.nearbyStops)
                : ferryMode ? (view === 'routes' ? ferryLabels.nearbyRoutes : ferryLabels.nearbyPiers)
                : transport && (transportMode !== 'bus' || locale === 'en') ? (view === 'routes' ? copy.transport.nearbyRoutes : copy.transport.nearbyStops)
                : mode === 'routes' ? labels.routes : labels.stops}
            </AppText>
            {transport ? (
              <View style={styles.headingActions}>
                {radiusControl}
                <Pressable accessibilityRole="button" accessibilityLabel={copy.transport.distanceInfo}
                  accessibilityState={{ expanded: showDistanceInfo }} onPress={() => setShowDistanceInfo((open) => !open)}
                  style={({ pressed }) => [styles.infoButton, pressed && styles.pressed]}>
                  <Icon name="info.circle" size={18} />
                </Pressable>
                {directoryMode ? directoryMenuButton : !!reference && (
                  <Pressable accessibilityRole="button" accessibilityLabel={copy.transport.changeReference}
                    accessibilityState={{ expanded: picking }} onPress={() => setPicking((open) => !open)}
                    style={({ pressed }) => [styles.infoButton, pressed && styles.pressed]}>
                    <Icon name="ellipsis" size={18} />
                  </Pressable>
                )}
              </View>
            ) : radiusControl}
          </View>}
          {mixedNearby && tramNearby.failed && <AppText variant="detail" tone="muted" accessibilityRole="alert">{copy.tram.unavailable}</AppText>}
          {showingNearby && transport && showDistanceInfo && distanceNote}
          {showingNearby && pickingRadius && (
            <View style={styles.radiusMenu}>
              {transport && <AppText variant="caption" tone="muted" accessibilityRole="header">{copy.transport.straightLineDistance}</AppText>}
              <View style={[styles.segment, styles.radiusOptions]}>
                {radii.map((value) => (
                  <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: value === radiusMeters }}
                    onPress={() => updateRadius(value)}
                    style={({ pressed }) => [styles.segmentOption, value === radiusMeters && styles.segmentSelected, pressed && styles.pressed]}>
                    <AppText variant="caption" tone={value === radiusMeters ? 'onPrimary' : 'primary'}>{formatDistance(value)}</AppText>
                  </Pressable>
                ))}
              </View>
            </View>
          )}
          {showingNearby && transport && (
            <>
              {reference?.kind === 'landmark' && <AppText variant="caption" tone="muted">{referenceName}</AppText>}
              {locating && reference?.kind !== 'current' ? <Loading label={copy.transport.locating} /> : locationIssueNote}
              {!reference && !locating && !locationIssue && <AppText variant="detail" tone="muted">{labels.noReference}</AppText>}
              {(!reference || showLocationAction) && (
                <View style={styles.positionActions}>
                  {showLocationAction && (locationIssue === 'blocked' ? (
                    <Pressable accessibilityRole="button" onPress={() => {
                      void Linking.openSettings().catch(() => Alert.alert(copy.transport.settingsUnavailable));
                    }} style={({ pressed }) => [styles.locationButton, styles.compactLocationAction, pressed && styles.pressed]}>
                      <Icon name="gearshape" size={14} />
                      <AppText variant="caption" tone="primary" style={styles.shrink}>{copy.transport.openSettings}</AppText>
                    </Pressable>
                  ) : locateAction)}
                  {!reference && landmarkAction}
                </View>
              )}
              {landmarkPicker}
              {showBuses && refreshFailed && <AppText variant="detail" tone="muted" accessibilityRole="alert">{labels.refreshFailed}</AppText>}
              {mixedNearby && rows.length > 0 && (index === 'loading' ? <Loading label={labels.preparing} />
                : index === 'error' || (resultForRadius && !resultForRadius.stops) || (mode === 'routes' && routeResult === 'error')
                  ? <>
                    <AppText variant="detail" tone="muted" accessibilityRole="alert">{routeResult === 'error' ? labels.routeIndexError : labels.indexError}</AppText>
                    <ListAction label={copy.bus.retry} onPress={() => {
                      setVisible([]); setResult(undefined); setReload((value) => value + 1);
                    }} />
                  </> : null)}
            </>
          )}
        </View>
      )}
      ListEmptyComponent={(tramMode ? (
        tramBrowsing || tramGroup.status === 'failed' || tramNearby.failed
          ? <EmptyState icon={tramGroup.status === 'failed' || tramNearby.failed ? 'exclamationmark.circle' : 'magnifyingglass'}
            title={tramGroup.status === 'failed' || tramNearby.failed ? copy.tram.unavailable : copy.tram.noMatches} />
          : reference ? <View style={styles.header}>
            <EmptyState icon={view === 'routes' ? 'tram' : 'mappin'}
              title={(view === 'routes' ? copy.tram.noNearbyRoutes : copy.tram.noNearbyStops)(range)} />
            {!!expandedRadius && <ListAction label={labels.expand(formatDistance(expandedRadius))} onPress={() => updateRadius(expandedRadius)} />}
          </View> : null
      ) : ferryMode ? (
        searching || ferryCatalogue ? <EmptyState icon="magnifyingglass" title={view === 'routes' ? copy.ferry.noMatches : ferryLabels.noPierMatches} />
          : reference ? <View style={styles.header}>
            <EmptyState icon={view === 'routes' ? 'ferry' : 'mappin'}
              title={(view === 'routes' ? ferryLabels.noNearbyRoutes : ferryLabels.noNearbyPiers)(range)} />
            {!!expandedRadius && <ListAction label={labels.expand(formatDistance(expandedRadius))} onPress={() => updateRadius(expandedRadius)} />}
          </View> : null
      ) : minibusMode && searching ? (
        gmbNameSearch || gmb.state?.status === 'ready'
          ? <EmptyState icon="magnifyingglass" title={gmbNameSearch ? copy.minibus.noStopMatches : copy.minibus.noMatches} />
          : null
      ) : searching ? (
        gmb.state?.status !== 'loading' && ferry.state?.status !== 'loading' && (railCopy || (!catalogue.loading && (mixedSearch || searchRoutes.length > 0))) ? (
          <View style={searchingBuses && styles.searchFeedback}>
            <EmptyState icon="magnifyingglass"
              title={railCopy?.noMatches ?? (mixedSearch ? mixedEmptyTitle : copy.transport.noBusMatches)}
              detail={transportMode === 'bus' ? copy.bus.searchHint : undefined} />
          </View>
        ) : null
      ) : !showingNearby ? <TransportUnavailable copy={copy.transport} mode={transportMode} /> : transport && !reference ? null
          : (railCopy || minibusMode) ? <View style={styles.header}>
            <EmptyState icon={minibusMode ? 'bus.fill' : mtrMode ? 'tram.fill.tunnel' : 'train.side.front.car'}
              title={(view === 'routes' ? copy.transport.noNearbyRoutes : copy.transport.noNearbyStops)(range)} detail={copy.transport.nearbyHint} />
            {!!expandedRadius && <ListAction label={labels.expand(formatDistance(expandedRadius))} onPress={() => updateRadius(expandedRadius)} />}
          </View> : (
        <View style={styles.header}>
          {index === 'loading' ? <Loading label={labels.preparing} />
            : index === 'error' || (resultForRadius && !resultForRadius.stops) || (mode === 'routes' && routeResult === 'error') ? (
              <>
                <EmptyState icon="exclamationmark.circle" title={routeResult === 'error' ? labels.routeIndexError : labels.indexError} />
                <ListAction label={copy.bus.retry} onPress={() => {
                  setVisible([]);
                  setResult(undefined);
                  setReload((value) => value + 1);
                }} />
              </>
            ) : !reference ? (
              locating ? null : <EmptyState icon="mappin" title={labels.chooseReference} detail={labels.chooseReferenceDetail} />
            )
              : !resultForRadius || (mode === 'routes' && !routeResult) ? <Loading label={mode === 'routes' ? labels.searchingRoutes : labels.searching} />
                : (
                  <>
                    <EmptyState icon="bus"
                      title={mixedNearby ? (view === 'routes' ? copy.transport.noNearbyRoutes : copy.transport.noNearbyStops)(range)
                        : mode === 'routes' ? labels.noRoutes(formatDistance(radiusMeters)) : labels.noStops(formatDistance(radiusMeters))}
                      detail={mode === 'routes' && stops.length > 0 ? labels.noBoardingAssociations : undefined} />
                    {!!expandedRadius && (
                      <ListAction label={labels.expand(formatDistance(expandedRadius))} onPress={() => updateRadius(expandedRadius)} />
                    )}
                  </>
                )}
        </View>
      )) ?? undefined}
    />
  );
  if (!transport) return list;
  return (
    <View style={styles.transportPage}>
      <View style={styles.transportControls}>
        {(showBuses || railCopy || minibusMode || ferryMode || tramMode) && (
          <TransportSearch label={tramMode ? copy.tram.search : ferryMode ? copy.ferry.search : minibusMode ? copy.minibus.nearbySearch : railCopy?.search ?? (transportMode === 'all' ? copy.transport.searchAll : copy.transport.searchBuses)}
            clearLabel={copy.bus.clearInput} cancelLabel={copy.bus.cancel} query={query} onChange={editQuery}
            autoFocus={focusSearchOnMount} />
        )}
        <TransportModePicker copy={copy.transport} selected={transportMode} onSelect={selectTransport} />
      </View>
      {list}
    </View>
  );
}

function StopGroupCard({ group, expanded, formatDistance, onOpen, onToggle, modeLabel }: {
  group: NearbyStopGroup;
  expanded: boolean;
  formatDistance: (distance: number) => string;
  onOpen: (stop: NearbyBusStop) => void;
  onToggle: () => void;
  modeLabel?: string;
}) {
  const { copy, locale } = useLanguage();
  const [nearest] = group.stops;
  const name = routePlaceName({ zh: nearest.name_zh, en: nearest.name_en }, locale);
  const street = routePlaceName({ zh: nearest.street_zh, en: nearest.street_en }, locale);
  const multiple = group.stops.length > 1;
  const distance = formatDistance(nearest.distance);

  return (
    <View style={styles.panel}>
      <Pressable accessibilityRole="button" accessibilityState={multiple ? { expanded } : undefined}
        onPress={multiple ? onToggle : () => onOpen(nearest)}
        style={({ pressed }) => [styles.stop, pressed && styles.pressed]}>
        <View style={styles.stopIcon}><Icon name="bus" size={18} /></View>
        <View style={styles.copy}>
          <AppText variant="homeCardTitle">{name}</AppText>
          <AppText variant="brandSubtitle" tone="muted">
            {modeLabel && `${modeLabel} · `}
            {multiple ? copy.nearbyBus.sameNameStops(group.stops.length) : copy.bus.sources[nearest.source]}
          </AppText>
          {!multiple && !!street && <AppText variant="brandSubtitle" tone="muted">{street}</AppText>}
        </View>
        <AppText variant="caption" tone="primary" style={[styles.distance, multiple && styles.groupDistance]}>
          {multiple ? copy.nearbyBus.nearestStop(distance) : distance}
        </AppText>
        <Icon name={multiple ? expanded ? 'chevron.up' : 'chevron.down' : 'chevron.right'} size={12} />
      </Pressable>
      {multiple && expanded && group.stops.map((stop) => (
        <StopChoice key={`${stop.source}:${stop.stop_id}`} stop={stop} distance={formatDistance(stop.distance)}
          onPress={() => onOpen(stop)} />
      ))}
    </View>
  );
}

function StopChoice({ stop, distance, onPress }: { stop: NearbyBusStop; distance: string; onPress: () => void }) {
  const { copy, locale } = useLanguage();
  const { source, stop_id: stopId } = stop;
  const [routes, setRoutes] = useState<StationRoute[] | 'error'>();
  const street = routePlaceName({ zh: stop.street_zh, en: stop.street_en }, locale);

  useEffect(() => {
    let active = true;
    void readStationRoutes(source, stopId).then(
      (result) => { if (active) setRoutes(result.routes); },
      () => { if (active) setRoutes('error'); },
    );
    return () => { active = false; };
  }, [source, stopId]);

  return (
    <Pressable accessibilityRole="button" onPress={onPress}
      style={({ pressed }) => [styles.stopChoice, pressed && styles.pressed]}>
      <View style={styles.stopChoiceHeading}>
        <AppText variant="homeCardTitle" style={styles.copy}>{copy.bus.sources[source]}</AppText>
        <AppText variant="caption" tone="primary" style={styles.distance}>{distance}</AppText>
        <Icon name="chevron.right" size={12} />
      </View>
      {!!street && <AppText variant="brandSubtitle" tone="muted">{street}</AppText>}
      <AppText variant="caption" tone="muted">{copy.nearbyBus.officialStopId(stopId)}</AppText>
      {routes === undefined || routes === 'error' || routes.length === 0 ? (
        <AppText variant="brandSubtitle" tone="muted">
          {routes === undefined ? copy.busStation.loading : routes === 'error' ? copy.busStation.loadFailed : copy.busStation.notIndexed}
        </AppText>
      ) : routes.map(({ id, target, destination }) => {
        const place = routePlaceName(destination, locale);
        const direction = place ? copy.busDetail.towards(place)
          : target.source === 'nlb' ? copy.busDetail.routeOptions : copy.bus.directions[target.direction];
        const service = target.source === 'kmbLwb' && target.serviceType !== '1' ? copy.bus.service(target.serviceType) : '';
        return (
          <AppText key={id} variant="brandSubtitle" tone="muted">
            {target.number} · {direction}{service ? ` · ${service}` : ''}
          </AppText>
        );
      })}
    </Pressable>
  );
}

function RouteCard({ recommendation, distance, record, fallbackError, now, onPress, modeLabel }: {
  recommendation: NearbyRoute;
  distance: string;
  record?: StationEtaRecord;
  fallbackError?: StationEtaRecord['error'];
  now: number;
  onPress: () => void;
  modeLabel?: string;
}) {
  const { copy, locale } = useLanguage();
  const { route, stop } = recommendation;
  const { target } = route;
  const eta = copy.busEta;
  const snapshot = record?.snapshot;
  const error = record?.error ?? fallbackError;
  const view = describeEta(snapshot, error, now, !snapshot && !error, locale, eta);
  const [next, later] = view.upcoming;
  const destination = routePlaceName(next?.destination ?? route.destination, locale);
  const origin = route.origin && routePlaceName(route.origin, locale);
  const direction = destination ? copy.busDetail.towards(destination) : target.source === 'nlb'
    ? copy.busDetail.routeOptions : copy.bus.directions[target.direction];
  const name = routePlaceName({ zh: stop.name_zh, en: stop.name_en }, locale);
  const shared = snapshot && !etaIsStale(snapshot, now) && (record?.sharedThrough ?? 0) >= now;
  const status = view.status === eta.stale ? eta.stale
    : error ? eta.failed
      : shared ? copy.busStation.sharedForecast
        : view.status === eta.loading ? copy.nearbyBus.loadingForecast : copy.nearbyBus.noArrivalEstimate;
  const countdown = (minutes: number) => minutes === 0 ? eta.due : `${eta.minutes.prefix}${minutes}${eta.minutes.suffix}`;
  const notes = [...new Set([next && etaEntryNotes(next, locale), ...view.notices].filter(Boolean))];
  const fare = readAdultBusFare(target, now);

  return (
    <Pressable accessibilityRole="button" onPress={onPress}
      style={({ pressed }) => [styles.panel, styles.routeCard, pressed && styles.pressed]}>
      <View style={styles.routeMain}>
        <View style={styles.routeBadge}>
          <AppText variant="homeCardTitle" tone="onPrimary" style={styles.badgeText}>{target.number}</AppText>
        </View>
        <View style={styles.copy}>
          <AppText variant="homeCardTitle">{direction}</AppText>
          <AppText variant="brandSubtitle" tone="muted">
            {modeLabel && `${modeLabel} · `}
            {copy.bus.sources[target.source]}
            {target.source === 'kmbLwb' && target.serviceType !== '1' ? ` · ${copy.bus.service(target.serviceType)}` : ''}
          </AppText>
          {!!origin && <AppText variant="brandSubtitle" tone="muted">{copy.busStation.startsFrom(origin)}</AppText>}
        </View>
        <View style={styles.arrivals}>
          {next ? (
            <>
              <AppText variant="title" tone="primary" style={styles.arrivalText}>{countdown(next.minutes)}</AppText>
              {later && <AppText variant="brandSubtitle" tone="muted" style={styles.arrivalText}>{countdown(later.minutes)}</AppText>}
            </>
          ) : <AppText variant="caption" tone="muted" style={styles.arrivalText}>{status}</AppText>}
        </View>
      </View>
      {fare && (
        <AppText variant="brandSubtitle" tone="muted">
          {copy.nearbyBus.adultFare[fare.scope](formatAdultBusFare(fare.cents))}
        </AppText>
      )}
      {limitedServiceTimetable(target) && (
        <AppText variant="brandSubtitle" tone="muted">{copy.busDetail.limitedService}</AppText>
      )}
      {notes.map((note) => <AppText key={note} variant="brandSubtitle" tone="muted">{note}</AppText>)}
      {!!view.errorText && <AppText variant="brandSubtitle" tone="error">{view.errorText}</AppText>}
      {(!next || !!error) && !!view.updateText && <AppText variant="brandSubtitle" tone="muted">{view.updateText}</AppText>}
      {target.repeatedStop && <AppText variant="brandSubtitle" tone="muted">{eta.repeatedStop}</AppText>}
      <View style={styles.routeFooter}>
        <Icon name="mappin" size={15} />
        <AppText variant="brandSubtitle" tone="muted" style={styles.copy}>
          {copy.nearbyBus.boardingStop(name, distance)}
        </AppText>
        <View style={styles.routeLink}>
          <AppText variant="caption" tone="primary" style={styles.shrink}>{copy.nearbyBus.viewRoute}</AppText>
          <Icon name="chevron.right" size={12} />
        </View>
      </View>
    </Pressable>
  );
}

function Loading({ label }: { label: string }) {
  return (
    <View style={styles.note} accessibilityRole="progressbar">
      <ActivityIndicator color={colors.primary} />
      <AppText variant="detail" tone="muted" style={styles.copy}>{label}</AppText>
    </View>
  );
}

function ListAction({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress}
      style={({ pressed }) => [styles.panel, styles.listAction, pressed && styles.pressed]}>
      <AppText variant="detail" tone="primary">{label}</AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  transportScreen: { backgroundColor: colors.tintedBackground },
  transportPage: { flex: 1, backgroundColor: colors.tintedBackground },
  transportControls: { paddingHorizontal: homeLayout.gutter, paddingTop: space.xs, gap: space.sm },
  content: { paddingHorizontal: homeLayout.gutter, paddingTop: space.lg, gap: space.sm },
  transportContent: { paddingTop: space.sm },
  searchContent: { paddingHorizontal: 0, gap: 0 },
  searchFeedback: { paddingHorizontal: homeLayout.gutter, paddingBottom: space.sm },
  mixedRailRow: { paddingHorizontal: homeLayout.gutter, paddingBottom: space.sm },
  header: { gap: space.md },
  transportHeader: { gap: space.sm },
  panel: { backgroundColor: colors.surface, borderRadius: radius.media, borderColor: colors.border, borderWidth: StyleSheet.hairlineWidth },
  reference: { paddingHorizontal: space.md, paddingTop: space.md },
  referenceRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingBottom: space.sm },
  positionActions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  compactLocationAction: { minWidth: touchTarget, maxWidth: '100%' },
  copy: { flex: 1, minWidth: 0, gap: space.xs },
  shrink: { flexShrink: 1 },
  locationButton: {
    minHeight: touchTarget, maxWidth: '50%', flexDirection: 'row', alignItems: 'center', gap: space.xs,
    paddingHorizontal: space.sm, paddingVertical: space.xs, borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth, borderColor: colors.primarySoft,
  },
  action: { minHeight: touchTarget, flexDirection: 'row', alignItems: 'center', gap: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  landmark: { minHeight: touchTarget, flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md },
  selected: { backgroundColor: colors.tint, borderRadius: radius.media },
  note: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  heading: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingTop: space.xs },
  transportHeading: { flexWrap: 'wrap', columnGap: space.sm, rowGap: space.xs },
  transportHeadingTitle: { flexGrow: 1, flexShrink: 1, minWidth: 0 },
  headingActions: { marginStart: 'auto', maxWidth: '100%', flexDirection: 'row', flexWrap: 'wrap',
    alignItems: 'center', justifyContent: 'flex-end', columnGap: space.xs },
  radiusMenu: { gap: space.xs },
  radiusOptions: { flexWrap: 'wrap' },
  infoButton: { minHeight: touchTarget, minWidth: touchTarget, alignItems: 'center', justifyContent: 'center' },
  segment: { flexDirection: 'row', gap: space.xs, borderRadius: radius.pill, padding: space.xs, backgroundColor: colors.tint },
  segmentOption: {
    flex: 1, minHeight: touchTarget, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: space.xs, paddingHorizontal: space.sm, paddingVertical: space.xs, borderRadius: radius.pill,
  },
  segmentSelected: { backgroundColor: colors.primary },
  transportSegment: { backgroundColor: floatingTab.background },
  transportSegmentSelected: { backgroundColor: floatingTab.selected },
  radiusControl: { minHeight: touchTarget, maxWidth: '45%', flexDirection: 'row', alignItems: 'center', gap: space.xs },
  transportRadiusControl: { minWidth: touchTarget, maxWidth: '100%', justifyContent: 'center' },
  routeCard: { padding: space.md, gap: space.sm },
  routeMain: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  routeBadge: {
    minWidth: 40, maxWidth: '24%', minHeight: 36, justifyContent: 'center', paddingHorizontal: space.sm,
    paddingVertical: space.xs, backgroundColor: colors.primary, borderRadius: radius.control,
  },
  badgeText: { textAlign: 'center' },
  arrivals: { maxWidth: '32%', flexShrink: 1, alignItems: 'flex-end', gap: space.xs },
  arrivalText: { textAlign: 'right', fontVariant: ['tabular-nums'] },
  routeFooter: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingTop: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border,
  },
  routeLink: { maxWidth: '34%', flexDirection: 'row', alignItems: 'center', gap: space.xs },
  stop: { minHeight: touchTarget, flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md },
  stopIcon: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.tint, borderRadius: radius.control },
  distance: { flexShrink: 1, fontVariant: ['tabular-nums'] },
  groupDistance: { maxWidth: '35%', textAlign: 'right' },
  stopChoice: { padding: space.md, gap: space.xs, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  stopChoiceHeading: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  listAction: { minHeight: touchTarget, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.md },
  pressed: { opacity: 0.76 },
});
