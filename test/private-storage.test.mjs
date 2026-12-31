import test from 'node:test';
import assert from 'node:assert/strict';
import { withPrivateStorage } from '../src/private-storage.mjs';

test('los archivos private/ nunca se escriben en el bucket público de Stock', async () => {
  const make = () => {
    const m = new Map();
    return {
      m,
      async put(k, v) { this.m.set(k, v); },
      async get(k) { return this.m.get(k) ?? null; },
      async head(k) { return this.m.has(k) ? { key: k } : null; },
      async delete(keys) { for (const k of Array.isArray(keys) ? keys : [keys]) this.m.delete(k); },
      async list({ prefix = '' } = {}) { return { objects: [...this.m.keys()].filter(k => k.startsWith(prefix)).map(key => ({ key })) }; },
    };
  };
  const pub = make(), priv = make();
  const env = { STOCK_BUCKET: pub, PRIVATE_IDEAS_BUCKET: priv };
  const e = withPrivateStorage(env);
  assert.equal(e, withPrivateStorage(env));
  await e.STOCK_BUCKET.put('private/ideas-email/a.png', 'privado');
  await e.STOCK_BUCKET.put('stock/a/asset.png', 'publico');
  assert.deepEqual([...pub.m.keys()], ['stock/a/asset.png']);
  assert.deepEqual([...priv.m.keys()], ['private/ideas-email/a.png']);
  assert.equal(await e.STOCK_BUCKET.get('private/ideas-email/a.png'), 'privado');
  assert.equal((await e.STOCK_BUCKET.list({ prefix: 'private/' })).objects.length, 1);
  await e.STOCK_BUCKET.delete(['private/ideas-email/a.png', 'stock/a/asset.png']);
  assert.equal(pub.m.size + priv.m.size, 0);
});
