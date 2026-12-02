import { hkoCsvTime, hongKongForecastDay, numericObservation, type WeatherLocale, type WeatherReport } from '@/weather';

export function uvDatasetUrl(locale: WeatherLocale) {
  return `https://data.gov.hk/${locale === 'en' ? 'en' : 'tc'}-data/dataset/hk-hko-rss-latest-fifteen-minute-mean-uv-index`;
}
export const uvCsvUrl = 'https://data.weather.gov.hk/weatherAPI/hko_data/regional-weather/latest_15min_uvindex.csv';
export const uvInterval = 15 * 60_000;
export const uvMaxAge = 20 * 60_000;
const hour = 60 * 60_000;
const day = 24 * hour;
const first = 7 * hour;
const close = 18 * hour + 60_000; // Include the official final 18:00 publication minute.

export function uvOpening(now: number) {
  const today = hongKongForecastDay(now);
  if (now < today + first) return today + first;
  return now < today + close ? now : today + day + first;
}

export function uvNextBoundary(now: number) {
  const opening = uvOpening(now);
  return opening > now ? opening : hongKongForecastDay(now) + close;
}

export function uvLevel(value: number) {
  // HKO displays UV above 1 rounded to the nearest integer.
  const whole = Math.round(value);
  if (whole >= 11) return 'extreme';
  if (whole >= 8) return 'veryHigh';
  if (whole >= 6) return 'high';
  if (whole >= 3) return 'moderate';
  return 'low';
}

export type UvReading = {
  value?: number;
  observedAt?: number;
  place?: string;
  publishedAt?: number;
  source: 'report' | 'quarterHour';
};

export function parseUvCsv(payload: unknown): UvReading | undefined {
  if (typeof payload !== 'string') return;
  const [header, ...rows] = payload.replace(/^\uFEFF/, '').trim().split(/\r?\n/);
  if (header !== 'Date time,past 15-minute mean UV Index') return;
  let latest: UvReading = { source: 'quarterHour' };
  let found = rows.length === 0;
  for (const row of rows) {
    const [timestamp, raw, extra] = row.split(',');
    const observedAt = hkoCsvTime(timestamp);
    if (observedAt === undefined || extra !== undefined || uvOpening(observedAt) !== observedAt) continue;
    if ((latest.observedAt ?? 0) > observedAt) continue;
    const value = numericObservation(raw);
    if (value === undefined && raw?.trim() !== '' && raw?.trim() !== 'N/A') continue;
    if (value !== undefined && value < 0) continue;
    found = true;
    latest = { source: 'quarterHour', observedAt, value };
  }
  return found ? latest : undefined;
}

export function reportUv(report?: WeatherReport): UvReading | undefined {
  const row = report?.uv?.readings[0];
  if (!row || report?.uv?.recordTime === undefined || report.uv.recordTime > report.updateTime) return;
  return { value: row.value, observedAt: report.uv.recordTime, place: row.place, publishedAt: report.updateTime, source: 'report' };
}

export function currentUv(reading: UvReading | undefined, now: number) {
  const at = reading?.observedAt;
  return reading?.value !== undefined && at !== undefined && at <= now && now - at < uvMaxAge
    && hongKongForecastDay(at) === hongKongForecastDay(now) && uvOpening(now) === now && uvOpening(at) === at;
}
