import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import worker, { repairLinkedInStock, stockAssetHandler } from '../src/index.js';
import { withPrivateStorage } from '../src/private-storage.mjs';
import { isLinkedInLink, parseLinkedInPage, resolveLinkedIn, storeLinkedInVideo } from '../src/linkedin-import.mjs';
import { isCandidate } from '../src/telegram-ideaia.mjs';

const SHORT = 'https://lnkd.in/p/eAUmEpKB';
const UGC = 'https://www.linkedin.com/posts/autor_prueba-ugcPost-7543462845120663552-abc/';
const ACTIVITY = 'https://es.linkedin.com/posts/autor_prueba-activity-7543605493097918464-xyz';
const IMAGE = 'https://media.licdn.com/dms/image/v2/D4/feedshare-image-high-res/B4/0/1?e=1&v=beta';
const LOW = 'https://dms.licdn.com/playlist/vid/v2/D4/mp4-640p-30fp-crf28/B4/0/1?e=1&v=beta';
const HIGH = 'https://dms.licdn.com/playlist/vid/v2/D4/mp4-720p-30fp-crf28/B4/0/1?e=1&v=beta';
const THUMB = 'https://dms.licdn.com/playlist/vid/v2/D4/thumbnail-with-play-button-overlay-high/B4/0/1?e=1';
const VIDEO = new Uint8Array(fs.readFileSync(new URL('./fixtures/linkedin-tiny.mp4', import.meta.url)));
const esc = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const ld = d => '<script type="application/ld+json">' + JSON.stringify(d) + '<\/script>';
const videoHtml = () => '<html><meta name="pageKey" content="d_public_post">' +
  '<meta property="og:image" content="' + esc(THUMB) + '">' +
  ld({ '@type': 'VideoObject', contentUrl: LOW, duration: 'PT1S', headline: 'Vídeo de prueba' }) +
  '<article class="main-feed-activity-card" data-activity-urn="urn:li:activity:7543605493097918464" data-attributed-urn="urn:li:ugcPost:7543462845120663552">' +
  '<video class="video-js" data-sources="' + esc(JSON.stringify([
    { src: LOW, type: 'video/mp4', 'data-bitrate': 783927 },
    { src: HIGH, type: 'video/mp4', 'data-bitrate': 1006402 },
  ])) + '"></video></article></html>';
const imageHtml = () => '<html><meta name="pageKey" content="d_public_post"><meta content="' + esc(IMAGE) + '" property="og:image">' +
  ld({ '@type': 'SocialMediaPosting', image: { url: IMAGE } }) +
  '<article class="main-feed-activity-card" data-activity-urn="urn:li:activity:7543605493097918464" data-attributed-urn="urn:li:ugcPost:7543462845120663552"><img src="' + esc(IMAGE) + '"></article></html>';

const redirect = location => new Response(null, { status: 301, headers: { Location: location } });
const html = s => new Response(s, { headers: { 'Content-Type': 'text/html' } });

test('LinkedIn: reconoce data-sources y elige el MP4 de mayor resolución', () => {
  const p = parseLinkedInPage(videoHtml(), UGC);
  assert.equal(p.kind, 'video');
  assert.deepEqual(p.candidates.map(c => c.url), [HIGH, LOW]);
  assert.deepEqual(new Set(p.aliases.map(a => a.id)), new Set(['7543462845120663552', '7543605493097918464']));
  assert.equal(p.duration, 1);
});

test('LinkedIn: detecta vídeo en JSON-LD, metadatos Open Graph y etiquetas source', () => {
  for (const page of [
    ld({ '@graph': [{ '@type': 'SocialMediaPosting', video: { '@type': 'VideoObject', contentUrl: HIGH } }] }),
    '<meta content="' + esc(HIGH) + '" property="og:video:secure_url"><meta property="og:video:type" content="video/mp4">',
    "<article class='main-feed-activity-card'><video><source type='video/mp4' src='" + esc(HIGH) + "'></video></article>",
  ]) {
    const p = parseLinkedInPage(page, UGC);
    assert.equal(p.kind, 'video');
    assert.equal(p.candidates[0].url, HIGH);
  }
});

test('LinkedIn: distingue imágenes y no importa vídeos de publicaciones relacionadas', () => {
  const page = imageHtml() + '<article><video src="' + esc(HIGH) + '"></video></article>';
  const p = parseLinkedInPage(page, UGC);
  assert.equal(p.kind, 'image');
  assert.equal(p.image, IMAGE);
  assert.equal(p.candidates.length, 0);
  assert.equal(parseLinkedInPage('<title>LinkedIn Login</title><meta property="og:image" content="' + esc(IMAGE) + '">', UGC).kind, 'unknown');
  const hint = parseLinkedInPage('<meta property="og:image" content="' + THUMB + '">', UGC);
  assert.equal(hint.kind, 'video');
  assert.equal(hint.candidates.length, 0);
  assert.equal(isLinkedInLink('https://linkedin.com.evil.example/posts/x'), false);
  assert.equal(isLinkedInLink(SHORT), true);
});

test('LinkedIn: sigue lnkd.in/p/ y las redirecciones regionales', async () => {
  const calls = [];
  const p = await resolveLinkedIn(SHORT, { fetchImpl: async url => {
    calls.push(url);
    if (url === SHORT) return redirect(UGC + '?utm_source=share&rcm=tracking');
    if (url.startsWith(UGC)) return redirect(ACTIVITY);
    if (url === ACTIVITY) return html(videoHtml());
    throw new Error('unexpected ' + url);
  } });
  assert.equal(p.kind, 'video');
  assert.equal(calls.length, 3);
  assert.equal(p.candidates[0].url, HIGH);
  assert.equal(p.pageUrl, ACTIVITY);
});

test('LinkedIn: si hay muro de acceso usa el embed público conservando el tipo de identificador', async () => {
  const calls = [];
  const p = await resolveLinkedIn(SHORT, { fetchImpl: async url => {
    calls.push(url);
    if (url === SHORT) return redirect(UGC);
    if (url === UGC) return redirect('https://www.linkedin.com/authwall?session_redirect=' + encodeURIComponent(UGC));
    if (url.includes('/authwall')) return html('<title>Login</title>');
    if (url === 'https://www.linkedin.com/embed/feed/update/urn:li:ugcPost:7543462845120663552') return html(videoHtml());
    return new Response('', { status: 999 });
  } });
  assert.equal(p.kind, 'video');
  assert.ok(calls.some(u => u.includes('/embed/feed/update/urn:li:ugcPost:')));
});

test('LinkedIn: segunda alternativa pública y error si ninguna variante permite leer el post', async () => {
  let p = await resolveLinkedIn(UGC, { fetchImpl: async url => {
    if (url === 'https://www.linkedin.com/feed/update/urn:li:ugcPost:7543462845120663552/') return html(imageHtml());
    return new Response('', { status: 999 });
  } });
  assert.equal(p.kind, 'image');
  p = await resolveLinkedIn(UGC, { fetchImpl: async () => new Response('', { status: 999 }) });
  assert.equal(p.kind, 'unknown');
  p = await resolveLinkedIn(SHORT, { fetchImpl: async () => redirect('https://example.com/article') });
  assert.equal(p.kind, 'external');
  assert.equal(p.external, 'https://example.com/article');
});

class Bucket {
  constructor() { this.map = new Map(); this.rev = 0; }
  async bytes(v) {
    if (typeof v === 'string') return new TextEncoder().encode(v);
    if (v instanceof ReadableStream) return new Uint8Array(await new Response(v).arrayBuffer());
    if (v instanceof ArrayBuffer) return new Uint8Array(v);
    return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  }
  object(key, range) {
    const o = this.map.get(key);
    if (!o) return null;
    const b = range ? o.bytes.slice(range.offset, range.offset + range.length) : o.bytes;
    return {
      key, size: o.bytes.size ?? o.bytes.byteLength, etag: o.etag, httpMetadata: o.httpMetadata,
      body: new Response(b).body,
      json: async () => JSON.parse(new TextDecoder().decode(b)),
      text: async () => new TextDecoder().decode(b),
      arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength),
      writeHttpMetadata(h) { if (o.httpMetadata?.contentType) h.set('Content-Type', o.httpMetadata.contentType); },
    };
  }
  async get(key, options = {}) { return this.object(key, options.range); }
  async head(key) { const o = this.object(key); if (o) await o.body.cancel(); return o; }
  async put(key, value, options = {}) {
    const bytes = (await this.bytes(value)).slice();
    const prev = this.map.get(key), c = options.onlyIf;
    if (c?.etagMatches !== undefined && prev?.etag !== c.etagMatches) return null;
    if (c?.etagDoesNotMatch === '*' && prev) return null;
    this.map.set(key, { bytes, etag: String(++this.rev), httpMetadata: options.httpMetadata });
    return { key, etag: String(this.rev) };
  }
  async delete(keys) { for (const k of [].concat(keys)) this.map.delete(k); }
  async list({ prefix = '' } = {}) {
    return { objects: [...this.map.keys()].filter(k => k.startsWith(prefix)).map(key => ({ key })), truncated: false };
  }
}

class FixedLengthStream extends TransformStream {
  constructor(length) {
    let n = 0;
    super({
      transform(chunk, c) { n += chunk.byteLength; if (n > length) throw new Error('too much'); c.enqueue(chunk); },
      flush() { if (n !== length) throw new Error('incomplete'); },
    });
  }
}
globalThis.FixedLengthStream = FixedLengthStream;

function setup(t, options = {}) {
  const pub = new Bucket(), priv = new Bucket();
  const env = { STOCK_BUCKET: pub, PRIVATE_IDEAS_BUCKET: priv, TELEGRAM_BOT_TOKEN: 'test-token',
    TELEGRAM_WEBHOOK_SECRET: 'test-secret', TELEGRAM_CHAT_ID: '1', NOTIFY_KEY: 'test-notify' };
  const pending = [], messages = [], calls = [];
  const ctx = { waitUntil(p) { pending.push(Promise.resolve(p)); }, passThroughOnException() {} };
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push(url);
    if (url.startsWith('https://api.telegram.org/')) {
      const b = init.body ? JSON.parse(init.body) : {};
      if (b.text) messages.push(b.text);
      return Response.json({ ok: true, result: { message_id: messages.length || 1 } });
    }
    if (url === SHORT) return redirect(UGC);
    if (url === UGC || url === ACTIVITY) {
      if (options.blocked) return new Response('blocked', { status: 999 });
      return html(options.image ? imageHtml() : videoHtml());
    }
    if (new URL(url).hostname.endsWith('linkedin.com')) {
      if (options.blocked) return new Response('blocked', { status: 999 });
      return html(options.image ? imageHtml() : videoHtml());
    }
    if (url === HIGH || url === LOW) {
      if (options.failHigh && url === HIGH || options.failAll) return new Response('<html>error</html>', { headers: { 'content-type': 'text/html' } });
      return new Response(VIDEO, { headers: { 'content-type': 'video/mp4', 'content-length': String(VIDEO.length) } });
    }
    if (url === IMAGE) return new Response(new Uint8Array([255, 216, 255, 217]), { headers: { 'content-type': 'image/jpeg' } });
    if (url === THUMB) return new Response('', { status: 404 });
    if (options.other) {
      const r = await options.other(url, init);
      if (r) return r;
    }
    return Response.json({ available: false, error: 'unavailable' }, { status: 503 });
  };
  t.after(() => { globalThis.fetch = original; });
  const flush = async () => {
    while (pending.length) await Promise.allSettled(pending.splice(0));
  };
  const send = async (text = SHORT + ' #ideaIA') => {
    const r = await worker.fetch(new Request('https://api.admira.store/telegram/webhook', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': 'test-secret' },
      body: JSON.stringify({ update_id: 1, message: { message_id: 1, chat: { id: 1 }, from: { id: 1 }, text } }),
    }), withPrivateStorage(env), ctx);
    assert.equal(r.status, 200);
    await flush();
  };
  const metas = () => [...pub.map].filter(([k]) => /^stock\/[^/]+\/meta\.json$/.test(k)).map(([, v]) => JSON.parse(new TextDecoder().decode(v.bytes)));
  return { env, pub, priv, ctx, flush, send, metas, messages, calls };
}

test('Telegram: publica el mejor vídeo de LinkedIn con dimensiones y no duplica alias', async t => {
  const x = setup(t);
  await x.send(SHORT + ' #ideaIA imagen');
  const items = x.metas();
  assert.equal(items.length, 1, x.messages.join('\n'));
  const m = items[0];
  assert.equal(m.type, 'video');
  assert.equal(m.mime, 'video/mp4');
  assert.equal(m.ancho, 64);
  assert.equal(m.alto, 80);
  assert.equal(m.orientacion, 'vertical');
  assert.equal(m.durationSeconds, 1);
  assert.equal(m.prompt, SHORT);
  assert.ok(isCandidate(m));
  assert.ok(x.calls.includes(HIGH));
  assert.ok(!x.calls.includes(LOW));
  const asset = await stockAssetHandler(new Request('https://api.admira.store/stock/asset/' + m.id), x.env, m.id);
  assert.equal(asset.headers.get('content-type'), 'video/mp4');
  await x.send(ACTIVITY);
  assert.equal(x.metas().length, 1);
  assert.ok(x.messages.some(s => s.includes('Ya existe')));
  assert.ok(!x.messages.some(s => s.includes('No había vídeo')));
  assert.equal([...x.pub.map.keys()].filter(k => k.startsWith('uploads/')).length, 0);
});

test('Telegram: un post que solo contiene una imagen sigue guardándose como imagen', async t => {
  const x = setup(t, { image: true });
  await x.send(SHORT);
  assert.equal(x.metas().length, 1, x.messages.join('\n'));
  assert.equal(x.metas()[0].type, 'image');
  assert.ok(x.messages.some(s => s.includes('No había vídeo en el enlace')));
  await x.send(SHORT);
  assert.equal(x.metas().length, 1);
});

test('descarga: si falla la mejor variante prueba la siguiente y rechaza contenido que no es MP4', async t => {
  const x = setup(t, { failHigh: true });
  const p = parseLinkedInPage(videoHtml(), UGC);
  const saved = await storeLinkedInVideo(x.pub, p);
  assert.equal(saved.width, 64);
  assert.equal(saved.height, 80);
  assert.deepEqual(x.calls.filter(u => u === HIGH || u === LOW), [HIGH, LOW]);
  await assert.rejects(storeLinkedInVideo(x.pub, p, { fetchImpl: async () => new Response(new Uint8Array(30), { headers: { 'content-type': 'video/mp4' } }) }), /linkedin-not-mp4/);
});

async function seedImage(x) {
  const id = '1798824860841-2fkg0c';
  const m = { id, num: 3364, type: 'image', motor: 'Telegram Import', prompt: SHORT,
    title: '#ideaIA', comment: '#ideaIA', tags: ['ideaia', 'good'], mime: 'image/jpeg', ext: 'jpg',
    size: 4, url: 'https://api.admira.store/stock/asset/' + id, assetKey: 'stock/' + id + '/asset.jpg',
    contentHash: 'a'.repeat(64), createdAt: '2027-01-01T17:34:20.841Z' };
  await x.pub.put(m.assetKey, new Uint8Array([255, 216, 255, 217]), { httpMetadata: { contentType: 'image/jpeg' } });
  await x.pub.put('stock/' + id + '/meta.json', JSON.stringify(m));
  await x.pub.put('stock/index.json', JSON.stringify({ items: [m], total: 1 }));
  await x.priv.put('private/ideaia-telegram/done/' + id, JSON.stringify({ pieza: 3364, estado: 'registrada' }));
  return m;
}

test('reparación silenciosa: sustituye la misma pieza, conserva la imagen y no repite la idea', async t => {
  const x = setup(t);
  const old = await seedImage(x);
  const env = withPrivateStorage(x.env);
  const denied = await worker.fetch(new Request('https://api.admira.store/stock/linkedin-repair', {
    method: 'POST', body: JSON.stringify({ id: old.id }),
  }), env, x.ctx);
  assert.equal(denied.status, 401);
  const r = await repairLinkedInStock(env, x.ctx, old.id);
  await x.flush();
  assert.equal(r.replaced, true);
  const m = x.metas()[0];
  assert.equal(x.metas().length, 1);
  assert.equal(m.id, old.id);
  assert.equal(m.num, old.num);
  assert.equal(m.createdAt, old.createdAt);
  assert.equal(m.type, 'video');
  assert.equal(m.ancho, 64);
  assert.equal(m.alto, 80);
  assert.ok(x.pub.map.has(old.assetKey));
  assert.ok(x.priv.map.has('private/ideaia-telegram/done/' + old.id));
  assert.ok(x.priv.map.has('private/linkedin-repair/' + old.id + '.json'));
  assert.ok(!x.pub.map.has('private/linkedin-repair/' + old.id + '.json'));
  assert.ok(![...x.priv.map.keys(), ...x.pub.map.keys()].some(k => k.startsWith('private/ideaia-telegram/queue/')));
  const index = await (await x.pub.get('stock/index.json')).json();
  assert.equal(index.items[0].mime, 'video/mp4');
  assert.match(index.items[0].url, /asset\.mp4/);
  assert.equal((await repairLinkedInStock(env, x.ctx, old.id)).unchanged, true);
  assert.equal(x.messages.length, 0);
});

test('Telegram: al reenviar un vídeo guardado antes como imagen corrige la misma pieza', async t => {
  const x = setup(t);
  const old = await seedImage(x);
  await x.send(SHORT + ' #ideaIA');
  assert.equal(x.metas().length, 1, x.messages.join('\n'));
  assert.equal(x.metas()[0].id, old.id);
  assert.equal(x.metas()[0].type, 'video');
});

test('reparación fallida: deja intacta la imagen anterior', async t => {
  const x = setup(t, { failAll: true });
  const old = await seedImage(x);
  await assert.rejects(repairLinkedInStock(withPrivateStorage(x.env), x.ctx, old.id));
  assert.deepEqual(x.metas()[0], old);
});

for (const blocked of [false, true]) {
  test('Telegram: ' + (blocked ? 'si LinkedIn no se puede leer' : 'si falla la descarga de un vídeo detectado') + ' no publica la imagen ni dice que no había vídeo', { timeout: 10000 }, async t => {
    const originalTimer = globalThis.setTimeout;
    globalThis.setTimeout = (fn, ms, ...args) => originalTimer(fn, ms >= 3000 && ms <= 12000 ? 1 : ms, ...args);
    t.after(() => { globalThis.setTimeout = originalTimer; });
    const x = setup(t, {
      blocked, failAll: true,
      other: async url => {
        if (url.endsWith('/tube/health')) return Response.json({ ok: true });
        if (url.endsWith('/tube/import-to-stock')) return Response.json({ jobId: 'job-test' }, { status: 202 });
        if (url.includes('/tube/status')) return Response.json({ state: 'error', error: 'Unable to extract video' });
        return null;
      },
    });
    await x.send();
    assert.ok(!x.metas().some(m => m.type === 'image'), x.messages.join(' | '));
    assert.ok(!x.messages.some(m => m.includes('No había vídeo')), x.messages.join(' | '));
    assert.ok(x.calls.some(u => u.includes('/tube/status')), x.messages.join(' | '));
    assert.ok(x.messages.some(m => m.includes('No pude importar el contenido de LinkedIn')), x.messages.join(' | '));
  });
}
