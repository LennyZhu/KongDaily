import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createFacilityViewportRequest, type FacilityViewport, type ViewportRequestState } from '@/facility-browse';
import type { Coordinates } from '@/nearby-bus-data';
import { ensureRestaurants, readRestaurantList, readRestaurantViewport, restaurantStatus, searchRestaurants, subscribeRestaurants,
  type RestaurantMapData, type RestaurantSearch } from '@/restaurants';
import type { NearbyFacility } from '@/facilities';

export function useRestaurantCatalogue(enabled: boolean) {
  const state = useSyncExternalStore(subscribeRestaurants, restaurantStatus);
  useEffect(() => { if (enabled && state === 'idle') void ensureRestaurants().catch(() => {}); }, [enabled, state]);
  return { status: state, retry: () => { void ensureRestaurants().catch(() => {}); } };
}

export function useRestaurantSearch(input: string, enabled = true) {
  const [state, setState] = useState<{ query: string; data?: RestaurantSearch; failed?: boolean }>();
  const [attempt, setAttempt] = useState(0);
  const query = enabled ? input.trim().slice(0, 80) : '';
  useEffect(() => {
    if (!query) return;
    let active = true;
    const timer = setTimeout(() => { void searchRestaurants(query).then(data => {
      if (active) setState({ query, data });
    }, () => { if (active) setState({ query, failed: true }); }); }, 180);
    return () => { active = false; clearTimeout(timer); };
  }, [query, attempt]);
  const retry = () => { setState(undefined); setAttempt(value => value+1); };
  return query && state?.query === query ? { ...state, loading: false, retry }
    : { query, loading: !!query, retry };
}

export function useRestaurantMap(initialRegion: FacilityViewport, reference: Coordinates, enabled: boolean, selectedLicence?: string) {
  const [state, setState] = useState<ViewportRequestState<RestaurantMapData>>({ pending: enabled, failed: false });
  const [request] = useState(() => createFacilityViewportRequest({ initialRegion, read: readRestaurantViewport, publish: setState }));
  useEffect(() => {
    request.configure(enabled, reference, selectedLicence);
    return () => request.dispose();
  }, [request, enabled, reference.latitude, reference.longitude, selectedLicence]);
  return { ...state, pending: enabled && (state.pending || (!state.data && !state.failed)),
    move: useCallback((region: FacilityViewport, immediate = false) => request.move(region, immediate), [request]),
    retry: useCallback(() => request.retry(), [request]) };
}

type ListState = { key: string; items: NearbyFacility[]; hasMore: boolean; pending: boolean; failed: boolean };
const emptyRestaurantList: NearbyFacility[] = [];
export function useRestaurantList(reference: Coordinates, enabled: boolean) {
  const key = `${reference.latitude}:${reference.longitude}`;
  const [state, setState] = useState<ListState>({ key: '', items: [], hasMore: false, pending: false, failed: false });
  const latest = useRef({ key, reference, enabled, state });
  latest.current = { key, reference, enabled, state };
  const flight = useRef<number | undefined>(undefined), generation = useRef(0);
  const load = useCallback((offset: number) => {
    const current = latest.current;
    if (!current.enabled || flight.current !== undefined) return;
    const version = ++generation.current;
    flight.current = version;
    setState(previous => ({ key: current.key, items: offset && previous.key === current.key ? previous.items : [],
      hasMore: previous.hasMore, pending: true, failed: false }));
    void readRestaurantList(current.reference, offset).then(page => {
      if (version !== generation.current || !latest.current.enabled || latest.current.key !== current.key) return;
      setState(previous => ({ key: current.key, items: offset && previous.key === current.key ? [...previous.items, ...page.items] : page.items,
        hasMore: page.hasMore, pending: false, failed: false }));
    }, () => {
      if (version === generation.current && latest.current.enabled && latest.current.key === current.key) {
        setState(previous => ({ ...previous, pending: false, failed: true }));
      }
    }).finally(() => { if (flight.current === version) flight.current = undefined; });
  }, []);
  useEffect(() => {
    if (enabled && (latest.current.state.key !== key || !latest.current.state.items.length)) load(0);
    if (!enabled) setState(previous => previous.pending ? { ...previous, pending: false } : previous);
    return () => { generation.current++; flight.current = undefined; };
  }, [key, enabled, load]);
  return { ...(state.key === key ? state : { items: emptyRestaurantList, hasMore: false, pending: enabled, failed: false }),
    loadMore: useCallback(() => {
      const current = latest.current;
      if (current.state.key === current.key && current.state.hasMore) load(current.state.items.length);
    }, [load]),
    retry: useCallback(() => load(latest.current.state.key === latest.current.key ? latest.current.state.items.length : 0), [load]) };
}
