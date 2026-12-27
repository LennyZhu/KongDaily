import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import type { Region } from 'react-native-maps';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FacilitySelectionCard, FacilitySummary } from '@/components/facility-selection-card';
import { NearbyFacilitiesMap } from '@/components/nearby-facilities-map';
import { AppText, EmptyState, Icon, Screen } from '@/components/ui';
import { loadFacilityFavorites } from '@/facility-favorite-hooks';
import { resolveFacilityIdentity, resolveStableFacilityIdentity } from '@/facility-identity';
import { facilityId, facilitySelection, indexNearbyFacilities, nearbyFacilities, isLocatedFacility, type FacilitySelection, type LocatedFacility, type NearbyFacility } from '@/facilities';
import { useRestaurantCatalogue, useRestaurantMap } from '@/restaurant-hooks';
import { useLanguage } from '@/language';
import { regionAroundFacility } from '@/nearby-map-motion';
import { colors, radius, space, touchTarget } from '@/theme';

export default function SearchFacilityMapScreen() {
  const { source, stableFacilityId } = useLocalSearchParams();
  const { copy: { search, nearby } } = useLanguage();
  const catalogue = useRestaurantCatalogue(source === 'fehd-restaurants');
  const router = useRouter();
  const resolved = typeof source === 'string' && !!source.trim()
    && typeof stableFacilityId === 'string' && !!stableFacilityId.trim()
    ? resolveStableFacilityIdentity({ source, stableFacilityId }) : undefined;

  function returnToSearch() {
    if (router.canGoBack()) router.back();
    else router.replace('/search');
  }

  if (source === 'fehd-restaurants' && catalogue.status !== 'ready') return <Screen hasHeader>
    <AppText>{catalogue.status === 'error' ? nearby.restaurantFailed : nearby.restaurantLoading}</AppText>
    {catalogue.status === 'error' && <Pressable accessibilityRole="button" onPress={catalogue.retry} style={styles.back}><AppText>{nearby.placeSearch.retry}</AppText></Pressable>}
  </Screen>;
  if (resolved?.status !== 'available') {
    return (
      <Screen hasHeader>
        <EmptyState icon="mappin" title={resolved?.status === 'needs_review' ? search.facilityNeedsReview : search.facilityUnavailable} />
        <Pressable accessibilityRole="button" onPress={returnToSearch}
          style={({ pressed }) => [styles.back, pressed && styles.pressed]}>
          <Icon name="chevron.left" size={16} />
          <AppText variant="title" tone="primary" style={styles.backText}>{search.backToSearch}</AppText>
        </Pressable>
      </Screen>
    );
  }

  return (
    <>
      <Stack.Screen options={{ headerLeft: ({ canGoBack }) => canGoBack ? null : (
        <Pressable accessibilityRole="button" accessibilityLabel={search.backToSearch} onPress={returnToSearch}
          style={({ pressed }) => [styles.back, pressed && styles.pressed]}>
          <Icon name="chevron.left" size={17} />
        </Pressable>
      ) }} />
      {isLocatedFacility(resolved.facility) ? <FacilityMap key={facilityId(resolved.facility)} initial={resolved.facility} />
        : <FacilityWithoutMap facility={resolved.facility} onClose={returnToSearch} />}
    </>
  );
}

function FacilityWithoutMap({ facility, onClose }: { facility: import('@/facilities').Facility; onClose: () => void }) {
  const { copy } = useLanguage();
  useFocusEffect(useCallback(() => { void loadFacilityFavorites(); }, []));
  return <Screen hasHeader><FacilitySummary facility={facility} onClose={onClose} /><AppText tone="muted">{copy.nearby.restaurantNoCoordinate}</AppText></Screen>;
}

function FacilityMap({ initial }: { initial: LocatedFacility }) {
  const { copy: { nearby } } = useLanguage();
  const [selection, setSelection] = useState<FacilitySelection | undefined>(() => facilitySelection({ id: facilityId(initial), facility: initial, distance: 0 }));
  const [active, setActive] = useState(true);
  const initialRegion = useMemo(() => regionAroundFacility(initial.coordinate), [initial]);
  const restaurants = useRestaurantMap(initialRegion, initial.coordinate, initial.category === 'restaurants' && active,
    initial.category === 'restaurants' ? selection?.item.facility.officialId : undefined);
  const updateCamera = useCallback((region: Region) => restaurants.move(region, true), [restaurants.move]);
  const items = useMemo(() => initial.category === 'restaurants' ? restaurants.data?.items ?? [] : indexNearbyFacilities(
    nearbyFacilities.filter((facility) => resolveFacilityIdentity(facility).status === 'available'), initial.category, initial.coordinate,
  ), [initial, restaurants.data]);
  const dismiss = () => setSelection(undefined);
  const select = (item: NearbyFacility) => setSelection(current => current?.item.id === item.id
    ? current : facilitySelection(item, [...(current?.site ?? []), ...items]));

  useFocusEffect(useCallback(() => { setActive(true); void loadFacilityFavorites(); return () => setActive(false); }, []));

  return (
    <SafeAreaView style={styles.screen} edges={['left', 'right', 'bottom']}>
      <NearbyFacilitiesMap initialRegion={initialRegion} items={items} selectedId={selection?.item.id}
        clusters={initial.category === 'restaurants' ? restaurants.data?.clusters : undefined}
        onViewportChange={restaurants.move} onCameraMove={updateCamera}
        emptyMessage={restaurants.pending ? '' : nearby.noFacilitiesInView}
        dataNotice={initial.category === 'supermarkets' ? { message: nearby.supermarketNotice } : initial.category === 'restaurants' && restaurants.failed
          ? { message: nearby.restaurantFailed, retry: restaurants.retry } : undefined}
        onSelect={select} onDismiss={dismiss} />
      {selection && (
        <View style={styles.card}>
          <FacilitySelectionCard selected={selection.item} items={initial.category === 'restaurants' ? selection.site : items}
            onSelect={id => {
              const item = selection.site.find(candidate => candidate.id === id) ?? items.find(candidate => candidate.id === id);
              if (item) select(item);
            }} onClose={dismiss} />
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.searchBackground },
  card: { paddingBottom: space.sm },
  back: {
    alignSelf: 'flex-start', minHeight: touchTarget, minWidth: touchTarget, flexDirection: 'row',
    gap: space.xs, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.sm, borderRadius: radius.control,
  },
  backText: { flexShrink: 1 },
  pressed: { opacity: 0.72 },
});
