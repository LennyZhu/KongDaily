import { compareBusRoutes, routePlaceName, type BusRoute, type RouteName } from '@/bus-routes';
import { routeOptionKey, routeSequenceChoices, routeStopKey, type RouteSequenceChoice, type RouteStop, type RouteStopIdentity } from '@/bus-stops';
import type { Messages } from '@/i18n';
import { busSearchRoutes } from '@/bus-service-mapping';
import { mtrBusPatterns } from '@/mtr-bus-static';

export type VariantEvidence = { destination: RouteName; stops: RouteStop[] };
export type BusVariantEvidence = ReadonlyMap<string, VariantEvidence>;
type RouteIndex = {
  sources: Record<string, {
    routes: [string, string, string, string, string, string, string?, string?][];
    stops: Record<string, [number, number][]>;
  }>;
};
type StopIndex = { stops: Record<string, [string, string, string, ...unknown[]][]> };

export function busDetailChoices(routes: BusRoute[]): RouteSequenceChoice[] {
  const sorted = [...routes].sort(compareBusRoutes);
  if (sorted[0]?.source === 'citybus') {
    const verified = busSearchRoutes(sorted).filter(route => route.source === 'citybus' && route.display);
    if (verified.length) return verified.map(route => ({
      identity: { source: 'citybus', number: route.number, direction: route.source === 'citybus' ? route.display!.direction : 'outbound' },
      catalogueRoute: route,
    }));
    return routeSequenceChoices(sorted);
  }
  return sorted.flatMap(route => routeSequenceChoices([route], routeOptionKey(route)));
}

export function buildBusVariantEvidence(index: RouteIndex, names: StopIndex): BusVariantEvidence {
  const result = new Map<string, VariantEvidence>();
  for (const [source, table] of Object.entries(index.sources)) {
    const stopNames = new Map(names.stops[source].map(([id, zh, en]) => [id, { zh, en }]));
    const entries = table.routes.map(([number, bound, variant, zh, en]) => {
      const identity: RouteStopIdentity = source === 'nlb' ? { source, number, routeId: variant }
        : source === 'citybus' ? { source, number, direction: bound === 'I' ? 'inbound' : 'outbound' }
        : { source: 'kmbLwb', number, direction: bound === 'I' ? 'inbound' : 'outbound', serviceType: variant };
      const evidence: VariantEvidence = { destination: { zh, en }, stops: [] };
      result.set(routeStopKey(identity), evidence);
      return evidence;
    });
    for (const [id, visits] of Object.entries(table.stops)) {
      for (const [route, seq] of visits) entries[route].stops.push({ id, seq, name: stopNames.get(id) });
    }
    entries.forEach(entry => entry.stops.sort((a, b) => a.seq - b.seq));
  }
  return result;
}

let evidencePromise: Promise<BusVariantEvidence> | undefined;
export function readBusVariantEvidence() {
  return evidencePromise ??= Promise.all([
    import('../assets/data/nearby-stop-routes.json'), import('../assets/data/nearby-stops.json'),
  ]).then(([index, names]) => {
    const result = new Map(buildBusVariantEvidence(index.default as unknown as RouteIndex, names.default as unknown as StopIndex));
    for (const pattern of mtrBusPatterns) result.set(routeStopKey({ source: 'mtrBus', number: pattern.number,
      direction: pattern.direction as 'outbound' | 'inbound', referenceId: pattern.referenceId, lineRef: pattern.lineRef }),
    { destination: pattern.destination, stops: pattern.stops });
    return result;
  }).catch(error => {
    evidencePromise = undefined;
    throw error;
  });
}

export function variantEvidenceFor(route: BusRoute, evidence?: BusVariantEvidence) {
  const choice = routeSequenceChoices([route], routeOptionKey(route))[0];
  if (!choice) return;
  const found = evidence?.get(routeStopKey(choice.identity));
  // Changed labels need fresh sequence evidence before we describe their stop differences.
  return found && found.destination.zh === route.destination.zh && found.destination.en === route.destination.en ? found : undefined;
}

function optionCode(route: BusRoute) {
  // An identity-derived label remains stable when another service is added, removed or searched.
  let value = Number(route.source === 'nlb' ? route.routeId : route.source === 'mtrBus' ? undefined : route.serviceType);
  if (!Number.isSafeInteger(value) || value < 1) {
    let hash = 0;
    for (const char of route.id) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0;
    return hash.toString(36).toUpperCase();
  }
  let label = '';
  while (value > 0) {
    value--;
    label = String.fromCharCode(65 + value % 26) + label;
    value = Math.floor(value / 26);
  }
  return label;
}

export function describeBusVariants(routes: BusRoute[], evidence: BusVariantEvidence | undefined,
  locale: 'zh-HK' | 'en', copy: Messages['busDetail']) {
  const descriptions = new Map<string, { label: string; count?: number }>();
  const toPlace = (name: RouteName) => routePlaceName(name, locale);
  const destinations = new Set(routes.map(route => JSON.stringify(route.destination)));
  for (const route of routes) {
    const data = variantEvidenceFor(route, evidence);
    const origin = toPlace(route.origin);
    const destination = toPlace(route.destination);
    const parts: string[] = [];
    if (route.source === 'nlb' || route.source === 'mtrBus') {
      // The operator's published route name takes priority over a derived description.
      parts.push(toPlace(route.routeName));
    } else {
      if (origin) parts.push(copy.variantFrom(origin));
      if (destinations.size > 1 && destination) parts.push(copy.towards(destination));
      const peers = routes.filter(other => other.id !== route.id
        && other.origin.zh === route.origin.zh && other.origin.en === route.origin.en
        && other.destination.zh === route.destination.zh && other.destination.en === route.destination.en)
        .map(other => ({ route: other, data: variantEvidenceFor(other, evidence) }))
        .filter(other => other.data !== undefined)
        .sort((a, b) => a.data!.stops.length - b.data!.stops.length || a.route.id.localeCompare(b.route.id));
      const baseline = peers[0]?.data;
      if (data && baseline) {
        const existing = new Set(baseline.stops.map(stop => stop.id));
        const added = data.stops.slice(1, -1).filter(stop => !existing.has(stop.id));
        const via = [...new Set(added.map(stop => stop.name && toPlace(stop.name)).filter((name): name is string => !!name))].slice(0, 2);
        if (via.length) parts.push(copy.variantVia(via.join(locale === 'en' ? ', ' : '、')));
      }
    }
    if (data) parts.push(copy.stopCount(data.stops.length));
    descriptions.set(route.id, { label: parts.filter(Boolean).join(' · ') || copy.variantOption(optionCode(route)),
      count: data?.stops.length });
  }
  const counts = new Map<string, number>();
  descriptions.forEach(({ label }) => counts.set(label, (counts.get(label) ?? 0) + 1));
  for (const route of routes) {
    const description = descriptions.get(route.id)!;
    if ((counts.get(description.label) ?? 0) > 1) description.label += ` · ${copy.variantOption(optionCode(route))}`;
  }
  return descriptions;
}

export type BoardingTransfer = { identity: RouteStopIdentity; stops: readonly RouteStop[]; stop: RouteStop };
export function transferBusBoarding(previous: BoardingTransfer, identity: RouteStopIdentity, stops: readonly RouteStop[]) {
  if (previous.identity.source !== identity.source || previous.identity.number !== identity.number) return;
  if (previous.identity.source === 'nlb' || identity.source === 'nlb') return;
  if (previous.identity.direction !== identity.direction) return;
  const old = previous.stops.filter(stop => stop.id === previous.stop.id);
  const next = stops.filter(stop => stop.id === previous.stop.id);
  if (old.length !== 1 || next.length !== 1) return;
  const oldIndex = previous.stops.indexOf(old[0]), newIndex = stops.indexOf(next[0]);
  if (!previous.stops[oldIndex + 1] || previous.stops[oldIndex + 1].id !== stops[newIndex + 1]?.id
    || !!old[0].someDeparturesOnly !== !!next[0].someDeparturesOnly) return;
  return next[0];
}
