import { tramEtaTargets, tramEtaVisit, type TramEtaTarget } from '@/tram-eta-mapping';
import { getTramBoardingVisitsForStop, getTramStop, getTramStopServiceStatus, type TramVisit } from '@/tram-static';

export function tramFavorite(stopId: number, boardingKey = '') {
  return { mode: 'tram' as const, id: `td:tram:stop:${stopId}${boardingKey ? ':boarding:' + boardingKey : ''}`, stopId, boardingKey };
}
export type TramFavorite = ReturnType<typeof tramFavorite>;

export function tramFavoriteTarget({ stopId, boardingKey }: TramFavorite): TramEtaTarget | undefined {
  if (getTramStopServiceStatus(stopId)?.serviceStatus === 'temporarily_closed') return undefined;
  if (boardingKey) {
    const visit = getTramBoardingVisitsForStop(stopId).find(({ key }) => key === boardingKey);
    return visit && tramEtaVisit(visit);
  }
  const targets = tramEtaTargets(stopId);
  return targets.length === 1 ? targets[0] : undefined;
}

/** One identity per physical stop unless its boarding services have distinct verified targets. */
export function tramFavoriteOptions(stopId: number): TramFavorite[] {
  if (!getTramStop(stopId) || getTramStopServiceStatus(stopId)?.serviceStatus === 'temporarily_closed') return [];
  const visits = getTramBoardingVisitsForStop(stopId);
  if (!visits.length) return [];
  const targets = tramEtaTargets(stopId);
  if (targets.length <= 1) return [tramFavorite(stopId)];
  return targets.flatMap(target => {
    const anchor = visits.find(visit => tramEtaVisit(visit)?.key === target.key);
    return anchor ? [tramFavorite(stopId, anchor.key)] : [];
  });
}

export function tramFavoriteForVisit(visit: TramVisit): TramFavorite | undefined {
  if (visit.pickDrop === 1 || !getTramBoardingVisitsForStop(visit.stopId).some(({ key }) => key === visit.key)) return undefined;
  const options = tramFavoriteOptions(visit.stopId);
  if (options.length === 1 && !options[0].boardingKey) return options[0];
  const target = tramEtaVisit(visit);
  return target && options.find(option => tramFavoriteTarget(option)?.key === target.key);
}
