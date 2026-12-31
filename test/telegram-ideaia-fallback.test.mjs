import test from 'node:test';
import assert from 'node:assert/strict';
import { runIdeaIA } from '../src/telegram-ideaia.mjs';
import { detectEmailScreenshot } from '../src/telegram-idea-email.mjs';

test('Gemini 402: Workers AI registra vídeo e imagen con PDF y recupera intentos anteriores', async () => {
  const data = new Map(); let etag = 0;
  const enc = v => typeof v === 'string' ? new TextEncoder().encode(v) : new Uint8Array(v);
  const bucket = {
    async get(k) { const v = data.get(k); if (!v) return null; return {
      etag: v.etag, size: v.bytes.length,
      json: async () => JSON.parse(new TextDecoder().decode(v.bytes)),
      text: async () => new TextDecoder().decode(v.bytes),
      arrayBuffer: async () => v.bytes.buffer.slice(v.bytes.byteOffset, v.bytes.byteOffset + v.bytes.length),
    }; },
    async head(k) { return this.get(k); },
    async put(k, v) { data.set(k, { bytes: enc(v), etag: String(++etag) }); return { etag: String(etag) }; },
    async delete(k) { data.delete(k); },
    async list({ prefix }) { return { objects: [...data.keys()].filter(k => k.startsWith(prefix)).map(key => ({ key })), truncated: false }; },
  };
  const items = [
    { id: 'video-1', num: 3348, type: 'video', title: 'TinyASR', mime: 'video/mp4', assetKey: 'stock/video-1/asset.mp4' },
    { id: 'image-1', num: 3349, type: 'image', title: 'Imagen', mime: 'image/png', assetKey: 'stock/image-1/asset.png' },
  ].map(m => ({ ...m, motor: 'Telegram Import', comment: '#ideaIA', createdAt: '2026-12-31T16:24:23Z' }));
  for (const m of items) {
    await bucket.put('stock/' + m.id + '/meta.json', JSON.stringify(m));
    await bucket.put(m.assetKey, new Uint8Array([1, 2, 3]));
  }
  await bucket.put('stock/index.json', JSON.stringify({ items }));
  const now = Date.parse('2026-12-31T17:12:00Z');
  await bucket.put('private/ideaia-telegram/state/video-1.json', JSON.stringify({ status: 'error', attempts: 2, error: 'gemini-402', nextTry: now + 3600000 }));
  const kv = new Map([['ideas-consejeros:v1', JSON.stringify({ v: 1, ideas: [] })]]);
  const calls = []; let gemini = 0;
  const env = {
    STOCK_BUCKET: bucket, GEMINI_API_KEY: 'test',
    RECORTE_KV: { async get(k) { return kv.get(k) ?? null; }, async put(k, v) { kv.set(k, v); } },
    AI: { async run(model, input) {
      calls.push({ model, input });
      if (model.includes('whisper')) return { text: 'Transcripción local de voz' };
      const c = input.messages[0].content;
      const prompt = Array.isArray(c) ? c[0].text : c;
      if (prompt.startsWith('Analiza esta imagen adjunta')) return { response: JSON.stringify({ esEmail: true, asunto: 'Prueba', resumenEmail: 'Correo de prueba' }) };
      const out = prompt.startsWith('Analiza')
        ? { titulo: 'Fuente', canal: 'Telegram', texto: 'Descripción objetiva del contenido recibido.', consejeroSugerido: 'Jensen Huang', afinidadTema: 0.5 }
        : { titulo: 'Subtítulos sin conexión', resumen: 'Los reproductores generan subtítulos sin conexión para las pantallas.', adaptacion: 'Integrar en admira.tv.', plan: [{ accion: 'Crear piloto' }], primerEncargo: { agente: 'neo', equipo: 'admiranext04', texto: 'Preparar piloto' } };
      return { choices: [{ message: { content: JSON.stringify(out) } }] };
    } },
  };
  const fetchImpl = async url => {
    if (String(url).includes('generativelanguage.googleapis.com')) { gemini++; return new Response('payment required', { status: 402 }); }
    if (String(url).includes('bot.yokup.com')) return Response.json({ items: new URL(url).searchParams.get('persona') === 'Disney' ? [] : [{ status: 'pending' }] });
    return new Response('', { status: 404 });
  };
  const warn = console.warn; console.warn = () => {};
  try {
    const r = await runIdeaIA(env, { fetchImpl, clock: () => now });
    assert.equal(r.resultados.filter(x => x.estado === 'registrada').length, 2, JSON.stringify(r));
    const ideas = JSON.parse(kv.get('ideas-consejeros:v1')).ideas;
    assert.equal(ideas.length, 2);
    for (const i of ideas) {
      assert.equal(i.consejero, 'Walt Disney');
      assert.equal(i.dia, '2026-12-31');
      assert.match(Buffer.from(kv.get('ideas-consejeros:pdf:' + i.pieza), 'base64').subarray(0, 5).toString(), /%PDF/);
    }
    assert.equal(gemini, 1);
    assert.ok(calls.some(c => JSON.stringify(c.input).includes('Transcripción local de voz')));
    assert.ok(calls.some(c => JSON.stringify(c.input).includes('data:image/png;base64,')));
    const email = await detectEmailScreenshot(env, { base64: 'AQID', mime: 'image/png', caption: '#ideaIA', fetchImpl });
    assert.equal(email.esEmail, true);
    await runIdeaIA(env, { fetchImpl, clock: () => now });
    assert.equal(JSON.parse(kv.get('ideas-consejeros:v1')).ideas.length, 2);
  } finally { console.warn = warn; }
});
