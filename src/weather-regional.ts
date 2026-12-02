import { hkoCsvTime, numericObservation, weatherHideAge, type WeatherLocale } from '@/weather';

export function regionalDatasetUrl(locale: WeatherLocale) {
  return `https://data.gov.hk/${locale === 'en' ? 'en' : 'tc'}-data/dataset/hk-hko-rss-latest-one-minute-mean-air-temp`;
}
export const regionalCsvUrl = 'https://data.weather.gov.hk/weatherAPI/hko_data/regional-weather/latest_1min_temperature.csv';
export const regionalInterval = 10 * 60_000;
export const regionalStaleAge = 25 * 60_000;
export const regionalAreas = ['all', 'hongKong', 'kowloon', 'newTerritories', 'outlyingIslands'] as const;
export type RegionalArea = (typeof regionalAreas)[number];

// Exact bilingual names from matching HKO CSV snapshots. Geographic groupings
// use HKO station locations. A station on a boundary can stay in All.
const stations: ReadonlyArray<readonly [string, string, Exclude<RegionalArea, 'all'>?]> = [
  ['Chek Lap Kok', '赤鱲角', 'outlyingIslands'],
  ['Cheung Chau', '長洲', 'outlyingIslands'],
  ['Clear Water Bay', '清水灣', 'newTerritories'],
  ['Happy Valley', '跑馬地', 'hongKong'],
  ['HK Observatory', '天文台', 'kowloon'],
  ['HK Park', '香港公園', 'hongKong'],
  ['Kai Tak Runway Park', '啟德跑道公園', 'kowloon'],
  ['Kau Sai Chau', '滘西洲', 'outlyingIslands'],
  ["King's Park", '京士柏', 'kowloon'],
  ['Kowloon City', '九龍城', 'kowloon'],
  ['Kwun Tong', '觀塘', 'kowloon'],
  ['Lau Fau Shan', '流浮山', 'newTerritories'],
  ['Ngong Ping', '昂坪', 'outlyingIslands'],
  ['Pak Tam Chung', '北潭涌', 'newTerritories'],
  ['Peng Chau', '坪洲', 'outlyingIslands'],
  ['Sai Kung', '西貢', 'newTerritories'],
  ['Sha Tin', '沙田', 'newTerritories'],
  ['Sham Shui Po', '深水埗', 'kowloon'],
  ['Shau Kei Wan', '筲箕灣', 'hongKong'],
  ['Shek Kong', '石崗', 'newTerritories'],
  ['Sheung Shui', '上水', 'newTerritories'],
  ['Stanley', '赤柱', 'hongKong'],
  ['Ta Kwu Ling', '打鼓嶺', 'newTerritories'],
  ['Tai Lung', '大隴', 'newTerritories'],
  ['Tai Mei Tuk', '大美督', 'newTerritories'],
  ['Tai Mo Shan', '大帽山', 'newTerritories'],
  ['Tai Po', '大埔', 'newTerritories'],
  ["Tate's Cairn", '大老山'],
  ['The Peak', '山頂', 'hongKong'],
  ['Tseung Kwan O', '將軍澳', 'newTerritories'],
  ['Tsing Yi', '青衣', 'newTerritories'],
  ['Tsuen Wan Ho Koon', '荃灣可觀', 'newTerritories'],
  ['Tsuen Wan Shing Mun Valley', '荃灣城門谷', 'newTerritories'],
  ['Tuen Mun', '屯門', 'newTerritories'],
  ['Waglan Island', '橫瀾島', 'outlyingIslands'],
  ['Wetland Park', '濕地公園', 'newTerritories'],
  ['Wong Chuk Hang', '黃竹坑', 'hongKong'],
  ['Wong Tai Sin', '黃大仙', 'kowloon'],
  ['Yuen Long Park', '元朗公園', 'newTerritories'],
];
const byName = new Map(stations.map(([name, zh, area]) => [name, { zh, area }]));

type StationTemperature = {
  id: string;
  name: Record<WeatherLocale, string>;
  area?: Exclude<RegionalArea, 'all'>;
  value?: number;
  precision?: number;
  observedAt: number;
};
export type RegionalTemperatureReport = { readings: StationTemperature[]; observedAt: number };

export function parseRegionalTemperatures(payload: unknown): RegionalTemperatureReport | undefined {
  if (typeof payload !== 'string') return;
  const [header, ...rows] = payload.replace(/^\uFEFF/, '').trim().split(/\r?\n/);
  if (header !== 'Date time,Automatic Weather Station,Air Temperature(degree Celsius)') return;

  const readings = new Map<string, StationTemperature>();
  for (const line of rows) {
    const fields = /^(\d{12}),(?:"((?:[^"]|"")*)"|([^,"]+)),([^,]*)$/.exec(line);
    if (!fields) continue;
    const observedAt = hkoCsvTime(fields[1]);
    const en = (fields[2]?.replace(/""/g, '"') ?? fields[3]).trim();
    if (observedAt === undefined || !en) continue;
    const id = `hko:station:${en}`;
    if ((readings.get(id)?.observedAt ?? 0) >= observedAt) continue;
    const candidate = numericObservation(fields[4]);
    const value = candidate !== undefined && candidate >= -100 && candidate <= 100 ? candidate : undefined;
    const precision = value === undefined ? undefined : (fields[4].trim().split('.')[1]?.length ?? 0);
    const metadata = byName.get(en);
    readings.set(id, { id, name: { en, 'zh-HK': metadata?.zh ?? en }, area: metadata?.area, value, precision, observedAt });
  }
  if (!readings.size) return;
  const result = [...readings.values()];
  return { readings: result, observedAt: Math.max(...result.map(row => row.observedAt)) };
}

export function formatRegionalTemperature(value: number, precision = 0) {
  return `${value.toFixed(Math.min(precision, 20))}°C`;
}

export function regionalTemperatureRows(report: RegionalTemperatureReport | undefined, area: RegionalArea,
  locale: WeatherLocale, now: number) {
  return (report?.readings ?? [])
    .filter(row => area === 'all' || row.area === area)
    .map(row => ({
      ...row,
      stale: now - row.observedAt >= regionalStaleAge,
      value: now < row.observedAt || now - row.observedAt >= weatherHideAge ? undefined : row.value,
    }))
    .sort((a, b) => a.name[locale].localeCompare(b.name[locale], locale) || a.id.localeCompare(b.id));
}
