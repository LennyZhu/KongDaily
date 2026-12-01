const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, mkdtempSync, rmSync } = require('node:fs');
const { execFileSync } = require('node:child_process');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const content = require('../content/compliance-policy');
const release = require('../website/release.json');
const store = require('../content/app-store-1.3.0.json');
const { buildSite, releaseIssues, verifyReleaseOutput } = require('../website/build.cjs');
const root = join(__dirname, '..');
const escape = value => value.replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);

test('Approved v1.2 is release-ready while missing dates or approval still block publication', () => {
  assert.equal(content.publication.version,'1.2');
  assert.equal(content.publication.effectiveOn,'2026-11-20');
  assert.match(content.publication.updatedOn,/^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(content.getPolicyPublication(),content.publication);
  assert.equal(release.approvedPolicyVersion,'1.2');
  assert.match(release.approvalReference,/REL-02B-FINAL.*2026-11-30/);
  assert.match(release.previousPolicyApprovalReference,/v1\.1/);
  assert.deepEqual(releaseIssues(release),[]);
  const dir=mkdtempSync(join(tmpdir(),'rel02b-blocked-'));
  try {
    for(const [candidate,policy] of [
      [release,{...content,publication:{...content.publication,updatedOn:null}}],
      [{...release,approvalReference:null},content],
    ]) assert.throws(()=>buildSite(join(dir,'release'),candidate,policy),/Publication blocked/);
  } finally { rmSync(dir,{recursive:true,force:true}); }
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
    for(const id of ['retention','security','rights']) assert.deepEqual(sections[id].paragraphs.slice(0,original[id].paragraphs.length),original[id].paragraphs);
    const text=JSON.stringify(doc);
    for(const term of ['www.hkkfeta.com','DATA.GOV.HK',locale==='en'?'IP address':'IP 位址',locale==='en'?'four Home pins':'四個首頁置頂']) assert.ok(text.includes(term),term);
    assert.match(sections['online-services'].paragraphs.join(' '),locale==='en'?/without attaching device GPS coordinates or your list of favourites/:/不附送裝置 GPS 座標或收藏清單/);
    assert.match(sections['local-data'].paragraphs.join(' '),locale==='en'?/local cache of validated HKKF timetables/:/已驗證港九小輪時間表的本地快取/);
    assert.ok(sections['online-services'].links.some(({url})=>url==='https://data.gov.hk/en-data/dataset/hkkf-hkkfdata-hkkf-eta-data'));
  }
});

test('App and website share approved v1.2 content and announce the public release', () => {
  const dir=mkdtempSync(join(tmpdir(),'rel02b-policy-'));
  try {
    buildSite(join(dir,'review'));
    const publication=content.publication;
    const policy=content;
    const approved=release;
    assert.deepEqual(releaseIssues(approved,policy),[]);
    buildSite(join(dir,'release'),approved,policy);
    assert.ok(verifyReleaseOutput(join(dir,'release'),approved,policy)>0);
    for(const locale of ['zh-HK','en']) {
      const prefix=locale==='en'?'en/':'';
      const review=readFileSync(join(dir,'review',prefix,'privacy/index.html'),'utf8');
      const formal=readFileSync(join(dir,'release',prefix,'privacy/index.html'),'utf8');
      assert.match(review,/v1\.2/);assert.match(review,/noindex, nofollow/);
      assert.ok(!formal.includes(content.locales[locale].reviewStatus));
      assert.ok(formal.includes(`${content.locales[locale].policyVersion} · 1.2`));
      assert.ok(formal.includes('<time datetime="2026-11-20">2026-11-20</time>'));
      assert.ok(formal.includes(`<time datetime="${publication.updatedOn}">${publication.updatedOn}</time>`));
      for(const {paragraphs} of content.getPrivacyDocument(locale,publication).sections)
        for(const p of paragraphs) assert.ok(formal.includes(`<p>${escape(p)}</p>`),p);
      const home=readFileSync(join(dir,'release',prefix,'index.html'),'utf8');
      assert.doesNotMatch(home,/Coming soon|即將推出|1\.2\.0/i);
      assert.ok(home.includes(locale==='en'?'1.3.0 is available':'1.3.0 已上線'));
      assert.ok(home.includes('https://apps.apple.com/hk/app/kongdaily/id6837312302'));
      const before=JSON.parse(execFileSync('git',['show','HEAD:content/compliance.json'],{cwd:root,encoding:'utf8'}));
      assert.deepEqual(require('../content/compliance.json').locales[locale].privacy,before.locales[locale].privacy);
      assert.deepEqual(content.publication,before.publication);
      const pins=content.locales[locale].home.sections.find(s=>s.id==='home-transport').paragraphs.join(' ');
      assert.match(pins,locale==='en'?/^Saved bus, MTR, Light Rail and HKKF services share up to four/:/^巴士、港鐵、輕鐵及港九小輪常用服務可共用最多四個/);
      for(const term of ['1.3.0','300','HKKF']) if(locale==='en')assert.ok(home.includes(term),term);
      assert.ok(!/<script\b|<form\b/.test(home));
    }
    assert.match(content.publication.updatedOn,/^\d{4}-\d{2}-\d{2}$/);
    assert.ok(release.approvalReference);
  } finally {rmSync(dir,{recursive:true,force:true});}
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
