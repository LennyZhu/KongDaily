import { lightRailForecastView, type LightRailReading, type LightRailTrain } from '@/light-rail-realtime';
import { mtrForecastView, type MtrReading } from '@/mtr-realtime';
import type { NextTrainClock } from '@/next-train-time';
import { lightRailMatchesDirection, mtrMatchesDirection } from '@/railway-directions';
import type { RailwayFavoriteIdentity } from '@/railway-favorites';

export function homeMtrPreview(reading: MtrReading, now: NextTrainClock, service?: RailwayFavoriteIdentity) {
  const view = mtrForecastView(reading, now);
  if (view.kind === 'stale') return { ...view, updatedAt: 'updatedAt' in reading.payload ? reading.payload.updatedAt : undefined };
  if (view.kind !== 'ready') return view;
  // Legacy saves retain both directions. New saves require an official group AND reachable destination.
  const groups = view.groups.flatMap((group) => {
    const trains = group.trains.filter((train) => !service?.directionId || mtrMatchesDirection(service, group.direction, train.destination));
    return trains.length ? [{ ...group, trains: trains.slice(0, 2) }] : [];
  });
  return groups.length ? { ...view, groups } : { kind: 'empty' as const, updatedAt: view.updatedAt, delayed: view.delayed };
}

export function homeLightRailPreview(reading: LightRailReading, now: NextTrainClock, routeId: string, service?: RailwayFavoriteIdentity) {
  const view = lightRailForecastView(reading, now);
  if (view.kind !== 'ready') return { kind: view.kind, updatedAt: 'updatedAt' in view ? view.updatedAt : undefined };
  const matching = view.platforms.flatMap(({ id, trains }) => {
    const regular = trains.filter((train) => train.route.kind === 'regular' && train.route.code === routeId
      && (!service?.directionId || lightRailMatchesDirection(service, train)));
    return regular.length ? [{ id, trains: regular }] : [];
  });
  const platforms = matching.flatMap(({ id, trains }) => {
    const next = trains.filter((train) => !train.serviceIssue && train.time.kind !== 'unknown')
      .sort((a, b) => predictionOrder(a) - predictionOrder(b)).slice(0, 2);
    return next.length ? [{ id, train: next[0], trains: next }] : [];
  });
  if (!platforms.length) {
    const kind = matching.some(({ trains }) => trains.some(({ serviceIssue }) => serviceIssue)) ? 'serviceIssue'
      : matching.length ? 'noTime' : 'empty';
    return { kind, updatedAt: view.updatedAt } as const;
  }
  // Keep the existing platform selection; expose up to two matching trains at each selected platform.
  platforms.sort((a, b) => predictionOrder(a.train) - predictionOrder(b.train));
  const limit = service?.directionId ? 1 : 2;
  return { kind: 'ready' as const, platforms: platforms.slice(0, limit), hasMore: platforms.length > limit, updatedAt: view.updatedAt };
}

export function predictionOrder({ time }: LightRailTrain) {
  // Imminent/arriving/departing retain their official text; this priority is never rendered as a fabricated zero.
  return time.kind === 'minutes' ? time.minutes : time.kind === 'unknown' ? Infinity : 0;
}
