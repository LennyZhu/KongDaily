import { useEffect, useState } from 'react';
import { observeTimetables, timetableRevision } from '@/bus-timetable';

// Subscribe at the list/screen boundary, never for each visible station.
export function useBusTimetables(enabled = true) {
  const [, setRevision] = useState(timetableRevision);
  useEffect(() => {
    if (!enabled) return;
    const update = () => setRevision(timetableRevision());
    const remove = observeTimetables(update);
    update();
    return remove;
  }, [enabled]);
}
