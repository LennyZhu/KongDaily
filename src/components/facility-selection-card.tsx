import { useState, type ReactElement } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { facilityVisuals } from '@/components/nearby-facilities-map';
import { AppText, Icon } from '@/components/ui';
import { useFacilityFavorite } from '@/facility-favorite-hooks';
import { showFacilityDirections } from '@/facility-navigation';
import { facilityId, facilityText, facilityTextUsesFallback, facilityType, type Facility, type FacilityLocale, type NearbyFacility } from '@/facilities';
import type { Messages } from '@/i18n';
import { useLanguage } from '@/language';
import { colors, homeColors, homeLayout, radius, space, touchTarget } from '@/theme';

export function FacilitySelectionCard({ selected, items, distance, onSelect, onClose }: {
  selected: NearbyFacility;
  items: readonly NearbyFacility[];
  distance?: number;
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  const { copy: { nearby: labels }, locale } = useLanguage();
  const { height } = useWindowDimensions();
  const { latitude, longitude } = selected.facility.coordinate;
  const samePointFacilities = items.filter(({ id, facility: { coordinate } }) =>
    id !== selected.id && coordinate.latitude === latitude && coordinate.longitude === longitude);
  return (
    <View style={[styles.selectedCard, { maxHeight: height * 0.3 }]}>
      <ScrollView contentContainerStyle={selected.facility.category === 'restaurants' ? styles.restaurantContents : styles.selectedContents}>
        <FacilitySummary facility={selected.facility} distance={distance} onClose={onClose} />
        {samePointFacilities.length > 0 && (
          <View>
            <AppText variant="caption" tone="muted">{labels.sameOfficialCoordinate}</AppText>
            {samePointFacilities.map(({ id, facility }) => (
              <Pressable key={id} accessibilityRole="button" onPress={() => onSelect(id)}
                style={({ pressed }) => [styles.samePointChoice, pressed && styles.pressed]}>
                <AppText variant="detail" tone="primary" style={styles.grow}>{facilityText(facility.name, locale)}</AppText>
                <Icon name="chevron.right" size={13} />
              </Pressable>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

export function facilityPlace(facility: Facility, locale: FacilityLocale) {
  return [facility.area ?? facility.district, facility.address]
    .flatMap((value) => value ? [facilityText(value, locale)] : []).filter(Boolean).join(' · ');
}

export function facilityDistance(distance: number, labels: Messages['nearbyBus']) {
  return distance < 1000 ? labels.metres(Math.round(distance)) : labels.kilometres(Math.round(distance / 100) / 10);
}

export function PetGardenTypeBadge({ label }: { label: string }) {
  return (
    <View style={styles.petGardenType}>
      <AppText variant="caption" tone="primary">{label}</AppText>
    </View>
  );
}

export function SharedPetRules({ access, expanded = false }: {
  access: NonNullable<Facility['petAccess']>; expanded?: boolean;
}) {
  const { copy: { nearby: labels }, locale } = useLanguage();
  const terms = [access.leashRequired && labels.dogsLeashed, labels.petAccessScopes[access.scope]].filter(Boolean);
  return (
    <>
      <AppText variant="caption" tone="primary">{terms.join(' · ')}</AppText>
      {expanded && access.scope === 'exclusions' && (
        <AppText variant="detail" tone="muted">{facilityText(access.scopeText, locale)}</AppText>
      )}
    </>
  );
}

function isAllDayOpeningHours(hours: string) {
  const text = hours.normalize('NFKC').trim().toLowerCase().replace(/[ \t]+/g, ' ');
  return /^(?:(?:每日 ?)?24 ?小時(?: ?開放)?|全日 ?開放|(?:open )?24 (?:hours|hrs)(?: daily)?)$/.test(text);
}

function FacilityDirections({ facility, compact = false }: { facility: Facility; compact?: boolean }) {
  const { copy, locale } = useLanguage();
  const labels = copy.nearby.navigation;
  const isOfficialToilet = facility.category === 'toilets' && (facility.source === 'fehd' || facility.source === 'afcd');
  const isLcsdPark = facility.category === 'parks' && facility.source === 'lcsd-parks';
  const isLcsdPetFacility = facility.category === 'pets'
    && (facility.source === 'lcsd-pet-gardens' || facility.source === 'lcsd-inclusive-pet-parks');
  if ((!isOfficialToilet && !isLcsdPark && !isLcsdPetFacility && facility.category !== 'restaurants' && facility.source !== 'osm-supermarkets') || !facility.coordinate) return null;

  return (
    <Pressable accessibilityRole="button" accessibilityLabel={labels.directions}
      onPress={() => void showFacilityDirections(facility, locale, labels)}
      style={({ pressed }) => [compact ? styles.compactDirections : styles.roundAction, pressed && styles.pressed]}>
      <Icon name="location" size={compact ? 15 : 18} />
      {compact && <AppText variant="caption" tone="primary" style={styles.actionText}>{copy.nearby.restaurantDirections}</AppText>}
    </Pressable>
  );
}

export function FacilityServiceNotice({ remarks }: { remarks?: string }) {
  const { copy } = useLanguage();
  return (
    <View style={[styles.serviceNotice, !remarks && styles.serviceNoticeBadge]}>
      <AppText variant="caption">{copy.nearby.serviceNotice}</AppText>
      {remarks && <AppText variant="detail">{remarks}</AppText>}
    </View>
  );
}

export function FacilityDetails({ facility, distance, type, usesFallback, mode }: {
  facility: Facility; distance?: number; type?: string; usesFallback: boolean; mode: 'map' | 'list';
}) {
  const { copy, locale } = useLanguage();
  const labels = copy.nearby;
  const { fontScale } = useWindowDimensions();
  const favorite = useFacilityFavorite(facility);
  const favoriteLabels = labels.facilityFavorites;
  const favoriteLabel = favorite.busy && favorite.saved === undefined ? favoriteLabels.loading
    : favorite.issue === 'read' ? favoriteLabels.retry
    : favorite.saved ? favoriteLabels.remove : favoriteLabels.add;
  const compactRestaurant = facility.category === 'restaurants' && mode === 'list';
  const actions = (
    <View style={compactRestaurant ? styles.compactActions : styles.facilityActions}>
      <Pressable accessibilityRole="button" accessibilityLabel={favoriteLabel}
        accessibilityState={{ selected: favorite.saved, disabled: !favorite.onPress, busy: favorite.busy }}
        disabled={!favorite.onPress} onPress={favorite.onPress}
        style={({ pressed }) => [styles.roundAction, compactRestaurant && styles.compactFavorite, pressed && styles.pressed]}>
        {favorite.busy ? <ActivityIndicator accessible={false} size="small" color={colors.primary} />
          : <Icon name={favorite.issue === 'read' ? 'arrow.clockwise' : favorite.saved ? 'bookmark.fill' : 'bookmark'}
            color={favorite.issue === 'unavailable' ? colors.muted : colors.primary} size={18} />}
      </Pressable>
      {favorite.facility && <FacilityDirections facility={favorite.facility} compact={compactRestaurant} />}
    </View>
  );
  const favoriteIssue = favorite.issue && (
    <AppText variant="caption" tone={favorite.issue === 'unavailable' ? 'muted' : 'error'} accessibilityRole="alert">
      {favoriteLabels[favorite.issue]}
    </AppText>
  );
  if (facility.category === 'restaurants') {
    // Only use a single, dialable phone number from the existing official record.
    const phone = facility.phone && facilityText(facility.phone, locale);
    const dial = phone?.replace(/[\s()-]/g, '');
    return (
      <>
        {!compactRestaurant && <View style={styles.restaurantActionsRow}>
          {distance !== undefined && (
            <AppText variant="caption" tone="primary" style={styles.grow}>{labels.directDistance(facilityDistance(distance, copy.nearbyBus))}</AppText>
          )}
          {actions}
        </View>}
        {compactRestaurant && <RestaurantSourceDetails key={facilityId(facility)} facility={facility} actions={actions} />}
        {favoriteIssue}
        {phone && dial && /^(?:\+852)?[2-9]\d{7}$/.test(dial) && (
          <Pressable accessibilityRole="button" accessibilityLabel={labels.callRestaurant(phone)}
            onPress={() => { void Linking.openURL(`tel:${dial}`).catch(() => Alert.alert(labels.callRestaurantFailed)); }}
            style={({ pressed }) => [styles.officialSource, pressed && styles.pressed]}>
            <Icon name="phone" size={16} />
            <AppText variant="detail" tone="primary" style={styles.grow}>{phone}</AppText>
          </Pressable>
        )}
        {!compactRestaurant && <RestaurantSourceDetails key={facilityId(facility)} facility={facility} />}
      </>
    );
  }
  const openingHours = facility.openingHours && facilityText(facility.openingHours, locale);
  const isPetGarden = facility.category === 'pets';
  const hoursLabel = openingHours && (isPetGarden && !facility.serviceNotice
    && [facility.openingHours?.['zh-HK'], facility.openingHours?.en].every((hours) => !hours?.trim() || isAllDayOpeningHours(hours))
      ? labels.allDayOpeningHours : labels.officialHours(openingHours));
  const remarks = facility.remarks && facilityText(facility.remarks, locale);
  const details = facility.details && facilityText(facility.details, locale);
  const phone = facility.phone && facilityText(facility.phone, locale);
  const showFullDetails = !isPetGarden || mode === 'list';
  return (
    <>
      {facility.serviceNotice ? <FacilityServiceNotice remarks={remarks} />
        : showFullDetails && remarks && <AppText variant="detail" tone="muted">{labels.officialRemarks(remarks)}</AppText>}
      <View style={styles.directionsRow}>
        <View style={[styles.grow, { flexBasis: 140 * Math.max(1, fontScale) }]}>
          {type && (isPetGarden ? <PetGardenTypeBadge label={type} /> : <AppText variant="caption" tone="muted">{type}</AppText>)}
          {distance !== undefined && (
            <AppText variant="caption" tone="primary">{labels.directDistance(facilityDistance(distance, copy.nearbyBus))}</AppText>
          )}
          {facility.category === 'supermarkets' && <AppText variant="caption" tone="muted">
            {facility.sourceName && facilityText(facility.sourceName, locale)} · {facility.updatedAt}
          </AppText>}
          {hoursLabel ? <AppText variant="detail" tone="muted">{hoursLabel}</AppText>
            : (facility.category === 'parks' || isPetGarden) && <AppText variant="detail" tone="muted">{labels.parkHoursUnavailable}</AppText>}
          {showFullDetails && details && <AppText variant="detail" tone="muted">{labels.officialDetails(details)}</AppText>}
          {showFullDetails && phone && <AppText variant="detail" tone="muted">{labels.venueEnquiries(phone)}</AppText>}
          {facility.petAccess ? <SharedPetRules access={facility.petAccess} expanded={showFullDetails} />
            : isPetGarden && <AppText variant="caption" tone="muted">{labels.petGardenRules}</AppText>}
          {usesFallback && <AppText variant="caption" tone="muted">{labels.originalLanguage}</AppText>}
        </View>
        {actions}
      </View>
      {favoriteIssue}
    </>
  );
}

function RestaurantSourceDetails({ facility, actions }: { facility: Facility; actions?: ReactElement }) {
  const { copy: { nearby: labels }, locale } = useLanguage();
  const [expanded, setExpanded] = useState(false);
  const toggle = (
    <Pressable accessibilityRole="button" accessibilityLabel={labels.restaurantSourceInformation} accessibilityState={{ expanded }}
      onPress={() => setExpanded(value => !value)} style={({ pressed }) => [styles.officialSource, actions && styles.compactSourceToggle, pressed && styles.pressed]}>
      <AppText variant={actions ? 'caption' : 'detail'} tone="primary" style={styles.grow}>{labels.restaurantSourceInformation}</AppText>
      <Icon name={expanded ? 'chevron.up' : 'chevron.down'} size={14} />
    </Pressable>
  );
  return (
    <View>
      {actions ? <View style={styles.compactRestaurantBar}>{toggle}{actions}</View> : toggle}
      {expanded && <View style={styles.restaurantSourceContents}>
        <AppText variant="caption" tone="muted">{facilityType(facility, locale, labels)}</AppText>
        <AppText variant="caption" tone="muted">{labels.restaurantLicence(facility.officialId, facility.licenceExpiry ?? '')}</AppText>
        <AppText variant="caption" tone="muted">{labels.source(facility.sourceName ? facilityText(facility.sourceName, locale) : 'FEHD')}</AppText>
        {facility.updatedAt && <AppText variant="caption" tone="muted">{labels.snapshotDate(facility.updatedAt)}</AppText>}
        {facility.coordinateUpdatedAt && <AppText variant="caption" tone="muted">{labels.restaurantCoordinateDate(facility.coordinateUpdatedAt)}</AppText>}
        <AppText variant="caption" tone="muted">{labels.restaurantNotice}</AppText>
        <Pressable accessibilityRole="button" style={styles.officialSource}
          onPress={() => { void Linking.openURL(facility.sourceUrl).catch(() => Alert.alert(labels.openSourceFailed)); }}>
          <AppText variant="detail" tone="primary" style={styles.grow}>{labels.openOfficialSource('FEHD')}</AppText>
          <Icon name="arrow.up.right" size={14} />
        </Pressable>
      </View>}
    </View>
  );
}

export function FacilitySummary({ facility, distance, onClose }: { facility: Facility; distance?: number; onClose: () => void }) {
  const { copy, locale } = useLanguage();
  const labels = copy.nearby;
  const visual = facilityVisuals[facility.category];
  const name = facilityText(facility.name, locale);
  const type = facility.officialType === 'toilet' ? undefined : facilityType(facility, locale, labels);
  const place = facilityPlace(facility, locale);
  const usesFallback = [facility.name, facility.area ?? facility.district, facility.address, facility.typeName,
    facility.openingHours, facility.remarks, facility.details].some((field) => facilityTextUsesFallback(field, locale));
  return (
    <>
      <View style={styles.selectedSummary}>
        {facility.category !== 'restaurants' && <View style={[styles.facilityIcon, { backgroundColor: visual.surface }]}><Icon name={visual.icon} color={visual.color} size={23} /></View>}
        <View style={styles.grow}>
          <AppText variant="homeCardTitle">{name}</AppText>
          {place !== '' && <AppText variant="detail" tone="muted">{place}</AppText>}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={labels.closeFacility} onPress={onClose}
          style={({ pressed }) => [styles.roundAction, pressed && styles.pressed]}>
          <Icon name="xmark" size={15} />
        </Pressable>
      </View>
      <FacilityDetails facility={facility} distance={distance} mode="map" type={type} usesFallback={usesFallback} />
    </>
  );
}

const styles = StyleSheet.create({
  officialSource: { minHeight: touchTarget, flexDirection: 'row', alignItems: 'center', gap: space.xs },
  compactRestaurantBar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.xs },
  compactSourceToggle: { flexBasis: 112, flexGrow: 1, flexShrink: 1, minWidth: touchTarget },
  compactActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginLeft: 'auto', maxWidth: '100%' },
  compactFavorite: { backgroundColor: 'transparent' },
  compactDirections: { minHeight: touchTarget, minWidth: touchTarget, flexDirection: 'row', alignItems: 'center', gap: space.xs, flexShrink: 1 },
  actionText: { flexShrink: 1, minWidth: 0 },
  grow: { flex: 1, minWidth: 0, gap: space.xs },
  petGardenType: {
    alignSelf: 'flex-start', maxWidth: '100%', backgroundColor: colors.tint, borderRadius: radius.pill,
    paddingHorizontal: space.sm, paddingVertical: space.xs,
  },
  directionsRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: space.sm },
  facilityActions: { flexDirection: 'row', flexShrink: 0, marginLeft: 'auto', gap: space.xs },
  facilityIcon: { width: touchTarget, height: touchTarget, borderRadius: radius.control, alignItems: 'center', justifyContent: 'center' },
  serviceNotice: { gap: space.xs, padding: space.sm, borderRadius: radius.control, backgroundColor: homeColors.cream },
  serviceNoticeBadge: { alignSelf: 'flex-start', paddingVertical: space.xs },
  selectedCard: {
    marginHorizontal: homeLayout.gutter, marginTop: space.sm, borderRadius: radius.largeCard, backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border,
  },
  selectedContents: { padding: space.md, gap: space.sm },
  restaurantContents: { padding: space.sm, gap: space.xs },
  restaurantActionsRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  restaurantSourceContents: { gap: space.xs },
  selectedSummary: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  samePointChoice: { minHeight: touchTarget, flexDirection: 'row', alignItems: 'center', gap: space.sm },
  roundAction: {
    width: touchTarget, height: touchTarget, alignItems: 'center', justifyContent: 'center',
    borderRadius: radius.pill, backgroundColor: colors.tint,
  },
  pressed: { opacity: 0.72 },
});
