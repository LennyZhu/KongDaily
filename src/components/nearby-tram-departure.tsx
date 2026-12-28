import { Departure } from '@/components/nearby-departures';
import { AppText } from '@/components/ui';
import { useLanguage } from '@/language';
import { useTramEta } from '@/tram-eta-hooks';
import { tramEtaEnabled } from '@/tram-feature';
import { tramEtaDestinations, tramEtaVisit, type TramEtaTarget } from '@/tram-eta-mapping';
import { resolveTramDestination } from '@/tram-realtime-data';
import type { TramNearbyRouteRow } from '@/nearby-tram';

function StationForecast({target,terminus}: {target: TramEtaTarget; terminus: string}) {
  const { copy: {tram}, locale } = useLanguage();
  const { result, loading } = useTramEta(target);
  const labels = tram.eta;
  // A station forecast to this destination does not prove a numbered route.
  const candidates = result?.status === 'ready' ? result.entries.flatMap(entry => {
    const dest = entry.destinationCode && resolveTramDestination(entry.destinationCode,tramEtaDestinations);
    if (!dest || dest.name['zh-HK'] !== terminus) return [];
    const value = entry.status === 'live' ? labels.minutes(entry.minutes!) : entry.status === 'due' ? labels.due
      : entry.status === 'arrived' ? labels.arrived : entry.status === 'scheduledDeparture'
        ? labels.scheduled+' · '+labels.minutes(entry.minutes!) : undefined;
    return value ? [{value, name:dest.name[locale], at:entry.arrivalAt ?? entry.scheduledDepartureAt!}] : [];
  }) : [];
  const next = candidates.sort((a,b)=>a.at-b.at)[0];
  if (next) return <Departure label={(locale==='en'?'At this stop · ':'本站 · ')+tram.towards(next.name)} value={next.value} />;
  if (loading) return null;
  return <AppText variant="caption" tone="muted">{result?.status === 'stale' ? labels.stale
    : result?.status === 'unreliable' ? labels.unreliable : result?.reason === 'timeout' ? labels.timeout
    : result?.reason === 'rateLimited' ? labels.rateLimited : result?.status === 'ready' || result?.status === 'noForecast'
      ? labels.noForecast : labels.unavailable}</AppText>;
}

export function TramDeparture({choice}: {choice: TramNearbyRouteRow['choice']}) {
  const { copy: {tram} } = useLanguage();
  const target = tramEtaEnabled && tramEtaVisit(choice.visit);
  const terminus = choice.direction.visits.at(-1)?.stop.localizedStopNames['zh-HK']
    .replace(/總站$/, '').replace('上環街市(西港城)','上環(西港城)');
  return target && terminus ? <StationForecast target={target} terminus={terminus} />
    : <AppText variant="caption" tone="muted">{tram.eta.unsupported}</AppText>;
}
