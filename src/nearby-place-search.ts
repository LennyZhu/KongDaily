import { nearbyFacilities, type Facility } from '@/facilities';
import { distanceBetween, type Coordinates } from '@/nearby-bus-data';
import { messages } from '@/i18n';
import type { LandsdPlace } from '@/landsd-location-search';
import { nearbyBusLandmarks, type NearbyLandmark } from '@/nearby-bus-landmarks';
import { indexSearchFields, rankSearchFields, searchQuery } from '@/search-normalization';

export type NearbySearchResult = { kind: 'facility'; facility: Facility }
  | { kind: 'landmark'; landmark: NearbyLandmark }
  | { kind: 'place'; place: LandsdPlace };

const namesOf = (field?: Facility['name']) => [field?.['zh-HK'], field?.en]
  .flatMap((value) => value ? [value] : []);
const facilities = nearbyFacilities.map((facility) => ({
  facility,
  ...indexSearchFields([facility.name, facility.aliases].flatMap(namesOf),
    [facility.district, facility.area, facility.address].flatMap(namesOf)),
}));
const landmarkOrder: NearbyLandmark[] = ['central', ...(Object.keys(nearbyBusLandmarks) as NearbyLandmark[])
  .filter((landmark) => landmark !== 'central')];
const landmarks = landmarkOrder.map((landmark) => ({
  landmark,
  ...indexSearchFields([messages['zh-HK'].nearbyBus.landmarks[landmark], messages.en.nearbyBus.landmarks[landmark]]),
}));

export function searchNearbyPlaces(input: string, category?: Facility['category'], origin?: Coordinates) {
  const query = searchQuery(input);
  if (!query.text) return { facilities: [], facilityCount: 0, landmarks: landmarkOrder };
  const facilityMatches = facilities
    .filter(item => !category || item.facility.category === category)
    .map(item => ({ facility: item.facility, rank: rankSearchFields(item, query) ?? Infinity }))
    .filter(({ rank }) => Number.isFinite(rank))
    .map(match => ({ ...match, distance: origin && category === 'supermarkets'
      ? distanceBetween(origin, match.facility.coordinate) : 0 }))
    .sort((a, b) => a.rank - b.rank || a.distance - b.distance);
  return {
    facilities: facilityMatches.slice(0, 15).map((item) => item.facility),
    facilityCount: facilityMatches.length,
    landmarks: landmarks.map((item) => ({ landmark: item.landmark, rank: rankSearchFields(item, query) ?? Infinity }))
      .filter(({ rank }) => Number.isFinite(rank)).sort((a, b) => a.rank - b.rank).map((item) => item.landmark),
  };
}
