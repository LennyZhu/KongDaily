import supermarkets from '../assets/data/osm-supermarkets.json';
import afcd from '../assets/data/afcd-toilets.json';
import fehd from '../assets/data/fehd-toilets.json';
import lcsdInclusivePetParks from '../assets/data/lcsd-inclusive-pet-parks.json';
import lcsdParks from '../assets/data/lcsd-parks.json';
import lcsdPetGardens from '../assets/data/lcsd-pet-gardens.json';

import type { Messages } from '@/i18n';
import { distanceBetween, isNearHongKong, type Coordinates } from '@/nearby-bus-data';

export const facilityCategories = ['toilets', 'pets', 'parks', 'restaurants', 'supermarkets'] as const;
export type FacilityCategory = (typeof facilityCategories)[number];
export type FacilityFilter = 'all' | FacilityCategory;

export type FacilityLocale = 'zh-HK' | 'en';
type FacilityText = { 'zh-HK': string; en?: string } | { en: string; 'zh-HK'?: string };
const petAccessScopes = ['venue', 'designated', 'exclusions', 'unknown'] as const;

export type Facility = {
  source: string;
  officialId: string;
  sourceUrl: string;
  sourceName?: FacilityText;
  category: FacilityCategory;
  officialType?: string;
  typeName?: FacilityText;
  name: FacilityText;
  aliases?: FacilityText;
  address?: FacilityText;
  district?: FacilityText;
  area?: FacilityText;
  coordinate?: Coordinates;
  licenceExpiry?: string;
  coordinateUpdatedAt?: string;
  updatedAt?: string;
  openingHours?: FacilityText;
  details?: FacilityText;
  phone?: FacilityText;
  remarks?: FacilityText;
  serviceNotice?: boolean;
  petAccess?: { scope: (typeof petAccessScopes)[number]; scopeText: FacilityText; leashRequired: boolean };
};

export type LocatedFacility = Facility & { coordinate: Coordinates };
export type NearbyFacility = { id: string; facility: LocatedFacility; distance: number };

export type FacilitySelection = { item: NearbyFacility; site: NearbyFacility[] };

/** Keep the opened card and its same-site choices independent of viewport query results. */
export function facilitySelection(item: NearbyFacility, items: readonly NearbyFacility[] = []): FacilitySelection {
  const { latitude, longitude } = item.facility.coordinate;
  const site = new Map(items.filter(other => other.facility.coordinate.latitude === latitude
    && other.facility.coordinate.longitude === longitude).map(other => [other.id, other]));
  site.set(item.id, item);
  return { item, site: [...site.values()] };
}

type FehdRecord = Omit<LocatedFacility, 'source' | 'sourceUrl' | 'sourceName' | 'typeName' | 'category'> & { officialType: string };
const fehdRecords: readonly FehdRecord[] = fehd.records;
const fehdTypeLabels: Record<string, FacilityText> = fehd.typeLabels;
const fehdSource = {
  source: 'fehd',
  sourceName: fehd.sourceName,
  sourceUrl: fehd.sources[fehd.primaryLocale === 'zh-HK' ? 'zh-HK' : 'en'].url,
  category: 'toilets',
} as const;
const afcdSource = {
  source: 'afcd',
  sourceName: afcd.sourceName,
  sourceUrl: afcd.source.url,
  category: 'toilets',
} as const;
const lcsdParkSource = {
  source: 'lcsd-parks',
  sourceName: lcsdParks.sourceName,
  sourceUrl: lcsdParks.source.url,
  category: 'parks',
} as const;
const lcsdPetGardenSource = {
  source: 'lcsd-pet-gardens',
  sourceName: lcsdPetGardens.sourceName,
  sourceUrl: lcsdPetGardens.source.url,
  category: 'pets',
} as const;
const lcsdInclusivePetParkSource = {
  source: 'lcsd-inclusive-pet-parks',
  sourceName: lcsdInclusivePetParks.sourceName,
  sourceUrl: lcsdInclusivePetParks.source.url,
  category: 'pets',
} as const;

export const nearbyFacilitySources = [
  { ...fehdSource, snapshotDate: fehd.snapshotDate },
  { ...afcdSource, snapshotDate: afcd.snapshotDate },
  {
    ...lcsdParkSource,
    snapshotDate: lcsdParks.snapshotDate,
    revisionDate: lcsdParks.revisionDate,
    fetchedAt: lcsdParks.source.fetchedAt,
    recordCount: lcsdParks.records.length,
  },
  {
    ...lcsdPetGardenSource,
    snapshotDate: lcsdPetGardens.snapshotDate,
    revisionDate: lcsdPetGardens.revisionDate,
    fetchedAt: lcsdPetGardens.source.fetchedAt,
    recordCount: lcsdPetGardens.records.length,
  },
  {
    ...lcsdInclusivePetParkSource,
    snapshotDate: lcsdInclusivePetParks.snapshotDate,
    revisionDate: lcsdInclusivePetParks.revisionDate,
    fetchedAt: lcsdInclusivePetParks.source.fetchedAt,
    recordCount: lcsdInclusivePetParks.records.length,
    rulesUrls: lcsdInclusivePetParks.source.rulesUrls,
  },
] as const;

export const supermarketFacilities: readonly LocatedFacility[] = supermarkets.records.map(record => ({
  ...record, category: 'supermarkets', source: 'osm-supermarkets',
  sourceName: { en: supermarkets.attribution, 'zh-HK': supermarkets.attribution },
  sourceUrl: 'https://www.openstreetmap.org/' + record.officialId,
  updatedAt: supermarkets.timestamp.slice(0, 10),
}));

export const nearbyFacilities: readonly LocatedFacility[] = [
  ...fehdRecords.flatMap((record) => Object.hasOwn(fehdTypeLabels, record.officialType)
    ? [{ ...record, ...fehdSource, typeName: fehdTypeLabels[record.officialType] }] : []),
  ...afcd.records.map((record) => ({ ...record, ...afcdSource })),
  ...lcsdParks.records.map((record) => ({ ...record, ...lcsdParkSource })),
  ...lcsdPetGardens.records.map((record) => ({ ...record, ...lcsdPetGardenSource })),
  ...lcsdInclusivePetParks.records.map(({ petAccess, ...record }): LocatedFacility => ({
    ...record, ...lcsdInclusivePetParkSource,
    petAccess: { ...petAccess, scope: petAccessScopes.find((scope) => scope === petAccess.scope) ?? 'unknown' },
  })),
  ...supermarketFacilities,
];

export function petFacilityType(facility: Facility, labels: Messages['nearby']) {
  return facility.petAccess ? labels.inclusivePetParkType : labels.petGardenType;
}

export function facilityType(facility: Facility, locale: FacilityLocale, labels: Messages['nearby']) {
  if (facility.category === 'pets') return petFacilityType(facility, labels);
  const subtype = facility.typeName && facilityText(facility.typeName, locale);
  if (facility.source === 'afcd') {
    return subtype ? `${labels.countryParkToilet} · ${subtype}` : labels.countryParkToilet;
  }
  return subtype || labels.categories[facility.category];
}

export function facilityFilter(value: unknown): FacilityFilter {
  return facilityCategories.find((category) => category === value) ?? 'all';
}

/** Only the Nearby page removes All; search and saved scopes keep their existing semantics. */
export function nearbyFacilityCategory(value: unknown): FacilityCategory {
  return facilityCategories.find(category => category === value) ?? 'toilets';
}

export function isLocatedFacility(facility: Facility): facility is LocatedFacility {
  return !!facility.coordinate && isValidPoint(facility.coordinate);
}

export function facilityId({ source, officialId }: Pick<Facility, 'source' | 'officialId'>) {
  return JSON.stringify([source, officialId]);
}

export function facilityText(text: FacilityText, locale: FacilityLocale) {
  return text[locale]?.trim() || text[locale === 'en' ? 'zh-HK' : 'en']?.trim() || '';
}

export function facilityTextUsesFallback(text: FacilityText | undefined, locale: FacilityLocale) {
  return Boolean(text && !text[locale]?.trim() && facilityText(text, locale));
}

function isValidPoint(point: Coordinates) {
  return Number.isFinite(point.latitude) && Number.isFinite(point.longitude) && isNearHongKong(point);
}

export function indexNearbyFacilities(
  facilities: readonly Facility[], filter: FacilityFilter, point: Coordinates,
): NearbyFacility[] {
  if (!isValidPoint(point)) return [];
  const matches = new Map<string, NearbyFacility>();
  for (const facility of facilities) {
    if (!facility.source.trim() || !facility.officialId.trim() || !facilityText(facility.name, 'zh-HK')
      || !isLocatedFacility(facility)
      || !facilityCategories.includes(facility.category) || (filter !== 'all' && facility.category !== filter)) continue;
    const id = facilityId(facility);
    if (!matches.has(id)) matches.set(id, { id, facility, distance: distanceBetween(point, facility.coordinate) });
  }
  return [...matches.values()].sort((a, b) => a.distance - b.distance || a.id.localeCompare(b.id));
}

type FacilityViewport = Coordinates & { latitudeDelta: number; longitudeDelta: number };
type MapSize = { width: number; height: number };
type FacilitySite = { coordinate: Coordinates; items: NearbyFacility[]; x: number; y: number };
export type FacilityMarker =
  | { kind: 'facility'; item: NearbyFacility; coordinate: Coordinates; count: number }
  | { kind: 'cluster'; id: string; coordinate: Coordinates; count: number; zoomRegion: FacilityViewport };

const markerBudget = 100;
const clusterSpacing = 40;

function markerDistance(a: Coordinates, b: Coordinates, region: FacilityViewport, size: MapSize) {
  return Math.hypot(
    (a.longitude - b.longitude) * size.width / region.longitudeDelta,
    (a.latitude - b.latitude) * size.height / region.latitudeDelta,
  );
}

export function hitsFacilityMarker(
  point: Coordinates, markers: readonly FacilityMarker[], region: FacilityViewport, size: MapSize, devicePoint?: Coordinates,
) {
  const hits = (coordinate: Coordinates) => markerDistance(point, coordinate, region, size) <= 21;
  return markers.some(({ coordinate }) => hits(coordinate)) || Boolean(devicePoint && hits(devicePoint));
}

function groupSites(sites: FacilitySite[], spacing: number) {
  const groups: FacilitySite[][] = [];
  for (const site of sites) {
    const group = groups.find(([first]) => Math.hypot(first.x - site.x, first.y - site.y) < spacing);
    if (group) group.push(site);
    else groups.push([site]);
  }
  return groups;
}

export function visibleFacilityMarkers(
  items: readonly NearbyFacility[], region: FacilityViewport, size: MapSize, selectedId?: string, limit = markerBudget,
): FacilityMarker[] {
  if (![region.latitude, region.longitude, region.latitudeDelta, region.longitudeDelta, size.width, size.height].every(Number.isFinite)
    || Math.min(region.latitudeDelta, region.longitudeDelta, size.width, size.height) <= 0) return [];
  // Buffer the viewport edges slightly so pins do not blink during small pans.
  const latitudeRange = region.latitudeDelta * 0.55;
  const longitudeRange = region.longitudeDelta * 0.55;
  const byCoordinate = new Map<string, FacilitySite>();
  for (const item of items) {
    const { coordinate } = item.facility;
    const latitudeOffset = coordinate.latitude - region.latitude;
    const longitudeOffset = coordinate.longitude - region.longitude;
    if (Math.abs(latitudeOffset) > latitudeRange || Math.abs(longitudeOffset) > longitudeRange) continue;
    const key = `${coordinate.latitude},${coordinate.longitude}`;
    const site = byCoordinate.get(key);
    if (site) {
      site.items.push(item);
    } else {
      byCoordinate.set(key, {
        coordinate, items: [item],
        x: longitudeOffset * size.width / region.longitudeDelta,
        y: latitudeOffset * size.height / region.latitudeDelta,
      });
    }
  }

  const sites = [...byCoordinate.values()];
  const selectedSite = selectedId ? sites.find((site) => site.items.some(({ id }) => id === selectedId)) : undefined;
  const remaining = sites.filter((site) => site !== selectedSite);
  let spacing = Math.max(region.latitudeDelta, region.longitudeDelta) <= 0.00035 ? 0 : clusterSpacing;
  let groups = spacing ? groupSites(remaining, spacing) : remaining.map((site) => [site]);
  // Meet the native marker budget by regrouping, keeping every record represented.
  const budget = Math.max(2, Math.min(markerBudget, limit)) - Number(Boolean(selectedSite));
  while (groups.length > budget) {
    spacing = spacing ? spacing * 1.5 : clusterSpacing;
    groups = groupSites(remaining, spacing);
  }
  if (selectedSite) groups.push([selectedSite]);

  return groups.map(([first, ...rest]) => {
    if (!rest.length) {
      const item = first.items.find(({ id }) => id === selectedId) ?? first.items[0];
      return { kind: 'facility', item, coordinate: first.coordinate, count: first.items.length };
    }
    const group = [first, ...rest];
    const count = group.reduce((sum, site) => sum + site.items.length, 0);
    const latitude = group.reduce((sum, site) => sum + site.coordinate.latitude, 0) / group.length;
    const longitude = group.reduce((sum, site) => sum + site.coordinate.longitude, 0) / group.length;
    return {
      kind: 'cluster',
      id: `cluster:${first.items[0].id}`,
      coordinate: first.coordinate,
      count,
      zoomRegion: { latitude, longitude, latitudeDelta: region.latitudeDelta / 2, longitudeDelta: region.longitudeDelta / 2 },
    };
  });
}
