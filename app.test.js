import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp } from './app.js';

test('Import idempotent, pagination, MISS/HIT et invalidation', async t => {
  const database = new Map();
  const cache = new Map();
  const sample = [{ id: 1, title: 'A' }, { id: 2, title: 'B' }, { id: 3, title: 'C' }];
  const products = {
    async bulkWrite(operations) {
      let upsertedCount = 0;
      for (const { updateOne } of operations) {
        const id = updateOne.filter.id;
        if (!database.has(id)) {
          database.set(id, updateOne.update.$setOnInsert);
          upsertedCount++;
        }
      }
      return { upsertedCount };
    },
    find() {
      let start = 0, count = 10;
      return {
        sort() { return this; },
        skip(n) { start = n; return this; },
        limit(n) { count = n; return this; },
        async toArray() {
          return [...database.values()].sort((a,b) => a.id-b.id).slice(start, start+count);
        }
      };
    },
    async countDocuments() { return database.size; }
  };
  const redis = {
    async get(key) { return cache.get(key) ?? null; },
    async set(key, value) { cache.set(key, value); },
    async incr(key) { cache.set(key, String(Number(cache.get(key) || 0) + 1)); }
  };
  const app = createApp({
    products, redis,
    fetchProducts: async url => {
      assert.equal(url, 'https://dummyjson.com/products?limit=0');
      return { ok: true, json: async () => ({ products: sample }) };
    }
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const get = async path => (await fetch(base + path)).json();

  assert.equal((await get('/products')).cache, 'MISS');
  assert.equal((await get('/products')).cache, 'HIT');
  assert.deepEqual(await get('/seed/products'), { total: 3, inserted: 3, alreadyExists: 0 });
  assert.deepEqual(await get('/seed/products'), { total: 3, inserted: 0, alreadyExists: 3 });

  const first = await get('/products');
  assert.equal(first.cache, 'MISS');
  assert.equal(first.total, 3);
  assert.equal((await get('/products')).cache, 'HIT');

  const page = await get('/products?limit=1&skip=1');
  assert.equal(page.cache, 'MISS');
  assert.deepEqual(page.products, [{ id: 2, title: 'B' }]);
  const hit = await get('/products?limit=1&skip=1');
  assert.equal(hit.cache, 'HIT');
  assert.equal(typeof hit.duration, 'number');
  assert.ok(hit.duration >= 0);
  assert.equal((await fetch(base + '/products?limit=-1')).status, 400);
});
