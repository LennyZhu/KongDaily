import type { Href } from 'expo-router';

import { busSources, normalizeBusQuery, type BusRoute } from '@/bus-routes';
import { getExplorePlace } from '@/explore-places';
import { resolveStableFacilityIdentity } from '@/facility-identity';
import { gmbPositiveId, type GmbRouteSeq, type GmbVisitKey } from '@/gmb-data';
import type { GlobalSearchResult } from '@/global-search';
import { tdService } from '@/td-ferries';
import { hkkfRouteParams, isHkkfDirection } from '@/hkkf-data';
import { hkkfPreviewEnabled } from '@/hkkf-preview';
import { findLightRailRoute, findLightRailStop } from '@/light-rail-static';
import { findMtrLine, findMtrStation } from '@/mtr-static';
import { tramFeatureEnabled } from '@/tram-feature';
import { getTramRoute, getTramStop, type TramVisit } from '@/tram-static';

type SearchDestination = { href: Href } | { issue: 'resultUnavailable' | 'facilityUnavailable' | 'facilityNeedsReview' };

function isCatalogueIdentity(route: BusRoute) {
  const { id, number } = route;
  if (typeof number !== 'string' || !number || number.includes(':') || normalizeBusQuery(number) !== number) return false;
  switch (route.source) {
    case 'kmbLwb': {
      const bound = route.direction === 'outbound' ? 'O' : route.direction === 'inbound' ? 'I' : '';
      return !!bound && typeof route.serviceType === 'string' && /^\d+$/.test(route.serviceType)
        && id === `KMB-LWB:${number}:${bound}:${route.serviceType}`;
    }
    case 'citybus':
      return route.direction === 'listed' && id === `CTB:${number}`;
    case 'nlb':
      return typeof route.routeId === 'string' && /^\d+$/.test(route.routeId) && id === `NLB:${route.routeId}`;
    case 'mtrBus':
      return /^[A-Z0-9-]+$/.test(route.referenceId) && /^[A-Z0-9_]+$/.test(route.lineRef)
        && id === `MTR-BUS:${route.referenceId}:${route.direction === 'outbound' ? 'O' : 'I'}`;
  }
}

export function gmbRouteHref(routeId: number, routeSeq?: GmbRouteSeq, visit?: Pick<GmbVisitKey, 'stopSeq' | 'stopId'>): Href {
  return { pathname: '/minibus/[id]', params: {
    id: String(routeId), ...(routeSeq ? { routeSeq: String(routeSeq) } : {}),
    ...(visit ? { stopSeq: String(visit.stopSeq), stopId: String(visit.stopId) } : {}),
  } };
}

export function hkkfRouteHref(operatorId: string, id: string, direction?: string): Href | undefined {
  if (!hkkfPreviewEnabled || !(operatorId === 'hkkf' ? hkkfRouteParams(operatorId, id) && (direction === undefined || isHkkfDirection(direction))
    : tdService(operatorId, id, direction))) return;
  return { pathname: '/ferry/[id]', params: { id, operatorId, ...(direction ? { direction } : {}) } };
}

export function tramRouteHref(id: number, visit?: Pick<TramVisit, 'directionId' | 'stopId' | 'stopSequence'>): Href {
  return { pathname: '/tram/[kind]', params: {
    kind: 'route', id: String(id),
    ...(visit ? { directionId: String(visit.directionId), stopId: String(visit.stopId), stopSequence: String(visit.stopSequence) } : {}),
  } };
}

export function tramStopHref(id: number): Href {
  return { pathname: '/tram/[kind]', params: { kind: 'stop', id: String(id) } };
}

export function searchResultDestination(result: GlobalSearchResult): SearchDestination {
  switch (result.kind) {
    case 'tram_route':
      if (tramFeatureEnabled && getTramRoute(result.service.routeId)?.key === result.key) return { href: tramRouteHref(result.service.routeId) };
      break;
    case 'tram_stop':
      if (tramFeatureEnabled && getTramStop(result.stop.stopId)?.key === result.key) return { href: tramStopHref(result.stop.stopId) };
      break;
    case 'mtr_line':
      if (result.entry.kind === 'mtr-line' && findMtrLine(result.entry.id)) {
        return { href: { pathname: '/mtr/[kind]', params: { kind: 'line', code: result.entry.id } } };
      }
      break;
    case 'mtr_station':
      if (result.entry.kind === 'mtr-station' && findMtrStation(result.entry.id)) {
        return { href: { pathname: '/mtr/[kind]', params: { kind: 'station', code: result.entry.id } } };
      }
      break;
    case 'light_rail_route':
      if (result.entry.kind === 'light-rail-route' && findLightRailRoute(result.entry.id)) {
        return { href: { pathname: '/light-rail/[kind]', params: { kind: 'route', id: result.entry.id } } };
      }
      break;
    case 'light_rail_stop':
      if (result.entry.kind === 'light-rail-stop' && findLightRailStop(result.entry.id)) {
        return { href: { pathname: '/light-rail/[kind]', params: { kind: 'stop', id: result.entry.id } } };
      }
      break;
    case 'ferry_route': {
      const { operatorId, operatorRouteId, routeId } = result.service;
      if (routeId !== `${operatorId}:route:${operatorRouteId}`) break;
      const href = hkkfRouteHref(operatorId, operatorRouteId);
      if (href) return { href };
      break;
    }
    case 'gmb_route':
      if (gmbPositiveId(result.service.routeId)) {
        return { href: gmbRouteHref(result.service.routeId) };
      }
      break;
    case 'bus_route':
      if (isCatalogueIdentity(result.route)) {
        return { href: { pathname: '/bus/route', params: { routeId: result.route.id,
          ...(result.route.source === 'citybus' && result.route.display ? { direction: result.route.display.direction } : {}) } } };
      }
      break;
    case 'bus_stop':
      if (busSources.includes(result.source) && typeof result.stopId === 'string'
        && result.stopId && result.stopId.trim() === result.stopId) {
        return { href: { pathname: '/bus/nearby/stop', params: { source: result.source, stopId: result.stopId } } };
      }
      break;
    case 'facility': {
      const resolved = resolveStableFacilityIdentity(result.identity);
      if (resolved.status === 'available') {
        return { href: { pathname: '/search/facility-map', params: resolved.identity } };
      }
      return { issue: resolved.status === 'needs_review' ? 'facilityNeedsReview' : 'facilityUnavailable' };
    }
    case 'explore_place':
      if (getExplorePlace(result.place.id)) {
        return { href: { pathname: '/explore/place/[id]', params: { id: result.place.id } } };
      }
      break;
  }
  return { issue: 'resultUnavailable' };
}
