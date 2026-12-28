import { Alert, Linking, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { busServiceKind, busTimeText, calendarDateRange, calendarLabel, calendarHolidayRule, serviceDaysSummary, readBusService, xmlBusServiceKind, readBusTimetable, serviceWindow, serviceWindowVaries, type ServiceCalendar } from '@/bus-timetable';
import { routePlaceName, type RouteName } from '@/bus-routes';
import type { RouteStop, RouteStopIdentity } from '@/bus-stops';
import { isHongKongPublicHoliday } from '@/hong-kong-public-holidays';
import type { Messages } from '@/i18n';
import { AppText, Icon } from '@/components/ui';
import { useLanguage } from '@/language';
import { colors, homeLayout, radius, space, touchTarget } from '@/theme';

export function BusServiceHint({ identity, destination, selectedOnly = false, stops, serviceDate, showWindow = true }: {
  identity: RouteStopIdentity; destination?: RouteName; selectedOnly?: boolean; stops?: readonly RouteStop[]; serviceDate?: string; showWindow?: boolean;
}) {
  const { copy } = useLanguage(), text = copy.busTimetable;
  const record = readBusTimetable(identity, { destination, stops }).record;
  const profile = readBusService(identity, { destination, stops });
  const kind = profile && (record ? busServiceKind(record) : xmlBusServiceKind(profile));
  if (!kind) return null;
  const window = showWindow && record && serviceWindow(record, serviceDate);
  const days = record && serviceDaysSummary(record, text);
  const label = days ? (kind === 'night' || kind === 'nightHours' || kind === 'allDay' ? `${text.kinds[kind]} · ${days}` : days) : text.kinds[kind];
  return <View style={styles.hint}>
    <Icon name="clock" size={13} color={colors.muted} />
    <AppText variant="brandSubtitle" tone="muted" style={styles.grow}>
      {`${selectedOnly ? text.selected + ' · ' : ''}${label}${window && kind !== 'allDay' ? ' · ' + (serviceDate ? text.dateWindow : record && serviceWindowVaries(record) ? text.overallWindow : text.window)(busTimeText(window[0], text), busTimeText(window[1], text)) : ''}`}
    </AppText>
  </View>;
}
const iso = (compact: string) => compact.slice(0, 4) + '-' + compact.slice(4, 6) + '-' + compact.slice(6, 8);

// Routine holiday exceptions are already described by the service-day heading.
// Keep actual one-off changes visible without restoring an exception list or disclosure.
function serviceDateNotes(calendar: ServiceCalendar, text: Messages['busTimetable']) {
  const holidayRule = calendarHolidayRule(calendar);
  const changes = calendar.exceptions.filter(([date, type]) => {
    const inRange = date >= calendar.start && date <= calendar.end;
    const weekday = (new Date(iso(date) + 'T00:00:00Z').getUTCDay() + 6) % 7;
    if ((type === 1) === (inRange && calendar.week[weekday] === 1)) return false;
    return !inRange || isHongKongPublicHoliday(iso(date)) !== true
      || (type === 1 ? holidayRule !== 'included' : holidayRule !== 'excluded');
  });
  return [1, 2].flatMap(type => {
    const dates = [...new Set(changes.filter(([, kind]) => kind === type).map(([date]) => date))].sort();
    if (!dates.length) return [];
    const ranges: [string, string][] = [];
    for (const date of dates) {
      const last = ranges.at(-1);
      if (last && Date.parse(iso(date)) - Date.parse(iso(last[1])) === 86400000) last[1] = date;
      else ranges.push([date, date]);
    }
    return [`${type === 1 ? text.added : text.removed}: ${ranges.map(([start, end]) => start === end ? iso(start) : `${iso(start)}–${iso(end)}`).join(text.daySeparator)}`];
  });
}

export function BusTimetableSheet({ identity, destination, stops, onClose }: {
  identity: RouteStopIdentity; destination?: RouteName; stops?: readonly RouteStop[]; onClose: () => void;
}) {
  const { copy, locale } = useLanguage(), text = copy.busTimetable;
  const result = readBusTimetable(identity, { destination, stops });
  const link = result.links[locale === 'en' ? 'en' : 'zh'];
  const record = result.record;
  return <Modal visible presentationStyle="pageSheet" animationType="slide" onRequestClose={onClose}>
    <SafeAreaView edges={['left', 'right', 'bottom']} style={styles.screen} accessibilityViewIsModal>
      <View style={styles.header}>
        <AppText variant="homeHeading" accessibilityRole="header" style={styles.grow}>{identity.number} · {text.title}</AppText>
        <Pressable accessibilityRole="button" onPress={onClose} style={styles.action}>
          <AppText variant="detail" tone="primary">{text.close}</AppText>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        {!!destination && <AppText variant="detail">{copy.busDetail.towards(routePlaceName(destination, locale))}</AppText>}
        <AppText variant="homeCardTitle">{text.origin}</AppText>
        <BusServiceHint identity={identity} destination={destination} stops={stops} showWindow={false} />
        {!record ? <AppText variant="detail" accessibilityRole="alert">{result.status === 'stale' ? text.stale : result.status === 'changed' ? text.changed : text.missing}</AppText> : <>
          {record.td[0].includes('+') && <AppText variant="detail" tone="muted">{text.joint}</AppText>}
          {record.partial && <AppText variant="detail" tone="muted">{text.partial}</AppText>}
          {Object.values(record.days).some(schedule => schedule.fixed.some(time => time >= 86400) || schedule.frequency.some(([, end]) => end > 86400))
            && <AppText variant="caption" tone="muted">{text.crossMidnight}</AppText>}
          {Object.entries(record.days).map(([id, schedule]) => {
            const calendar = result.pack.calendars[id];
            if (!calendar) return null;
            const bounds = calendarDateRange(calendar);
            const title = calendarLabel(calendar, text);
            return <View key={id} style={styles.section}>
              <AppText variant="homeCardTitle" accessibilityRole="header">{title}</AppText>
              {(bounds.start || bounds.end) && <AppText variant="caption" tone="muted">{bounds.start && bounds.end ? text.valid(iso(bounds.start), iso(bounds.end)) : bounds.start ? text.validFrom(iso(bounds.start)) : text.validUntil(iso(bounds.end))}</AppText>}
              {!!schedule.fixed.length && <>
                <AppText variant="detail">{text.firstLast(busTimeText(schedule.fixed[0], text), busTimeText(schedule.fixed.at(-1)!, text))}</AppText>
                <AppText variant="detail">{schedule.fixed.map(seconds => busTimeText(seconds, text)).join(' · ')}</AppText>
              </>}
              {schedule.frequency.map(([start, end, seconds], i) => <AppText key={i} variant="detail">{text.frequency(busTimeText(start, text), busTimeText(end, text), seconds)}</AppText>)}
              {serviceDateNotes(calendar, text).map(note => <AppText key={note} variant="caption" tone="muted">{note}</AppText>)}
            </View>;
          })}
        </>}
        {!!link && <Pressable accessibilityRole="link" onPress={() => { void Linking.openURL(link).catch(() => Alert.alert(copy.busDetail.timetableLinkFailed)); }} style={styles.action}>
          <AppText variant="detail" tone="primary" style={styles.grow}>{text.official}</AppText><Icon name="arrow.up.right" size={14} />
        </Pressable>}
        <AppText variant="caption" tone="muted">{text.disclaimer}</AppText>
        <AppText variant="caption" tone="muted">{text.source}</AppText>
        <AppText variant="caption" tone="muted">
          {text.updated(result.updatedOn)} · {result.updateFailed && record ? text.updateFailed : result.downloaded ? text.cached : text.bundled}
        </AppText>
      </ScrollView>
    </SafeAreaView>
  </Modal>;
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm, paddingHorizontal: homeLayout.gutter, paddingVertical: space.md },
  content: { padding: homeLayout.gutter, paddingBottom: space.section, gap: space.sm },
  hint: { flexDirection: 'row', alignItems: 'flex-start', gap: space.xs },
  grow: { flex: 1, minWidth: 0, flexShrink: 1 },
  section: { padding: space.md, gap: space.sm, backgroundColor: colors.surface, borderRadius: radius.card },
  action: { minHeight: touchTarget, minWidth: touchTarget, maxWidth: '100%', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: space.xs, paddingHorizontal: space.sm },
});
