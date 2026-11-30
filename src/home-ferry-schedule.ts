import { ferryDeparturesToday, type FerryTimetable } from '@/ferry-data';
import type { FerryFavorite } from '@/ferry-favorites';
import { isHongKongPublicHoliday } from '@/hong-kong-public-holidays';
import { parseHongKongTime } from '@/next-train-time';

// Only imported from the development-only Home card module.
const snapshot: {
  capturedOn: string;
  timetables: Record<string, Pick<FerryTimetable, 'direction' | 'entries'>>;
} = require('../assets/data/hkkf-preview.json');

const capturedAt = parseHongKongTime(snapshot.capturedOn + ' 00:00:00');
const validity = 7 * 86_400_000;

export function homeFerrySchedule(favorite: FerryFavorite, now: number) {
  const table = snapshot.timetables[favorite.id];
  if (!table || capturedAt === undefined || now < capturedAt) return { kind: 'missing' } as const;
  if (now >= capturedAt + validity) return { kind: 'expired' } as const;
  return ferryDeparturesToday({ ...table, notes: { 'zh-HK': '', en: '' } }, now, isHongKongPublicHoliday);
}
