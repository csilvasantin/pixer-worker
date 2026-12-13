// Pedidos de contenido por URL desde ICQGram (13-dic-2026): reglas puras + handler con R2/KV/fetch simulados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { validarPedido, urlPublica, extraerUrl, hostPrivado, comentarioPedido, estadoPedido, esImagenDirecta, claveIdempotencia } from '../src/pedido-url.mjs';
import { retryCandidate } from '../src/tube-retry.mjs';
import { pedidoUrlHandler, pedidoUrlEstadoHandler } from '../src/index.js';

const NOW = Date.parse('2026-12-13T12:30:00Z');
const YT = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';

test('extraerUrl y urlPublica: sólo http(s) público, sin credenciales ni puertos raros', () => {
  assert.equal(extraerUrl('mira esto https://youtu.be/dQw4w9WgXcQ).'), 'https://youtu.be/dQw4w9WgXcQ');
  assert.equal(extraerUrl('sin enlace'), null);
  assert.equal(urlPublica(YT + '#t=3'), YT);
  for (const u of ['ftp://x.com/a', 'https://user:pw@x.com/', 'http://localhost/a', 'http://127.0.0.1/a', 'http://10.0.0.5/v.mp4',
    'http://192.168.1.2/', 'http://169.254.169.254/latest', 'https://macstudio.example.ts.net/admira', 'http://[::1]/', 'http://2130706433/', 'https://x.com:8443/a', 'no-url'])
    assert.equal(urlPublica(u), null, u);
  assert.equal(hostPrivado('100.100.1.1'), true);
  assert.equal(hostPrivado('www.linkedin.com'), false);
});

test('comentarioPedido: quién lo pide, sin la URL y sin etiquetas que enrutan, con #icqgram', () => {
  const c = comentarioPedido({ comentario: YT + ' para la demo #prioridad0 #corsair #capsula #AiArt', url: YT, nombre: 'Laura', origen: 'icqgram' });
  assert.ok(!c.includes('http'));
  assert.ok(!/#prioridad|#corsair|#capsula/i.test(c), c);
  assert.ok(c.includes('#AiArt'), 'las etiquetas descriptivas se respetan');
  assert.match(c, /Pedido por Laura · ICQGram #icqgram$/);
  assert.equal(comentarioPedido({ comentario: '', url: YT, nombre: '<b>#x', origen: 'icqgram' }), 'Pedido por b x · ICQGram #icqgram');
});

test('validarPedido: origen, msgId, URL y quién lo pide', () => {
  const ok = validarPedido({ origen: 'icqgram', msgId: 'win95-abc123', texto: 'audio ' + YT, pedidoPor: { email: 'laura@admira.com', nombre: 'Laura' } });
  assert.equal(ok.ok, true);
  assert.equal(ok.pedido.url, YT); assert.equal(ok.pedido.formato, 'audio'); assert.equal(ok.pedido.imagen, false);
  assert.equal(validarPedido({ origen: 'telegram', msgId: 'win95-abc123', url: YT, pedidoPor: { nombre: 'x' } }).error, 'origen-no-admitido');
  assert.equal(validarPedido({ origen: 'icqgram', msgId: 'x', url: YT, pedidoPor: { nombre: 'x' } }).error, 'msgId-invalido');
  assert.equal(validarPedido({ origen: 'icqgram', msgId: 'win95-abc123', url: 'http://10.1.1.1/a', pedidoPor: { nombre: 'x' } }).error, 'url-no-publica');
  assert.equal(validarPedido({ origen: 'icqgram', msgId: 'win95-abc123', url: YT }).error, 'falta-pedidoPor');
  assert.equal(esImagenDirecta('https://cdn.x.com/a/foto.JPG?v=2'), true);
  assert.equal(esImagenDirecta(YT), false);
});

test('retryCandidate admite el pedido pendiente (y conserva el resto de reglas)', () => {
  const m = { id: 'link-1', type: 'link', state: 'pendiente', phase: 'pedido', url: YT, createdAt: new Date(NOW - 60000).toISOString() };
  assert.equal(retryCandidate(m, NOW), true);
  assert.equal(retryCandidate({ ...m, phase: 'otra' }, NOW), false);
  assert.equal(retryCandidate({ ...m, autoRetries: 5 }, NOW), false);
});

test('estadoPedido traduce el registro de Enlaces', () => {
  assert.equal(estadoPedido({ type: 'link', state: 'pendiente', phase: 'pedido' }).estado, 'en-cola');
  assert.equal(estadoPedido({ type: 'link', state: 'reintentando' }).estado, 'descargando');
  assert.equal(estadoPedido({ type: 'link', state: 'reintentado', phase: 'auto-retry-published', assetId: 'a1' }).assetId, 'a1');
  assert.equal(estadoPedido({ type: 'link', state: 'resuelto', resolvedBy: 'a2' }).estado, 'ya-en-stock');
  assert.equal(estadoPedido({ type: 'link', state: 'failed', phase: 'job-error', detail: 'private video' }).estado, 'fallido');
  assert.equal(estadoPedido({ type: 'video', id: 'v1' }).estado, 'publicado');
});

// ── Handler ───────────────────────────────────────────────────────────────
class Bucket {
  map = new Map();
  async get(key) { const v = this.map.get(key); return v == null ? null : { json: async () => JSON.parse(typeof v === 'string' ? v : new TextDecoder().decode(v)), text: async () => (typeof v === 'string' ? v : new TextDecoder().decode(v)), body: new Response(v).body, size: v.length ?? v.byteLength }; }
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
const KEY = 'clave-de-prueba';
function mkEnv() { return { PEDIDO_URL_KEY: KEY, ADMIRA_TUBE_BASE: 'https://importador-a.example/admira', STOCK_BUCKET: new Bucket(), SIGNAGE_KV: new KV() }; }
function mkCtx() { const p = []; return { pending: p, waitUntil(x) { p.push(Promise.resolve(x).catch(() => {})); } }; }
const post = (body, key = KEY) => new Request('https://api.admira.store/stock/pedido', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(key ? { 'X-Admira-Pedido': key } : {}) }, body: JSON.stringify(body) });
const cuerpo = (over = {}) => ({ origen: 'icqgram', msgId: 'win95-t1', texto: YT + ' para el reel', pedidoPor: { email: 'laura@admira.com', nombre: 'Laura' }, ...over });

function conImportadores(fn, { sano = true } = {}) {
  return async () => {
    const real = globalThis.fetch; const llamadas = [];
    globalThis.fetch = async (u, opts = {}) => {
      const s = String(u); llamadas.push({ url: s, method: opts.method || 'GET', body: opts.body });
      if (s.endsWith('/tube/health')) return sano && s.startsWith('https://importador-a.example') ? Response.json({ ok: true, available: true }) : new Response('down', { status: 503 });
      if (s.endsWith('/tube/import-to-stock')) return Response.json({ jobId: 'job-1' });
      if (s.includes('api.telegram.org')) throw new Error('no debe escribir en Telegram');
      return new Response('{}', { status: 404 });
    };
    try { await fn(llamadas); } finally { globalThis.fetch = real; }
  };
}

test('sin secret configurado → 503; secret erróneo → 401', async () => {
  const env = mkEnv(); delete env.PEDIDO_URL_KEY;
  assert.equal((await pedidoUrlHandler(post(cuerpo()), env, mkCtx())).status, 503);
  assert.equal((await pedidoUrlHandler(post(cuerpo(), 'otra'), mkEnv(), mkCtx())).status, 401);
  assert.equal((await pedidoUrlHandler(post(cuerpo(), null), mkEnv(), mkCtx())).status, 401);
});

test('pedido de vídeo: registro en Enlaces con quién lo pide y lanzado al importador sano', conImportadores(async (llamadas) => {
  const env = mkEnv(), ctx = mkCtx();
  const r = await pedidoUrlHandler(post(cuerpo()), env, ctx);
  assert.equal(r.status, 202);
  const d = await r.json();
  assert.equal(d.estado, 'en-cola'); assert.match(d.id, /^link-\d+-[a-z0-9]+$/);
  await Promise.all(ctx.pending);
  const meta = JSON.parse(env.STOCK_BUCKET.map.get(`stock/${d.id}/meta.json`));
  assert.equal(meta.source, 'icqgram'); assert.deepEqual(meta.pedidoPor, { nombre: 'Laura', email: 'laura@admira.com' });
  assert.match(meta.comment, /para el reel\nPedido por Laura · ICQGram #icqgram/);
  assert.equal(meta.state, 'reintentando'); assert.equal(meta.retryJobId, 'job-1');
  const imp = llamadas.filter(l => l.url.endsWith('/tube/import-to-stock'));
  assert.equal(imp.length, 1);
  assert.equal(JSON.parse(imp[0].body).url, YT);
  assert.ok(JSON.parse(imp[0].body).comment.includes('Pedido por Laura'));
  // Estado
  const e = await pedidoUrlEstadoHandler(new Request('https://api.admira.store/stock/pedido?id=' + d.id, { headers: { 'X-Admira-Pedido': KEY } }), env, new URL('https://api.admira.store/stock/pedido?id=' + d.id));
  assert.equal((await e.json()).estado, 'descargando');
  // Idempotente por msgId: no lanza otra descarga
  const r2 = await pedidoUrlHandler(post(cuerpo()), env, mkCtx());
  const d2 = await r2.json();
  assert.equal(d2.repetido, true); assert.equal(d2.id, d.id);
  assert.equal(llamadas.filter(l => l.url.endsWith('/tube/import-to-stock')).length, 1);
  assert.ok(env.SIGNAGE_KV.map.has(claveIdempotencia('icqgram', 'win95-t1')));
}));

test('sin importador sano el pedido queda en cola para el cron (sin POST)', conImportadores(async (llamadas) => {
  const env = mkEnv(), ctx = mkCtx();
  const d = await (await pedidoUrlHandler(post(cuerpo({ msgId: 'win95-t2' })), env, ctx)).json();
  await Promise.all(ctx.pending);
  const meta = JSON.parse(env.STOCK_BUCKET.map.get(`stock/${d.id}/meta.json`));
  assert.equal(meta.state, 'pendiente'); assert.equal(meta.phase, 'pedido');
  assert.equal(retryCandidate(meta, Date.now()), true);
  assert.equal(llamadas.filter(l => l.url.endsWith('/tube/import-to-stock')).length, 0);
}, { sano: false }));

test('URL privada o cuerpo inválido → 400 sin tocar R2', conImportadores(async () => {
  const env = mkEnv();
  const r = await pedidoUrlHandler(post(cuerpo({ texto: 'http://192.168.1.10/v.mp4' })), env, mkCtx());
  assert.equal(r.status, 400);
  assert.equal(env.STOCK_BUCKET.map.size, 0);
}));
