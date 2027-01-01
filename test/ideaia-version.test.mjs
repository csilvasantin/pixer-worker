import test from 'node:test';
import assert from 'node:assert/strict';
import { hasVersionTag, wantsVersion, chooseStyle, versionId, runIdeaVersions, createGraphicVersion } from '../src/ideaia-version.mjs';
import { buildIdeaPdf } from '../src/ideaia-pdf.mjs';
import { withPrivateStorage } from '../src/private-storage.mjs';

// PNG 2x3 mínimo válido para medir dimensiones.
function png(width = 2, height = 3) {
  const b = new Uint8Array(24);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const v = new DataView(b.buffer);
  v.setUint32(16, width); v.setUint32(20, height);
  return b;
}

class Bucket {
  constructor() { this.map = new Map(); this.rev = 0; }
  async bytes(v) {
    if (typeof v === 'string') return new TextEncoder().encode(v);
    if (v instanceof ReadableStream) return new Uint8Array(await new Response(v).arrayBuffer());
    if (v instanceof ArrayBuffer) return new Uint8Array(v);
    return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  }
  object(key) {
    const o = this.map.get(key);
    if (!o) return null;
    const b = o.bytes;
    return { key, size: b.byteLength, etag: o.etag, uploaded: o.uploaded, body: new Response(b).body,
      json: async () => JSON.parse(new TextDecoder().decode(b)),
      arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength),
      text: async () => new TextDecoder().decode(b) };
  }
  async get(key) { return this.object(key); }
  async head(key) { return this.object(key); }
  async put(key, value, options = {}) {
    const bytes = (await this.bytes(value)).slice();
    const prev = this.map.get(key), c = options.onlyIf;
    if (c?.etagMatches !== undefined && prev?.etag !== c.etagMatches) return null;
    if (c?.etagDoesNotMatch === '*' && prev) return null;
    this.map.set(key, { bytes, etag: String(++this.rev), uploaded: new Date() });
    return { key, etag: String(this.rev) };
  }
  async delete(keys) { for (const k of [].concat(keys)) this.map.delete(k); }
  async list({ prefix = '' } = {}) { return { objects: [...this.map.keys()].filter(k => k.startsWith(prefix)).map(key => ({ key })), truncated: false }; }
}

function kv() {
  const map = new Map();
  return { map, async get(k) { return map.has(k) ? map.get(k) : null; }, async put(k, v) { map.set(k, v); } };
}

const SRC = '1798832146933-191ykq';
function source(extra = {}) {
  return { id: SRC, num: 3372, type: 'video', motor: 'Telegram Import', prompt: 'https://lnkd.in/p/eMgxznRY',
    title: '#ideaIA #version', comment: '#ideaIA #version', tags: ['ideaia', 'version', 'good', 'vertical'],
    orientacion: 'vertical', ancho: 720, alto: 1558, mime: 'video/mp4', assetKey: 'stock/' + SRC + '/asset.mp4',
    createdAt: '2027-01-01T19:35:46.933Z', ...extra };
}
const idea = { pieza: 3372, stockId: SRC, consejero: 'Elon Musk', dia: '2027-01-01', titulo: 'Xpace Autonomous Yield Engine',
  lema: 'Deja de mover cajas', resumen: 'Tres personas, la misma tarea.', original: { titulo: 'Tres personas', texto: 'Quién construye el sistema.' },
  adaptacion: 'x', plan: [], primerEncargo: {} };

async function setup(extra = {}) {
  const pub = new Bucket();
  const src = source(extra);
  await pub.put('stock/' + SRC + '/meta.json', JSON.stringify(src));
  await pub.put('stock/' + SRC + '/poster.jpg', new Uint8Array([0xff, 0xd8, 0xff, 0xd9, ...new Array(300).fill(1)]));
  await pub.put('stock/index.json', JSON.stringify({ items: [src], total: 1 }));
  const store = kv();
  store.map.set('ideas-consejeros:v1', JSON.stringify({ v: 1, ideas: [idea] }));
  const env = withPrivateStorage({ STOCK_BUCKET: pub, PRIVATE_IDEAS_BUCKET: new Bucket(), RECORTE_KV: store, XAI_KEY: 'test' });
  return { env, pub, store };
}

function mockFetch(calls) {
  return async (url, init = {}) => {
    calls.push(String(url));
    if (String(url).includes('/chat/completions')) {
      return Response.json({ choices: [{ message: { content: '{"descripcion":"Tres personas mueven cajas cuesta arriba","estiloOriginal":"dibujo a línea sobre papel"}' } }] });
    }
    if (String(url).includes('/images/')) {
      const bytes = png(720, 1280);
      let bin = ''; for (const b of bytes) bin += String.fromCharCode(b);
      return Response.json({ data: [{ b64_json: btoa(bin), mime_type: 'image/png' }] });
    }
    throw new Error('unexpected ' + url);
  };
}

test('detecta #version y #versión junto a #ideaIA', () => {
  assert.equal(hasVersionTag('#ideaIA #version'), true);
  assert.equal(hasVersionTag('#IdeaIA #Versión'), true);
  assert.equal(hasVersionTag('#versiones'), false);
  assert.equal(wantsVersion(source()), true);
  assert.equal(wantsVersion(source({ comment: '#ideaIA', title: '#ideaIA', tags: ['ideaia'] })), false);
  assert.equal(wantsVersion(source({ motor: 'ideaia-version', tags: ['ideaia', 'version', 'version-grafica'] })), false);
});

test('elige un estilo distinto del original y del ya usado', () => {
  assert.equal(chooseStyle('dibujo a línea sobre papel').id, 'isometrico-3d');
  assert.equal(chooseStyle('render 3D isométrico').id, 'cartoon-admiritos');
  assert.equal(chooseStyle('dibujo a línea', ['isometrico-3d']).id, 'cartoon-admiritos');
});

test('crea la versión, la publica en Stock y la adjunta a la idea sin duplicarla', async () => {
  const { env, pub, store } = await setup();
  const calls = [];
  const r = await runIdeaVersions(env, { fetchImpl: mockFetch(calls) });
  assert.equal(r.resultados.length, 1, JSON.stringify(r));
  assert.equal(r.resultados[0].ok, true, JSON.stringify(r));
  const id = versionId(SRC, 'isometrico-3d');
  assert.equal(r.resultados[0].id, id);
  const meta = JSON.parse(new TextDecoder().decode(pub.map.get('stock/' + id + '/meta.json').bytes));
  assert.equal(meta.type, 'image');
  assert.equal(meta.sourceStockId, SRC);
  assert.equal(meta.ideaPieza, 3372);
  assert.equal(meta.estilo, 'isometrico-3d');
  assert.ok(meta.tags.includes('ideaia') && meta.tags.includes('version'));
  assert.equal(meta.ancho, 720);
  assert.equal(meta.alto, 1280);
  const index = JSON.parse(new TextDecoder().decode(pub.map.get('stock/index.json').bytes));
  assert.ok(index.items.some(m => m.id === id));
  const doc = JSON.parse(store.map.get('ideas-consejeros:v1'));
  assert.equal(doc.ideas.length, 1);
  assert.equal(doc.ideas[0].versiones.length, 1);
  assert.equal(doc.ideas[0].versiones[0].stockId, id);
  const pdf = new TextDecoder().decode(Uint8Array.from(atob(store.map.get('ideas-consejeros:pdf:3372')), c => c.charCodeAt(0)));
  const decoded = [...pdf.matchAll(/<([0-9a-f]+)>/gi)].map(m => Buffer.from(m[1], 'hex').toString('latin1')).join('\n');
  assert.match(decoded, /Versiones/);

  const again = await runIdeaVersions(env, { fetchImpl: mockFetch([]) });
  assert.equal(again.resultados.length, 0);
  const forced = await createGraphicVersion(env, SRC, { fetchImpl: mockFetch([]) });
  assert.equal(forced.reused, true);
  const doc2 = JSON.parse(store.map.get('ideas-consejeros:v1'));
  assert.equal(doc2.ideas[0].versiones.length, 1);
  assert.equal([...pub.map.keys()].filter(k => k.startsWith('stock/version-')).filter(k => k.endsWith('meta.json')).length, 1);
});

test('otro estilo crea otra versión y la añade a la misma idea', async () => {
  const { env, store } = await setup();
  await createGraphicVersion(env, SRC, { fetchImpl: mockFetch([]) });
  const r = await createGraphicVersion(env, SRC, { style: 'pixel-retro', another: true, fetchImpl: mockFetch([]) });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.estilo, 'pixel-retro');
  const doc = JSON.parse(store.map.get('ideas-consejeros:v1'));
  assert.equal(doc.ideas.length, 1);
  assert.deepEqual(doc.ideas[0].versiones.map(v => v.estilo), ['isometrico-3d', 'pixel-retro']);
});

test('no genera la versión antes de que exista la idea', async () => {
  const { env, store, pub } = await setup();
  store.map.set('ideas-consejeros:v1', JSON.stringify({ v: 1, ideas: [] }));
  const r = await runIdeaVersions(env, { fetchImpl: mockFetch([]) });
  assert.equal(r.resultados[0].pendiente, true);
  assert.equal([...pub.map.keys()].some(k => k.startsWith('stock/version-')), false);
});

test('el material privado no se publica en el bucket público', async () => {
  const { env, pub } = await setup({ motor: 'Telegram Idea Email', ideaPrivate: true, ideaSource: 'email', privateEmailKey: 'private/email/x.jpg', comment: '#ideaIA #version' });
  const r = await createGraphicVersion(env, SRC, { requested: true, fetchImpl: mockFetch([]) });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.privado, true);
  assert.equal([...pub.map.keys()].some(k => k.startsWith('stock/version-')), false);
});

test('el PDF de una idea sin versiones no cambia de estructura', () => {
  const pdf = new TextDecoder().decode(buildIdeaPdf(idea));
  assert.doesNotMatch(pdf, /Versiones gr/);
});
