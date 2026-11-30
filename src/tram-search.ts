import { getTramVisitsForStop, listTramRoutes, listTramStops, searchTramStops,
  type TramRoute, type TramStop, type TramVisit } from '@/tram-static';
import { indexSearchFields, normalizeSearchText, rankSearchFields, searchQuery, type SearchFields } from '@/search-normalization';

export type TramRouteSearchResult = { kind: 'tram_route'; key: TramRoute['key']; service: TramRoute };
export type TramStopSearchResult = { kind: 'tram_stop'; key: TramStop['key']; stop: TramStop; visits: readonly TramVisit[] };

function routeTerms(input: string) {
  return normalizeSearchText(input).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

const routeIndexes = new WeakMap<TramRoute, SearchFields>();

export function readTramCatalogue(input: string) {
  try {
    const routes = listTramRoutes();
    const stops = listTramStops();
    if (!routes.length || !stops.length) return { status: 'failed' } as const;
    const query = searchQuery(routeTerms(input).join(' '));
    const matched = input ? routes.flatMap((route) => {
      let index = routeIndexes.get(route);
      if (!index) {
        index = indexSearchFields(Object.values(route.localizedRouteNames).map((name) => routeTerms(name).join(' ')));
        routeIndexes.set(route, index);
      }
      const rank = rankSearchFields(index, query, { details: false });
      return rank === undefined ? [] : [{ route, rank }];
    }).sort((a, b) => a.rank - b.rank).map(({ route }) => route) : routes;
    return {
      status: 'ready',
      routes: matched.map((service): TramRouteSearchResult => ({ kind: 'tram_route', key: service.key, service })),
      stops: (input ? searchTramStops(input) : stops).map((stop): TramStopSearchResult => ({
        kind: 'tram_stop', key: stop.key, stop, visits: getTramVisitsForStop(stop.stopId),
      })),
    } as const;
  } catch {
    return { status: 'failed' } as const;
  }
}
