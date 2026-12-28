import { useFocusEffect, useLocalSearchParams, useNavigation, useRoute, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, FlatList, Linking, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import type { Region } from 'react-native-maps';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { FacilityDetails, FacilitySelectionCard, FacilityServiceNotice, PetGardenTypeBadge, SharedPetRules, facilityDistance, facilityPlace } from '@/components/facility-selection-card';
import { facilityVisuals, NearbyFacilitiesMap, type NearbyFacilitiesMapHandle } from '@/components/nearby-facilities-map';
import { NearbyLocationFeedback } from '@/components/nearby-location-feedback';
import { NearbySearchSheet } from '@/components/nearby-search-sheet';
import { TabSwipeRegion } from '@/components/tab-swipe';
import { AppText, Icon } from '@/components/ui';
import { loadFacilityFavorites } from '@/facility-favorite-hooks';
import { resolveStableFacilityIdentity } from '@/facility-identity';
import { facilityCategories, nearbyFacilityCategory, facilityId, facilitySelection, facilityText, facilityTextUsesFallback, facilityType, indexNearbyFacilities, isLocatedFacility, nearbyFacilities, nearbyFacilitySources, petFacilityType,
  type FacilityFilter, type FacilitySelection, type NearbyFacility } from '@/facilities';
import type { Messages } from '@/i18n';
import { useLanguage } from '@/language';
import { distanceBetween, isNearHongKong, type Coordinates } from '@/nearby-bus-data';
import { nearbyBusLandmarks } from '@/nearby-bus-landmarks';
import { locateNearbyBusStops, resetNearbyLocationAuthorization, type NearbyLocationIssue } from '@/nearby-bus-location';
import { nearbyLocationTrace } from '@/nearby-location-diagnostics';
import { regionAroundFacility } from '@/nearby-map-motion';
import type { NearbySearchResult } from '@/nearby-place-search';
import { colors, floatingTab, homeLayout, radius, space, touchTarget } from '@/theme';
import { restaurantSource } from '@/restaurants';
import { useRestaurantCatalogue, useRestaurantList, useRestaurantMap } from '@/restaurant-hooks';

type SearchCenter = (NearbySearchResult & { point: Coordinates }) | { kind: 'default' | 'device' | 'map' | 'point'; point: Coordinates; approximate?: boolean };
type NearbyParams = {
  category?: string;
  view?: string;
  savedFacilitySource?: string;
  savedFacilityId?: string;
  savedFacilityRequest?: string;
};
const defaultCenter = { kind: 'default', point: nearbyBusLandmarks.central } satisfies SearchCenter;
const modes = [{ key: 'map', icon: 'map' }, { key: 'list', icon: 'list.bullet' }] as const;

export default function NearbyScreen() {
  const { copy, locale } = useLanguage();
  const labels = copy.nearby;
  const router = useRouter();
  const navigation = useNavigation();
  const { key: routeKey } = useRoute();
  const { height } = useWindowDimensions();
  const { bottom } = useSafeAreaInsets();
  const params = useLocalSearchParams<NearbyParams>();
  const category = nearbyFacilityCategory(params.category);
  const [active, setActive] = useState(navigation.isFocused());
  const mode = params.view === 'list' ? 'list' : 'map';
  const [committedSearchCenter, setCommittedSearchCenter] = useState<SearchCenter>(defaultCenter);
  const [deviceLocation, setDeviceLocation] = useState<Coordinates>();
  const [areaPending, setAreaPending] = useState(false);
  const [selection, setSelection] = useState<FacilitySelection>();
  const [picking, setPicking] = useState(false);
  const [locating, setLocating] = useState(true);
  const [slowLocation, setSlowLocation] = useState(false);
  const [locationCycle, setLocationCycle] = useState(0);
  const [currentAuthorized, setCurrentAuthorized] = useState(false);
  const [deviceApproximate, setDeviceApproximate] = useState(false);
  const [locationIssue, setLocationIssue] = useState<NearbyLocationIssue>();
  const [listRevision, setListRevision] = useState(0);
  const locationRequest = useRef<{ controller: AbortController; manual: boolean; fromSearch: boolean } | null>(null);
  const locationActive = useRef(false);
  const authorizedRef = useRef(false);
  const locatedAt = useRef(0);
  authorizedRef.current = currentAuthorized;
  const centerRef = useRef<SearchCenter>(defaultCenter);
  const mapBrowsed = useRef(false);
  const trace = useRef(nearbyLocationTrace('facilities'));
  const handledSavedRequest = useRef<string>(undefined);
  const mapRef = useRef<NearbyFacilitiesMapHandle | null>(null);
  const visibleRegion = useRef(regionAroundFacility(defaultCenter.point));
  const listOffsets = useRef<Partial<Record<FacilityFilter, number>>>({});
  const currentOffsets = listOffsets.current;

  const { point } = committedSearchCenter;
  const centerConfirmed = committedSearchCenter.kind !== 'default' && (committedSearchCenter.kind !== 'device' || currentAuthorized);
  const selected = selection?.item.facility.category === category ? selection.item : undefined;
  const restaurantMapSelected = category === 'restaurants' && mode === 'map' && centerConfirmed;
  const catalogue = useRestaurantCatalogue(restaurantMapSelected && active);
  const restaurantMap = useRestaurantMap(visibleRegion.current, point,
    restaurantMapSelected && active && catalogue.status === 'ready',
    category === 'restaurants' ? selected?.facility.officialId : undefined);
  const restaurantList = useRestaurantList(point, category === 'restaurants' && mode === 'list' && centerConfirmed && active);
  const centerName = committedSearchCenter.kind === 'landmark' ? copy.nearbyBus.landmarks[committedSearchCenter.landmark]
    : committedSearchCenter.kind === 'place' ? facilityText(committedSearchCenter.place.name, locale)
    : committedSearchCenter.kind === 'facility' ? facilityText(committedSearchCenter.facility.name, locale)
    : committedSearchCenter.kind === 'device' ? (committedSearchCenter.approximate ? copy.location.approximate : copy.nearbyBus.currentLocation)
    : committedSearchCenter.kind === 'point' ? labels.selectedPoint
    : committedSearchCenter.kind === 'map' ? labels.mapCenter : copy.nearbyBus.landmarks.central;
  const showCenterName = centerConfirmed && committedSearchCenter.kind !== 'point';
  const searchName = ['landmark', 'place', 'facility'].includes(committedSearchCenter.kind) ? centerName : '';
  const placePin = committedSearchCenter.kind === 'landmark' || committedSearchCenter.kind === 'place'
    ? { point, name: centerName } : undefined;
  const items = useMemo(() => {
    if (!centerConfirmed) return [];
    if (category === 'restaurants') return mode === 'map' ? restaurantMap.data?.items ?? [] : restaurantList.items;
    const start = Date.now();
    const result = indexNearbyFacilities(nearbyFacilities, category, point);
    trace.current.mark('facilities', { durationMs: Date.now() - start, count: result.length });
    return result;
  }, [category, centerConfirmed, point, mode, restaurantMap.data, restaurantList.items]);


  const restaurantRequest = mode === 'map' ? restaurantMap : restaurantList;
  const restaurantPending = category === 'restaurants' && centerConfirmed && restaurantRequest.pending;
  const restaurantFailed = category === 'restaurants' && restaurantRequest.failed;
  const queryMessage = restaurantPending ? labels.restaurantLoading : restaurantFailed ? labels.restaurantFailed : undefined;
  const mapDataNotice = !restaurantMapSelected ? undefined : catalogue.status === 'error'
    ? { message: labels.restaurantFailed, retry: catalogue.retry }
    : catalogue.status !== 'ready' ? { message: labels.restaurantLoading }
      : restaurantMap.failed ? { message: labels.restaurantFailed, retry: restaurantMap.retry } : undefined;

  const cancelLocation = useCallback(() => {
    if (!locationRequest.current) return;
    locationRequest.current.controller.abort();
    locationRequest.current = null;
    setLocating(false);
  }, []);

  const recordViewport = useCallback((region: Region) => {
    visibleRegion.current = region;
    restaurantMap.move(region);
  }, [restaurantMap.move]);

  const recordCameraMove = useCallback((region: Region) => {
    visibleRegion.current = region;
    restaurantMap.move(region, true);
    setAreaPending(false);
  }, [restaurantMap.move]);

  const moveCamera = useCallback((target: Coordinates) => {
    const region = regionAroundFacility(target);
    trace.current.mark('camera-request');
    if (mapRef.current) mapRef.current.moveTo(region);
    else recordCameraMove(region);
  }, [recordCameraMove]);

  const confirmCenter = useCallback((center: SearchCenter) => {
    setLocationIssue(undefined);
    const previous = centerRef.current;
    centerRef.current = center;
    if (previous.kind === center.kind && previous.point.latitude === center.point.latitude
        && previous.point.longitude === center.point.longitude && ('approximate' in previous ? previous.approximate : undefined) === ('approximate' in center ? center.approximate : undefined)) {
      // Different search results can share coordinates.
      if (center.kind === 'facility' || center.kind === 'place' || center.kind === 'landmark') setCommittedSearchCenter(center);
      return;
    }
    setCommittedSearchCenter(center);
    listOffsets.current = {};
    setListRevision((revision) => revision + 1);
  }, []);

  const requestLocation = useCallback(async (manual: boolean, fromSearch = false) => {
    if (!locationActive.current) return;
    const active = locationRequest.current;
    if (active) {
      active.manual ||= manual;
      active.fromSearch ||= fromSearch;
      return;
    }
    trace.current = nearbyLocationTrace('facilities');
    trace.current.mark('enter', { result: manual ? 'manual' : 'automatic' });
    setLocationCycle(cycle => cycle + 1);
    const request = { controller: new AbortController(), manual, fromSearch };
    locationRequest.current = request;
    setLocating(true);
    setSlowLocation(false);
    setLocationIssue(undefined);
    if (manual) mapBrowsed.current = false;
    const result = await locateNearbyBusStops(request.controller.signal, manual ? true : 'undetermined', !manual, trace.current);
    if (locationRequest.current !== request) return;
    locationRequest.current = null;
    setLocating(false);
    if (result.kind === 'position') {
      setCurrentAuthorized(true);
      locatedAt.current = Date.now();
      setDeviceLocation(result.point);
      setDeviceApproximate(result.approximate);
      confirmCenter({ kind: 'device', point: result.point, approximate: result.approximate });
      if (request.manual || !mapBrowsed.current) moveCamera(result.point);
      if (request.fromSearch) setPicking(false);
    } else if (result.kind !== 'cancelled') {
      setCurrentAuthorized(false);
      setDeviceLocation(undefined);
      setLocationIssue(result.kind);
    }
  }, [confirmCenter, moveCamera]);

  const focusSavedFacility = useCallback(() => {
    // Focus events can fire before local search params have re-rendered.
    const latest = navigation.getState()?.routes.find((route) => route.key === routeKey)?.params as NearbyParams | undefined;
    const token = latest?.savedFacilityRequest;
    if (typeof token !== 'string' || !token || handledSavedRequest.current === token) return;
    handledSavedRequest.current = token;
    const resolved = typeof latest.savedFacilitySource === 'string' && typeof latest.savedFacilityId === 'string'
      ? resolveStableFacilityIdentity({ source: latest.savedFacilitySource, stableFacilityId: latest.savedFacilityId }) : undefined;
    const params: NearbyParams = { savedFacilityRequest: undefined, savedFacilitySource: undefined, savedFacilityId: undefined };
    if (resolved?.status === 'available' && isLocatedFacility(resolved.facility)) {
      cancelLocation();
      if (centerRef.current.kind === 'default') confirmCenter({ kind: 'facility', facility: resolved.facility, point: resolved.facility.coordinate });
      else if (centerRef.current.kind === 'device') confirmCenter({ kind: 'map', point: centerRef.current.point });
      setSelection(facilitySelection({ id: facilityId(resolved.facility), facility: resolved.facility,
        distance: distanceBetween(centerRef.current.point, resolved.facility.coordinate) }));
      mapBrowsed.current = true;
      setPicking(false);
      setLocationIssue(undefined);
      moveCamera(resolved.facility.coordinate);
      params.view = 'map';
      params.category = resolved.facility.category;
    }
    navigation.dispatch({ type: 'SET_PARAMS', source: routeKey, payload: { params } });
  }, [cancelLocation, confirmCenter, moveCamera, navigation, routeKey]);

  useEffect(() => {
    if (params.savedFacilityRequest && navigation.isFocused()) focusSavedFacility();
  }, [focusSavedFacility, navigation, params.savedFacilityRequest]);

  useFocusEffect(useCallback(() => {
    setActive(true);
    focusSavedFacility();
    void loadFacilityFavorites();
    function locateInitially() {
      locationActive.current = true;
      if (locationRequest.current || !['default', 'device'].includes(centerRef.current.kind)) return;
      if (authorizedRef.current && Date.now()-locatedAt.current < 300_000) return;
      void requestLocation(false);
    }
    if (AppState.currentState === 'active' || AppState.currentState == null) locateInitially();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background') {
        setActive(false);
        locationActive.current = false;
        resetNearbyLocationAuthorization();
        setCurrentAuthorized(false);
        setDeviceLocation(undefined);
        cancelLocation();
      } else if (state === 'active') {
        setActive(true);
        locateInitially();
        void loadFacilityFavorites();
      }
    });
    return () => {
      subscription.remove();
      locationActive.current = false;
      setActive(false);
      cancelLocation();
      // Leaving the tab starts a new category entry; a pushed detail leaves this tab active.
      const state = navigation.getState();
      if (state?.routes[state.index]?.key !== routeKey) {
        navigation.dispatch({ type: 'SET_PARAMS', source: routeKey, payload: { params: { category: 'toilets' } } });
      }
      setPicking(false);
    };
  }, [cancelLocation, focusSavedFacility, requestLocation, navigation, routeKey]));

  useEffect(() => {
    if (!locating || locationCycle === 0) { setSlowLocation(false); return; }
    trace.current.mark('feedback');
    const timer = setTimeout(() => setSlowLocation(true), 3000);
    return () => clearTimeout(timer);
  }, [locating, locationCycle]);

  function editSearch() {
    cancelLocation();
    setLocationIssue(undefined);
  }

  function clearSearch() {
    const center = centerRef.current;
    if (center.kind !== 'landmark' && center.kind !== 'place' && center.kind !== 'facility') return;
    // Keep the previous reference point until a valid device fix arrives.
    const retained: SearchCenter = { kind: 'point', point: center.point };
    centerRef.current = retained;
    setCommittedSearchCenter(retained);
    setSelection(undefined);
    void requestLocation(true);
  }

  function closeSearch(cleared = false) {
    cancelLocation();
    setPicking(false);
    if (cleared) return clearSearch();
    if (centerRef.current.kind === 'default' || (centerRef.current.kind === 'device' && !currentAuthorized)) void requestLocation(false);
  }

  function chooseResult(result: NearbySearchResult) {
    if (result.kind === 'facility' && !isLocatedFacility(result.facility)) {
      setPicking(false);
      router.push({ pathname: '/search/facility-map', params: { source: result.facility.source, stableFacilityId: result.facility.officialId } });
      return;
    }
    const point = result.kind === 'facility' ? result.facility.coordinate
      : result.kind === 'place' ? result.place.point : nearbyBusLandmarks[result.landmark];
    if (!point || !isNearHongKong(point)) {
      Alert.alert(labels.outsideSearchArea);
      return;
    }
    cancelLocation();
    setPicking(false);
    mapBrowsed.current = true;
    if (result.kind === 'facility') {
      if (category !== result.facility.category) router.setParams({ category: result.facility.category });
      if (isLocatedFacility(result.facility)) setSelection(facilitySelection({
        id: facilityId(result.facility), facility: result.facility, distance: 0,
      }, items));
    } else {
      setSelection(undefined);
    }
    confirmCenter({ ...result, point });
    moveCamera(point);
  }

  function searchThisArea() {
    cancelLocation();
    const { latitude, longitude } = visibleRegion.current;
    const point = { latitude, longitude };
    if (!isNearHongKong(point)) {
      Alert.alert(labels.outsideSearchArea);
      return;
    }
    confirmCenter({ kind: 'map', point });
    setAreaPending(false);
  }

  function selectFacility(item: NearbyFacility) {
    cancelLocation();
    setSelection(current => current?.item.id === item.id ? current : facilitySelection(item, [...(current?.site ?? []), ...items]));
  }

  function closeFacility() {
    cancelLocation();
    setSelection(undefined);
  }

  return (
    <SafeAreaView edges={['top', 'left', 'right']}
      style={[styles.screen, { paddingBottom: bottom + floatingTab.height + floatingTab.bottomGap + space.sm }]}>
      <ScrollView style={[styles.headerScroll, { maxHeight: height * 0.43 }]}
        contentContainerStyle={styles.header} keyboardShouldPersistTaps="handled">
        <NearbyHeading />

        <View style={styles.searchEntry}>
          <Pressable accessibilityRole="button" accessibilityHint={centerConfirmed ? labels.searchPlaces : undefined}
            onPress={() => {
              editSearch();
              setPicking(true);
            }} style={({ pressed }) => [styles.searchOpen, pressed && styles.pressed]}>
            <Icon name="magnifyingglass" size={20} />
            <AppText variant="detail" tone={showCenterName ? 'text' : 'muted'} style={styles.shrink}>
              {showCenterName ? centerName
                : locating ? copy.location.searching : labels.searchPlaces}
            </AppText>
          </Pressable>
          {!!searchName && <Pressable accessibilityRole="button" accessibilityLabel={labels.placeSearch.clear}
            onPress={clearSearch} style={({ pressed }) => [styles.searchClear, pressed && styles.pressed]}>
            <Icon name="xmark.circle.fill" size={18} color={colors.muted} />
          </Pressable>}
        </View>

        {locationIssue && centerConfirmed && !picking && (
          <View style={styles.locationIssue}>
            <Icon name="info.circle" size={17} />
            <AppText variant="detail" tone="muted" style={styles.grow} accessibilityRole="alert">
              {copy.nearbyBus.issues[locationIssue]}
            </AppText>
          </View>
        )}

        <ScrollView horizontal accessibilityRole="tablist" showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
          {facilityCategories.map((key) => {
            const active = category === key;
            const icon = facilityVisuals[key].icon;
            return (
              <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: active }}
                onPress={() => {
                  if (key !== category) {
                    setSelection(undefined);
                    router.setParams({ category: key });
                  }
                }}
                style={({ pressed }) => [styles.filter, active && styles.activeFilter, pressed && styles.pressed]}>
                {icon && <Icon name={icon} size={15} color={active ? colors.onPrimary : colors.primary} />}
                <AppText variant="detail" tone={active ? 'onPrimary' : 'text'}>{labels.categories[key]}</AppText>
              </Pressable>
            );
          })}
        </ScrollView>
        {category === 'supermarkets' && <AppText variant="caption" tone="muted" style={styles.directoryNote}>{labels.supermarketNotice}</AppText>}
        {category === 'restaurants' && <AppText variant="caption" tone="muted" style={styles.directoryNote}>{labels.restaurantNotice}</AppText>}
      </ScrollView>

      <View style={styles.modeSwitch} accessibilityRole="tablist">
        {modes.map(({ key, icon }) => {
          const active = mode === key;
          return (
            <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: active }}
              onPress={() => {
                if (key === mode) return;
                router.setParams({ view: key });
              }}
              style={({ pressed }) => [styles.segment, active && styles.activeSegment, pressed && styles.pressed]}>
              <Icon name={icon} size={17} color={active ? colors.primary : colors.muted} />
              <AppText variant="homeCardTitle" tone={active ? 'primary' : 'muted'} style={styles.shrink}>{labels[key]}</AppText>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.body}>
        {mode === 'list' && restaurantFailed && <Pressable accessibilityRole="button" onPress={restaurantRequest.retry} style={styles.queryStatus}><AppText tone="error">{labels.restaurantFailed}</AppText></Pressable>}
        {centerConfirmed && committedSearchCenter.kind === 'device' && committedSearchCenter.approximate &&
          <AppText variant="caption" tone="muted">{copy.location.approximateDistances}</AppText>}
        {mode === 'map' ? (
          <NearbyFacilitiesMap mapRef={mapRef} initialRegion={visibleRegion.current} items={items}
            clusters={category === 'restaurants' ? restaurantMap.data?.clusters : undefined}
            devicePoint={deviceLocation} deviceApproximate={deviceApproximate} placePin={placePin} selectedId={selected?.id} areaPending={areaPending}
            unresolvedContent={!centerConfirmed ? <NearbyLocationFeedback locating={locating} slow={slowLocation} issue={locationIssue}
              onRetry={() => void requestLocation(true)} onChoose={() => setPicking(true)}
              onSettings={() => void Linking.openSettings().catch(() => Alert.alert(copy.nearbyBus.issues.blocked))} /> : undefined}
            trace={trace.current} locating={locating} onLocate={() => void requestLocation(true)}
            dataNotice={mapDataNotice}
            emptyMessage={restaurantMapSelected && restaurantMap.pending ? ''
              : items.length ? labels.noFacilitiesInView : facilityEmptyMessage(category, labels)}
            onViewportChange={recordViewport} onCameraMove={recordCameraMove} onMapInteraction={() => { mapBrowsed.current = true; cancelLocation(); }}
            onAreaBrowsed={() => setAreaPending(true)} onSearchArea={searchThisArea}
            onSelect={selectFacility} onDismiss={closeFacility}
            onShowList={() => {
              router.setParams({ view: 'list' });
            }} />
        ) : !centerConfirmed ? <NearbyLocationFeedback locating={locating} slow={slowLocation} issue={locationIssue}
          onRetry={() => void requestLocation(true)} onChoose={() => setPicking(true)}
          onSettings={() => void Linking.openSettings().catch(() => Alert.alert(copy.nearbyBus.issues.blocked))} /> : (
          <TabSwipeRegion enabled={!picking} style={styles.listSwipeRegion}>
            <NearbyFacilitiesList key={`${category}:${listRevision}`} items={items} category={category} selectedId={selected?.id}
              queryMessage={queryMessage}
              onLoadMore={category === 'restaurants' ? restaurantList.loadMore : undefined}
              hasMore={category === 'restaurants' && restaurantList.hasMore} loadingMore={restaurantPending}
              initialOffset={currentOffsets[category] ?? 0} centerName={centerName}
              onScroll={(offset) => { currentOffsets[category] = offset; }}
              onSelect={(item) => {
                if (selected?.id === item.id) closeFacility();
                else { selectFacility(item); moveCamera(item.facility.coordinate); }
              }} />
          </TabSwipeRegion>
        )}

        {mode === 'map' && areaPending && (
          <AppText variant="caption" tone="muted" style={styles.areaStatus}>{labels.browsingMap}</AppText>
        )}

        {mode === 'map' && centerConfirmed && selected && selection && (
          <FacilitySelectionCard selected={selected} items={category === 'restaurants' ? selection.site : items}
            distance={distanceBetween(point, selected.facility.coordinate)}
            onSelect={id => {
              const item = selection?.site.find(candidate => candidate.id === id) ?? items.find(candidate => candidate.id === id);
              if (item) selectFacility(item);
            }} onClose={closeFacility} />
        )}
      </View>

      {picking && <NearbySearchSheet category={category} origin={category === 'supermarkets' && centerConfirmed ? point : undefined} initialValue={searchName} onChoose={chooseResult} onClose={closeSearch} onEdit={editSearch}
        onLocate={() => void requestLocation(true, true)} locating={locating} locationIssue={locationIssue} />}
    </SafeAreaView>
  );
}

function NearbyHeading() {
  const { copy: { nearby: labels } } = useLanguage();
  return (
    <View style={styles.heading}>
      <Icon name="map" size={27} />
      <View style={styles.grow}>
        <AppText variant="moduleTitle" accessibilityRole="header">{labels.title}</AppText>
      </View>
      <FacilitySourceInfo />
    </View>
  );
}

function facilityEmptyMessage(category: FacilityFilter, labels: Messages['nearby']) {
  if (category === 'toilets') return labels.noToilets;
  if (category === 'parks') return labels.noParks;
  if (category === 'pets') return labels.noPetParks;
  if (category === 'restaurants') return labels.noRestaurants;
  return nearbyFacilities.length ? labels.noMatches : labels.empty;
}

function NearbyFacilitiesList({ items, category, selectedId, initialOffset, centerName, queryMessage, onLoadMore, hasMore, loadingMore, onScroll, onSelect }: {
  items: NearbyFacility[];
  category: FacilityFilter;
  selectedId?: string;
  initialOffset: number;
  centerName: string;
  queryMessage?: string;
  onLoadMore?: () => void;
  hasMore?: boolean;
  loadingMore?: boolean;
  onScroll: (offset: number) => void;
  onSelect: (item: NearbyFacility) => void;
}) {
  const { copy } = useLanguage();
  const labels = copy.nearby;
  const [contentOffset] = useState(() => ({ x: 0, y: initialOffset }));
  const visual = category === 'all' ? { icon: 'map' as const, color: colors.primary, surface: colors.tint } : facilityVisuals[category];

  return (
    <FlatList data={items} extraData={selectedId} keyExtractor={({ id }) => id} contentOffset={contentOffset}
      initialNumToRender={10} maxToRenderPerBatch={10} windowSize={5}
      onEndReached={hasMore && !loadingMore ? onLoadMore : undefined} onEndReachedThreshold={0.5}
      scrollEventThrottle={32} onScroll={({ nativeEvent }) => onScroll(nativeEvent.contentOffset.y)}
      contentContainerStyle={items.length ? styles.list : styles.emptyList}
      ListHeaderComponent={(
        <View style={styles.centerSummary}>
          <AppText variant="caption" tone="primary" style={styles.shrink}>{labels.searchCenter(centerName)}</AppText>
          <AppText variant="caption" tone="muted" style={styles.shrink}>{labels.sortedByDistance}</AppText>
        </View>
      )}
      ListEmptyComponent={(
        <View style={styles.empty}>
          <View style={[styles.emptyIcon, { backgroundColor: visual.surface }]}><Icon name={visual.icon} color={visual.color} size={28} /></View>
          <AppText variant="homeHeading" accessibilityRole="header" style={styles.centered}>{queryMessage ?? facilityEmptyMessage(category, labels)}</AppText>
          <AppText variant="detail" tone="muted" style={styles.centered}>{labels.emptyDetail}</AppText>
        </View>
      )}
      ListFooterComponent={hasMore && onLoadMore ? <Pressable accessibilityRole="button" disabled={loadingMore}
        accessibilityState={{ busy: loadingMore }} onPress={onLoadMore} style={styles.queryStatus}>
        {loadingMore && <ActivityIndicator size="small" color={colors.primary} />}
        <AppText variant="detail" tone="primary">{loadingMore ? labels.restaurantLoading : labels.restaurantMore}</AppText>
      </Pressable> : undefined}
      renderItem={({ item }) => <FacilityListRow item={item} expanded={item.id === selectedId} onPress={() => onSelect(item)} />}
    />
  );
}

function FacilitySourceInfo() {
  const { copy, locale } = useLanguage();
  const labels = copy.nearby;

  function showSource() {
    const inclusiveSource = nearbyFacilitySources.find((dataset) => 'rulesUrls' in dataset);
    const datasets = nearbyFacilitySources.map((dataset) => {
      const lines = [labels.source(facilityText(dataset.sourceName, locale)), labels.snapshotDate(dataset.snapshotDate)];
      if ('fetchedAt' in dataset) {
        const acquired = new Intl.DateTimeFormat(locale, {
          dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Hong_Kong',
        }).format(new Date(dataset.fetchedAt));
        const coverage = dataset.source === 'lcsd-inclusive-pet-parks' ? labels.inclusivePetParkCoverage
          : dataset.category === 'pets' ? labels.petGardenCoverage : labels.parkCoverage;
        lines.push(labels.revisionDate(dataset.revisionDate), labels.acquiredAt(acquired), coverage(dataset.recordCount));
      }
      return lines.join('\n');
    });
    const details = [
      ...datasets, labels.supermarketNotice, `${labels.source('FEHD / CSDI Portal')}\n${labels.snapshotDate(restaurantSource.snapshotDate)}\n${labels.restaurantNotice}`,
      labels.inclusivePetParkRules, labels.sourceNote, labels.navigation.coordinateNote,
      labels.navigation.parkCoordinateNote, labels.navigation.petGardenCoordinateNote, labels.csdiCredit,
      labels.placeSearch.credit,
    ];
    function openSource(url: string) {
      void Linking.openURL(url).catch(() => {
        Alert.alert(labels.openSourceFailed, undefined, [{ text: labels.navigation.ok }]);
      });
    }
    Alert.alert(labels.sourceInformation, details.join('\n\n'), [
      { text: 'OpenStreetMap · ODbL', onPress: () => openSource('https://www.openstreetmap.org/copyright') },
      { text: labels.openOfficialSource(labels.categories.restaurants), onPress: () => openSource(restaurantSource.datasetUrl) },
      ...nearbyFacilitySources.map(({ source, sourceUrl }) => ({
        text: source === 'lcsd-pet-gardens' ? labels.openPetGardenSource
          : source === 'lcsd-inclusive-pet-parks' ? labels.openInclusivePetParkSource
          : labels.openOfficialSource(source === 'lcsd-parks' ? 'LCSD' : source.toUpperCase()),
        onPress: () => openSource(sourceUrl),
      })),
      ...(inclusiveSource ? [{ text: labels.openInclusivePetParkRules, onPress: () => openSource(inclusiveSource.rulesUrls[locale]) }] : []),
      { text: labels.csdiTerms, onPress: () => openSource('https://portal.csdi.gov.hk/csdi-webpage/doc/TNC') },
      { text: labels.close, style: 'cancel' },
    ]);
  }

  return (
    <Pressable accessibilityRole="button" accessibilityLabel={labels.sourceInformation} onPress={showSource}
      style={({ pressed }) => [styles.sourceAction, pressed && styles.pressed]}>
      <Icon name="info.circle" size={24} />
    </Pressable>
  );
}

function FacilityListRow({ item: { facility, distance }, expanded, onPress }: {
  item: NearbyFacility; expanded: boolean; onPress: () => void;
}) {
  const { copy, locale } = useLanguage();
  const labels = copy.nearby;
  const visual = facilityVisuals[facility.category];
  const place = facilityPlace(facility, locale);
  const isAfcd = facility.source === 'afcd';
  const isPark = facility.category === 'parks';
  const isPetGarden = facility.category === 'pets';
  const restaurant = facility.category === 'restaurants';
  const distanceLabel = facility.coordinate ? facilityDistance(distance, copy.nearbyBus) : undefined;
  const source = restaurant || facility.category === 'supermarkets' ? undefined : facility.source === 'fehd' ? labels.fehdShort
    : isAfcd || isPark || isPetGarden ? undefined : facility.sourceName ? facilityText(facility.sourceName, locale) : facility.source;
  const usesFallback = [facility.name, facility.area ?? facility.district, facility.address]
    .some((field) => facilityTextUsesFallback(field, locale));
  const type = facilityType(facility, locale, labels);
  const showSpecialType = !expanded && facility.category === 'toilets' && facility.officialType !== 'toilet' && facility.typeName;
  const compactType = isAfcd ? labels.countryParkToilet : (isPark || showSpecialType) && type;
  const caption = [!expanded && compactType, !expanded && source, !restaurant && labels.straightLineDistance, usesFallback && labels.originalLanguageShort]
    .filter(Boolean).join(' · ');

  return (
    <View style={[styles.listRow, expanded && styles.activeLandmark]}>
      <Pressable accessibilityRole="button" accessibilityState={{ selected: expanded, expanded }} onPress={onPress}
        style={({ pressed }) => [styles.listRowButton, pressed && styles.pressed]}>
        <View style={[styles.listIcon, { backgroundColor: visual.surface }]}>
          <Icon name={visual.icon} color={visual.color} size={21} />
        </View>
        <View style={styles.grow}>
          <View style={styles.listNameLine}>
            <AppText variant="homeCardTitle" style={styles.listName}>{facilityText(facility.name, locale)}</AppText>
            <View style={styles.listDistance}>
              {distanceLabel && <AppText variant="caption" tone="primary" style={styles.shrink}
                accessibilityLabel={restaurant ? labels.directDistance(distanceLabel) : undefined}>
                {restaurant ? labels.restaurantDistance(distanceLabel) : distanceLabel}
              </AppText>}
              <Icon name={expanded ? 'chevron.up' : 'chevron.down'} size={13} />
            </View>
          </View>
          {place !== '' && <AppText variant="detail" tone="muted" numberOfLines={expanded ? undefined : 2}>{place}</AppText>}
          {isPetGarden && <PetGardenTypeBadge label={type} />}
          {!expanded && facility.petAccess && <SharedPetRules access={facility.petAccess} />}
          {!!caption && <AppText variant="caption" tone="muted">{caption}</AppText>}
          {!expanded && facility.serviceNotice && <FacilityServiceNotice />}
        </View>
      </Pressable>
      {expanded && (
        <View style={[styles.listDetails, restaurant && styles.restaurantListDetails]}>
          <FacilityDetails facility={facility} mode="list" type={facility.officialType === 'toilet' || isPetGarden ? undefined : type}
            usesFallback={!usesFallback && [facility.openingHours, facility.remarks, facility.details, facility.phone]
              .some((field) => facilityTextUsesFallback(field, locale))} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  headerScroll: { flexGrow: 0, flexShrink: 1 },
  header: { paddingTop: space.md, gap: space.sm },
  directoryNote: { paddingHorizontal: homeLayout.gutter },
  queryStatus: { minHeight: touchTarget, paddingHorizontal: homeLayout.gutter, flexDirection: 'row', alignItems: 'center', gap: space.sm },
  heading: {
    flexDirection: 'row', alignItems: 'flex-start', gap: space.md, paddingHorizontal: homeLayout.gutter,
    paddingBottom: space.xs,
  },
  sourceAction: {
    width: touchTarget, height: touchTarget, flexShrink: 0, alignItems: 'center', justifyContent: 'center',
  },
  grow: { flex: 1, minWidth: 0, gap: space.xs },
  shrink: { flexShrink: 1 },
  searchEntry: {
    minWidth: 0, minHeight: 48, flexDirection: 'row', alignItems: 'center', marginHorizontal: homeLayout.gutter,
    borderRadius: radius.pill, backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border,
  },
  searchOpen: { flex: 1, minWidth: 0, minHeight: touchTarget, flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: space.md, paddingVertical: space.sm, gap: space.sm },
  searchClear: { width: touchTarget, minHeight: touchTarget, alignItems: 'center', justifyContent: 'center' },
  locationIssue: {
    marginHorizontal: homeLayout.gutter, padding: space.sm, borderRadius: radius.control,
    backgroundColor: colors.tint, flexDirection: 'row', alignItems: 'flex-start', gap: space.sm,
  },
  filters: { paddingHorizontal: homeLayout.gutter, alignItems: 'stretch', gap: space.xs },
  filter: {
    flexDirection: 'row', minHeight: touchTarget, alignItems: 'center', gap: space.xs, paddingHorizontal: space.sm,
    paddingVertical: space.xs / 2, borderRadius: radius.pill, backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border,
  },
  activeFilter: { backgroundColor: colors.primary, borderColor: colors.primary },
  modeSwitch: {
    marginHorizontal: homeLayout.gutter, marginTop: space.md, marginBottom: space.sm, flexDirection: 'row',
    backgroundColor: colors.surface, borderRadius: radius.pill, paddingHorizontal: space.xs, paddingVertical: space.xs / 4,
    borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border,
  },
  segment: {
    flex: 1, minWidth: 0, minHeight: touchTarget, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: space.xs, paddingVertical: space.xs, gap: space.sm, borderRadius: radius.pill,
  },
  activeSegment: { backgroundColor: colors.tint },
  body: { flex: 1, minHeight: 0, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  listSwipeRegion: { flex: 1 },
  areaStatus: { marginHorizontal: homeLayout.gutter, marginTop: space.xs },
  list: { paddingHorizontal: homeLayout.gutter, paddingTop: space.xs, paddingBottom: space.md, gap: space.sm },
  centerSummary: {
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.xs,
    backgroundColor: colors.tint, borderRadius: radius.control, paddingHorizontal: space.md, paddingVertical: space.sm,
  },
  emptyList: { flexGrow: 1, paddingHorizontal: homeLayout.gutter, paddingVertical: space.lg },
  empty: { alignItems: 'center', gap: space.sm, paddingTop: space.xxl },
  emptyIcon: {
    width: 58, height: 58, borderRadius: radius.card, justifyContent: 'center', alignItems: 'center', marginBottom: space.xs,
  },
  centered: { textAlign: 'center' },
  listRow: {
    borderRadius: radius.card,
    backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border,
  },
  listRowButton: { minHeight: touchTarget, flexDirection: 'row', alignItems: 'flex-start', gap: space.sm, padding: space.sm },
  listIcon: {
    width: 36, height: 36, borderRadius: radius.control, alignItems: 'center', justifyContent: 'center',
  },
  listNameLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: space.xs },
  listName: { flexBasis: 120, flexGrow: 1, flexShrink: 1 },
  listDistance: { flexDirection: 'row', alignItems: 'center', flexShrink: 1, marginLeft: 'auto', gap: space.xs },
  listDetails: {
    borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border,
    padding: space.sm, marginHorizontal: space.sm, gap: space.xs,
  },
  restaurantListDetails: { paddingVertical: 0 },
  activeLandmark: { backgroundColor: colors.tint, borderColor: colors.primary },
  pressed: { opacity: 0.72 },
});
