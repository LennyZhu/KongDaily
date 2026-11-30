import { ferryDeparturesToday, type FerryTimetable } from '@/ferry-data';
import type { FerryFavorite } from '@/ferry-favorites';
import { isHongKongPublicHoliday } from '@/hong-kong-public-holidays';
import { parseHongKongTime } from '@/next-train-time';
import { hkkfTableExpired, type HkkfTableRecord } from '@/hkkf-timetable-store';

// Initial fallback; live consumers pass the shared, persisted timetable record.
const snapshot: {
  capturedOn: string;
  timetables: Record<string, Pick<FerryTimetable, 'direction' | 'entries'>>;
} = require('../assets/data/hkkf-preview.json');

const capturedAt = parseHongKongTime(snapshot.capturedOn + ' 00:00:00');
const validity = 7 * 86_400_000;

export function homeFerrySchedule(favorite: FerryFavorite, now: number, record?: HkkfTableRecord) {
  const table = record?.table ?? snapshot.timetables[favorite.id];
  if (!table || capturedAt === undefined || now < capturedAt) return { kind: 'missing' } as const;
  if (record ? hkkfTableExpired(record, now) : now >= capturedAt + validity) return { kind: 'expired' } as const;
  return ferryDeparturesToday({ ...table, notes: { 'zh-HK': '', en: '' } }, now, isHongKongPublicHoliday);
}
