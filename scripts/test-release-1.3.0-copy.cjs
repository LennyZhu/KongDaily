const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, mkdtempSync, rmSync } = require('node:fs');
const { execFileSync } = require('node:child_process');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const content = require('../content/compliance-policy');
const release = require('../website/release.json');
const store = require('../content/app-store-1.3.0.json');
const { buildSite, releaseIssues } = require('../website/build.cjs');
const root = join(__dirname, '..');
const escape = value => value.replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);

test('Published v1.2 approval is preserved and cannot release a new policy', () => {
  const published = JSON.parse(execFileSync('git', ['show', 'v1.3.0:content/compliance.json'], { cwd: root, encoding: 'utf8' }));
  assert.equal(published.publication.version, '1.2');
  assert.equal(published.publication.effectiveOn, '2026-11-20');
  assert.equal(published.publication.updatedOn, '2026-11-30');
  assert.equal(content.publication.originalEffectiveOn, published.publication.effectiveOn);
  const publishedRelease = JSON.parse(execFileSync('git', ['show', 'v1.3.0:website/release.json'], { cwd: root, encoding: 'utf8' }));
  assert.equal(publishedRelease.approvedPolicyVersion, '1.2');
  assert.match(publishedRelease.approvalReference, /REL-02B-FINAL.*2026-11-30/);
  assert.match(publishedRelease.previousPolicyApprovalReference, /v1\.1/);

  const dir = mkdtempSync(join(tmpdir(), 'rel01-blocked-'));
  try {
    const undatedFixture = { ...content, publication: { ...content.publication, updatedOn: null } };
    assert.throws(() => buildSite(join(dir, 'release'), release, undatedFixture), /Publication blocked/);
    const datedFixture = { ...content, publication: { ...content.publication, version: '1.3', updatedOn: content.reviewedOn } };
    assert.ok(releaseIssues(publishedRelease, datedFixture).some((issue) => issue.startsWith('approvedPolicyVersion')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Both policies disclose actual HKKF requests and local storage while preserving identity, rights and existing retention', () => {
  const old=JSON.parse(execFileSync('git',['show','367d227:content/compliance.json'],{cwd:root,encoding:'utf8'}));
  assert.deepEqual(content.identity,old.identity);
  assert.deepEqual(content.publication.siteAndSupportPrivacy,old.publication.siteAndSupportPrivacy);
  assert.deepEqual(content.publication.retentionDisclosure,old.publication.retentionDisclosure);
  for(const locale of ['zh-HK','en']) {
    const doc=content.getPrivacyDocument(locale,null);
    const sections=Object.fromEntries(doc.sections.map(section=>[section.id,section]));
    const original=Object.fromEntries(old.locales[locale].privacy.sections.map(section=>[section.id,section]));
    for(const id of ['retention','security','rights']) {
      const current=sections[id].paragraphs.slice(0,original[id].paragraphs.length);
      const historical=original[id].paragraphs.map(paragraph=>paragraph
        .replace(/^在 1\.4\.0，你可以/,'你可以')
        .replace(/^In version 1\.4\.0, touch/,'Touch'));
      assert.deepEqual(current,historical);
    }
    const text=JSON.stringify(doc);
    for(const term of ['www.hkkfeta.com','DATA.GOV.HK',locale==='en'?'IP address':'IP 位址',locale==='en'?'four Home pins':'四個首頁置頂']) assert.ok(text.includes(term),term);
    assert.match(sections['online-services'].paragraphs.join(' '),locale==='en'?/without attaching device GPS coordinates or your list of favourites/:/不附送裝置 GPS 座標或收藏清單/);
    assert.match(sections['local-data'].paragraphs.join(' '),locale==='en'?/local cache of validated HKKF timetables/:/已驗證港九小輪時間表的本地快取/);
    assert.ok(sections['online-services'].links.some(({url})=>url==='https://data.gov.hk/en-data/dataset/hkkf-hkkfdata-hkkf-eta-data'));
  }
});

test('Both website locales preserve the 1.4.0 release history and matching policy', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rel01-policy-'));
  try {
    buildSite(dir);
    if (!content.getPolicyPublication()) {
      assert.ok(releaseIssues(release).some((issue) => issue.startsWith('status') || issue.startsWith('updatedOn')));
    }
    for (const locale of ['zh-HK', 'en']) {
      const prefix = locale === 'en' ? 'en/' : '';
      const privacy = readFileSync(join(dir, prefix, 'privacy/index.html'), 'utf8');
      const home = readFileSync(join(dir, prefix, 'index.html'), 'utf8');
      assert.match(privacy, /noindex, nofollow/);
      for (const { paragraphs } of content.getPrivacyDocument(locale, null).sections) {
        for (const paragraph of paragraphs) assert.ok(privacy.includes(`<p>${escape(paragraph)}</p>`), paragraph);
      }
      assert.match(privacy, /api\.hktramways\.com/);
      assert.match(privacy, locale === 'en' ? /30 recent search terms/ : /最多 30 筆/);
      assert.ok(home.includes('2026-12-05'));
      assert.doesNotMatch(home, /Coming soon|即將推出/);
      assert.ok(home.includes(locale === 'en' ? '1.4.0 was released' : '1.4.0 於'));
      assert.ok(home.includes('https://apps.apple.com/hk/app/kongdaily/id6837312302'));
      assert.doesNotMatch(home, /<script\b|<form\b/);
    }
    assert.deepEqual(content.locales.en.home.sections.map(({ id }) => id),
      content.locales['zh-HK'].home.sections.map(({ id }) => id));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('App Store copy retains approved ASO, respects field limits and avoids hidden or unimplemented services', () => {
  const baseline=readFileSync(join(root,store.asoBaseline),'utf8');
  assert.equal(store.appVersion,'1.3.0');
  for(const locale of ['zh-HK','en']) {
    const copy=store.locales[locale];
    for(const field of ['name','subtitle','keywords'])assert.ok(baseline.includes('`'+copy[field]+'`'),field);
    assert.ok([...copy.name].length<=30);assert.ok([...copy.subtitle].length<=30);
    assert.ok(Buffer.byteLength(copy.keywords,'utf8')<=100);
    assert.ok([...copy.promotionalText].length<=170);
    for(const field of ['description','whatsNew','reviewNotes'])assert.ok([...copy[field]].length<=4000,field);
    const customer=[copy.description,copy.whatsNew,copy.promotionalText].join('\n');
    assert.doesNotMatch(customer,/\b(?:Phase|SQLite|SDK|Migration)\b|電車|\bTram\b|Sun Ferry|Fortune Ferry/i);
    assert.ok(customer.includes(locale==='en'?'scheduled':'計劃開航'));
    assert.ok(customer.includes(locale==='en'?'four':'四'));
  }
  assert.ok(store.locales.en.reviewNotes.includes('Central Ferry Pier'));
  assert.ok(store.locales.en.reviewNotes.includes('Tramways remains unavailable'));
  assert.equal(store.screenshots.length,5);
});

test('Published v1.3 keeps its approved dates and a draft cannot use that approval', () => {
  const options = { cwd: root, encoding: 'utf8' };
  const { publication } = JSON.parse(execFileSync('git', ['show', 'v1.4.0:content/compliance.json'], options));
  const publishedRelease = JSON.parse(execFileSync('git', ['show', 'v1.4.0:website/release.json'], options));
  assert.equal(publication.status, 'approved');
  assert.equal(publication.effectiveOn, '2026-12-04');
  assert.equal(publication.updatedOn, '2026-12-04');
  assert.equal(content.publication.originalEffectiveOn, publication.originalEffectiveOn);
  assert.deepEqual(content.getPolicyPublication(publication), publication);
  const dir = mkdtempSync(join(tmpdir(), 'rel-final-approved-fixture-'));
  const fixturePolicy = { ...content, publication };
  const draft = { ...fixturePolicy, publication: { ...publication, status: 'draft', effectiveOn: null, updatedOn: null } };
  assert.equal(content.getPolicyPublication(draft.publication), null);
  assert.ok(releaseIssues(publishedRelease, draft).some(issue => issue.startsWith('status')));
  const fixtureRelease = { ...publishedRelease, approvalReference: 'Local rendering fixture only' };
  try {
    assert.deepEqual(releaseIssues(fixtureRelease, fixturePolicy), []);
    buildSite(dir, fixtureRelease, fixturePolicy);
    for (const locale of ['zh-HK', 'en']) {
      const html = readFileSync(join(dir, locale === 'en' ? 'en/privacy/index.html' : 'privacy/index.html'), 'utf8');
      assert.ok(html.includes(content.locales[locale].policyVersion + ' · 1.3'));
      assert.ok(html.includes(content.locales[locale].effectiveDate + ' · <time datetime="2026-12-04">2026-12-04</time>'));
      assert.ok(!html.includes(content.locales[locale].reviewStatus));
      for (const section of content.getPrivacyDocument(locale, fixturePolicy.publication).sections) {
        for (const paragraph of section.paragraphs) assert.ok(html.includes('<p>' + escape(paragraph) + '</p>'));
      }
    }
    const invalid = { ...fixturePolicy, publication: { ...fixturePolicy.publication, originalEffectiveOn: '2026-12-03' } };
    assert.ok(releaseIssues(fixtureRelease, invalid).some(issue => issue.includes('actual Hong Kong launch date')));
    assert.equal(publishedRelease.approvedPolicyVersion, '1.3');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
