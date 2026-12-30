import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chooseCouncillor,
  buildRedactedEmailPreviewSvg,
  processTelegramEmailIdea,
  PRIVATE_EMAIL_PREFIX,
  hasIdeaEmailFlag,
} from '../src/telegram-idea-email.mjs';

test('chooseCouncillor picks suggested councillor when topic affinity >= 0.65', () => {
  const res = chooseCouncillor({
    sugerido: 'Elon Musk',
    afinidadTema: 0.88,
    motivoTema: 'Medición masiva de audiencia exterior DOOH y alianzas con JCDecaux',
    cargas: { musk: 3, huang: 0, jobs: 1 },
  });
  assert.equal(res.consejero.id, 'musk');
  assert.equal(res.criterio, 'tema');
  assert.match(res.motivoAsignacion, /afinidad temática/);
});

test('chooseCouncillor falls back to least workload when no clear thematic fit', () => {
  const res = chooseCouncillor({
    sugerido: 'Steve Jobs',
    afinidadTema: 0.4,
    motivoTema: 'genérico',
    cargas: { musk: 4, huang: 2, murati: 3, ive: 1, jobs: 5, wozniak: 0, disney: 2, lucas: 3, lasseter: 1 },
  });
  assert.equal(res.consejero.id, 'wozniak');
  assert.equal(res.criterio, 'menor-carga');
  assert.match(res.motivoAsignacion, /menor carga/);
});

test('buildRedactedEmailPreviewSvg never leaks email addresses or private body', () => {
  const svg = buildRedactedEmailPreviewSvg({
    num: 3315,
    consejero: { persona: 'Elon Musk' },
    titulo: 'Audiencia medida para soportes DOOH',
    dia: '2026-12-30',
  });
  assert.match(svg, /IDEA #3315 · EMAIL PRIVADO/);
  assert.match(svg, /contraseña de Telegram/);
  assert.doesNotMatch(svg, /@/);
});

test('hasIdeaEmailFlag detects #idea and #email', () => {
  assert.equal(hasIdeaEmailFlag('Mira esto #idea'), true);
  assert.equal(hasIdeaEmailFlag('#email importante'), true);
  assert.equal(hasIdeaEmailFlag('foto normal'), false);
});

test('processTelegramEmailIdea stores raw screenshot under private/ and redacted preview under stock/', async () => {
  const r2 = new Map();
  const env = {
    GEMINI_API_KEY: 'test-key',
    STOCK_BUCKET: {
      async put(k, v) { r2.set(k, v); },
      async get(k) { return r2.has(k) ? { body: r2.get(k) } : null; },
    },
  };
  let callN = 0;
  const fakeFetch = async (url) => {
    if (String(url).includes('bot.yokup.com')) {
      return new Response(JSON.stringify({ items: [{ status: 'pending' }] }), { status: 200 });
    }
    callN++;
    if (callN === 1) {
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: JSON.stringify({
          esEmail: true, confianza: 0.96,
          remitente: 'Juanjo Cabrera García', remitenteEmail: 'jjcabrera@inspide.com',
          empresa: 'Inspide', asunto: 'Audiencia medida de los soportes de Admira',
          fecha: '17 dic', cuerpo: 'En Inspide medimos la audiencia exterior con datos móviles.',
          resumenEmail: 'Inspide propone medir audiencia de soportes exteriores con datos móviles.',
          tema: 'medición audiencia DOOH', consejeroSugerido: 'Elon Musk', afinidadTema: 0.9,
          motivoTema: 'Alianza DOOH y medición de audiencia a escala',
        }) }] } }],
      }), { status: 200 });
    }
    return new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify({
        titulo: 'Audiencia medida por cara DOOH con datos móviles',
        lema: 'Cada soporte de Admira con impactos y alcance verificables.',
        resumen: 'Integrar medición de audiencia exterior basada en datos móviles para dar métricas de impactos, alcance y perfil a agencias y anunciantes.',
        original: { titulo: 'Audiencia medida de los soportes de Admira', canal: 'Email · Inspide', texto: 'Propuesta de medición de audiencia exterior por cara.' },
        adaptacion: 'Conectar la capa de medición a admira.app y XpaceOS.',
        primerEncargo: { agente: 'trinity', equipo: 'admiranext01', entrega: 'cli', pata: 'admira.app', desde: '2026-12-30', hasta: '2026-12-30', texto: 'Piloto de integración', hechoCuando: 'Demo lista' },
        acciones: [{ pata: 'admira.app', accion: 'Piloto Callao', responsable: 'Trinity', hechoCuando: 'Informe' }],
      }) }] } }],
    }), { status: 200 });
  };

  let indexedMeta = null;
  const res = await processTelegramEmailIdea(env, new Request('https://api.admira.store/telegram/webhook'), {
    bytes: new Uint8Array([137, 80, 78, 71]),
    mime: 'image/png',
    caption: '',
    nextNumFn: async () => 3320,
    upsertIndexFn: async (meta) => { indexedMeta = meta; },
    stockIndexItemFn: (m) => m,
    fetchImpl: fakeFetch,
  });

  assert.equal(res.isEmail, true);
  assert.equal(res.num, 3320);
  assert.equal(res.idea.origen, 'imagen');
  assert.equal(indexedMeta.idea.origen, 'imagen');
  assert.equal(res.consejero.id, 'musk');
  assert.ok(indexedMeta.privateEmailKey.startsWith(PRIVATE_EMAIL_PREFIX));
  assert.ok(r2.has(indexedMeta.privateEmailKey));
  assert.ok(r2.has(`stock/${res.id}/asset.svg`));
  const svgStr = new TextDecoder().decode(r2.get(`stock/${res.id}/asset.svg`));
  assert.doesNotMatch(svgStr, /jjcabrera@inspide.com/);
});
