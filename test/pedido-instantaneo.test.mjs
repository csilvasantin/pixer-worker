
// Mejoras 13-12-2026 14:31: estado «publicado» al instante y motivos legibles.
import test from 'node:test';
import assert from 'node:assert/strict';
import { motivoFallo } from '../src/pedido-url.mjs';
import { pedidoUrlHandler, pedidoUrlEstadoHandler, stockPublishHandler } from '../src/index.js';

const YT = 'https://www.youtube.com/watch?v=SkVqJ1SGeL0';
const KEY = 'clave-de-prueba';
class Bucket {
  map = new Map();
  async get(key) { const v = this.map.get(key); return v == null ? null : { json: async () => JSON.parse(typeof v === 'string' ? v : new TextDecoder().decode(v)), text: async () => (typeof v === 'string' ? v : new TextDecoder().decode(v)), body: new Response(v).body, size: v.length ?? v.byteLength, arrayBuffer: async () => new Response(v).arrayBuffer(), httpMetadata: {} }; }
  async head(key) { return this.map.has(key) ? { key } : null; }
  async put(key, value) { this.map.set(key, value instanceof ReadableStream ? new Uint8Array(await new Response(value).arrayBuffer()) : value); return { key }; }
  async delete(key) { for (const k of [].concat(key)) this.map.delete(k); }
  async list({ prefix = '' } = {}) { return { objects: [...this.map.keys()].filter(k => k.startsWith(prefix)).map(key => ({ key })), truncated: false }; }
}
class KV {
  map = new Map();
  async get(k, o) { const v = this.map.get(k); if (v == null) return null; return o && (o === 'json' || o.type === 'json') ? JSON.parse(v) : v; }
  async put(k, v) { this.map.set(k, String(v)); }
  async delete(k) { this.map.delete(k); }
  async list({ prefix = '' } = {}) { return { keys: [...this.map.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }; }
}
const mkEnv = () => ({ PEDIDO_URL_KEY: KEY, ADMIRA_TUBE_BASE: 'https://importador-a.example/admira', STOCK_BUCKET: new Bucket(), SIGNAGE_KV: new KV() });
const mkCtx = () => { const p = []; return { pending: p, waitUntil(x) { p.push(Promise.resolve(x).catch(() => {})); } }; };
const H = { 'X-Admira-Pedido': KEY };
const estado = async (env, id) => (await pedidoUrlEstadoHandler(new Request('https://api.admira.store/stock/pedido?id=' + id, { headers: H }), env, new URL('https://api.admira.store/stock/pedido?id=' + id))).json();

test('motivoFallo: avisos legibles en español', () => {
  assert.equal(motivoFallo({ detail: '400 {"ok":false,"error":"Host not allowed","host":"download.blender.org"}' }).mensaje, 'Esa web no está admitida. Prueba con YouTube, Vimeo, X, TikTok, Instagram, LinkedIn, Suno o Telegram.');
  assert.equal(motivoFallo({ detail: 'Private video. Sign in if you have been granted access' }).motivo, 'no-disponible');
  assert.equal(motivoFallo({ phase: 'proxy-unavailable' }).motivo, 'importador-no-disponible');
  assert.equal(motivoFallo({ phase: 'proxy-ambiguous' }).motivo, 'sin-confirmar');
  assert.equal(motivoFallo({ detail: 'File is larger than max-filesize' }).motivo, 'demasiado-grande');
  assert.equal(motivoFallo({ detail: 'algo raro' }).motivo, 'fallo-descarga');
});

function conRed(fn, jobState) {
  return async () => {
    const real = globalThis.fetch;
    globalThis.fetch = async (u, opts = {}) => {
      const s = String(u);
      if (s.endsWith('/tube/health')) return Response.json({ ok: true, available: true });
      if (s.endsWith('/tube/import-to-stock')) return Response.json({ jobId: 'job-9' });
      if (s.includes('/tube/status')) return Response.json(jobState());
      if (s.includes('api.telegram.org')) throw new Error('no debe escribir en Telegram');
      return new Response('{}', { status: 404 });
    };
    try { await fn(); } finally { globalThis.fetch = real; }
  };
}

test('estado: al consultar un pedido «descargando» se pregunta ya al importador y pasa a publicado', conRed(async () => {
  const env = mkEnv(), ctx = mkCtx();
  const d = await (await pedidoUrlHandler(new Request('https://api.admira.store/stock/pedido', { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify({ origen: 'icqgram', msgId: 'win95-inst-1', texto: YT, pedidoPor: { nombre: 'Laura' } }) }), env, ctx)).json();
  await Promise.all(ctx.pending);
  assert.equal(JSON.parse(env.STOCK_BUCKET.map.get('stock/' + d.id + '/meta.json')).state, 'reintentando');
  const e = await estado(env, d.id);
  assert.equal(e.estado, 'publicado'); assert.equal(e.assetId, '1797167107161-vxjowh');
}, () => ({ state: 'published', assetId: '1797167107161-vxjowh' })));

test('publicación en Stock: cierra el pedido de ICQGram de esa URL en el acto (sin cron)', conRed(async () => {
  const env = mkEnv(), ctx = mkCtx();
  const d = await (await pedidoUrlHandler(new Request('https://api.admira.store/stock/pedido', { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify({ origen: 'icqgram', msgId: 'win95-inst-2', texto: YT, pedidoPor: { nombre: 'Laura' } }) }), env, ctx)).json();
  await Promise.all(ctx.pending);
  const meta = JSON.parse(env.STOCK_BUCKET.map.get('stock/' + d.id + '/meta.json'));
  assert.equal(meta.state, 'reintentando');
  const c2 = mkCtx();
  const pr = await stockPublishHandler(new Request('https://api.admira.store/stock/publish', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'video', motor: 'yt-dlp', mime: 'video/mp4', base64: btoa('video-de-prueba-caminandes'), prompt: YT, title: 'Caminandes', comment: 'Pedido por Laura · ICQGram #icqgram' }) }), env, c2);
  assert.equal(pr.status, 200, await pr.clone().text());
  const pj = await pr.json();
  await Promise.all(c2.pending);
  const m2 = JSON.parse(env.STOCK_BUCKET.map.get('stock/' + d.id + '/meta.json'));
  assert.equal(m2.state, 'reintentado'); assert.equal(m2.phase, 'publicado-al-publicar'); assert.equal(m2.assetId, pj.id);
  const e = await estado(env, d.id);
  assert.equal(e.estado, 'publicado'); assert.equal(e.assetId, pj.id);
}, () => ({ state: 'running' })));

test('estado fallido devuelve motivo y mensaje legible', conRed(async () => {
  const env = mkEnv();
  const id = 'link-' + Date.now() + '-fallido1';
  env.STOCK_BUCKET.map.set('stock/' + id + '/meta.json', JSON.stringify({ id, type: 'link', source: 'icqgram', state: 'failed', phase: 'proxy-rejected', detail: '400 {"ok":false,"error":"Host not allowed"}' }));
  const e = await estado(env, id);
  assert.equal(e.estado, 'fallido'); assert.equal(e.motivo, 'host-no-admitido'); assert.match(e.mensaje, /^Esa web no está admitida/);
}, () => ({ state: 'running' })));
