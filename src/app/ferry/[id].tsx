import { useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, View } from 'react-native';

import { FavoriteButton } from '@/components/railway-favorite-action';
import { HomeTransitPinAction, useHomeTransitSave } from '@/components/home-transit-save';
import { useHomeFerryClock } from '@/home-ferry-clock';
import { sunCode, readSunEta } from '@/sun-ferry';
import { tdDirection, tdPier, tdReferenceOnly, tdTables, tdService, tdLink, tdDayLabel, tdFerryDate, tdClock, tdOperators, pathText, tdPlan, tdFerryCredit } from '@/td-ferries';
import { type FerryFavorite, tdFavorite, ferryFavorite, loadFerryFavorites, setFerryFavorite, useFerryFavorites } from '@/ferry-favorites';
import { GmbFeedback } from '@/components/gmb-status';
import { AppText, EmptyState, Filters, Icon, PageHeading, Screen } from '@/components/ui';
import { ferryEtaView, ferryDeparturesToday, type FerryDirection, type FerryName, type FerryDeparture, type FerryPierId, type FerryServiceDayType, type FerryTimetable } from '@/ferry-data';
import { hkkfDirection, hkkfOfficialTimetableUrl, hkkfPierDisplayName, hkkfRouteName, hkkfRouteParams, hkkfSource, isHkkfDirection, type HkkfDirectionId, type HkkfRouteId } from '@/hkkf-data';
import { hkkfPreviewClient } from '@/hkkf-preview';
import { useHkkfTimetable } from '@/hkkf-timetable-hooks';
import { hkkfTableExpired } from '@/hkkf-timetable-store';
import { hongKongHolidaySource, isHongKongPublicHoliday } from '@/hong-kong-public-holidays';
import { useLanguage } from '@/language';
import { useNextTrainReading } from '@/next-train-hooks';
import { formatHongKongTime } from '@/next-train-time';
import { colors, radius, space, touchTarget } from '@/theme';

const directions = ['outbound', 'inbound'] as const;
type DayView = 'today' | FerryServiceDayType;
type TodaySchedule = ReturnType<typeof ferryDeparturesToday>;

function sameDayTime(timestamp: number, reference: number) {
  const time = formatHongKongTime(timestamp);
  return time.slice(0, 10) === formatHongKongTime(reference).slice(0, 10) ? time.slice(11) : time;
}

function OfficialLink({ label, url }: { label: string; url: string }) {
  const { copy } = useLanguage();
  return (
    <Pressable accessibilityRole="link" accessibilityHint={copy.compliance.externalLink} style={styles.link}
      onPress={() => { void Linking.openURL(url).catch(() => Alert.alert(copy.compliance.linkFailed)); }}>
      <Icon name="arrow.up.right" size={14} />
      <AppText variant="detail" tone="primary" style={styles.wrap}>{label}</AppText>
    </Pressable>
  );
}

function DepartureRow({ entry, fromPreviousDay, highlighted }: { entry: FerryDeparture; fromPreviousDay?: boolean; highlighted?: boolean }) {
  const { copy: { ferry } } = useLanguage();
  return (
    <View style={[styles.departure, highlighted && styles.highlighted]}>
      <AppText variant="title" tone={highlighted ? "primary" : "text"} style={styles.time}>{entry.time}</AppText>
      {highlighted && <AppText variant="caption" tone="primary">{ferry.nextLabel}</AppText>}
      <DepartureRemarks entry={entry} fromPreviousDay={fromPreviousDay} />
    </View>
  );
}

function DepartureRemarks({ entry, fromPreviousDay }: { entry: FerryDeparture; fromPreviousDay?: boolean }) {
  const { copy: { ferry } } = useLanguage();
  const remarks = [
    entry.rule === 'optional' && ferry.optional,
    entry.rule === 'unverified' && ferry.unverified,
    entry.rule === 'saturdayOnly' && ferry.saturdayOnly,
    entry.dayOffset === 1 && (fromPreviousDay ? ferry.previousServiceDay : ferry.nextDay),
    entry.lastSailing && ferry.lastSailing,
    entry.freight && ferry.freight[entry.freight],
    entry.onwardService && ferry.onwardService,
  ].filter(Boolean);
  return remarks.length ? <AppText variant="detail" tone="muted" style={styles.wrap}>{remarks.join(' · ')}</AppText> : null;
}

function Timetable({ table, dayView, today, now, referenceOnly = false }: { table: FerryTimetable; dayView: DayView; today?: TodaySchedule; now: number; referenceOnly?: boolean }) {
  const { copy: { ferry } } = useLanguage();
  const [showEarlier, setShowEarlier] = useState(false);
  const isToday = dayView === 'today';
  const dated = isToday && today && 'entries' in today ? (today.entries ?? []) : [];
  const earlier = dated.filter((entry) => entry.at < now);
  const upcoming = dated.filter((entry) => entry.at >= now);
  const entries = isToday ? (showEarlier ? dated : upcoming)
    : table.entries.filter((entry) => entry.dayType === dayView)
      .sort((a, b) => (a.dayOffset ?? 2) - (b.dayOffset ?? 2) || a.time.localeCompare(b.time));
  const todayDate = formatHongKongTime(now).slice(0, 10);
  const next = !referenceOnly && isToday && today?.kind === 'ready' ? today.next : undefined;

  return (
    <>
      {isToday && <AppText variant="detail" tone="muted">{todayDate}</AppText>}
      {earlier.length > 0 && <Pressable style={styles.link} accessibilityRole="button" accessibilityState={{ expanded: showEarlier }}
        onPress={() => setShowEarlier((visible) => !visible)}>
        <Icon name={showEarlier ? 'chevron.up' : 'chevron.down'} size={14} />
        <AppText variant="detail" tone="primary" style={styles.wrap}>{showEarlier ? ferry.hideEarlier : ferry.showEarlier}</AppText>
      </Pressable>}
      {!entries.length && <EmptyState icon="clock" title={isToday && (today?.kind === 'calendarUnknown' || today?.kind === 'invalidDate')
        ? ferry.calendarUnknown : isToday && today?.kind === 'ended' ? ferry.ended : ferry.noDepartures} />}
      {entries.length > 0 && <View style={styles.card}>
        {entries.map((entry, index) => <DepartureRow key={index} entry={entry} highlighted={entry === next}
          fromPreviousDay={'serviceDate' in entry && entry.serviceDate !== todayDate} />)}
      </View>}
      {isToday && table.entries.some(({ rule }) => rule === 'optional' || rule === 'unverified')
        && <AppText variant="detail" tone="muted">{ferry.optionalNote}</AppText>}
    </>
  );
}

function VesselArrivals({ id, bound, client }: { id: HkkfRouteId; bound: HkkfDirectionId; client: NonNullable<typeof hkkfPreviewClient> }) {
  const direction = useMemo(() => hkkfDirection(id,bound),[id,bound]);
  return <ArrivalCard direction={direction} client={client} />;
}

function ArrivalCard({direction, client}: {direction: FerryDirection; client?: NonNullable<typeof hkkfPreviewClient>}) {
  const { copy: { ferry }, locale } = useLanguage();
  const { operatorRouteId, directionId, destinationPierId } = direction;
  const sun = direction.operatorId === 'sunFerry';
  const destination = (sun ? tdPier(destinationPierId).name : hkkfPierDisplayName(destinationPierId))?.[locale];
  const read = useCallback((signal: AbortSignal) => client
    ? client.readEta(Number(operatorRouteId) as HkkfRouteId, directionId as HkkfDirectionId, signal)
    : readSunEta(direction,signal), [client, direction]);
  const { reading, busy, now, refresh } = useNextTrainReading(direction.routeId+':'+directionId, read, undefined, true);
  const view = reading ? ferryEtaView(reading, now) : undefined;
  const disabled = busy || !!(reading && now.monotonic < reading.retryAt);
  const state = view?.kind ?? 'loading';
  const status = state === 'ready' ? undefined : state === 'empty' ? ferry.etaEmpty
    : state === 'loading' ? ferry.etaLoading : state === 'stale' ? ferry.etaStale
      : state === 'rateLimited' ? ferry.etaLimited : state === 'timeout' ? ferry.etaTimeout : ferry.etaFailed;
  const generated = reading?.payload.kind === 'ready' ? reading.payload.source.generatedAt : undefined;
  return <View style={[styles.card, styles.secondaryCard]}>
    <View style={styles.arrivalHeader}>
      <AppText variant="title" accessibilityRole="header" style={styles.wrap}>{ferry.arrivals}</AppText>
      <Pressable accessibilityRole="button" accessibilityLabel={ferry.refreshEta} accessibilityState={{ disabled, busy }}
        disabled={disabled} onPress={refresh} style={[styles.iconButton, disabled && styles.disabled]}>
        <Icon name="arrow.clockwise" size={17} />
      </Pressable>
    </View>
    {status && <>
      <AppText variant="detail">{ferry.to}: {destination}</AppText>
      <GmbFeedback text={status} busy={busy} />
    </>}
    {view?.kind === 'ready' && view.arrivals.map((entry, index) => <View style={styles.arrivalRow}
      key={`${entry.sessionDate}:${entry.sessionTime}:${entry.arrivalAt}:${index}`}
      >
      <AppText variant="detail" style={styles.wrap}>{sun ? (locale === 'en' ? 'Arrival at ' : '抵達') + destination : ferry.directionTo(hkkfPierDisplayName(entry.destinationPierId)?.[locale] ?? direction.name[locale])}</AppText>
      <AppText variant="detail" tone="primary" style={styles.arrivalTime}>{sameDayTime(entry.arrivalAt, now.wall)}</AppText>
    </View>)}
    {view && (view.kind === 'ready' || view.kind === 'empty') && view.source.remarks?.map((note,i) =>
      <AppText key={i} variant="detail">{note[locale]}</AppText>)}
    {generated !== undefined && <AppText variant="caption" tone="muted">{ferry.generated}: {sameDayTime(generated, now.wall)}</AppText>}
    {sun && <AppText variant="caption" tone="muted">{locale === 'en' ? 'Sun Ferry Services Company Limited · DATA.GOV.HK' : '新渡輪服務有限公司 · DATA.GOV.HK'}</AppText>}
    <AppText variant="caption" tone="muted">{ferry.arrivalNote}</AppText>
  </View>;
}

function FerryFavoriteAction({ id, bound }: { id: HkkfRouteId; bound: HkkfDirectionId }) {
  return <SaveSailing favorite={ferryFavorite(id,bound)} title={hkkfRouteName(id)}
    to={hkkfPierDisplayName(hkkfDirection(id,bound).destinationPierId)} />;
}

function SaveSailing({ favorite, title, to }: { favorite: FerryFavorite; title: FerryName; to?: FerryName }) {
  const { copy, locale } = useLanguage();
  const { items, status } = useFerryFavorites();
  const saved = items.some((item) => item.id === favorite.id);
  const action = useHomeTransitSave(favorite, saved, true);
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const destination = to?.[locale];
  const label = status === 'error' ? copy.bus.retry : saved ? copy.railwayFavorites.saved : copy.railwayFavorites.save;

  async function toggle() {
    if (pending.current || status === 'loading') return;
    if (status === 'error') { await loadFerryFavorites(); return; }
    if (!saved && action.enabled) { await action.save(); return; }
    pending.current = true;
    setBusy(true);
    try {
      if (await setFerryFavorite(favorite, !saved) === 'failed') Alert.alert(copy.busFavorites.saveError);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <View style={styles.favorite}>
    <FavoriteButton label={label} selected={saved} busy={busy || action.busy || status === 'loading'}
      accessibilityLabel={[title[locale], destination && copy.ferry.directionTo(destination),
        saved ? copy.busFavorites.remove : label].filter(Boolean).join(' · ')}
      onPress={() => void toggle()} />
    {status === 'ready' && <HomeTransitPinAction action={action} saved={saved} disabled={busy} />}
  </View>;
}

function FerryRouteDetail({ id, client, initialDirection }: {
  id: HkkfRouteId; client: NonNullable<typeof hkkfPreviewClient>; initialDirection: HkkfDirectionId;
}) {
  const { copy, locale } = useLanguage();
  const { ferry } = copy;
  const [bound, setBound] = useState(initialDirection);
  const [dayView, setDayView] = useState<DayView>('today');
  const direction = hkkfDirection(id, bound);
  const directionPiers: Partial<Record<FerryPierId, string>> = ferry.directionPiers;
  const directionOptions = directions.map((candidate) => {
    const option = hkkfDirection(id, candidate);
    const pier = directionPiers[option.destinationPierId] ?? hkkfPierDisplayName(option.destinationPierId)?.[locale];
    return [candidate, pier ? ferry.directionTo(pier) : option.name[locale]] as const;
  });
  const { record, busy, issue, now, refresh } = useHkkfTimetable(id, bound);
  const table = record.table;
  const expired = hkkfTableExpired(record, now.wall);
  const today = ferryDeparturesToday(table, now.wall, isHongKongPublicHoliday);
  const next = !expired && today.kind === 'ready' ? today.next : undefined;
  const routeNotes = table?.notes[locale];
  const todayDate = formatHongKongTime(now.wall).slice(0, 10);

  return (
    <Screen hasHeader contentStyle={styles.content}>
      <View style={styles.heading}>
        <View style={styles.headingCopy}><PageHeading title={hkkfRouteName(id)[locale]} description={hkkfSource.owner[locale]} /></View>
        <FerryFavoriteAction id={id} bound={bound} />
      </View>
      <View style={styles.section}>
        <AppText variant="title" accessibilityRole="header">{ferry.direction}</AppText>
        <Filters options={directionOptions} selected={bound} onSelect={setBound} singleLine />
      </View>
      <View style={[styles.card, styles.primaryCard]}>
        <AppText variant="title" accessibilityRole="header">{ferry.nextHeading}</AppText>
        {next ? <>
          <View style={styles.next}>
            <AppText variant="display" tone="primary" style={styles.time}>{next.time}</AppText>
            <AppText variant="detail" tone="primary" style={styles.wrap}>
              {ferry.departureIn(Math.ceil((next.at - now.wall) / 60_000))}
            </AppText>
          </View>
          <AppText variant="caption" tone="muted">{ferry.plannedTimeNote}</AppText>
        </> : expired ? <GmbFeedback text={ferry.offlineExpired} busy={busy} />
            : <AppText variant="detail" tone="muted">{today?.kind === 'ended' ? ferry.ended
              : today?.kind === 'calendarUnknown' || today?.kind === 'invalidDate' ? ferry.calendarUnknown : ferry.noDepartures}</AppText>}
        <View style={styles.piers}>
          <View style={styles.pier}>
            <AppText variant="caption" tone="muted">{ferry.from}</AppText>
            <AppText variant="detail">{hkkfPierDisplayName(direction.originPierId)?.[locale]}</AppText>
          </View>
          <View style={styles.pier}>
            <AppText variant="caption" tone="muted">{ferry.to}</AppText>
            <AppText variant="detail">{hkkfPierDisplayName(direction.destinationPierId)?.[locale]}</AppText>
          </View>
        </View>
        {next && <DepartureRemarks entry={next} fromPreviousDay={next.serviceDate !== todayDate} />}
        {id === 4 && <AppText variant="caption" tone="muted">{ferry.heiLingRestriction}</AppText>}
      </View>
      <View style={styles.section}>
        <View style={styles.arrivalHeader}>
          <AppText variant="homeHeading" accessibilityRole="header" style={styles.wrap}>{ferry.scheduled}</AppText>
          <Pressable accessibilityRole="button" accessibilityLabel={ferry.refreshSchedule} disabled={busy}
            accessibilityState={{ disabled: busy, busy }} onPress={refresh} style={[styles.iconButton, busy && styles.disabled]}>
            <Icon name="arrow.clockwise" size={17} />
          </Pressable>
        </View>
        {issue && <GmbFeedback text={issue === 'rateLimited' ? ferry.scheduleLimited : ferry.scheduleUpdateFailed} />}
        {expired && <AppText variant="detail" tone="muted">{ferry.expiredReference}</AppText>}
        <Filters options={(['today', 'mondayToSaturday', 'sundayOrPublicHoliday'] as const)
          .map((view) => [view, ferry.dayLabels[view]] as const)} selected={dayView} onSelect={setDayView} />
        <AppText variant="caption" tone="muted">{ferry.dayRules}</AppText>
        <Timetable key={`${bound}:${dayView}:${todayDate}`} table={table} dayView={dayView} today={today} now={now.wall} referenceOnly={expired} />
      </View>
      <VesselArrivals key={`${id}:${bound}`} id={id} bound={bound} client={client} />
      {!!routeNotes && <View style={styles.card}>
        <AppText variant="title" accessibilityRole="header">{ferry.notes}</AppText>
        <AppText variant="detail" tone="muted">{routeNotes}</AppText>
      </View>}
      <View style={styles.card}>
        <AppText variant="title" accessibilityRole="header">{ferry.source}</AppText>
        <AppText variant="detail" tone="muted">{ferry.attribution}</AppText>
        <AppText variant="caption" tone="muted">{ferry.previewTerms}</AppText>
        {record.origin === 'bundle'
          ? <AppText variant="caption" tone="muted">{ferry.bundledScheduleDate(record.capturedOn ?? formatHongKongTime(record.validatedAt).slice(0, 10))}</AppText>
          : <>
            <AppText variant="caption" tone="muted">{ferry.fetchedAt(formatHongKongTime(record.fetchedAt!))}</AppText>
            <AppText variant="caption" tone="muted">{ferry.validatedAt(formatHongKongTime(record.validatedAt))}</AppText>
          </>}
        <AppText variant="caption" tone="muted">{ferry.versionUnknown}</AppText>
        <OfficialLink label={ferry.operatorTimetable} url={hkkfOfficialTimetableUrl(id)} />
        <OfficialLink label={hkkfSource.attribution[locale]} url={hkkfSource.dataset} />
        <OfficialLink label={ferry.calendarSource} url={hongKongHolidaySource} />
      </View>
    </Screen>
  );
}

export default function FerryScreen() {
  const { id, operatorId, direction } = useLocalSearchParams<{ id?: string; operatorId?: string; direction?: string }>();
  const { copy: { ferry } } = useLanguage();
  const service = tdService(operatorId, id, direction);
  if (hkkfPreviewClient && service) return <TdDetail key={service.id+':'+direction} service={service} initial={direction} />;
  const route = hkkfRouteParams(operatorId, id);
  if (!hkkfPreviewClient || route === undefined || (direction !== undefined && !isHkkfDirection(direction))) return <Screen hasHeader>
    <EmptyState icon="ferry" title={ferry.unavailable} />
  </Screen>;
  const initialDirection = isHkkfDirection(direction) ? direction : 'outbound';
  return <FerryRouteDetail key={`${route}:${initialDirection}`} id={route} client={hkkfPreviewClient} initialDirection={initialDirection} />;
}

const styles = StyleSheet.create({
  heading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: space.sm },
  headingCopy: { flexBasis: 175, flexGrow: 1, flexShrink: 1, minWidth: 0 },
  favorite: { flexShrink: 1, maxWidth: '100%', gap: space.xs },
  content: { gap: space.md },
  section: { gap: space.md },
  card: { gap: space.sm, padding: space.lg, borderRadius: radius.card, backgroundColor: colors.surface,
    borderColor: colors.border, borderWidth: StyleSheet.hairlineWidth },
  primaryCard: { padding: space.md },
  secondaryCard: { padding: space.md, gap: space.xs },
  next: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: space.sm },
  piers: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  pier: { flexGrow: 1, flexShrink: 1, flexBasis: 130, minWidth: 0 },
  highlighted: { backgroundColor: colors.tint, borderRadius: radius.control, paddingHorizontal: space.sm },
  arrivalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.sm },
  iconButton: { minWidth: touchTarget, minHeight: touchTarget, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.5 },
  arrivalRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: space.sm },
  arrivalTime: { marginStart: 'auto', textAlign: 'right', fontVariant: ['tabular-nums'] },
  departure: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md, alignItems: 'baseline', paddingVertical: space.xs },
  time: { fontVariant: ['tabular-nums'] },
  wrap: { flexShrink: 1 },
  link: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: touchTarget },
});

function TdDetail({ service, initial }: { service: NonNullable<ReturnType<typeof tdService>>; initial?: string }) {
  const { locale, copy: { ferry } } = useLanguage();
  const en = locale === 'en';
  const [selected, select] = useState(initial ?? service.patterns[0].id);
  const p = service.patterns.find(item => item.id === selected)!;
  const clock = (t: number) => tdClock(t,locale);
  const now = useHomeFerryClock(true);
  const plan = tdPlan(p,now,locale);
  const live = useMemo(() => sunCode(service,p) && tdDirection(service,p),[service,p]);
  const tables = tdTables(p);
  return <Screen hasHeader contentStyle={styles.content}>
    <View style={styles.heading}>
      <View style={styles.headingCopy}><PageHeading title={service.name[locale]} description={tdOperators[service.operator][locale]} /></View>
      <SaveSailing favorite={tdFavorite(service,p.id)} title={{ en: pathText(p,'en'), 'zh-HK': pathText(p,'zh-HK') }} />
    </View>
    <View style={styles.section}>
      <AppText variant="title" accessibilityRole="header">{ferry.direction}</AppText>
      <Filters horizontal options={service.patterns.map(item => [item.id,pathText(item,locale)] as const)}
        selected={selected} onSelect={select} />
    </View>
    <View style={[styles.card,styles.secondaryCard]}>
      <AppText variant="title">{pathText(p,locale)}</AppText>
      {service.id === 99001 && <AppText variant="detail">{en ? 'Only on Tin Hau Festival and the day before.' : '只於天后誕及前一天提供服務。'}</AppText>}
      {plan && <AppText variant="title" tone="primary">{plan.label} · {plan.value}
        {typeof plan.minutes === 'number' && ' · ' + ferry.departureIn(plan.minutes)}</AppText>}
      {!!p.fare && <AppText variant="detail">{en ? 'Indicative fare to last pier' : '往尾站參考票價'} · HK$ {p.fare}</AppText>}
      <AppText variant="caption" tone="muted">{en ? 'Fares vary by day, vessel and class. Check the operator before travel.' : '票價因日期、船種及艙等而異，出發前請向營辦商確認。'}</AppText>
    </View>
    {live && <ArrivalCard key={p.id} direction={live} />}
    {!!tables.length && <AppText variant="title" accessibilityRole="header">{en ? 'Scheduled departures' : '計劃開航時間表'}</AppText>}
    {!!tables.length && tdReferenceOnly(now) && <AppText variant="detail">{ferry.expiredReference}</AppText>}
    {!tables.length && <AppText variant="detail">{en ? 'No verified departures for this pier. Check the official timetable below.' : '暫未有此碼頭的確實開航時間，請查看下方官方時間表。'}</AppText>}
    {tables.map(({id,day}) => <View key={id} style={[styles.card,styles.secondaryCard]}>
      <AppText variant="title" accessibilityRole="header">{tdDayLabel(id,locale)}</AppText>
      {!!day.times.length && <AppText variant="detail" style={styles.time}>{day.times.map(clock).join('   ')}</AppText>}
      {day.bands.map(([from,to,seconds,max],i) => <AppText key={i} variant="detail" style={styles.time}>
        {clock(from)} – {clock(to)} · {en ? `Every ${seconds/60}${max>seconds ? '–'+max/60 : ''} min` : `每 ${seconds/60}${max>seconds ? '–'+max/60 : ''} 分鐘`}
      </AppText>)}
    </View>)}
    <OfficialLink label={en ? 'Official timetable and fares' : '官方時間表及票價'} url={tdLink(service,locale)} />
    <AppText variant="caption" tone="muted">{tdFerryCredit[locale]} · {tdFerryDate}</AppText>
  </Screen>;
}
