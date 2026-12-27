// Publish data only. Labels, stop identities, URLs and navigation remain in the app.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

function timetableFiles(candidate) {
  const seed = JSON.parse(readFileSync(join(__dirname, '../assets/data/bus-timetables.json'), 'utf8'));
  const input = process.env.KONGDAILY_BUS_TIMETABLE_INPUT;
  const pack = candidate ?? (input ? JSON.parse(readFileSync(input, 'utf8')) : seed);
  const files = ['nearby-stop-routes.json', 'mtr-bus-static.json', 'bus-service-mapping.json'];
  if (pack.version !== 1 || pack.serviceUpdatedOn !== pack.updatedOn || pack.updatedOn < seed.updatedOn ||
      !/^\d{4}-\d{2}-\d{2}$/.test(pack.updatedOn) || files.some(name => pack.sha256[name] !== seed.sha256[name]))
    throw Error('Inconsistent timetable revision');
  // The v1 channel uses only identities from this app release. Omit obsolete
  // mappings rather than carrying their old departures under a new date.
  const rows = [];
  let records = 0;
  for (const [key, service] of Object.entries(pack.services)) {
    const original = seed.services[key];
    if (!original || service.signature !== original.signature) continue;
    const record = pack.records[key];
    if (!Number.isInteger(service.signature) || !service.tdRoutes?.length ||
        (record && (record.signature !== service.signature || !service.tdRoutes.includes(record.td[1]) ||
          record.mode !== service.mode || record.special !== service.special))) throw Error('Invalid timetable identity ' + key);
    const matched = record && JSON.stringify(record.td) === JSON.stringify(seed.records[key]?.td);
    if (matched) records++;
    rows.push([key, service.signature, service.mode, service.special, service.tdRoutes,
      matched ? [record.td, record.days, record.partial] : null]);
  }
  if (records < Object.keys(seed.records).length * 0.9 || rows.length < Object.keys(seed.services).length * 0.9)
    throw Error('Timetable coverage requires manual review');
  const body = Buffer.from(JSON.stringify({ updatedOn: pack.updatedOn, credit: pack.credit, sources: pack.sources,
    calendars: pack.calendars, rows }));
  const manifest = { format: 1, updatedOn: pack.updatedOn, services: rows.length, records,
    network: files.map(name => pack.sha256[name]),
    bytes: body.length, sha256: createHash('sha256').update(body).digest('hex') };
  if (!rows.length || !manifest.records || manifest.bytes > 2000000 || manifest.network.some(hash => !hash))
    throw Error('Invalid timetable release');
  return new Map([['bus/v1/manifest.json', Buffer.from(JSON.stringify(manifest))], ['bus/v1/timetable.json', body]]);
}
module.exports = { timetableFiles };
