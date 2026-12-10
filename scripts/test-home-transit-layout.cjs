const assert = require('node:assert/strict');
const { test } = require('node:test');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { existsSync, mkdirSync, readFileSync, readdirSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { tmpdir } = require('node:os');
const { harness, normal, flatten, text, Fragment } = require('./helpers/home-transit-harness.cjs');

const root = resolve(__dirname, '..');
const yoga = join(root, 'node_modules/react-native/ReactCommon/yoga');
const cpp = join(__dirname, 'helpers/home-transit-yoga.cpp');
const digest = createHash('sha256').update(readFileSync(cpp)).update(require('react-native/package.json').version).digest('hex').slice(0, 16);
const build = join(tmpdir(), 'kongdaily-fb02-yoga', digest);
function cppFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(item => item.isDirectory() ? cppFiles(join(dir, item.name)) : item.name.endsWith('.cpp') ? [join(dir, item.name)] : []);
}
function binary() {
  mkdirSync(build, { recursive: true });
  const output = join(build, 'layout');
  if (!existsSync(output)) execFileSync('/usr/bin/clang++', ['-std=c++20', '-O1', '-I' + yoga, cpp, ...cppFiles(join(yoga, 'yoga')), '-o', output], { timeout: 120000 });
  return output;
}
function geometry(tree, fontScale, typography) {
  const records = [];
  function visit(node, parent) {
    if (Array.isArray(node)) { node.forEach(item => visit(item, parent)); return; }
    if (!node?.props) return;
    if (node.type === Fragment) { visit(node.props.children, parent); return; }
    const style = flatten(typeof node.props.style === 'function' ? node.props.style({ pressed: false }) : node.props.style);
    const isText = node.type === 'AppText', icon = node.type === 'Icon';
    const cars = node.props.accessibilityElementsHidden && node.props.importantForAccessibility === 'no-hide-descendants';
    const size = (typography[node.props.variant ?? 'body']?.fontSize ?? 17) * fontScale;
    const natural = isText ? [...text(node)].reduce((sum, char) => sum + (/\s/u.test(char) ? 0.28 : char.charCodeAt(0) > 255 ? 1 : 0.54) * size, 0) : 0;
    const rules = [];
    const add = (key, value) => { if (typeof value === 'number') rules.push([key, value]); };
    if (style.flex !== undefined) { add('grow', style.flex); add('shrink', 1); add('basis', 0); }
    add('direction', style.flexDirection === 'row' ? 2 : 0);
    if (style.flexWrap === 'wrap') add('wrap', 1);
    if (style.alignItems) add('align', { 'flex-start': 1, center: 2, 'flex-end': 3, stretch: 4, baseline: 5 }[style.alignItems]);
    if (style.alignSelf) add('self', { 'flex-start': 1, center: 2, 'flex-end': 3, stretch: 4 }[style.alignSelf]);
    for (const [key, prop] of Object.entries({ grow: 'flexGrow', shrink: 'flexShrink', basis: 'flexBasis', width: 'width', height: 'height',
      minWidth: 'minWidth', minHeight: 'minHeight', gap: 'gap', columnGap: 'columnGap', rowGap: 'rowGap', padding: 'padding', paddingStart: 'paddingStart', paddingTop: 'paddingTop', border: 'borderWidth', borderTop: 'borderTopWidth' })) add(key, style[prop]);
    if (typeof style.maxWidth === 'string') add('maxWidth%', parseFloat(style.maxWidth));
    if (isText) add('lines', node.props.numberOfLines);
    if (icon) { add('width', node.props.size); add('height', node.props.size); }
    const index = records.length;
    records.push({ parent, rules, node, natural, lineHeight: size * 1.25, leaf: isText || icon || cars,
      input: [parent, isText ? 1 : 0, natural, size * 1.25, rules.length, ...rules.flat()].join(' ') });
    if (!isText && !icon && !cars) visit(node.props.children, index);
  }
  visit(tree, -1);
  return records;
}

test('Actual Home card trees pass installed RN Yoga geometry at narrow/large/localized sizes', () => {
  const scenarios = [];
  for (const locale of ['zh-HK', 'en']) {
    const h = harness(locale), favorites = normal(h);
    const typography = h.load('theme').typography;
    for (const viewport of [320, 375, 390, 430, 768]) for (const scale of [1, 1.5, 2.5]) {
      h.resize(viewport, scale);
      for (const [mode, favorite] of Object.entries(favorites)) {
        const tree = h.render(mode, favorite);
        scenarios.push({ name: `${locale}/${viewport}/${scale}/${mode}`, viewport, scale, mode, locale,
          records: geometry(tree, scale, typography) });
      }
      const originalBus = h.state.bus;
      const emptyNote = (locale === 'en' ? 'Service resumes after the temporary road closure. '
        : '臨時封路期間巴士服務暫停，解封後恢復服務。').repeat(4).trim();
      h.state.bus = { ...originalBus, snapshot: { ...originalBus.snapshot, match: 'empty', entries: [], message: emptyNote } };
      scenarios.push({ name: `${locale}/${viewport}/${scale}/bus-empty`, viewport, scale, mode: 'bus-empty', locale, emptyNote,
        records: geometry(h.render('bus', favorites.bus), scale, typography) });
      h.state.bus = { ...originalBus, snapshot: { ...originalBus.snapshot,
        entries: originalBus.snapshot.entries.map((entry, i) => ({ ...entry,
          operator: i ? 'citybus' : 'kmbLwb', company: i ? 'CTB' : 'KMB', showDestination: true,
          destination: { zh: '小西灣(藍灣半島)', en: 'Siu Sai Wan (Island Resort)' },
        })) } };
      scenarios.push({ name: `${locale}/${viewport}/${scale}/bus-joint`, viewport, scale, mode: 'bus', locale,
        records: geometry(h.render('bus', favorites.bus), scale, typography) });
      h.state.bus = originalBus;
      for (const kind of ['departure', 'arrival']) {
        const first = h.load('mtr-bus-static').mtrBusPatterns.find(p => p.referenceId === 'K65' && p.direction === 'outbound');
        const stop = first.stops[kind === 'departure' ? 0 : 1];
        const target = { source: 'mtrBus', number: 'K65', referenceId: first.referenceId, lineRef: first.lineRef,
          direction: first.direction, stopId: stop.id, stopSeq: stop.seq };
        h.state.bus = { ...originalBus, snapshot: { ...originalBus.snapshot, target,
          entries: originalBus.snapshot.entries.map((entry, i) => ({ ...entry, mtrBus: { kind, scheduled: i === 0, lineRef: first.lineRef } })) } };
        scenarios.push({ name: `${locale}/${viewport}/${scale}/mtr-bus-${kind}`, viewport, scale, mode: 'bus', locale,
          records: geometry(h.render('bus', { ...favorites.bus, target, station: stop.name, destination: first.destination }), scale, typography) });
      }
      h.state.bus = originalBus;
      // The second ETA must fit the same card without moving the boarding platform to the right.
      const originalMtr = h.state.mtr;
      h.state.mtr = { ...originalMtr, payload: { ...originalMtr.payload,
        groups: originalMtr.payload.groups.map(group => ({ ...group, trains: group.direction === 'UP'
          ? [...group.trains, { ...group.trains[0], sequence: 2, time: group.trains[0].time + 4 * 60000 }] : group.trains })) } };
      scenarios.push({ name: `${locale}/${viewport}/${scale}/mtr-two`, viewport, scale, mode: 'mtr-two', locale,
        records: geometry(h.render('mtr', favorites.mtr), scale, typography) });
      h.state.mtr = originalMtr;
      h.state.lightRail = h.rail('430', [{ platform_id: 3, route_list: [h.train('友愛', 4), h.train('友愛', 8)] }]);
      scenarios.push({ name: `${locale}/${viewport}/${scale}/light-rail-two`, viewport, scale, mode: 'light-rail-two', locale,
        records: geometry(h.render('light_rail', favorites.light_rail), scale, typography) });
      const down = originalMtr.payload.groups.find(group => group.direction === 'DOWN');
      h.state.mtr = { ...originalMtr, payload: { ...originalMtr.payload, groups: [{ ...down,
        trains: [0, 1].map(i => ({ ...down.trains[0], sequence: i + 1, time: down.trains[0].time + i * 4 * 60000 })) }] } };
      scenarios.push({ name: `${locale}/${viewport}/${scale}/wks-two`, viewport, scale, mode: 'wks-two', locale,
        records: geometry(h.render('mtr', { ...favorites.mtr, directionId: 'DOWN' }), scale, typography) });
      h.state.mtr = { ...originalMtr, payload: { ...originalMtr.payload, groups: [{ direction: 'UP',
        trains: [0, 1].map(i => ({ ...originalMtr.payload.groups[0].trains[0], sequence: i + 1, destination: 'LMC',
          platform: '2/3', timeType: 'departure', viaRacecourse: true, time: originalMtr.payload.groups[0].trains[0].time + i * 4 * 60000 })) }] } };
      scenarios.push({ name: `${locale}/${viewport}/${scale}/long-mtr`, viewport, scale, mode: 'long-mtr', locale,
        records: geometry(h.render('mtr', { ...favorites.mtr, lineId: 'EAL', stationId: 'HUH' }), scale, typography) });
      h.state.mtr = originalMtr;
      h.state.lightRail = h.rail('380', [{ platform_id: 1, route_list: [h.train('天逸', 4), h.train('天逸', 8)] }]);
      scenarios.push({ name: `${locale}/${viewport}/${scale}/hung-two`, viewport, scale, mode: 'hung-two', locale,
        records: geometry(h.render('light_rail', h.favorite('light_rail', '380', '1')), scale, typography) });
      for (const [station, dest, direction, platform, lengths] of [
        ['430', '友愛', '2', 3, [2, 1]], ['380', '天逸', '1', 1, [undefined, 2]],
      ]) {
        h.state.lightRail = h.rail(station, [{ platform_id: platform, route_list: lengths.map((train_length, i) =>
          h.train(dest, [4, 12][i], { train_length })) }]);
        const mode = `cars-${station}`;
        scenarios.push({ name: `${locale}/${viewport}/${scale}/${mode}`, viewport, scale, mode, locale,
          records: geometry(h.render('light_rail', h.favorite('light_rail', station, direction)), scale, typography) });
      }
      h.state.lightRail = h.rail('425', [{ platform_id: 12, route_list: [
        h.train('測試用長目的地名稱', 'Arriving', { dest_en: 'Long Destination Name for Layout Testing', train_length: 2 }),
        h.train('測試用長目的地名稱', 12, { dest_en: 'Long Destination Name for Layout Testing', train_length: 1 }),
      ] }]);
      scenarios.push({ name: `${locale}/${viewport}/${scale}/cars-long`, viewport, scale, mode: 'cars-long', locale,
        records: geometry(h.render('light_rail', { ...h.favorite('light_rail', '425'), directionId: undefined }), scale, typography) });
      // Natural expansion for a legacy pair of different destinations/platforms.
      h.state.lightRail = h.rail('430', [{ platform_id: 1, route_list: [h.train('天逸', 5)] }, { platform_id: 3, route_list: [h.train('友愛', 4)] }]);
      scenarios.push({ name: `${locale}/${viewport}/${scale}/legacy`, viewport, scale, mode: 'legacy', locale,
        records: geometry(h.render('light_rail', { ...favorites.light_rail, directionId: undefined }), scale, typography) });
      h.state.lightRail = h.rail('430', [{ platform_id: 3, route_list: [h.train('友愛', 4)] }]);
      const old = h.gmb.stopName[locale]; h.gmb.stopName[locale] = '公共運輸交匯處 Long station name '.repeat(6);
      scenarios.push({ name: `${locale}/${viewport}/${scale}/long`, viewport, scale, mode: 'long', locale,
        records: geometry(h.render('gmb', favorites.gmb), scale, typography) });
      h.gmb.stopName[locale] = old;
    }
  }
  const input = [scenarios.length, ...scenarios.flatMap(item => [item.records.length + ' ' + (item.viewport - 40), ...item.records.map(record => record.input)])].join('\n');
  const output = execFileSync(binary(), [], { input, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  for (const line of output.trim().split('\n')) {
    const [scenario, index, x, y, width, height] = line.split(' ').map(Number);
    scenarios[scenario].records[index].box = { x, y, width, height };
  }
  for (const scenario of scenarios) {
    const { name, records } = scenario, card = records[0].box;
    assert.ok(card.height >= 44, name + ': touch target');
    for (const record of records) {
      const box = record.box;
      assert.ok(box.width >= 0 && box.height >= 0, name);
      assert.ok(box.x >= -0.15 && box.x + box.width <= card.width + 0.15, `${name}: horizontal overflow ${text(record.node)}`);
      assert.ok(box.y >= -0.15 && box.y + box.height <= card.height + 0.15, name + ': vertical clipping');
    }
    if (scenario.mode === 'bus-empty') {
      const status = records.find(record => record.node.props.accessibilityLabel === scenario.emptyNote);
      assert.ok(status, name + ': complete official note available to VoiceOver');
      const direction = records[records.indexOf(status) - 1];
      assert.equal(direction.node.props.variant, 'detail');
      assert.equal(direction.parent, status.parent);
      assert.ok(status.box.y >= direction.box.y + direction.box.height - 0.15, name + ': status follows direction');
      if (scenario.scale === 1) {
        assert.ok(Math.abs(status.box.height - status.lineHeight) < 0.2, name + ': exactly one visible line');
        assert.equal(status.node.props.ellipsizeMode, 'tail');
      } else {
        assert.ok(status.box.height > status.lineHeight, name + ': long status wraps at large font sizes');
      }
    }
    const boardings = records.filter(record => record.node.type === 'View' && record.node.props.accessible
      && flatten(record.node.props.style).flexWrap === 'wrap');
    for (const boarding of boardings) {
      const unit = records.find(record => record.parent === records.indexOf(boarding)
        && record.node.type === 'AppText' && flatten(record.node.props.style).flexShrink === 0);
      // Continuous Yoga geometry must keep a platform unit on one line whenever it fits.
      if (unit && unit.natural <= boarding.box.width + 0.15) {
        assert.ok(Math.abs(unit.box.height - unit.lineHeight) < 0.2, name + ': platform stays a whole text unit ' + JSON.stringify({ text: text(unit.node), natural: unit.natural, box: unit.box, line: unit.lineHeight, parent: boarding.box }));
      }
      if (scenario.locale === 'zh-HK' && scenario.scale === 1 && scenario.viewport >= 375
        && !['long-mtr', 'cars-long'].includes(scenario.mode)) {
        assert.ok(boarding.box.height <= 14 * 1.25 + 0.2, name + ': common destination and platform fit one line');
      }
    }
    const fitted = records.filter(record => record.node.type === 'View' && flatten(record.node.props.style).flexBasis === 'auto');
    for (const eta of fitted) {
      const children = records.filter(record => record.parent === records.indexOf(eta));
      const widths = children.map(child => {
        if (child.node.type === 'AppText') return child.natural;
        const contents = records.filter(record => record.parent === records.indexOf(child));
        return contents.reduce((sum, record) => sum + (record.natural || record.box.width), 0)
          + (contents.length - 1) * (flatten(child.node.props.style).gap ?? 0);
      });
      const naturalWidth = Math.max(...widths);
      if (widths.length && naturalWidth <= eta.box.width + 0.15) {
        assert.ok(eta.box.width <= naturalWidth + 1, name + ': ETA has no excess reserved width');
      }
      const times = records.filter(record => record.node.type === 'AppText'
        && (record.parent === records.indexOf(eta) || records[record.parent]?.parent === records.indexOf(eta)));
      for (const time of times) if (scenario.mode.startsWith('cars-')) {
        assert.ok(Math.abs(time.box.x + time.box.width - eta.box.x - eta.box.width) < 0.2, name + ': right-aligned ETA');
      }
    }
    const leaves = records.filter(record => record.leaf);
    for (let i = 0; i < leaves.length; i++) for (const other of leaves.slice(i + 1)) {
      const a = leaves[i].box, b = other.box;
      const overlap = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 0.15
        && Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 0.15;
      assert.ok(!overlap, `${name}: overlapping ${text(leaves[i].node)} / ${text(other.node)}`);
    }
    if (scenario.mode !== 'bus') {
      const row = records.find(record => flatten(record.node.props.style).flexWrap === 'wrap' && record.node.props.accessible !== true);
      const children = records.filter(record => record.parent === records.indexOf(row));
      if (children.length === 2) {
        const [information, eta] = children.map(record => record.box);
        if (scenario.viewport >= 375 && scenario.scale === 1 && scenario.mode !== 'cars-long') {
          assert.ok(eta.x >= information.x + information.width, name + ': normal horizontal row');
        }
        if (scenario.scale === 2.5 && row.box.width < (fitted.length ? 112 * scenario.scale + Math.max(...fitted.map(record => record.box.width)) + 8 : 200 * scenario.scale + 8)) assert.ok(eta.y >= information.y + information.height, name + ': large font reflows ' + JSON.stringify({ information, eta, row: row.box }));
      }
    }
  }
  for (const locale of ['zh-HK', 'en']) {
    const find = (mode, viewport = 390) => scenarios.find(item => item.locale === locale && item.viewport === viewport && item.scale === 1 && item.mode === mode).records[0].box.height;
    assert.ok(find('light_rail') <= find('bus') * 1.45, `${locale}: normal one-direction Light Rail is close to bus height, not two stacked sections`);
    assert.ok(find('light-rail-two') <= find('light_rail') + 0.15, `${locale}: second LRT ETA does not add a card section`);
    assert.ok(find('mtr-two') <= find('mtr') + 0.15, `${locale}: second MTR ETA does not add a card section`);
    assert.ok(find('cars-430') <= find('light-rail-two') + 0.15, `${locale}: cars do not increase normal Tin Shui Wai card height`);
    const hungViewport = locale === 'en' ? 430 : 390;
    assert.ok(find('cars-380', hungViewport) <= find('hung-two', hungViewport) + 0.15, `${locale}: cars fit the standard Hung Shui Kiu rows at ${hungViewport}pt`);
    console.log(`Yoga 390pt ${locale}: bus=${find('bus')}pt, LRT one/two=${find('light_rail')}/${find('light-rail-two')}pt, MTR one/two=${find('mtr')}/${find('mtr-two')}pt`);
  }
  console.log(`Yoga: ${scenarios.length}/${scenarios.length} actual component scenarios passed; text metrics are deterministic approximations, not iOS font measurements.`);
});
