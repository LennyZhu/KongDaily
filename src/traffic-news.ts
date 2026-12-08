import { parseHongKongTime } from '@/next-train-time';
import { foldSearchText } from '@/search-normalization';

export const trafficNewsSource = {
  url: 'https://www.td.gov.hk/tc/special_news/trafficnews.xml',
  dataset: 'https://data.gov.hk/tc-data/dataset/hk-td-tis_19-special-traffic-news-v2',
  specification: 'https://static.data.gov.hk/td/special-traffic-news/en/Data_Specification_for_STN_Eng_v4.0.pdf',
};
export const trafficNewsPolicy = { refreshMs: 60_000, lifetimeMs: 5 * 60_000, nearbyMeters: 3000, readDays: 30, readLimit: 256, readChars: 2_100_000 };
export type TrafficText = { zh: string; en: string };
export type TrafficPoint = { latitude: number; longitude: number };
export type TrafficNews = {
  key: string; id: string; incident: string; status: 'NEW' | 'UPDATED' | 'CLOSED' | 'UNKNOWN';
  heading: TrafficText; detail: TrafficText; content: TrafficText; location: TrafficText; district: TrafficText;
  direction: TrafficText; near: TrafficText; between: TrafficText; officialStatus: TrafficText;
  announcedAt: number; point?: TrafficPoint; version: string;
};
export type TrafficPayload = { kind: 'ready'; messages: TrafficNews[] } | { kind: 'invalid' };
export const trafficText = (text: TrafficText, locale: 'zh-HK' | 'en') => locale === 'en' ? text.en || text.zh : text.zh || text.en;
export const isCurrentTrafficNews = (news: TrafficNews) => news.status === 'NEW' || news.status === 'UPDATED';

function xmlText(value: string) {
  return value.split(/(<!\[CDATA\[[\s\S]*?\]\]>)/).map(part => {
    if (part.startsWith('<![CDATA[')) return part.slice(9, -3);
    if (part.includes('<')) throw Error('Nested XML');
    if (part.replace(/&[^;\s]+;/g, '').includes('&')) throw Error('Unescaped XML entity');
    return part.replace(/&([^;\s]+);/g, (_entity, code: string) => {
      const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
      if (Object.hasOwn(named, code)) return named[code];
      const n = /^#x[\da-f]+$/i.test(code) ? parseInt(code.slice(2), 16) : /^#\d+$/.test(code) ? Number(code.slice(1)) : NaN;
      if (!Number.isInteger(n) || n <= 0 || n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff)) throw Error('XML entity');
      return String.fromCodePoint(n);
    });
  }).join('').replace(/\r\n?/g, '\n').trim();
}
/** Strict flat XML matching the TD v4 dictionary; malformed/HTML responses never mean zero messages. */
export function parseTrafficNews(input: unknown): TrafficPayload {
  try {
    if (typeof input !== 'string' || input.length > 2_000_000 || /<!DOCTYPE|<!ENTITY/i.test(input)) return { kind: 'invalid' };
    const xml = input.replace(/^\uFEFF/, '').replace(/<\?xml[^?]*\?>/g, '').replace(/<!--[\s\S]*?-->/g, '').trim();
    const root = /^<list(?:\s+[^<>]*)?\s*\/>$/.test(xml) ? '' : /^<list(?:\s+[^<>]*)?>([\s\S]*)<\/list\s*>$/.exec(xml)?.[1];
    if (root === undefined) return { kind: 'invalid' };
    const messages: TrafficNews[] = []; let end = 0;
    const rows = /<message\s*>([\s\S]*?)<\/message\s*>/g;
    for (const match of root.matchAll(rows)) {
      if (root.slice(end, match.index).trim() || messages.length >= 2000) throw Error('XML rows');
      end = match.index + match[0].length;
      const fields: Record<string, string> = {}; let at = 0;
      const tags = /<([A-Z][A-Z0-9_]*)\s*\/>|<([A-Z][A-Z0-9_]*)\s*>([\s\S]*?)<\/\2\s*>/g;
      for (const field of match[1].matchAll(tags)) {
        const name = field[1] || field[2];
        if (match[1].slice(at, field.index).trim() || Object.hasOwn(fields, name)) throw Error('XML fields');
        fields[name] = xmlText(field[3] ?? ''); at = field.index + field[0].length;
      }
      if (match[1].slice(at).trim()) throw Error('XML field tail');
      for (const required of ['ID', 'INCIDENT_NUMBER', 'INCIDENT_HEADING_EN', 'INCIDENT_HEADING_CN', 'INCIDENT_DETAIL_EN', 'INCIDENT_DETAIL_CN',
        'CONTENT_EN', 'CONTENT_CN', 'ANNOUNCEMENT_DATE', 'INCIDENT_STATUS_EN', 'INCIDENT_STATUS_CN']) if (!Object.hasOwn(fields, required)) throw Error('Missing field');
      const announcedAt = parseHongKongTime(fields.ANNOUNCEMENT_DATE.replace('T', ' '));
      if (!/^\d+$/.test(fields.ID) || announcedAt === undefined || !(fields.CONTENT_CN || fields.CONTENT_EN)) throw Error('Invalid message');
      const pair = (prefix: string): TrafficText => ({ zh: fields[prefix + '_CN'] ?? '', en: fields[prefix + '_EN'] ?? '' });
      const officialStatus = pair('INCIDENT_STATUS');
      const enStatus = ['NEW', 'UPDATED', 'CLOSED'].includes(officialStatus.en) ? officialStatus.en as TrafficNews['status'] : undefined;
      const cnStatus = ({ '最新情況': 'NEW', '更新情況': 'UPDATED', '完結': 'CLOSED' } as const)[officialStatus.zh as '完結'];
      const status = enStatus && cnStatus && enStatus !== cnStatus ? 'UNKNOWN' : enStatus ?? cnStatus ?? 'UNKNOWN';
      const latitude = Number(fields.LATITUDE), longitude = Number(fields.LONGITUDE);
      const point = fields.LATITUDE && fields.LONGITUDE && Number.isFinite(latitude) && Number.isFinite(longitude)
        && latitude >= 22 && latitude <= 23 && longitude >= 113.5 && longitude <= 114.7 ? { latitude, longitude } : undefined;
      const message = { key: `message:${fields.ID}`,
        id: fields.ID, incident: fields.INCIDENT_NUMBER, status, announcedAt, officialStatus,
        heading: pair('INCIDENT_HEADING'), detail: pair('INCIDENT_DETAIL'), content: pair('CONTENT'), location: pair('LOCATION'),
        district: pair('DISTRICT'), direction: pair('DIRECTION'), near: pair('NEAR_LANDMARK'), between: pair('BETWEEN_LANDMARK'), point };
      // Official message ID is identity; distinct messages under one incident are never merged.
      // Compare exact material content without announcement or request timestamps.
      const { id: _id, key: _key, announcedAt: _time, ...material } = message;
      messages.push({ ...message, version: JSON.stringify(material, (_key, value: unknown) => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value) });
    }
    if (root.slice(end).trim()) throw Error('XML tail');
    const latest = new Map<string, TrafficNews>();
    for (const message of messages) {
      const previous = latest.get(message.key);
      if (!previous || message.announcedAt > previous.announcedAt || (message.announcedAt === previous.announcedAt && Number(message.id) > Number(previous.id))) latest.set(message.key, message);
    }
    return { kind: 'ready', messages: [...latest.values()].sort((a, b) => b.announcedAt - a.announcedAt || b.id.localeCompare(a.id)) };
  } catch { return { kind: 'invalid' }; }
}
export function trafficDistance(a: TrafficPoint, b: TrafficPoint) {
  const rad = Math.PI / 180, dLat = (b.latitude - a.latitude) * rad, dLon = (b.longitude - a.longitude) * rad;
  return 6371008.8 * 2 * Math.asin(Math.min(1, Math.sqrt(Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLon / 2) ** 2)));
}
export function filterTrafficNews(messages: readonly TrafficNews[], query: string, point?: TrafficPoint, nearby = false) {
  const terms = foldSearchText(query).split(/\s+/).filter(Boolean);
  return messages.filter(message => (!nearby || (point && message.point && trafficDistance(point, message.point) <= trafficNewsPolicy.nearbyMeters))
    && terms.every(term => foldSearchText([message.heading, message.detail, message.content, message.location, message.district, message.direction, message.near, message.between]
      .flatMap(text => [text.zh, text.en]).join(' ')).includes(term)));
}
