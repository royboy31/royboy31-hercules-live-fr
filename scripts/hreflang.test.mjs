import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';

// Bundle the TypeScript module so these tests also run on the Node 20 build lane.
const bundled = buildSync({
  entryPoints: [new URL('../src/data/hreflang-mappings.ts', import.meta.url).pathname],
  bundle: true, platform: 'node', format: 'esm', write: false
});
const { createHreflangLookup, DOMAINS, getHreflangUrls } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].text).toString('base64')
);

const home = Object.fromEntries(Object.entries(DOMAINS).map(([locale, domain]) => [locale, domain + '/']));
const product = {
  fr: DOMAINS.fr + '/products/brassards-de-capitaine-personnalise/',
  de: DOMAINS.de + '/produkte/kapitaensbinden/',
  nl: DOMAINS.nl + '/products/aanvoerdersband/'
};
test('every production mapping returns identical reciprocal groups from every member', async () => {
  const { readFile } = await import('node:fs/promises');
  const groups = JSON.parse(await readFile(new URL('../src/data/hreflang-groups.json', import.meta.url), 'utf8'));
  assert.ok(groups.length > 0, 'Mapping must not be an empty placeholder');
  for (const group of groups) {
    for (const [locale, href] of Object.entries(group)) {
      assert.deepEqual(getHreflangUrls(new URL(href).pathname, locale), group);
    }
  }
});
test('each member returns the same full set, including itself and NL', () => {
  const lookup = createHreflangLookup([home, product]);
  for (const [locale, href] of Object.entries(product)) {
    assert.deepEqual(lookup(new URL(href).pathname, locale), product);
  }
  for (const locale of Object.keys(DOMAINS)) assert.deepEqual(lookup('/', locale), home);
});
test('unverified paths and wrong-locality lookups never fabricate alternates', () => {
  const lookup = createHreflangLookup([product]);
  assert.deepEqual(lookup('/products/brassards-de-capitaine-personnalise/', 'de'), {});
  assert.deepEqual(lookup('/unknown/', 'fr'), {});
  assert.deepEqual(lookup('/blogs/news/untranslated/', 'fr'), {});
  assert.deepEqual(lookup('/products/aanvoerdersband/', 'en'), {});
});
test('missing trailing slash normalizes; query, fragment, backslash and duplicate slash fail closed', () => {
  const lookup = createHreflangLookup([product]);
  assert.deepEqual(lookup('/products/aanvoerdersband', 'nl'), product);
  for (const path of ['//products/aanvoerdersband/', '/products//aanvoerdersband/', '/products/aanvoerdersband/?q=1', '/products/aanvoerdersband/#x', '/products/\\\\aanvoerdersband/']) {
    assert.deepEqual(lookup(path, 'nl'), {});
  }
});
test('a locale absent from a group is omitted, never replaced by a homepage', () => {
  assert.equal(createHreflangLookup([product])('/products/aanvoerdersband/', 'nl').en, undefined);
});
test('mutating a result cannot change subsequent lookups', () => {
  const lookup = createHreflangLookup([product]);
  const result = lookup('/products/aanvoerdersband/', 'nl');
  result.fr = 'https://example.com/';
  assert.deepEqual(lookup('/products/aanvoerdersband/', 'nl'), product);
});
test('duplicate membership is rejected even when the other language differs', () => {
  assert.throws(() => createHreflangLookup([product, { fr: product.fr, en: DOMAINS.en + '/other/' }]), /more than one/);
});
test('invalid, foreign, noncanonical and single-page groups fail at build time', () => {
  for (const invalid of [
    {fr: DOMAINS.fr + '/', nl: 'https://example.com/'},
    {fr: DOMAINS.fr + '/', nl: DOMAINS.nl + '/?q=1'},
    {fr: DOMAINS.fr + '/', nl: DOMAINS.nl + '/#x'},
    {fr: DOMAINS.fr + '/', nl: DOMAINS.nl + '/missing-slash'},
    {fr: DOMAINS.fr + '/', nl: DOMAINS.nl + '//bad/'},
    {fr: DOMAINS.fr + '/', xx: DOMAINS.nl + '/'},
    {fr: DOMAINS.fr + '/'},
    {fr: DOMAINS.fr + '/', nl: 'not-a-url'}
  ]) assert.throws(() => createHreflangLookup([invalid]));
});
