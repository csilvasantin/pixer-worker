import { r2Conditions } from './helpers/r2-conditions.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { stockPublishHandler } from '../src/index.js';
import { importDefaults, withImportTags, importComment, textoLibre, colaItems, prioridadExplicita, esImportacion } from '../src/import-cola.mjs';

class Bucket {
  map = new Map();
  async get(key) { const v = this.map.get(key); return v == null ? null : { json: async () => JSON.parse(v), body: v }; }
  async put(key, v) { this.map.set(key, v); }
  async delete(key) { this.map.delete(key); }
  async list({ prefix = '' } = {}) { return { objects: [...this.map.keys()].filter(k => k.startsWith(prefix)).map(key => ({ key })), truncated: false }; }
}
const ctx = { waitUntil(p) { Promise.resolve(p).catch(() => {}); } };
const request = body => new Request('https://api.admira.store/stock/publish', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const publish = async (env, body) => (await stockPublishHandler(request(body), env, ctx)).json();
const saved = (env, id) => JSON.parse(env.STOCK_BUCKET.map.get(`stock/${id}/meta.json`));

test('defaults: #idea, prioridad 2 and the generic queue; explicit priority and playlist win', () => {
  assert.deepEqual(importDefaults({ comment: 'Un vídeo de gatos' }), { prioridad: 2, prioridadExplicita: false, cola: 'general', required: ['idea', 'prioridad2'] });
  assert.equal(importDefaults({ comment: '#corsair #prioridad2 demo teclado' }).cola, 'corsair');
  assert.deepEqual(importDefaults({ comment: 'demo #galleon #prioridad1' }).required, ['idea', 'prioridad1', 'corsair']);
  assert.equal(importDefaults({ tags: ['corsair-galleon-100'] }).cola, 'corsair');
  for (const t of ['#prioridad 0', '#prioridad-0', '#prioridad:0', '#Prioridad0']) assert.equal(prioridadExplicita([t]), 0, t);
  assert.equal(prioridadExplicita([], ['prioridad5']), 5);
  assert.equal(prioridadExplicita(['#prioridades 3 cosas']), null);
});

test('tags: operator order kept, required ones added and never cut, contradictory priorities removed', () => {
  const d = importDefaults({ comment: '#corsair #prioridad1' });
  assert.deepEqual(withImportTags(['corsair', 'prioridad1', 'música', 'prioridad3', 'prioridad', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'], d, 10),
    ['corsair', 'prioridad1', 'música', 'a', 'b', 'c', 'd', 'e', 'f', 'idea']);
  assert.deepEqual(withImportTags(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'vertical', 'good'], importDefaults({}), 10, ['good', 'vertical']),
    ['a', 'b', 'c', 'd', 'e', 'f', 'vertical', 'good', 'idea', 'prioridad2']);
});

test('comment: user text kept; only hashtags → automatic description + hashtags', () => {
  assert.equal(textoLibre('#corsair #prioridad 2 #idea'), '');
  assert.equal(textoLibre('#corsair 3 teclas'), '3 teclas');
  assert.deepEqual(importComment('Gatos en la nieve #corsair', 'X'), { comment: 'Gatos en la nieve #corsair', auto: false });
  assert.deepEqual(importComment('#corsair #prioridad2', 'Demo del teclado Corsair'), { comment: 'Demo del teclado Corsair\n#corsair #prioridad2', auto: true });
  assert.deepEqual(importComment('', 'Demo'), { comment: 'Demo', auto: true });
});

test('only importers queue: AI creations and the Adapter do not', () => {
  for (const m of ['yt-dlp', 'local', 'import', 'Telegram Import']) assert.equal(esImportacion(m), true, m);
  for (const m of ['adaptador', 'grok', 'Assets · 2D pixel art', '']) assert.equal(esImportacion(m), false, m);
});

test('queue order: priority ascending, then arrival (newest last)', () => {
  const items = [
    { id: 'c', cola: 'general', prioridad: 2, colaAt: '2026-11-21T10:00:03Z' },
    { id: 'a', cola: 'general', prioridad: 2, colaAt: '2026-11-21T10:00:01Z' },
    { id: 'p', cola: 'general', prioridad: 1, colaAt: '2026-11-21T10:00:09Z' },
    { id: 'k', cola: 'corsair', prioridad: 2, colaAt: '2026-11-21T10:00:00Z' },
    { id: 'h', cola: 'general', prioridad: 2, colaAt: '2026-11-21T10:00:00Z', oculto: true },
  ];
  assert.deepEqual(colaItems(items).map(x => [x.posicion, x.id]), [[1, 'p'], [2, 'a'], [3, 'c']]);
  assert.deepEqual(colaItems(items, 'corsair').map(x => x.id), ['k']);
});

test('real publish: web/Telegram import lands with #idea, description, prioridad 2 at the end of its queue', async () => {
  const env = { STOCK_BUCKET: r2Conditions(new Bucket()) };
  const one = await publish(env, { type: 'image', motor: 'local', mime: 'image/png', base64: btoa('cola-uno'), title: 'Atardecer en Salou', comment: '' });
  assert.equal(one.ok, true);
  const m1 = saved(env, one.id);
  assert.ok(m1.tags.includes('idea') && m1.tags.includes('prioridad2'));
  assert.equal(m1.prioridad, 2); assert.equal(m1.cola, 'general'); assert.ok(m1.colaAt);
  assert.equal(m1.comment, 'Atardecer en Salou'); assert.equal(m1.descripcionAuto, true);

  await new Promise(r => setTimeout(r, 5));
  const two = await publish(env, { type: 'image', motor: 'Telegram Import', mime: 'image/png', base64: btoa('cola-dos'), comment: '#corsair #prioridad2' });
  const m2 = saved(env, two.id);
  assert.deepEqual(m2.tags.slice(0, 2), ['corsair', 'prioridad2']); assert.ok(m2.tags.includes('idea'));
  assert.equal(m2.cola, 'corsair');
  assert.equal(m2.comment, 'Imagen recibida por Telegram\n#corsair #prioridad2');

  await new Promise(r => setTimeout(r, 5));
  const three = await publish(env, { type: 'image', motor: 'yt-dlp', mime: 'image/png', base64: btoa('cola-tres'), comment: 'Otro vídeo de referencia' });
  const m3 = saved(env, three.id);
  assert.equal(m3.comment, 'Otro vídeo de referencia'); assert.equal(m3.descripcionAuto, undefined);

  const ai = await publish(env, { type: 'image', motor: 'grok', mime: 'image/png', base64: btoa('cola-ia'), comment: 'creada con IA' });
  const mai = saved(env, ai.id);
  assert.equal(mai.cola, undefined); assert.ok(!mai.tags.includes('idea'));

  const general = await (await worker.fetch(new Request('https://api.admira.store/stock/cola'), env, ctx)).json();
  assert.deepEqual(general.items.map(x => x.id), [one.id, three.id]);
  assert.equal(general.items.at(-1).id, three.id);
  const corsair = await (await worker.fetch(new Request('https://api.admira.store/stock/cola?cola=corsair'), env, ctx)).json();
  assert.deepEqual(corsair.items.map(x => x.id), [two.id]);
  const bad = await worker.fetch(new Request('https://api.admira.store/stock/cola?cola=nada'), env, ctx);
  assert.equal(bad.status, 400);
});
