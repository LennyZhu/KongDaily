import type { Coordinates } from '@/nearby-bus-data';

export type FacilityViewport = Coordinates & { latitudeDelta: number; longitudeDelta: number };
export type FacilityBounds = { south: number; north: number; west: number; east: number };
export function validFacilityViewport(region: FacilityViewport) {
  return [region.latitude, region.longitude, region.latitudeDelta, region.longitudeDelta].every(Number.isFinite)
    && Math.abs(region.latitude) <= 90 && region.latitudeDelta > 0 && region.longitudeDelta > 0;
}
/** Intersect the visible rectangle with the directory coverage, including world/dateline views. */
export function facilityViewportBounds(region: FacilityViewport): FacilityBounds[] {
  if (!validFacilityViewport(region)) return [];
  const south = Math.max(22.12, region.latitude-region.latitudeDelta/2);
  const north = Math.min(22.59, region.latitude+region.latitudeDelta/2);
  if (south > north) return [];
  if (region.longitudeDelta >= 360) return [{ south, north, west: 113.82, east: 114.46 }];
  const longitude = ((region.longitude+180)%360+360)%360-180;
  return [-360, 0, 360].flatMap(offset => {
    const west = Math.max(113.82, longitude+offset-region.longitudeDelta/2);
    const east = Math.min(114.46, longitude+offset+region.longitudeDelta/2);
    return west <= east ? [{ south, north, west, east }] : [];
  });
}
export function facilityInViewport(point: Coordinates, region: FacilityViewport) {
  return facilityViewportBounds(region).some(b => point.latitude >= b.south && point.latitude <= b.north
    && point.longitude >= b.west && point.longitude <= b.east);
}
export const facilityViewportKey = (region: FacilityViewport) => JSON.stringify([
  region.latitude, region.longitude, region.latitudeDelta, region.longitudeDelta,
]);

/** Compare against the last accepted viewport so repeated small moves can still accumulate. */
export function equivalentFacilityViewport(a: FacilityViewport, b: FacilityViewport) {
  const tolerance = (span: number) => Math.min(0.00002, span * 0.002);
  const latitude = tolerance(Math.min(a.latitudeDelta, b.latitudeDelta));
  const longitude = tolerance(Math.min(a.longitudeDelta, b.longitudeDelta));
  return Math.abs(a.latitude - b.latitude) <= latitude && Math.abs(a.longitude - b.longitude) <= longitude
    && Math.abs(a.latitudeDelta - b.latitudeDelta) <= latitude && Math.abs(a.longitudeDelta - b.longitudeDelta) <= longitude;
}

export type ViewportRequestState<T> = { data?: T; pending: boolean; failed: boolean };
/** Invalidates in-flight work as soon as the camera changes, before the debounce expires. */
export function createFacilityViewportRequest<T>({ initialRegion, read, publish, delay = 200 }: {
  initialRegion: FacilityViewport;
  read: (region: FacilityViewport, reference: Coordinates, selected?: string) => Promise<T>;
  publish: (state: ViewportRequestState<T>) => void;
  delay?: number;
}) {
  let region = initialRegion, reference: Coordinates, selected: string | undefined;
  let enabled = false, disposed = false, generation = 0, timer: ReturnType<typeof setTimeout> | undefined;
  let state: ViewportRequestState<T> = { pending: false, failed: false };
  function cancel() { generation++; clearTimeout(timer); timer = undefined; }
  function run(wait: number) {
    cancel(); if (!enabled || disposed) return;
    const version = generation;
    if (!state.pending || state.failed) { state = { ...state, pending: true, failed: false }; publish(state); }
    timer = setTimeout(() => {
      timer = undefined;
      void read(region, reference, selected).then(data => {
        if (disposed || !enabled || version !== generation) return;
        state = { data, pending: false, failed: false }; publish(state);
      }, () => {
        if (disposed || !enabled || version !== generation) return;
        state = { pending: false, failed: true }; publish(state);
      });
    }, wait);
  }
  return {
    configure(active: boolean, point: Coordinates, selection?: string) {
      const changed = disposed || enabled !== active || !reference || reference.latitude !== point.latitude
        || reference.longitude !== point.longitude || selected !== selection;
      disposed = false;
      enabled = active; reference = point; selected = selection;
      if (changed) run(0);
    },
    move(next: FacilityViewport, immediate = false) {
      if (!validFacilityViewport(next) || equivalentFacilityViewport(region, next)) return;
      region = next; run(immediate ? 0 : delay);
    },
    retry() { run(0); },
    dispose() { disposed = true; enabled = false; cancel(); },
  };
}
