import { findMtrLine, findMtrStation } from '@/mtr-static';
import { findLightRailRoute, findLightRailStop, lightRailStops } from '@/light-rail-static';
import type { lightRailForecastView, LightRailTrain } from '@/light-rail-realtime';
import type { mtrForecastView } from '@/mtr-realtime';

type Service = { mode: 'mtr' | 'light_rail'; lineId: string; stationId: string; directionId?: string };
export type RailwayDirection = { id: string; zh: string; en: string };
export const railwayDirectionSource = 'https://opendata.mtr.com.hk/doc/Next_Train_DataDictionary_v1.7.pdf';

export function railwayDirectionLabel(direction: RailwayDirection, locale: 'zh-HK' | 'en', towards: (name: string) => string) {
  const name = direction[locale === 'en' ? 'en' : 'zh'];
  return direction.id === 'loop' ? name : towards(name);
}

function mtrDownstream(lineId: string, stationId: string, directionId: string) {
  const line = findMtrLine(lineId);
  const edges = new Map<string, Set<string>>();
  for (const pattern of line?.patterns ?? []) {
    if (!pattern.direction.endsWith(directionId === 'UP' ? 'UT' : 'DT')) continue;
    pattern.stations.forEach((station, i) => {
      const next = edges.get(station) ?? new Set<string>();
      if (pattern.stations[i + 1]) next.add(pattern.stations[i + 1]);
      edges.set(station, next);
    });
  }
  const reachable = new Set<string>();
  const pending = [...(edges.get(stationId) ?? [])];
  for (let next = pending.pop(); next; next = pending.pop()) {
    if (reachable.has(next) || next === stationId) continue;
    reachable.add(next);
    pending.push(...(edges.get(next) ?? []));
  }
  return { reachable, edges };
}

// Next Train dictionary pp.8–9: UT corresponds to UP, DT to DOWN (including DRL).
// Branches share the official API direction, but keep their actual reachable termini.
export function railwayDirections({ mode, lineId, stationId }: Service): RailwayDirection[] {
  if (mode === 'mtr') {
    const line = findMtrLine(lineId);
    if (!line) return [];
    return (['UP', 'DOWN'] as const).flatMap((id) => {
      const { reachable, edges } = mtrDownstream(lineId, stationId, id);
      const ends = [...new Set(line.patterns.map(({ stations }) => stations.at(-1)!))]
        .filter((stop) => reachable.has(stop) && !edges.get(stop)?.size)
        .map(findMtrStation).filter((stop) => stop !== undefined);
      return ends.length ? [{ id, zh: ends.map((stop) => stop.zh).join('／'), en: ends.map((stop) => stop.en).join(' / ') }] : [];
    });
  }
  const route = findLightRailRoute(lineId);
  if (!route) return [];
  if (route.circular) {
    // 705/706's two CSV parts are contiguous sections of ONE circular service, not opposing directions.
    const visits = route.patterns.flatMap(({ visits }) => visits.map(({ stopId }) => stopId));
    if (!visits.includes(stationId)) return [];
    const via = findLightRailStop(route.patterns.map(({ visits }) => visits.at(-1)?.stopId).find((id) => id !== stationId));
    return via ? [{ id: 'loop', zh: `循環綫（經${via.zh}）`, en: `Circular via ${via.en}` }] : [];
  }
  return route.patterns.flatMap(({ direction, visits }) => {
    const end = findLightRailStop(visits.at(-1)?.stopId);
    return end && visits.some(({ stopId }, i) => stopId === stationId && visits.slice(i + 1).some((next) => next.stopId !== stationId))
      ? [{ id: direction, zh: end.zh, en: end.en }] : [];
  });
}

export function railwayDirection(service: Service) {
  return service.directionId ? railwayDirections(service).find(({ id }) => id === service.directionId) : undefined;
}

// Translate only a published pattern containing this station, then validate onward boarding.
// CSV circular parts are one loop service; neither a platform nor a translated name is an ID.
export function railwayPatternDirection(service: Service, patternId: string) {
  if (service.mode === 'mtr') {
    const pattern = findMtrLine(service.lineId)?.patterns.find(({ direction }) => direction === patternId);
    if (!pattern?.stations.includes(service.stationId)) return;
    const directionId = pattern.direction.endsWith('UT') ? 'UP' : pattern.direction.endsWith('DT') ? 'DOWN' : undefined;
    return railwayDirection({ ...service, directionId })?.id;
  }
  const route = findLightRailRoute(service.lineId);
  const pattern = route?.patterns.find(({ direction }) => direction === patternId);
  if (!pattern?.visits.some(({ stopId }) => stopId === service.stationId)) return;
  return railwayDirection({ ...service, directionId: route?.circular ? 'loop' : pattern.direction })?.id;
}

export function mtrMatchesDirection(service: Service, directionId: string, destinationId: string) {
  return service.directionId === directionId && (directionId === 'UP' || directionId === 'DOWN')
    && mtrDownstream(service.lineId, service.stationId, directionId).reachable.has(destinationId);
}

const normalize = (name: string) => name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
export function lightRailMatchesDirection(service: Service, train: LightRailTrain) {
  if (train.route.kind !== 'regular' || train.route.code !== service.lineId || !railwayDirection(service)) return false;
  // The API has names, not destination IDs. Resolve exact official bilingual names conservatively;
  // a name is never a saved identity, and disagreement/ambiguity must not become a direction guess.
  const names = Object.entries(train.destination).filter(([, value]) => Boolean(value)) as ['zh' | 'en', string][];
  const candidates = lightRailStops.filter((stop) => names.length > 0 && names.every(([lang, value]) => normalize(stop[lang]) === normalize(value)));
  if (candidates.length !== 1) return false;
  const destination = candidates[0].id;
  if (destination === service.stationId) return false;
  const route = findLightRailRoute(service.lineId)!;
  if (route.circular) return route.patterns.some(({ visits }) => visits.some(({ stopId }) => stopId === destination));
  const directions = route.patterns.filter(({ visits }) => visits.some(({ stopId }, i) => stopId === service.stationId
    && visits.slice(i + 1).some((next) => next.stopId === destination)));
  return directions.length === 1 && directions[0].direction === service.directionId;
}

// Detail projections retain every matching forecast and preserve provider failure/expiry states.
// Home's compact projection continues to apply its own display limits.
export function mtrDirectionView(view: ReturnType<typeof mtrForecastView>, service?: Service, patternId?: string) {
  if (!service?.directionId || view.kind !== 'ready') return view;
  // Shared UP/DOWN codes can cover different branches. Exclude destinations
  // exclusive to another pattern from this stop, retaining through trains.
  const patterns = patternId ? findMtrLine(service.lineId)?.patterns ?? [] : [];
  const selected = patterns.find(p => p.direction === patternId);
  const excluded = new Set(selected ? patterns.flatMap(p => {
    const index = p.stations.indexOf(service.stationId);
    return index >= 0 && p.direction.endsWith(selected.direction.slice(-2))
      ? p.stations.slice(index + 1).filter(code => !selected.stations.includes(code)) : [];
  }) : []);
  const groups = view.groups.flatMap((group) => {
    const trains = group.trains.filter((train) => !excluded.has(train.destination)
      && mtrMatchesDirection(service, group.direction, train.destination));
    return trains.length ? [{ ...group, trains }] : [];
  });
  return groups.length ? { ...view, groups } : { kind: 'empty' as const, updatedAt: view.updatedAt, delayed: view.delayed };
}

export function lightRailDirectionView(view: ReturnType<typeof lightRailForecastView>, service?: Service) {
  if (!service?.directionId || view.kind !== 'ready') return view;
  const platforms = view.platforms.flatMap((platform) => {
    const trains = platform.trains.filter((train) => lightRailMatchesDirection(service, train));
    return trains.length ? [{ ...platform, trains }] : [];
  });
  return platforms.length ? { ...view, platforms } : { kind: 'empty' as const, updatedAt: view.updatedAt };
}
