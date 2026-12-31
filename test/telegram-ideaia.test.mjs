import test from 'node:test';
import assert from 'node:assert/strict';
import { runIdeaIA, isCandidate, hasIdeaIA, queueExistingIdeaIA, publicHttps } from '../src/telegram-ideaia.mjs';
import { COUNCILLORS } from '../src/telegram-idea-email.mjs';

const NOW = Date.parse('2026-12-31T17:00:00Z');
function fixture(items = []) {
  const r2 = new Map(); let etag = 0;
  const enc = v => typeof v === 'string' ? new TextEncoder().encode(v) : new Uint8Array(v);
  const wrap = (k, v) => ({
    etag: v.etag, size: v.data.length, httpMetadata: v.http,
    json: async () => JSON.parse(new TextDecoder().decode(v.data)),
    text: async () => new TextDecoder().decode(v.data),
    arrayBuffer: async () => v.data.buffer.slice(v.data.byteOffset, v.data.byteOffset + v.data.length),
  });
  const bucket = {
    async get(k) { const v = r2.get(k); return v ? wrap(k, v) : null; },
    async head(k) { return this.get(k); },
    async put(k, val, o = {}) {
      const cur = r2.get(k);
      if (o.onlyIf?.etagMatches && cur?.etag !== o.onlyIf.etagMatches) return null;
      if (o.onlyIf?.etagDoesNotMatch === '*' && cur) return null;
      const v = { data: enc(val), etag: String(++etag), http: o.httpMetadata };
      r2.set(k, v); return { etag: v.etag };
    },
    async delete(k) { r2.delete(k); },
    async list({ prefix }) { return { objects: [...r2.keys()].filter(k => k.startsWith(prefix)).map(key => ({ key })), truncated: false }; },
  };
  const kv = new Map([['ideas-consejeros:v1', JSON.stringify({ v: 1, ideas: [{ pieza: 10, stockId: 'anterior', titulo: 'Anterior', hora: '2026-12-30T10:00:00Z' }] })]]);
  const env = {
    STOCK_BUCKET: bucket, GEMINI_API_KEY: 'test',
    RECORTE_KV: { async get(k) { return kv.has(k) ? kv.get(k) : null; }, async put(k, v) { kv.set(k, v); } },
  };
  const state = { now: NOW, fail: false, affinity: 0.9, email: false, calls: [] };
  const fetchImpl = async (url, o = {}) => {
    url = String(url);
    if (url.includes('bot.yokup.com')) {
      const who = new URL(url).searchParams.get('persona');
      return Response.json({ items: who === 'Disney' ? [] : [{ status: 'pending' }, { status: 'pending' }] });
    }
    if (url.includes('generativelanguage.googleapis.com')) {
      const body = JSON.parse(o.body);
      const parts = body.contents[0].parts;
      state.calls.push(parts);
      if (state.fail) return new Response('error', { status: 503 });
      const analysis = parts[0].text.startsWith('Analiza');
      const out = analysis
        ? { titulo: 'Fuente', canal: 'LinkedIn', texto: 'Descripción objetiva del contenido recibido.', esEmail: state.email, consejeroSugerido: 'Jensen Huang', afinidadTema: state.affinity, motivoTema: 'Voz e IA' }
        : { titulo: 'Subtítulos sin conexión', lema: 'La voz se convierte en texto en la tienda.', resumen: 'Los reproductores generan subtítulos sin conexión para las pantallas de la tienda.', adaptacion: 'Integrar la transcripción local en admira.tv.', plan: [{ accion: 'Crear piloto', pata: 'admira.tv', responsable: 'Neo', hechoCuando: 'Piloto listo' }], primerEncargo: { agente: 'neo', equipo: 'admiranext03', texto: 'Preparar un piloto local.', hechoCuando: 'Funciona' } };
      return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] } }] });
    }
    return new Response('<html><head><title>Página</title><meta property="og:description" content="Contenido &amp; detalles"></head><body>Artículo</body></html>', { headers: { 'content-type': 'text/html' } });
  };
  const ideas = () => JSON.parse(kv.get('ideas-consejeros:v1')).ideas;
  const add = async (m) => {
    if (m.assetKey) await bucket.put(m.assetKey, new Uint8Array([1, 2, 3]));
    await bucket.put('stock/' + m.id + '/meta.json', JSON.stringify(m));
    const all = [];
    for (const [k, v] of r2) if (/^stock\/.*\/meta\.json$/.test(k)) all.push(JSON.parse(new TextDecoder().decode(v.data)));
    await bucket.put('stock/index.json', JSON.stringify({ items: all }));
  };
  const ready = (async () => { await addEmpty(); for (const m of items) await add(m); })();
  async function addEmpty() { await bucket.put('stock/index.json', JSON.stringify({ items: [] })); }
  const run = async (o = {}) => { await ready; return runIdeaIA(env, { fetchImpl, clock: () => state.now, max: 20, ...o }); };
  return { env, r2, kv, state, run, ideas, add, ready, fetchImpl };
}
const video = (n = 3348, extra = {}) => ({ id: '1798734263325-v' + n, num: n, type: 'video', motor: 'yt-dlp', prompt: 'https://lnkd.in/p/eiTNsBrn', title: 'TinyASR', comment: '#ideaIA', tags: ['ideaia'], costEst: 'gratis · 6.94MB · Telegram', mime: 'video/mp4', assetKey: 'stock/' + n + '/asset.mp4', createdAt: '2026-12-31T16:24:23Z', ...extra });
const image = (n = 3500, extra = {}) => video(n, { id: '1798734263325-i' + n, type: 'image', motor: 'Telegram Import', costEst: null, mime: 'image/png', assetKey: 'stock/' + n + '/asset.png', ...extra });

test('detecta #ideaIA sin confundir otras etiquetas y respeta el origen', () => {
  assert.equal(hasIdeaIA('https://lnkd.in/p/x #ideaIA'), true);
  assert.equal(hasIdeaIA('#IDEAIA, mira'), true);
  assert.equal(hasIdeaIA('#ideaIAxyz'), false);
  assert.equal(isCandidate(video()), true);
  assert.equal(isCandidate(image()), true);
  assert.equal(isCandidate(video(1, { costEst: 'gratis', comment: 'Entrenamiento nocturno #ideaIA' })), false);
  assert.equal(isCandidate(image(2, { comment: null, tags: ['good'] })), false);
  assert.equal(isCandidate(video(3, { createdAt: '2026-12-29T10:00:00Z' })), false);
  assert.equal(isCandidate(video(4, { motor: 'adaptador' })), false);
  assert.equal(isCandidate(video(5, { oculto: true })), false);
  assert.equal(publicHttps('https://localhost/a'), '');
  assert.equal(publicHttps('http://example.com'), '');
});

test('registra vídeo de LinkedIn, imagen, artículo, audio y correo con PDF privado, una sola vez', async () => {
  const link = { id: 'link-1798734263325-abc', num: 3503, type: 'link', motor: 'Telegram Import', source: 'telegram', state: 'failed', prompt: 'https://example.com/articulo', comment: '#ideaIA', tags: ['enlace'], createdAt: '2026-12-31T16:00:00Z' };
  const audio = video(3504, { id: '1798734263325-a3504', type: 'audio', motor: 'Telegram Import', mime: 'audio/ogg', prompt: '' });
  const email = { id: '1798734263325-e3505', num: 3505, type: 'idea', motor: 'Telegram Idea Email', ideaSource: 'email', ideaPrivate: true, privateEmailKey: 'private/ideas-email/e.png', tags: ['ideaia'], createdAt: '2026-12-31T16:30:00Z',
    idea: { consejero: 'Mira Murati', titulo: 'Privacidad en tienda', resumen: 'Una propuesta sobre privacidad recibida por correo.', original: { titulo: 'Correo', texto: 'Propuesta sobre privacidad.' }, adaptacion: 'Aplicarla en XpaceOS.', primerEncargo: { agente: 'neo', equipo: 'admiranext04', texto: 'Preparar piloto' }, acciones: [] } };
  const f = fixture([video(), image(), link, audio, email]);
  const r = await f.run();
  assert.equal(r.resultados.filter(x => x.estado === 'registrada').length, 5, JSON.stringify(r));
  const all = f.ideas();
  assert.equal(all.length, 6);
  for (const i of all.slice(1)) {
    assert.equal(i.dia, '2026-12-31');
    assert.equal(Buffer.from(f.kv.get('ideas-consejeros:pdf:' + i.pieza), 'base64').subarray(0, 8).toString(), '%PDF-1.4');
    assert.notEqual(i.primerEncargo.equipo, 'admiranext03');
  }
  assert.equal(all.find(i => i.pieza === 3348).consejero, 'Jensen Huang');
  assert.equal(all.find(i => i.pieza === 3348).original.url, 'https://lnkd.in/p/eiTNsBrn');
  assert.equal(all.find(i => i.pieza === 3503).origen, 'texto');
  assert.equal(all.find(i => i.pieza === 3505).emailPrivado, true);
  assert.equal(all.find(i => i.pieza === 3505).consejero, 'Mira Murati');
  assert.ok(f.state.calls.some(c => c.some(p => p.inline_data?.mime_type === 'video/mp4')));
  assert.ok(f.state.calls.some(c => c[0].text.includes('Contenido & detalles')));
  await f.run();
  assert.equal(f.ideas().length, 6);
  for (const k of f.r2.keys()) assert.equal(k.startsWith('stock/') || k.startsWith('private/'), true);
});

test('sin especialista asigna al consejero con menos trabajo y protege imágenes de correos', async () => {
  const f = fixture([image()]);
  f.state.affinity = 0.2; f.state.email = true;
  await f.run();
  const i = f.ideas()[1];
  assert.equal(i.consejero, 'Walt Disney');
  assert.equal(i.criterioAsignacion, 'menor-carga');
  assert.equal(i.emailPrivado, true);
  assert.equal(i.original.url, '');
  assert.equal(COUNCILLORS.length, 9);
});

test('si falla la IA no registra nada y reintenta después', async () => {
  const f = fixture([video()]);
  f.state.fail = true;
  const original = console.warn; console.warn = () => {};
  try {
    const r = await f.run();
    assert.equal(r.resultados[0].estado, 'error');
  } finally { console.warn = original; }
  assert.equal(f.ideas().length, 1);
  f.state.fail = false;
  await f.run();
  assert.equal(f.ideas().length, 1);
  f.state.now += 5 * 60 * 1000;
  await f.run();
  assert.equal(f.ideas().length, 2);
});

test('no sobrescribe ideas existentes y procesa reenvíos de piezas antiguas', async () => {
  const old = video(3600, { createdAt: '2026-12-01T10:00:00Z', motor: 'local', costEst: null, comment: 'anterior', tags: [] });
  const f = fixture([old, video(10)]);
  await f.run();
  assert.equal(f.ideas().length, 1);
  await f.queue?.();
  assert.equal(await queueExistingIdeaIA(f.env, null, old, 'sin etiqueta'), false);
  assert.equal(await queueExistingIdeaIA(f.env, null, old, '#ideaIA'), true);
  await f.run();
  assert.equal(f.ideas().length, 2);
  assert.equal(f.ideas().find(i => i.pieza === 10).titulo, 'Anterior');
});

test('dos ejecuciones simultáneas no duplican ideas', async () => {
  const f = fixture([video()]);
  await f.ready;
  const rs = await Promise.all([f.run(), f.run()]);
  assert.equal(rs.filter(r => r.ocupado).length, 1);
  assert.equal(f.ideas().length, 2);
});

test('si falta el KV de ideas no lo sobrescribe', async () => {
  const f = fixture([video()]);
  f.kv.delete('ideas-consejeros:v1');
  const original = console.warn; console.warn = () => {};
  try { await f.run(); } finally { console.warn = original; }
  assert.equal(f.kv.size, 0);
});
