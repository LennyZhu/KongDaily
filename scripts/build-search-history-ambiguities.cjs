const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync, writeFileSync } = require('node:fs');
const { dirname, join } = require('node:path');

// Upstream retains all variants here; opencc-js' runtime dictionaries keep only
// the preferred replacement. Generate the small ambiguity guard without shipping S→T dictionaries.
const source = readFileSync(join(__dirname, 'fixtures/opencc/STCharacters.txt'), 'utf8');
const characters = source.split(/\r?\n/).flatMap((line) => {
  if (!line || line.startsWith('#')) return [];
  const [character, replacements] = line.split('\t');
  assert.equal([...character].length, 1);
  assert.ok(replacements);
  return new Set(replacements.split(' ')).size > 1 ? [character] : [];
}).sort();
const snapshot = {
  format: 1,
  source: {
    package: 'opencc-data', version: '1.4.2', license: 'Apache-2.0',
    url: 'https://registry.npmjs.org/opencc-data/-/opencc-data-1.4.2.tgz',
    file: 'data/STCharacters.txt', sha256: createHash('sha256').update(source).digest('hex'),
  },
  characters,
};
const output = join(__dirname, '../assets/data/search-history-ambiguities.json');
const generated = JSON.stringify(snapshot, null, 2) + '\n';
if (process.argv.includes('--check')) {
  assert.equal(readFileSync(output, 'utf8'), generated, 'Search history ambiguity snapshot needs rebuilding');
  const packageInfo = JSON.parse(readFileSync(join(dirname(require.resolve('opencc-js/t2cn')), '../../package.json'), 'utf8'));
  assert.equal(packageInfo.version, snapshot.source.version, 'Review ambiguity data after upgrading OpenCC');
  console.log(`Verified ${characters.length} ambiguous Chinese forms`);
} else writeFileSync(output, generated);
