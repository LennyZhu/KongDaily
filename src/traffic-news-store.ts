import { createNextTrainClient } from '@/next-train-client';
import { nextTrainClock, type NextTrainClock } from '@/next-train-time';
import { isCurrentTrafficNews, parseTrafficNews, trafficNewsPolicy, trafficNewsSource, type TrafficNews, type TrafficPayload } from '@/traffic-news';
import { trafficAlertReads, type AlertReadMarks } from '@/alert-read-state';

type Snapshot = { messages: TrafficNews[]; clock: NextTrainClock };
export type TrafficNewsState = { snapshot?: Snapshot; loading: boolean; failure?: string; now: NextTrainClock;
  readReady: boolean; readFailure: boolean; marks: AlertReadMarks };
export function trafficNewsView(state: TrafficNewsState) {
  const age = state.snapshot ? state.now.monotonic - state.snapshot.clock.monotonic : Infinity;
  const fresh = !!state.snapshot && age >= 0 && age < trafficNewsPolicy.lifetimeMs
    && Math.abs(state.now.wall - state.snapshot.clock.wall - age) < 5000;
  const active = fresh ? state.snapshot!.messages.filter(isCurrentTrafficNews) : [];
  return { fresh, active, unread: state.readReady ? active.filter(message => state.marks[message.key]?.version !== message.version) : [] };
}
export function createTrafficNewsStore({ request = fetch, clock = nextTrainClock, readStore = trafficAlertReads } = {}) {
  const client = createNextTrainClient<TrafficPayload>({ request, clock, minimumRefreshMs: trafficNewsPolicy.refreshMs,
    lifetimeMs: trafficNewsPolicy.lifetimeMs, accept: 'application/xml, text/xml', readBody: response => response.text() });
  let state: TrafficNewsState = { loading: false, now: clock(), readReady: false, readFailure: false, marks: {} };
  const listeners = new Set<() => void>(); const leases = new Set<symbol>();
  let timer: ReturnType<typeof setInterval> | undefined, pending: Promise<void> | undefined;
  function change(patch: Partial<TrafficNewsState>) { state = { ...state, ...patch }; listeners.forEach(notify => notify()); }
  function syncReads() {
    const reads = readStore.getState();
    change({ marks: reads.marks, readReady: reads.ready, readFailure: reads.failure });
    void readStore.forget(state.snapshot?.messages.filter(message => message.status === 'CLOSED').map(message => message.key) ?? []);
  }
  readStore.subscribe(syncReads);
  const hydrate = () => readStore.hydrate().then(syncReads);
  function refresh() {
    if (pending) return pending;
    change({ loading: true, now: clock() });
    pending = client(trafficNewsSource.url, parseTrafficNews).then(reading => {
      const now = clock();
      if (reading.payload.kind === 'ready') {
        const messages = reading.payload.messages;
        change({ snapshot: { messages, clock: reading.receivedAt }, now, failure: undefined });
        const closed = messages.filter(message => message.status === 'CLOSED');
        void readStore.forget(closed.map(message => message.key));
      } else change({ failure: reading.payload.kind, now });
    }).catch(() => change({ failure: 'failed', now: clock() })).finally(() => { pending = undefined; change({ loading: false, now: clock() }); });
    return pending;
  }
  function acquire() {
    const token = Symbol(); leases.add(token);
    if (!timer) { void hydrate(); void refresh(); timer = setInterval(() => { change({ now: clock() }); void refresh(); }, trafficNewsPolicy.refreshMs); }
    return () => { leases.delete(token); if (!leases.size) { clearInterval(timer); timer = undefined; } };
  }
  function markPresented(messages: readonly TrafficNews[]) {
    if (!state.readReady || state.loading || state.failure || !trafficNewsView(state).fresh) return;
    const presented: TrafficNews[] = [];
    for (const message of messages) {
      if (!isCurrentTrafficNews(message) || !state.snapshot?.messages.some(current => current.key === message.key && current.version === message.version)) continue;
      presented.push(message);
    }
    return readStore.mark(presented);
  }
  return { getState: () => state, subscribe: (notify: () => void) => { listeners.add(notify); return () => { listeners.delete(notify); }; },
    acquire, refresh, hydrate, markPresented };
}
export const trafficNewsStore = createTrafficNewsStore();
