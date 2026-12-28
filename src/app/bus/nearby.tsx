import { useBusTimetables } from '@/use-bus-timetables';
import { BusServiceHint } from '@/components/bus-timetable';
import { hideLimitedEmptyEta } from '@/bus-timetable';
import { NearbyDistanceSlider } from '@/components/nearby-distance-slider';
import { nearbyDefaultDistance, nearbyDistancePresets } from '@/nearby-distance';
import { useHomeTransitRouter } from '@/home-transit-intent';
import { useFocusEffect, useRoute } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, FlatList, Keyboard, Linking, Pressable, StyleSheet, View, type FlatListProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { describeEta, etaEntryNotes, etaIsStale, etaCompactTag } from '@/bus-eta';
import { mtrBusDeparture } from '@/mtr-bus-eta';
import { jointOperatorKey, isJointBusTarget } from '@/bus-service-mapping';
import { groupNearbyBusRoutes, groupStationRoutes, type NearbyBusRouteGroup } from '@/nearby-bus-groups';
import { useBusCatalogue } from '@/bus-hooks';
import { busSources, normalizeBusQuery, routePlaceName } from '@/bus-routes';
import { BusRouteRow } from '@/components/bus-ui';
import { RailwayDepartures, MinibusDeparture } from '@/components/nearby-departures';
import { TramDeparture } from '@/components/nearby-tram-departure';
import { GmbNearbyRouteCard, GmbNearbyStopCard } from '@/components/gmb-nearby-rows';
import { GmbSearchNotice } from '@/components/gmb-status';
import { GlobalSearchResultRow } from '@/components/global-search-result-row';
import { HkkfSearchNotice } from '@/components/hkkf-search-notice';
import { LightRailEntryRow } from '@/components/light-rail-ui';
import { MtrEntryRow } from '@/components/mtr-ui';
import { TramNearbyRouteCard, TramNearbyStopCard } from '@/components/tram-nearby-rows';
import { TransportSearch, TransportModePicker, TransportUnavailable, type TransportMode } from '@/components/transport-ui';
import { AppText, EmptyState, Icon } from '@/components/ui';
import { loadGlobalBusStops, railwaySearchResult, searchTransport, type BusRouteSearchResult, type BusStopSearchResult, type GlobalBusStopsState, type GmbRouteSearchResult, type FerryRouteSearchResult } from '@/global-search';
import { searchResultDestination } from '@/global-search-navigation';
import { gmbSearchCode } from '@/gmb-search';
import { useGmbSearch } from '@/gmb-query-hooks';
import { hkkfPreviewEnabled } from '@/hkkf-preview';
import { useHkkfRoutes } from '@/hkkf-query-hooks';
import { useLanguage } from '@/language';
import type { LightRailEntry } from '@/light-rail-static';
import type { MtrEntry } from '@/mtr-static';
import {
  kmbNearbyNeedsRefresh, nearbyBusSourceRevision, prepareNearbyBusIndex, readNearbyBusStops, refreshKmbNearbyStops,
  type BusSearchRadius, type NearbyBusStop,
} from '@/nearby-bus-data';
import { formatAdultBusFare, readAdultBusFare } from '@/nearby-bus-fares';
import { nearbyBusLandmarks, type NearbyLandmark } from '@/nearby-bus-landmarks';
import { gmbNearbySnapshotDate, searchGmbStopNames, type GmbNearbyResultRow, type GmbNearbyRouteRow, type GmbNearbyStopRow } from '@/nearby-gmb';
import type { FerryNearbyRow } from '@/nearby-hkkf';
import { locateNearbyBusStops, resetNearbyLocationAuthorization, type NearbyLocationIssue } from '@/nearby-bus-location';
import { nearbyLocationTrace, takeNearbyTransportNavigationDuration } from '@/nearby-location-diagnostics';
import type { TramNearbyRow } from '@/nearby-tram';
import type { NearbyRailwayRow } from '@/nearby-railway';
import { useStationEta } from '@/nearby-stop-eta-hooks';
import { groupNearbyStops, type NearbyStopGroup } from '@/nearby-stop-groups';
import { nearbyRouteHref, prepareNearbyRouteIndex, readNearbyRoutes, readStationRoutes, type StationEtaRecord, type StationRoute } from '@/nearby-stop-routes';
import { colors, floatingTab, homeLayout, radius, space, touchTarget } from '@/theme';
import { tramFeatureEnabled } from '@/tram-feature';
import type { TramRouteSearchResult, TramStopSearchResult } from '@/tram-search';
import { tramSource } from '@/tram-static';
import { useTransportListPosition } from '@/transport-list-position';

import {
  clearNearbyLocationSnapshots, nearbyHistoryAge, nearbyQueryKey, nearbyReferenceKey, nearbyTransitDistance, readNearbyBrowseState,
  readNearbySnapshot, rememberNearbyBrowseState, watchNearbyResults, type NearbyQuery, type Reference, type TransitSnapshot,
} from '@/nearby-transit-results';

let lastBusUpdateAttempt = -Infinity;
const busUpdateCooldown = 60_000;
type Results = { reference: Reference; radius: BusSearchRadius; stops?: NearbyBusStop[]; routes?: NearbyBusRouteGroup[] | 'error' };
type Mode = 'routes' | 'stops';
type NearbyItem = NearbyBusRouteGroup | NearbyStopGroup;
type ListItem = NearbyItem | BusRouteSearchResult | MtrEntry | LightRailEntry | NearbyRailwayRow | BusStopSearchResult | GmbRouteSearchResult | FerryRouteSearchResult | GmbNearbyRouteRow | GmbNearbyStopRow | FerryNearbyRow | TramRouteSearchResult | TramStopSearchResult | TramNearbyRow;
const emptyRoutes: NearbyBusRouteGroup[] = [];
const emptyTransitRows: TransitSnapshot['rows'] = [];
const emptyStops: NearbyBusStop[] = [];
const viewability = { itemVisiblePercentThreshold: 35, minimumViewTime: 250 };
// A forecast or an expanded stop can grow taller than the viewport. Measure
// visible screen area so the extra height cannot hide its own subscription.
const transportViewability = { viewAreaCoveragePercentThreshold: 5, minimumViewTime: 250 };
const radii = nearbyDistancePresets;
// Keep the 4B3 UI and coordinate snapshot out of the production dependency graph.
const ferryNearby: typeof import('@/hkkf-nearby-preview') | undefined =
  hkkfPreviewEnabled ? require('@/hkkf-nearby-preview') : undefined;

function browseKey(item: ListItem) {
  if ('kind' in item && (item.kind === 'bus_route' || item.kind === 'bus_stop' || item.kind === 'gmb_route' || item.kind === 'ferry_route' || item.kind === 'tram_route' || item.kind === 'tram_stop'
    || item.kind === 'nearby-tram-route' || item.kind === 'nearby-tram-stop')) return item.key;
  if ('kind' in item && (item.kind === 'nearby-gmb-route' || item.kind === 'nearby-gmb-stop' || item.kind === 'nearby-ferry-pier' || item.kind === 'nearby-ferry-route')) return item.kind + ':' + item.id;
  if ('kind' in item && item.kind !== 'nearby-railway') return railwaySearchResult(item).key;
  if ('kind' in item) return `${item.kind}:${item.id}`;
  // Distances and the selected variant can change while the physical boarding group stays the same.
  return 'route' in item ? item.key : item.id;
}

function isNearbyBusRoute(item: ListItem): item is NearbyBusRouteGroup {
  return !('kind' in item) && 'route' in item;
}

export default function NearbyBusScreen({ transport = false, addFrequentRoute = false }: {
  transport?: boolean; addFrequentRoute?: boolean;
} = {}) {
  const { copy, locale } = useLanguage();
  const router = useHomeTransitRouter();
  const labels = copy.nearbyBus;
  const { bottom } = useSafeAreaInsets();
  const { key: sessionKey } = useRoute();
  const rememberBrowse = transport && !addFrequentRoute;
  const [previousBrowse] = useState(() => rememberBrowse ? readNearbyBrowseState(sessionKey) : undefined);
  const [storedReference, setReference] = useState<Reference | undefined>(() => {
    const previous = previousBrowse?.reference;
    return previous?.kind === 'current' && Date.now() - previous.locatedAt >= nearbyHistoryAge ? undefined : previous;
  });
  const [authorized, setAuthorized] = useState(false);
  const [currentConfirmed, setCurrentConfirmed] = useState(false);
  const [slowLocation, setSlowLocation] = useState(false);
  const reference = transport && storedReference?.kind === 'current' && !authorized ? undefined : storedReference;
  const [referenceRevision, setReferenceRevision] = useState(0);
  const [selectedTransportMode, setTransportMode] = useState<TransportMode>(addFrequentRoute ? 'bus' : previousBrowse?.mode ?? 'all');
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
  const [mode, setMode] = useState<Mode>(previousBrowse?.views.all ?? 'routes');
  const [mtrView, setMtrView] = useState<Mode>(previousBrowse?.views.mtr ?? 'routes');
  const [lightRailView, setLightRailView] = useState<Mode>(previousBrowse?.views.lightRail ?? 'routes');
  const [tramView, setTramView] = useState<Mode>(previousBrowse?.views.tram ?? 'routes');
  const [catalogues, setCatalogues] = useState({ tram: false, ferry: false });
  const tramCatalogue = catalogues.tram;
  const ferryCatalogue = catalogues.ferry;
  const [expandedTramStop, setExpandedTramStop] = useState<{ scope: string; key: string }>();
  const [minibusView, setMinibusView] = useState<Mode>(previousBrowse?.views.minibus ?? 'routes');
  const [ferryView, setFerryView] = useState<Mode>(previousBrowse?.views.ferry ?? 'routes');
  const [expandedFerryPier, setExpandedFerryPier] = useState<{ scope: string; id: string }>();
  const [expandedGmbStop, setExpandedGmbStop] = useState<{ scope: string; id: string }>();
  const [expandedStopGroups, setExpandedStopGroups] = useState<Set<string>>(() => new Set());
  const [radiusMeters, setRadiusMeters] = useState<BusSearchRadius>(previousBrowse?.radius ?? nearbyDefaultDistance);
  const [customRadius, setCustomRadius] = useState(previousBrowse?.customRadius ?? nearbyDefaultDistance);
  const [pickingCustomRadius, setPickingCustomRadius] = useState(false);
  const [pickingRadius, setPickingRadius] = useState(false);
  const [showDistanceInfo, setShowDistanceInfo] = useState(false);
  const [picking, setPicking] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locationIssue, setLocationIssue] = useState<NearbyLocationIssue>();
  const locationRequest = useRef<AbortController | null>(null);
  const locationActive = useRef(false);
  const locationTrace = useRef(nearbyLocationTrace('transport'));
  const landmarkSelected = useRef(storedReference?.kind === 'landmark');
  const [nearbyActive, setNearbyActive] = useState(false);
  const [busRevision, setBusRevision] = useState(nearbyBusSourceRevision);
  const [transitResult, setTransitResult] = useState<TransitSnapshot>();

  const [index, setIndex] = useState<'loading' | 'error' | number>('loading');
  const [reload, setReload] = useState(0);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [result, setResult] = useState<Results>();

  useEffect(() => {
    if (transport) return;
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
  }, [reload, transport]);

  useEffect(() => {
    if (transport || !reference || typeof index !== 'number') return;
    let active = true;
    const query = { reference, radius: radiusMeters };
    void readNearbyBusStops(reference.point, radiusMeters).then(async (stops) => {
      if (!active) return;
      const routes = await readNearbyRoutes(stops).then(groupNearbyBusRoutes).catch(() => 'error' as const);
      if (active) setResult({ ...query, stops, routes });
    }, () => { if (active) setResult(query); });
    return () => { active = false; };
  }, [index, radiusMeters, reference, transport]);

  const resultForRadius = result && result.radius === radiusMeters && result.reference === reference ? result : undefined;
  const stops = resultForRadius?.stops ?? emptyStops;
  const showBuses = transportMode === 'all' || transportMode === 'bus';
  useBusTimetables(showBuses && nearbyActive);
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
  const busResultCount = transportMatches.routes.bus?.results.length ?? 0;
  const stopSearch = transportMatches.stops.bus;
  const searchResults = useMemo(() => [...transportMatches.routes.results, ...transportMatches.stops.results]
    .map((result) => 'entry' in result ? result.entry : result), [transportMatches]);
  const searchFailed = busSources.some((source) => catalogue.failed[source]);
  const gmbSearchIncomplete = gmb.state?.status === 'failed' || gmb.state?.status === 'partial';
  const mixedEmptyTitle = gmbSearchIncomplete || ferry.state?.status === 'failed' ? copy.search.emptyAvailable
    : searchFailed ? copy.transport.noRailMatches : copy.transport.noMatches;
  const showSearchCount = (minibusMode && gmb.state?.status === 'ready') || Boolean(railCopy) || (mixedSearch
    ? searchResults.length > 0 || (!catalogue.loading && !searchFailed)
    : searchResults.length > 0 || (searchRoutes.length > 0 && !catalogue.loading));
  const stopGroups = useMemo(() => showBuses && mode === 'stops' ? groupNearbyStops(stops) : [], [mode, showBuses, stops]);
  const routeResult = resultForRadius?.routes;
  const view = tramMode ? tramView : ferryMode ? ferryView : minibusMode ? minibusView : mtrMode ? mtrView : lightRailMode ? lightRailView : mode;
  const referenceKey = reference && nearbyReferenceKey(reference);
  // An identical fresh fix renews authorization without recomputing the same catchment.
  const nearbyQuery = useMemo<NearbyQuery | undefined>(() => transport && needsNearbyLocation && reference
    ? { reference, radius: radiusMeters, view, mode: transportMode } : undefined,
  [transport, needsNearbyLocation, referenceKey, radiusMeters, view, transportMode]);
  const queryKey = nearbyQuery && nearbyQueryKey(nearbyQuery);
  const snapshot = readNearbySnapshot(nearbyQuery);
  const nextResult = transitResult?.key === queryKey && transitResult?.busRevision === busRevision ? transitResult : undefined;
  const previousResult = nearbyQuery && transitResult && transitResult.query.reference.kind === 'current'
    && reference?.kind === 'current' && transitResult.query.radius === radiusMeters
    && transitResult.query.mode === transportMode && transitResult.query.view === view
    && Date.now() - transitResult.obtainedAt < nearbyHistoryAge ? transitResult : undefined;
  // Keep a coherent old catchment while a new point is being queried. Publish all
  // providers from the new point together when its remaining providers settle.
  const radiusPreview = useMemo(() => {
    if (!nearbyQuery || !transitResult || transitResult.query.radius === radiusMeters
      || nearbyReferenceKey(transitResult.query.reference) !== referenceKey
      || transitResult.query.mode !== transportMode || transitResult.query.view !== view
      || Date.now() - transitResult.obtainedAt >= nearbyHistoryAge) return;
    return { ...transitResult, rows: transitResult.rows.filter(row => nearbyTransitDistance(row) <= radiusMeters) };
  }, [nearbyQuery, transitResult, radiusMeters, referenceKey, transportMode, view]);
  const displayed = snapshot && !snapshot.failed.length ? snapshot : nextResult ?? snapshot ?? previousResult ?? radiusPreview;
  const cachedPosition = displayed?.query.reference.kind === 'current'
    && (!currentConfirmed || nearbyReferenceKey(displayed.query.reference) !== referenceKey);
  const loadingTransit = Boolean(nearbyQuery && (!displayed || displayed.pending
    || displayed.key !== queryKey || (showBuses && displayed.busRevision !== busRevision)));
  const failedTransit = displayed?.failed ?? [];
  const tramNearbyRows = displayed?.providers.tram ?? [];
  const liveRows = displayed?.rows ?? emptyTransitRows;
  const tramGroup = tramView === 'routes' ? transportMatches.routes : transportMatches.stops;
  const ferryRows = useMemo(() => {
    if (!ferryMode || !ferryNearby) return undefined;
    if (ferryCatalogue) return ferryNearby.readHkkfCatalogue(normalizedQuery, ferryView);
    if (searching) return ferryNearby.searchHkkfNearbyCatalogue(normalizedQuery, ferryView);
    return undefined;
  }, [ferryMode, ferryCatalogue, searching, normalizedQuery, ferryView]);
  const rows: ListItem[] = tramBrowsing
    ? tramGroup.results.filter((result) => result.kind === 'tram_route' || result.kind === 'tram_stop')
    : ferryRows ?? (gmbNameSearch ? gmbStops : searching ? searchResults
      : transport ? liveRows : mode === 'stops' ? stopGroups : Array.isArray(routeResult) ? routeResult : emptyRoutes);

  useEffect(() => {
    if (!rememberBrowse) return;
    rememberNearbyBrowseState({ sessionKey, reference: storedReference, radius: radiusMeters, customRadius, mode: selectedTransportMode,
      views: { all: mode, bus: mode, mtr: mtrView, lightRail: lightRailView, minibus: minibusView, tram: tramView, ferry: ferryView } });
  }, [rememberBrowse, sessionKey, storedReference, radiusMeters, customRadius, selectedTransportMode, mode, mtrView, lightRailView, minibusView, tramView, ferryView]);

  useEffect(() => {
    if (!transport || !nearbyActive || !needsNearbyLocation || !showBuses) return;
    const trace = locationTrace.current;
    const controller = new AbortController();
    void prepareNearbyRouteIndex(trace).catch(() => {});
    void prepareNearbyBusIndex(trace).then(async sources => {
      if (controller.signal.aborted) return;
      if (!kmbNearbyNeedsRefresh(sources) || Date.now() - lastBusUpdateAttempt < busUpdateCooldown) return;
      lastBusUpdateAttempt = Date.now();
      try {
        await refreshKmbNearbyStops(controller.signal, trace);
        if (!controller.signal.aborted) setBusRevision(nearbyBusSourceRevision());
      } catch {
        if (!controller.signal.aborted) setRefreshFailed(true);
      }
    }).catch(() => {}); // Provider preparation errors are reported by the query.
    return () => controller.abort();
  }, [transport, nearbyActive, needsNearbyLocation, showBuses]);

  useEffect(() => {
    if (!nearbyQuery || !nearbyActive) return;
    const trace = locationTrace.current;
    const cached = readNearbySnapshot(nearbyQuery);
    if (cached && !cached.failed.length) {
      trace.mark('snapshot', { result: 'hit', count: cached.rows.length });
      setTransitResult(cached);
      return;
    }
    trace.mark('snapshot', { result: cached ? 'partial' : 'miss', count: cached?.rows.length });
    return watchNearbyResults(nearbyQuery, trace, browseKey, next => {
      setTransitResult(previous => (
        next.pending && previous && !previous.pending && previous.rows.length && previous.key !== next.key
        && previous.query.reference.kind === 'current' && next.query.reference.kind === 'current'
        && previous.query.radius === next.query.radius && previous.query.mode === next.query.mode
        && previous.query.view === next.query.view && Date.now() - previous.obtainedAt < nearbyHistoryAge
      ) ? previous : next);
    });
  }, [nearbyQuery, nearbyActive, busRevision, reload]);

  const reportedRows = useRef({ first: false, complete: undefined as TransitSnapshot | undefined });
  useEffect(() => {
    if (!displayed || !nearbyQuery || !nearbyActive) return;
    const trace = locationTrace.current;
    if (displayed.rows.length && !reportedRows.current.first) {
      reportedRows.current.first = true;
      trace.mark('first-results', { count: displayed.rows.length, result: cachedPosition ? 'history' : 'current' });
    }
    if (!displayed.pending && displayed.key === queryKey && reportedRows.current.complete !== displayed) {
      reportedRows.current.complete = displayed;
      if (!displayed.failed.length) trace.mark('complete-results', { count: displayed.rows.length });
    }
    if (!loadingTransit && !locating) trace.mark('refresh-complete', { result: displayed.failed.length || cachedPosition ? 'partial-or-history' : 'ready' });
  }, [displayed, nearbyQuery, queryKey, nearbyActive, cachedPosition, loadingTransit, locating]);

  const mixedNearby = transport && transportMode === 'all' && !searching;
  const nearbyScope = `${view}:${referenceRevision}:${radiusMeters}`;
  const contentScope = directoryBrowsing ? `catalogue:${view}` : searching ? (ferryMode ? `search:${ferryView}` : 'search') : nearbyScope;
  const listScope = transport ? `${transportMode}:${contentScope}` : nearbyScope;
  const browseScope = searching ? `${listScope}:${normalizedQuery}` : listScope;
  const checkingAuthorization = transport && !searching && storedReference?.kind === 'current' && !authorized;
  const { recordVisible, scrollProps } = useTransportListPosition<ListItem>(transport, browseScope, rows, listRef, browseKey, checkingAuthorization);
  const routeRows = useMemo(() => transport
    ? (!nearbyActive || searching || directoryBrowsing || cachedPosition || displayed?.key !== queryKey
      ? emptyRoutes : liveRows.filter((row): row is NearbyBusRouteGroup => 'route' in row))
    : showBuses && mode === 'routes' && Array.isArray(routeResult) ? routeResult : emptyRoutes,
  [transport, nearbyActive, searching, directoryBrowsing, cachedPosition, displayed?.key, queryKey, liveRows, showBuses, mode, routeResult]);
  const etaRoutes = useMemo(() => routeRows.map(({ route }) => route), [routeRows]);
  const { records, now, rateLimits, refreshing, setVisible } = useStationEta(etaRoutes, locale, true);
  const [visibleBoardings, setVisibleBoardings] = useState<ReadonlySet<string>>(() => new Set());
  const departuresEnabled = transport && nearbyActive && !searching && !directoryBrowsing && !cachedPosition
    && !!displayed && displayed.key === queryKey;
  const onViewableItemsChanged = useCallback(({ viewableItems }: Parameters<NonNullable<FlatListProps<ListItem>['onViewableItemsChanged']>>[0]) => {
    if (transport) {
      recordVisible(viewableItems);
      const keys = viewableItems.flatMap(({item}) => 'kind' in item && item.kind.startsWith('nearby-') ? [browseKey(item)] : []);
      setVisibleBoardings(old => keys.length === old.size && keys.every(key => old.has(key)) ? old : new Set(keys));
    }
    setVisible(viewableItems.flatMap(({ item }) => isNearbyBusRoute(item) ? [item.route.id] : []));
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
      && !!previous.approximate === !!value.approximate ? { ...previous, locatedAt: value.locatedAt } : value);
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
    reportedRows.current = { first: false, complete: undefined };
    locationTrace.current.mark('enter', {
      result: allowPermissionPrompt ? 'manual' : 'automatic',
      durationMs: transport ? takeNearbyTransportNavigationDuration() : undefined,
    });
    setLocating(true);
    setLocationIssue(undefined);
    if (allowPermissionPrompt) setPicking(false);
    // A passive detail return keeps the mounted list at its native offset.
    // Revocation, backgrounding and explicit relocation still invalidate the fix.
    if (transport && allowPermissionPrompt) {
      setAuthorized(false);
      setCurrentConfirmed(false);
    }
    if (!transport) {
      setPickingRadius(false);
      setReference((previous) => previous?.kind === 'current' ? undefined : previous);
    }

    let authorizedForRequest = false;
    const location = await locateNearbyBusStops(controller.signal, !allowPermissionPrompt && transport ? 'undetermined' : allowPermissionPrompt, transport && !allowPermissionPrompt, locationTrace.current, approximate => {
      if (transport && locationRequest.current === controller) {
        authorizedForRequest = true;
        if (approximate) setReference(previous => previous?.kind === 'current' && !previous.approximate ? undefined : previous);
        setAuthorized(true);
      }
    });
    if (locationRequest.current !== controller) return;
    locationRequest.current = null;
    setLocating(false);

    if (location.kind === 'position') {
      landmarkSelected.current = false;
      setAuthorized(true);
      setCurrentConfirmed(true);
      updateReference({ kind: 'current', point: location.point, approximate: location.approximate, locatedAt: Date.now() }, allowPermissionPrompt);
    } else if (location.kind !== 'cancelled') {
      if (transport) setCurrentConfirmed(false);
      if (transport && (!authorizedForRequest || location.kind === 'outside')) {
        clearNearbyLocationSnapshots();
        setTransitResult(undefined);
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
      if (transport) {
        setNearbyActive(true);
        setBusRevision(nearbyBusSourceRevision());
      }
      void requestLocation(false);
    }

    const subscription = AppState.addEventListener('change', (state) => {
      // iOS can become temporarily inactive while the permission prompt is open.
      if (state === 'background') {
        locationActive.current = false;
        setNearbyActive(false);
        setAuthorized(false);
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
      if (transport) setNearbyActive(false);
      cancelLocation();
    };
  }, [cancelLocation, needsNearbyLocation, requestLocation, transport]));

  useEffect(() => {
    setSlowLocation(false);
    if (!transport || !locating) return;
    locationTrace.current.mark('feedback');
    const timer = setTimeout(() => setSlowLocation(true), 3000);
    return () => clearTimeout(timer);
  }, [transport, locating]);

  useEffect(() => {
    if (!nearbyActive || currentConfirmed || storedReference?.kind !== 'current') return;
    const expire = () => setReference(previous => previous === storedReference ? undefined : previous);
    const remaining = storedReference.locatedAt + nearbyHistoryAge - Date.now();
    if (remaining <= 0) { expire(); return; }
    const timer = setTimeout(expire, remaining);
    return () => clearTimeout(timer);
  }, [nearbyActive, currentConfirmed, storedReference]);

  function updateRadius(value: BusSearchRadius) {
    setPickingRadius(false);
    setPickingCustomRadius(false);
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

  const expandedRadius = radii.find(value => value > radiusMeters);
  const referenceName = cachedPosition ? copy.transport.lastLocation : reference?.kind === 'landmark' ? labels.landmarkReference(labels.landmarks[reference.landmark])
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
      keyExtractor={browseKey}
      viewabilityConfig={transport ? transportViewability : viewability}
      onViewableItemsChanged={onViewableItemsChanged}
      renderItem={({ item }) => {
        const showDeparture = departuresEnabled && visibleBoardings.has(browseKey(item));
        if ('kind' in item && item.kind === 'nearby-tram-route') {
          return <TramNearbyRouteCard forecast={showDeparture && <TramDeparture choice={item.choice} />} choice={item.choice} station={item.station} formatDistance={formatDistance} />;
        }
        if ('kind' in item && item.kind === 'nearby-tram-stop') {
          const expanded = expandedTramStop?.scope === browseScope && expandedTramStop.key === item.key;
          return <TramNearbyStopCard forecast={showDeparture ? choice => <TramDeparture choice={choice} /> : undefined} row={item} formatDistance={formatDistance} expanded={expanded}
            onToggle={() => setExpandedTramStop(expanded ? undefined : { scope: browseScope, key: item.key })} />;
        }
        if ('kind' in item && item.kind === 'nearby-ferry-route') {
          return ferryNearby ? <ferryNearby.HkkfNearbyRouteCard forecast={showDeparture && <ferryNearby.FerryDeparturePreview direction={item.sailing.direction} />} row={item} formatDistance={formatDistance} /> : null;
        }
        if ('kind' in item && item.kind === 'nearby-ferry-pier') {
          const expanded = expandedFerryPier?.scope === browseScope && expandedFerryPier.id === item.id;
          return ferryNearby ? <ferryNearby.HkkfNearbyPierCard forecast={showDeparture ? direction => <ferryNearby.FerryDeparturePreview direction={direction} /> : undefined} row={item} formatDistance={formatDistance}
            expanded={expanded} onToggle={() => setExpandedFerryPier(expanded ? undefined : { scope: browseScope, id: item.id })} /> : null;
        }
        if ('kind' in item && item.kind === 'nearby-gmb-route') {
          return <GmbNearbyRouteCard forecast={showDeparture && <MinibusDeparture visit={item.visit} />} row={item} distance={formatDistance(item.distance)} />;
        }
        if ('kind' in item && item.kind === 'nearby-gmb-stop') {
          const expanded = expandedGmbStop?.scope === browseScope && expandedGmbStop.id === item.id;
          return <GmbNearbyStopCard forecast={showDeparture ? visit => <MinibusDeparture visit={visit} /> : undefined} row={item} distance={item.distance === undefined ? undefined : formatDistance(item.distance)}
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
        if ('kind' in item && item.kind === 'bus_route') {
          return <BusRouteRow copy={copy.bus} locale={locale} route={item.route} group={item.group}
            modeLabel={mixedSearch ? copy.transport.modes.bus : undefined}
            onPress={() => {
              Keyboard.dismiss();
              router.push({ pathname: '/bus/route', params: { routeId: item.route.id } });
            }} />;
        }
        if ('kind' in item && item.kind === 'nearby-railway') {
          const range = formatDistance(item.location.distance);
          const entrance = item.location.position.kind === 'entrance';
          const distance = (entrance ? copy.transport.entranceDistance : copy.transport.referenceDistance)(range);
          const row = item.boarding.kind === 'mtr-station' && (item.entry.kind === 'mtr-line' || item.entry.kind === 'mtr-station')
            ? <MtrEntryRow entry={item.entry} nearby={{ boarding: item.boarding, distance, range, entrance, forecast: showDeparture && <RailwayDepartures row={item} /> }} />
            : item.boarding.kind === 'light-rail-stop' && (item.entry.kind === 'light-rail-route' || item.entry.kind === 'light-rail-stop')
              ? <LightRailEntryRow entry={item.entry} nearby={{ boarding: item.boarding, distance, range, entrance, forecast: showDeparture && <RailwayDepartures row={item} /> }} /> : null;
          return mixedNearby && view === 'stops' ? <View style={styles.mixedRailRow}>{row}</View> : row;
        }
        if ('kind' in item) {
          const row = item.kind === 'light-rail-route' || item.kind === 'light-rail-stop'
            ? <LightRailEntryRow entry={item} /> : <MtrEntryRow entry={item} />;
          return mixedSearch ? <View style={styles.mixedRailRow}>{row}</View> : row;
        }
        if ('route' in item) {
          return <RouteCard recommendation={item} distance={formatDistance(item.stop.distance)}
            modeLabel={mixedNearby ? copy.transport.modes.bus : undefined}
            record={cachedPosition ? undefined : records[item.route.id]} refreshing={refreshing?.has(item.route.id)}
            fallbackError={cachedPosition ? undefined : rateLimits[item.route.target.source]} now={now}
            showEta={!cachedPosition}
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
          {searchingBuses && catalogue.loading && busResultCount === 0 && <Loading label={copy.bus.loading} />}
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
          {showingNearby && transport && showDistanceInfo && distanceNote}
          {showingNearby && pickingRadius && (
            <View style={styles.radiusMenu}>
              {transport && <AppText variant="caption" tone="muted" accessibilityRole="header">{copy.transport.straightLineDistance}</AppText>}
              <View style={[styles.segment, styles.radiusOptions]}>
                {radii.map((value) => (
                  <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: value === radiusMeters }}
                    onPress={() => updateRadius(value)}
                    style={({ pressed }) => [styles.segmentOption, styles.radiusOption, value === radiusMeters && styles.segmentSelected, pressed && styles.pressed]}>
                    <AppText variant="caption" style={styles.radiusLabel} tone={value === radiusMeters ? 'onPrimary' : 'primary'}>{formatDistance(value)}</AppText>
                  </Pressable>
                ))}
                <Pressable accessibilityRole="button" accessibilityState={{ expanded: pickingCustomRadius }}
                  onPress={() => setPickingCustomRadius(true)}
                  style={({ pressed }) => [styles.segmentOption, styles.radiusOption, pressed && styles.pressed]}>
                  <AppText variant="caption" style={styles.radiusLabel} tone="primary">{labels.customDistance}</AppText>
                </Pressable>
              </View>
              {pickingCustomRadius && <View style={styles.radiusMenu}>
                <AppText variant="detail">{labels.customDistance} · {formatDistance(customRadius)}</AppText>
                <NearbyDistanceSlider value={customRadius} onChange={setCustomRadius}
                  label={labels.distanceSlider} valueText={formatDistance(customRadius)} />
                <View style={styles.radiusOptions}>
                  <Pressable accessibilityRole="button" onPress={() => { setPickingCustomRadius(false); setPickingRadius(false); }}
                    style={({ pressed }) => [styles.segmentOption, styles.radiusOption, pressed && styles.pressed]}>
                    <AppText variant="detail" style={styles.radiusLabel} tone="primary">{labels.cancelDistance}</AppText>
                  </Pressable>
                  <Pressable accessibilityRole="button" onPress={() => updateRadius(customRadius)}
                    style={({ pressed }) => [styles.segmentOption, styles.radiusOption, styles.segmentSelected, pressed && styles.pressed]}>
                    <AppText variant="detail" style={styles.radiusLabel} tone="onPrimary">{labels.applyDistance}</AppText>
                  </Pressable>
                </View>
              </View>}
            </View>
          )}
          {showingNearby && transport && (
            <>
              {reference?.kind === 'landmark' && <AppText variant="caption" tone="muted">{referenceName}</AppText>}
              {cachedPosition ? <AppText variant="caption" tone="muted" accessibilityLiveRegion="polite">
                {locating || loadingTransit ? copy.transport.lastLocationUpdating : locationIssue ? copy.transport.lastLocationFailed : copy.transport.lastLocation}
              </AppText> : locating && !rows.length ? <Loading label={slowLocation ? copy.location.slow : copy.transport.locating} /> : locationIssueNote}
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
              {loadingTransit && !cachedPosition && <AppText variant="caption" tone="muted" accessibilityLiveRegion="polite">
                {rows.length ? copy.transport.partialNearby : labels.preparing}
              </AppText>}
              {failedTransit.length > 0 && <>
                <AppText variant="detail" tone="muted" accessibilityRole="alert">
                  {failedTransit.includes('bus') ? labels.indexError : failedTransit.includes('tram') ? copy.tram.unavailable : copy.transport.partialNearbyFailed}
                </AppText>
                <ListAction label={copy.bus.retry} onPress={() => setReload(value => value + 1)} />
              </>}
            </>
          )}
        </View>
      )}
      ListEmptyComponent={(transport && nearbyQuery && (loadingTransit || failedTransit.length) ? null : tramMode ? (
        tramBrowsing || tramGroup.status === 'failed'
          ? <EmptyState icon={tramGroup.status === 'failed' ? 'exclamationmark.circle' : 'magnifyingglass'}
            title={tramGroup.status === 'failed' ? copy.tram.unavailable : copy.tram.noMatches} />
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
          : transport ? <View style={styles.header}>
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
  const groups = useMemo(() => Array.isArray(routes) ? groupStationRoutes(routes) : [], [routes]);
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
      ) : groups.map(({ key, route: { target, destination, repeatedVisit }, terminalName, members }) => {
        const place = routePlaceName(destination, locale);
        const direction = place ? copy.busDetail.towards(place)
          : target.source === 'nlb' ? copy.busDetail.routeOptions : copy.bus.directions[target.direction];
        const terminal = terminalName && routePlaceName(terminalName, locale);
        return (
          <View key={key}>
          <AppText variant="brandSubtitle" tone="muted">
            {target.number} · {direction}{terminal ? ` · ${terminal}` : ''}
            {repeatedVisit ? ` · ${copy.busDetail.stopOrder(target.stopSeq)}` : ''}
          </AppText>
          <BusServiceHint identity={target} destination={destination} selectedOnly={members.length > 1} />
          </View>
        );
      })}
    </Pressable>
  );
}

function RouteCard({ recommendation, distance, record, refreshing, fallbackError, now, onPress, modeLabel, showEta = true }: {
  recommendation: NearbyBusRouteGroup;
  distance: string;
  record?: StationEtaRecord;
  refreshing?: boolean;
  fallbackError?: StationEtaRecord['error'];
  now: number;
  onPress: () => void;
  modeLabel?: string;
  showEta?: boolean;
}) {
  const { copy, locale } = useLanguage();
  const { route, stop } = recommendation;
  const { target } = route;
  const eta = copy.busEta;
  const error = record?.error ?? fallbackError;
  const snapshot = refreshing && !error && record?.snapshot && etaIsStale(record.snapshot, now)
    ? undefined : record?.snapshot;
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
  const notes = [...new Set([next && etaEntryNotes(next, locale, eta), ...view.notices].filter(Boolean))];
  const hideEmpty = hideLimitedEmptyEta(target, snapshot, error, now, route.destination);
  const fare = readAdultBusFare(target, now);
  const terminal = recommendation.terminalName && routePlaceName(recommendation.terminalName, locale);

  return (
    <Pressable accessibilityRole="button" onPress={onPress}
      style={({ pressed }) => [styles.panel, styles.routeCard, pressed && styles.pressed]}>
      <View style={styles.routeMain}>
        <View style={styles.routeBadge}>
          <AppText variant="homeCardTitle" tone="onPrimary" style={styles.badgeText}>{target.number}</AppText>
        </View>
        <View style={styles.copy}>
          <AppText variant="homeCardTitle">{direction}</AppText>
          {mtrBusDeparture(target) && <AppText variant="brandSubtitle" tone="muted">{eta.mtrDeparture}</AppText>}
          <AppText variant="brandSubtitle" tone="muted">
            {modeLabel && `${modeLabel} · `}
            {isJointBusTarget(target) ? copy.bus[jointOperatorKey(target.number)] : copy.bus.sources[target.source]}
          </AppText>
          {!!origin && <AppText variant="brandSubtitle" tone="muted">{copy.busStation.startsFrom(origin)}</AppText>}
          {!!terminal && terminal !== destination && <AppText variant="brandSubtitle" tone="muted">{terminal}</AppText>}
          {route.repeatedVisit && <AppText variant="brandSubtitle" tone="muted">{copy.busDetail.stopOrder(target.stopSeq)}</AppText>}
        </View>
        {showEta && !hideEmpty && <View style={styles.arrivals}>
          {next ? (
            <>
              <AppText variant="title" tone="primary" style={styles.arrivalText}>
                {`${countdown(next.minutes)}${etaCompactTag(next, eta) ? ` · ${etaCompactTag(next, eta)}` : ''}`}
              </AppText>
              {later && <AppText variant="brandSubtitle" tone="muted" style={styles.arrivalText}>
                {`${countdown(later.minutes)}${etaCompactTag(later, eta) ? ` · ${etaCompactTag(later, eta)}` : ''}`}
              </AppText>}
            </>
          ) : <AppText variant="caption" tone="muted" style={styles.arrivalText}>{status}</AppText>}
        </View>}
      </View>
      {showEta && !hideEmpty && recommendation.members.length > 1 && (
        <AppText variant="brandSubtitle" tone="muted">{copy.nearbyBus.selectedOptionArrivals}</AppText>
      )}
      {fare && (
        <AppText variant="brandSubtitle" tone="muted">
          {copy.nearbyBus.adultFare[fare.scope](formatAdultBusFare(fare.cents))}
        </AppText>
      )}
      <BusServiceHint identity={target} destination={route.destination} selectedOnly={recommendation.members.length > 1} />
      {notes.map((note) => <AppText key={note} variant="brandSubtitle" tone="muted">{note}</AppText>)}
      {!!view.errorText && <AppText variant="brandSubtitle" tone="error">{view.errorText}</AppText>}
      {!hideEmpty && (!next || !!error) && !!view.updateText && <AppText variant="brandSubtitle" tone="muted">{view.updateText}</AppText>}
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
  radiusOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  radiusOption: { flexBasis: 80, flexGrow: 1, flexShrink: 0, maxWidth: '100%' },
  radiusLabel: { flexShrink: 1, textAlign: 'center' },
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
