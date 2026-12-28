import { useCallback } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui';
import { LightRailCars } from '@/components/light-rail-cars';
import { lightRailTimeText } from '@/components/light-rail-next-trains';
import { useLanguage } from '@/language';
import { homeLightRailPreview, homeMtrPreview, predictionOrder } from '@/home-railway-eta';
import { useMtrNextTrains } from '@/mtr-next-train-hooks';
import { useLightRailNextTrains } from '@/light-rail-next-train-hooks';
import { findMtrStation, mtrName } from '@/mtr-static';
import type { NearbyRailwayRow } from '@/nearby-railway';
import { gmbClient } from '@/gmb-client';
import { gmbEtaView } from '@/gmb-data';
import { gmbText, gmbVisitKey } from '@/gmb-search';
import type { GmbNearbyVisit } from '@/nearby-gmb';
import { useNextTrainReading } from '@/next-train-hooks';
import { nextTrainTiming } from '@/next-train-time';
import { colors, space } from '@/theme';

export function Departure({ label, value, cars }: { label?: string; value: string; cars?: 1 | 2 }) {
  const { copy } = useLanguage();
  return <View style={styles.line}>
    {!!label && <AppText variant="caption" tone="muted" style={styles.label}>{label}</AppText>}
    <View style={styles.time}>
      {!!cars && <LightRailCars length={cars} color={colors.primary} />}
      <AppText variant="detail" tone="primary" style={styles.label}
        accessibilityLabel={cars ? value+' · '+copy.homeRailway.trainLength[cars] : undefined}>{value}</AppText>
    </View>
  </View>;
}

function MtrDepartures({ line, station, prefix }: { line: string; station: string; prefix?: string }) {
  const { copy, locale } = useLanguage();
  const { reading, now } = useMtrNextTrains(line, station, true);
  const view = reading && homeMtrPreview(reading, now);
  const labels = copy.mtr.nextTrains;
  if (!view) return null;
  if (view.kind !== 'ready') return <AppText variant="caption" tone="muted">{[prefix, labels[view.kind]].filter(Boolean).join(' · ')}</AppText>;
  return <>{view.groups.map(({ direction, trains: [train] }) => {
    const dest = findMtrStation(train.destination);
    const label = [prefix, copy.homeRailway.towards(dest?.memberships.some(m => m.lineCode === line)
      ? mtrName(dest, locale) : labels.unknownDestination(train.destination)),
      train.viaRacecourse && labels.viaRacecourse, train.timeType !== 'estimate' && labels[train.timeType]].filter(Boolean).join(' · ');
    return <Departure key={direction} label={label} value={train.minutes === 0 ? labels.due : labels.minutes(train.minutes)} />;
  })}{view.delayed && <AppText variant="caption" tone="muted">{labels.delayed}</AppText>}</>;
}

function LightRailDepartures({ station, routes, byStop }: { station: string; routes: readonly string[]; byStop: boolean }) {
  const { copy, locale } = useLanguage();
  const { reading, now } = useLightRailNextTrains(station, true);
  if (!reading) return null;
  const labels = copy.lightRail.nextTrains;
  const previews = routes.map(route => homeLightRailPreview(reading, now, route));
  const arrivals = previews.flatMap(v => v.kind === 'ready' ? v.platforms : []);
  if (!arrivals.length) {
    const kind = previews[0]?.kind;
    return <AppText variant="caption" tone="muted">{kind && kind !== 'ready' ? labels[kind] : labels.empty}</AppText>;
  }
  if (byStop) arrivals.sort((a,b) => predictionOrder(a.train) - predictionOrder(b.train));
  return <>{arrivals.slice(0,2).map(({id, train}) => {
    const {destination,route,event} = train;
    const name = (locale === 'en' ? destination.en ?? destination.zh : destination.zh ?? destination.en) ?? labels.unknownDestination;
    const label = [byStop && route.code && copy.lightRail.route(route.code), copy.homeRailway.towards(name),
      copy.homeRailway.platform(String(id)), event !== 'arrival' && labels[event]].filter(Boolean).join(' · ');
    return <Departure key={route.code+':'+id} label={label} cars={train.trainLength} value={lightRailTimeText(train,labels)} />;
  })}</>;
}

export function RailwayDepartures({ row: {entry,boarding} }: { row: NearbyRailwayRow }) {
  if (entry.kind === 'mtr-line') return <MtrDepartures line={entry.id} station={boarding.id} />;
  if (entry.kind === 'mtr-station') return <>{entry.memberships.map(({lineCode}) =>
    <MtrDepartures key={lineCode} station={boarding.id} line={lineCode} prefix={lineCode} />)}</>;
  return <LightRailDepartures station={boarding.id} byStop={entry.kind === 'light-rail-stop'}
    routes={entry.kind === 'light-rail-route' ? [entry.id] : entry.routes} />;
}

// The route-stop endpoint includes the actual visit sequence. The client also
// checks the returned stop ID. Bound concurrency when a busy stop expands.
let active = 0;
const waiting: (() => void)[] = [];
async function readVisit(visit: GmbNearbyVisit, signal: AbortSignal) {
  if (active >= 3) await new Promise<void>(resolve => waiting.push(resolve));
  else active++;
  try {
    if (signal.aborted) throw Error('Cancelled');
    return await gmbClient.readEta(visit,signal);
  } finally {
    const resume = waiting.shift();
    if (resume) resume();
    else active--;
  }
}

export function MinibusDeparture({ visit }: { visit: GmbNearbyVisit }) {
  const { copy: { minibus: labels }, locale } = useLanguage();
  const read = useCallback((signal: AbortSignal) => readVisit(visit,signal),[visit]);
  const { reading, now } = useNextTrainReading(gmbVisitKey(visit),read,undefined,true);
  if (!reading) return null;
  const view = gmbEtaView(reading,now);
  if (view.kind !== 'forecast') return <AppText variant="caption" tone="muted">{view.kind === 'empty' ? labels.etaEmpty
    : view.kind === 'stale' ? labels.etaStale : view.kind === 'disabled' ? gmbText(view.description,locale) || labels.etaDisabled
    : view.kind === 'rateLimited' ? labels.etaRateLimited : view.kind === 'timeout' ? labels.etaTimeout : labels.etaFailed}</AppText>;
  const next = view.entries.find(e => e.kind !== 'notice');
  const notice = view.entries.find(e => e.kind === 'notice');
  const note = gmbText((notice ?? next ?? view.entries[0]).remarks,locale);
  const scheduled = next?.kind === 'scheduled';
  return <>
    {next && <Departure label={scheduled ? labels.scheduled : undefined}
      value={scheduled ? labels.minutes(Math.ceil((next.timestamp-nextTrainTiming(reading,now).reference)/60000))
        : next.imminent ? visit.stopSeq === 1 ? labels.dueSoonService : labels.due : labels.minutes(next.remainingMinutes!)} />}
    {!!note && <AppText variant="caption" tone="muted">{note}</AppText>}
  </>;
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, alignItems: 'center' },
  label: { flexShrink: 1, minWidth: 0, maxWidth: '100%' },
  time: { flexDirection: 'row', alignItems: 'center', gap: space.xs, marginStart: 'auto', maxWidth: '100%' },
});
