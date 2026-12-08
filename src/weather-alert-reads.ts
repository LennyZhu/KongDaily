import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { weatherAlertReads, type AlertIdentity, type AlertReadMarks } from '@/alert-read-state';
import { warningDetailsFeed } from '@/weather-data';
import type { WeatherLocale } from '@/weather';
import { matchingWarningDetail, warningMaxAge, type ActiveWeatherWarning, type WarningDetail } from '@/weather-warnings';
import type { useWeatherWarnings } from '@/weather-hooks';

export function weatherWarningReadIdentity(warning: ActiveWeatherWarning) {
  return { key: `${warning.category}:${warning.issueTime}`, version: JSON.stringify([warning.code, warning.expireTime ?? null]) };
}
export function weatherWarningReadItems(warning: ActiveWeatherWarning, detail: WarningDetail, locale: WeatherLocale): AlertIdentity[] {
  const base = weatherWarningReadIdentity(warning);
  return [base, { key: `${base.key}:${locale}`, version: JSON.stringify(detail.contents.map(p => p.trim().replace(/\s+/g, ' '))) },
    { key: `${base.key}:verified:${locale}`, version: String(warning.updateTime) }];
}
export function weatherWarningUnread(warning: ActiveWeatherWarning, detail: WarningDetail | undefined, locale: WeatherLocale, marks: AlertReadMarks) {
  const base = weatherWarningReadIdentity(warning);
  if (marks[base.key]?.version !== base.version) return true;
  const prior = marks[`${base.key}:${locale}`];
  return !!(detail && prior && prior.version !== weatherWarningReadItems(warning, detail, locale)[1].version);
}
/** Metadata and read comparison only; HKO classification and feed refresh policy stay unchanged. */
export function useWeatherAlertReads(summary: ReturnType<typeof useWeatherWarnings>, locale: WeatherLocale, enabled = true) {
  const reads = useSyncExternalStore(weatherAlertReads.subscribe, weatherAlertReads.getState, weatherAlertReads.getState);
  const feed = useSyncExternalStore(warningDetailsFeed.subscribe, warningDetailsFeed.getState, warningDetailsFeed.getState);
  const entry = feed.entries[locale], now = Date.now();
  const snapshot = entry.snapshot;
  const details = snapshot?.verified && !entry.failure && now >= snapshot.fetchedAt && now - snapshot.fetchedAt < warningMaxAge ? snapshot.report.details : [];
  const confirmed = summary.status === 'active' || summary.status === 'none';
  const signature = summary.warnings.map(w => `${w.category}:${w.issueTime}:${w.code}:${w.updateTime}:${w.expireTime ?? ''}`).join('|');
  useEffect(() => { if (enabled) void weatherAlertReads.hydrate(); }, [enabled]);
  useEffect(() => {
    if (!enabled || !reads.ready || !confirmed || summary.failure || summary.refreshing) return;
    const current = summary.warnings.map(weatherWarningReadIdentity);
    // Only a verified response can retire an old event or level. Failures/stale data cannot cancel alerts.
    const retired = Object.keys(reads.marks).filter(key => !current.some(item => key === item.key || key.startsWith(item.key + ':'))
      || current.some(item => key === item.key && reads.marks[key].version !== item.version));
    void weatherAlertReads.forget(retired);
  }, [enabled, reads.ready, reads.marks, confirmed, summary.failure, summary.refreshing, signature]);
  const needsContentCheck = enabled && reads.ready && summary.status === 'active' && !summary.failure && !summary.refreshing
    && summary.warnings.some(w => {
      const base = weatherWarningReadIdentity(w);
      return reads.marks[base.key]?.version === base.version
        && reads.marks[`${base.key}:verified:${locale}`]?.version !== String(w.updateTime)
        && !matchingWarningDetail(w, details, now);
    });
  useFocusEffect(useCallback(() => {
    let focused = true;
    if (needsContentCheck && AppState.currentState === 'active') void warningDetailsFeed.refresh(locale, () => focused);
    return () => { focused = false; };
  }, [needsContentCheck, locale, summary.checkedAt]));
  useEffect(() => {
    if (!enabled || !reads.ready || summary.status !== 'active' || summary.failure || summary.refreshing) return;
    const verified: AlertIdentity[] = [];
    for (const warning of summary.warnings) {
      const detail = matchingWarningDetail(warning, details, now);
      if (!detail) continue;
      const [base, content, timestamp] = weatherWarningReadItems(warning, detail, locale);
      // A verified time-only bulletin update is bookkeeping, not a newly viewed warning.
      if (reads.marks[base.key]?.version === base.version && reads.marks[content.key]?.version === content.version) verified.push(timestamp);
    }
    void weatherAlertReads.mark(verified);
  }, [enabled, reads.ready, reads.marks, entry.snapshot, summary.status, summary.failure, summary.refreshing, signature, locale]);
  const unread = enabled && reads.ready && summary.status === 'active'
    ? summary.warnings.filter(w => weatherWarningUnread(w, matchingWarningDetail(w, details, now), locale, reads.marks)) : [];
  return { unread, reads };
}
