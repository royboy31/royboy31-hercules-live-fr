import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildSync } from 'esbuild';

const bundled = buildSync({
  entryPoints: [new URL('../src/lib/tracking.ts', import.meta.url).pathname],
  bundle: true, platform: 'node', format: 'esm', write: false
});
const { ga4ItemId, pushEcommerce } = await import('data:text/javascript;base64,' +
  Buffer.from(bundled.outputFiles[0].text).toString('base64'));

test('Analytics identity is a catalogue parent ID, independent of shared or missing SKU', () => {
  assert.equal(ga4ItemId(42), '42');
  assert.equal(ga4ItemId('43'), '43');
});
test('page, list and confirmed cart use the same parent ID', () => {
  for (const file of ['src/pages/products/[slug].astro', 'src/components/CategoryProductCard.astro']) {
    const source = readFileSync(new URL('../' + file, import.meta.url), 'utf8');
    assert.match(source, /item_id: ga4ItemId\(product.id\)/);
    assert.doesNotMatch(source, /ga4ItemId\(product.sku/);
  }
  const component = readFileSync(new URL('../src/components/ProductConfigurator.tsx', import.meta.url), 'utf8');
  assert.match(component, /item_id: ga4ItemId\(config.product_id\)/);
  assert.match(component, /if \(redirectTo !== 'quote'\) \{\s*pushEcommerce\('add_to_cart'/);
});
test('ecommerce reset and EUR remain unchanged', () => {
  globalThis.window = { dataLayer: [] };
  pushEcommerce('view_item', { items: [{ item_id: ga4ItemId(42), item_name: 'Catalogue product' }] });
  assert.deepEqual(window.dataLayer[0], { ecommerce: null });
  assert.equal(window.dataLayer[1].ecommerce.currency, 'EUR');
  assert.equal(window.dataLayer[1].ecommerce.items[0].item_id, '42');
  delete globalThis.window;
});
