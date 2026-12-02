import data from '../assets/data/tram-eta-mapping.json';
import { getTramVisitsForStop, getTramStopServiceStatus, tramSource, type TramVisit } from '@/tram-static';
import type { OperatorDirection } from '@/tram-realtime-data';

export type TramEtaTarget = Readonly<{ key: string; stopId: number; locCode: string; direction: OperatorDirection }>;
type RuntimeMapping = typeof data;
type Repository = {
  version: string; visits: (stopId: number) => readonly Pick<TramVisit, 'key' | 'stopId' | 'pickDrop'>[];
  closed: (stopId: number) => boolean;
};
/** Fail the whole index on stale versions or invalid references; never fall back to a guessed stop. */
export function createTramEtaIndex(input: RuntimeMapping, repository: Repository) {
  const byStop = new Map<number, TramEtaTarget[]>(), byVisit = new Map<string, TramEtaTarget>();
  const claimed = new Set<string>();
  if (input.schemaVersion !== 1 || input.staticSourceVersion !== repository.version ||
    !/^[a-f0-9]{64}$/.test(input.operatorSha256) || !/^[a-f0-9]{64}$/.test(input.auditSha256) ||
    !/^[a-f0-9]{64}$/.test(input.reviewSha256)) throw new Error('Tram ETA mapping version mismatch');
  for (const binding of input.bindings) {
    const { stopId, locCode, direction } = binding;
    const key = `hkt:stop:${direction}:${locCode}`;
    if (!Number.isSafeInteger(stopId) || !/^[A-Z0-9_]+$/.test(locCode) ||
      !['eastbound', 'westbound'].includes(direction) || claimed.has(key) || !binding.visitKeys.length || repository.closed(stopId))
      throw new Error('Invalid tram ETA binding');
    claimed.add(key);
    const target: TramEtaTarget = Object.freeze({ key, stopId, locCode, direction: direction as OperatorDirection });
    const visits = repository.visits(stopId);
    for (const key of binding.visitKeys) {
      const visit = visits.find(v => v.key === key);
      if (!visit || visit.stopId !== stopId || visit.pickDrop === 1 || byVisit.has(key)) throw new Error('Invalid tram ETA boarding visit');
      byVisit.set(key, target);
    }
    byStop.set(stopId, [...(byStop.get(stopId) ?? []), target]);
  }
  return {
    stop(stopId: number): readonly TramEtaTarget[] {
      return repository.closed(stopId) ? [] : Object.freeze([...(byStop.get(stopId) ?? [])]);
    },
    visit(visit: Pick<TramVisit, 'key' | 'stopId' | 'pickDrop'>): TramEtaTarget | undefined {
      const target = byVisit.get(visit.key);
      return visit.pickDrop !== 1 && target?.stopId === visit.stopId && !repository.closed(visit.stopId) ? target : undefined;
    },
  };
}
let index: ReturnType<typeof createTramEtaIndex> | undefined;
function runtime() {
  return index ??= createTramEtaIndex(data, { version: tramSource.sourceVersion, visits: getTramVisitsForStop,
    closed: id => getTramStopServiceStatus(id)?.serviceStatus === 'temporarily_closed' });
}
export function tramEtaTargets(stopId: number): readonly TramEtaTarget[] {
  try { return runtime().stop(stopId); } catch { return []; }
}
export function tramEtaVisit(visit: TramVisit): TramEtaTarget | undefined {
  try { return runtime().visit(visit); } catch { return undefined; }
}
export const tramEtaDestinations = Object.freeze(data.destinations.map(d => Object.freeze({ code: d.code, name: Object.freeze({ ...d.name }) })));
