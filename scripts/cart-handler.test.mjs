import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';

const source = readFileSync(new URL('../src/components/ProductConfigurator.tsx', import.meta.url), 'utf8');
const start = source.indexOf('const handleAddToCart = async');
const end = source.indexOf('// Render loading state', start);
assert.ok(start > 0 && end > start);
const code = transformSync(source.slice(start, end).replace('const handleAddToCart =', 'globalThis.runCart ='), { loader: 'ts' }).code;

function fixture(options = {}) {
  const events = [], requests = [], updates = [], errors = [];
  const ctx = {
    matchedVariation: { variation_id: 19984, conditional_prices: [] },
    config: { product_id: 6721, product_name: 'Catalogue scarf', quote_page_url: '/quote/' },
    quantitySelected: 50, productCategory: 'Scarves', visibleAddons: [],
    selectedAddons: {}, quantityRange: { min: 50 }, distributorDiscount: 0,
    getInterpolatedPriceWithAddons: () => 3,
    getAddonPricePerPiece: () => 0,
    setAddToCartLoading() {}, setAddToCartError: v => errors.push(v), setLoadingAction() {},
    pushEcommerce: (event, payload) => events.push({ event, payload }),
    ga4ItemId: id => String(id),
    cartStore: { set: value => updates.push(value), incrementCount: value => updates.push(value) },
    setTimeout() {}, window: { location: {} }, console: { error() {} },
    fetch: async (url, init) => {
      requests.push({ url, init });
      if (options.reject) throw Error('network failed');
      return { json: async () => {
        if (options.badJson) throw Error('invalid JSON');
        return options.result ?? { success: true, cart: { count: 50 } };
      }};
    },
  };
  Object.assign(ctx, options.context || {});
  vm.runInNewContext(code, ctx);
  return { ctx, events, requests, updates, errors };
}
test('real cart handler emits one event only after the accepted response', async () => {
  const f = fixture();
  await f.ctx.runCart('cart');
  assert.equal(f.requests.length, 1);
  assert.equal(f.requests[0].url, '/wp-json/hercules/v1/cart/add');
  assert.equal(f.events.length, 1);
  assert.equal(f.events[0].event, 'add_to_cart');
  const payload = JSON.parse(JSON.stringify(f.events[0].payload));
  assert.deepEqual(payload.items[0], {
    item_id: '6721', item_name: 'Catalogue scarf', item_category: 'Scarves',
    item_variant: '19984', price: 3, quantity: 50
  });
  assert.equal(payload.value, 150);
  assert.equal(f.updates.length, 1);
});
test('quote preparation does not become an add_to_cart event', async () => {
  const f = fixture(); await f.ctx.runCart('quote');
  assert.equal(f.requests.length, 1); assert.equal(f.events.length, 0);
});
test('rejected cart response, network error and unreadable JSON emit nothing', async () => {
  for (const options of [{ result: { success: false } }, { reject: true }, { badJson: true }]) {
    const f = fixture(options); await f.ctx.runCart('cart');
    assert.equal(f.events.length, 0); assert.equal(f.updates.length, 0);
  }
});
test('incomplete selection never submits or emits', async () => {
  for (const context of [{ matchedVariation: null }, { config: null }, { quantitySelected: 0 }]) {
    const f = fixture({ context }); await f.ctx.runCart('cart');
    assert.equal(f.requests.length, 0); assert.equal(f.events.length, 0);
  }
});
test('pending API response emits no event until it resolves', async () => {
  const f = fixture(); let resolve;
  f.ctx.fetch = () => new Promise(r => { resolve = r; });
  const pending = f.ctx.runCart('cart');
  assert.equal(f.events.length, 0);
  resolve({ json: async () => ({ success: true }) });
  await pending;
  assert.equal(f.events.length, 1);
});

