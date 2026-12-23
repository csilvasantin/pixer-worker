// Quién escribe en el Stock: src/stock-identidad.mjs y la puerta del router.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, timingSafeEqual } from 'node:crypto';
import worker, { stockPublishHandler } from '../src/index.js';
import { r2Conditions } from './helpers/r2-conditions.mjs';
import { grupoEscritura, exigeCredencial, identificarEscritor, escritorInterno, autorPublico, metaTrasCambio, programaDe, registrarEscritura, informeEscrituras, _olvidarVistas } from '../src/stock-identidad.mjs';

// Workers lo trae en crypto.subtle; Node no.
crypto.subtle.timingSafeEqual ??= (a, b) => timingSafeEqual(Buffer.from(a), Buffer.from(b));

const b64url = v => Buffer.from(v).toString('base64url');
const token = (secreto, email, vence = 900) => {
  const ahora = Math.floor(Date.now() / 1000);
  const p = b64url(JSON.stringify({ v: 1, aud: 'api.admira.store', email, iat: ahora, exp: ahora + vence }));
  return `${p}.${createHmac('sha256', secreto).update(`api:${p}`).digest('base64url')}`;
};

class Cubo {
  map = new Map();
  async get(k) { const v = this.map.get(k); return v == null ? null : { json: async () => JSON.parse(typeof v === 'string' ? v : new TextDecoder().decode(v)), body: new Response(v).body, size: v.length ?? v.byteLength }; }
  async put(k, v) { this.map.set(k, v instanceof ReadableStream ? new Uint8Array(await new Response(v).arrayBuffer()) : v); }
  async delete(k) { for (const x of [].concat(k)) this.map.delete(x); }
  async list({ prefix = '' } = {}) { return { objects: [...this.map.keys()].filter(k => k.startsWith(prefix)).map(key => ({ key })), truncated: false }; }
}
class KV {
  map = new Map();
  async get(k, t) { const v = this.map.get(k) ?? null; return v && (t === 'json' || t?.type === 'json') ? JSON.parse(v) : v; }
  async put(k, v) { this.map.set(k, v); }
  async delete(k) { this.map.delete(k); }
  async list({ prefix = '' } = {}) { return { keys: [...this.map.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }; }
}

// Cada web comprueba sus propios tokens; cualquier otra salida a la red es un fallo de la prueba.
const STUDIO = 'clave-de-studio', TV = 'clave-de-tv', API = 'https://api.admira.store';
const VERIFICAN = { 'https://admira.studio/auth/verify': STUDIO, 'https://admira.tv/auth/verify': TV };
const red = async (u, opts) => {
  const url = String(u);
  if (VERIFICAN[url]) {
    const { token: t } = JSON.parse(opts.body), [p, firma] = t.split('.');
    const ok = firma === createHmac('sha256', VERIFICAN[url]).update(`api:${p}`).digest('base64url');
    return Response.json(ok ? { ok, email: JSON.parse(Buffer.from(p, 'base64url')).email } : { ok }, { status: ok ? 200 : 401 });
  }
  if (url.includes('generativelanguage.googleapis.com')) return new Response('{}', { status: 500 });
  throw new Error('red no prevista: ' + url);
};
const conRed = fn => async t => {
  const real = globalThis.fetch, aviso = console.warn;
  globalThis.fetch = red; console.warn = () => {}; _olvidarVistas();
  try { await fn(t); } finally { globalThis.fetch = real; console.warn = aviso; }
};
const entorno = (extra = {}) => ({ STOCK_BUCKET: r2Conditions(new Cubo()), SIGNAGE_KV: new KV(), FLEET_KEY: 'flota-de-prueba', ADMIRANEXT_INGEST_TOKEN: 'ingest-de-prueba', ...extra });
const llamar = async (env, ruta, { headers = {}, body, method = 'POST' } = {}) => {
  const pendientes = [];
  const res = await worker.fetch(new Request(API + ruta, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body && JSON.stringify(body) }), env, { waitUntil: p => pendientes.push(p) });
  const datos = await res.json().catch(() => null);
  for (let i = 0; i < pendientes.length; i++) await pendientes[i];
  return { status: res.status, datos };
};
const pieza = (n, extra = {}) => ({ type: 'image', motor: 'adaptador', mime: 'image/png', base64: btoa(`imagen-${n}`), title: `Pieza ${n}`, tags: ['marca'], ...extra });
const FLOTA = { 'X-Fleet-Key': 'flota-de-prueba' };
const PERSONA = { Origin: 'https://www.admira.studio', Authorization: 'Bearer ' + token(STUDIO, 'Ana@Ejemplo.com') };
const meta = async (env, id) => (await env.STOCK_BUCKET.get(`stock/${id}/meta.json`)).json();
const autor = async (env, id) => (await llamar(env, `/stock/autor/${id}`, { method: 'GET', headers: FLOTA })).datos;

test('cada ruta de escritura tiene su grupo y las demás no', () => {
  const casos = { '/stock/publish': 'publicar', '/stock/upload/init': 'subir', '/stock/reasset': 'sustituir', '/stock/abc-1/tags': 'editar', '/hilomusical/push': 'derivar', '/segmentado/generate': 'derivar', '/stock/site-capsule': 'derivar', '/capsula/url/encargar': 'derivar' };
  for (const [ruta, grupo] of Object.entries(casos)) assert.equal(grupoEscritura('POST', ruta), grupo, ruta);
  for (const ruta of ['/stock/abc-1/rating', '/stock/track/abc', '/stock/pedido', '/tts', '/stock/a/b/tags']) assert.equal(grupoEscritura('POST', ruta), null, ruta);
  assert.equal(grupoEscritura('GET', '/stock/publish'), null);
});

test('una errata en la configuración cierra, no abre', () => {
  const exige = (v, g) => exigeCredencial({ STOCK_ESCRITURA_EXIGIR: v }, g);
  assert.equal(exige('ninguno', 'editar'), false);
  assert.equal(exige('editar, sustituir', 'editar'), true);
  assert.equal(exige('editar,sustituir', 'publicar'), false);
  assert.equal(exige('TODO', 'publicar'), true);
  assert.equal(exige('editarr', 'publicar'), true);
  assert.equal(exige('ninguno,editarr', 'publicar'), true);
});

test('reconoce cada credencial y no se fía de una ajena', conRed(async () => {
  const env = { FLEET_KEY: 'f1', ADMIRANEXT_INGEST_TOKEN: 'i1', PIXERIA_SIGNING_KEY: 'clave-de-pixeria' };
  const id = headers => identificarEscritor(new Request(API, { method: 'POST', headers }), env);
  const studio = { Origin: 'https://www.admira.studio' };
  assert.equal(await id({}), null);
  assert.equal(await id(studio), null, 'el Origin solo no identifica');
  assert.deepEqual(await id({ 'X-Fleet-Key': 'f1' }), { tipo: 'flota', quien: 'flota', sitio: null });
  assert.deepEqual(await id({ 'X-AdmiraNeXT-Ingest': 'i1' }), { tipo: 'servicio', quien: 'admiranext', sitio: 'admiranext.com' });
  assert.equal(await id({ 'X-AdmiraNeXT-Ingest': 'i2' }), null);
  assert.deepEqual(await id(PERSONA), { tipo: 'persona', quien: 'ana@ejemplo.com', sitio: 'admira.studio' });
  assert.equal(await id({ ...studio, Authorization: 'Bearer ' + token('otra', 'ana@ejemplo.com') }), null);
  assert.equal((await id({ ...studio, Authorization: 'Bearer ' + token(STUDIO, 'agentes@silicio.admiranext.com') })).tipo, 'agente');
  assert.equal(await id({ Origin: 'https://www.pixeria.com', Authorization: 'Bearer ' + token('clave-de-pixeria', 'a@b.com') }).then(e => e.sitio), 'pixeria.com');
  assert.equal(await id({ ...studio, Authorization: 'Bearer ' + token('clave-de-pixeria', 'a@b.com') }), null, 'cada web comprueba sus propios tokens');
  assert.deepEqual(await id({ Origin: 'https://admira.tv', Authorization: 'Bearer ' + token(TV, 'a@b.com') }), { tipo: 'persona', quien: 'a@b.com', sitio: 'admira.tv' });
  assert.equal(await id({ Origin: 'https://admira.tv', Authorization: 'Bearer ' + token(STUDIO, 'a@b.com') }), null);
  assert.equal(await id({ Origin: 'https://otra.tv', Authorization: 'Bearer ' + token(TV, 'a@b.com') }), null);
  assert.equal(await id({ Origin: 'https://www.pixeria.com', Authorization: 'Bearer ' + token('clave-de-pixeria', 'a@b.com', -1) }), null, 'caducado');
}));

test('exigiendo, todas las rutas de escritura responden 401 sin credencial y no tocan nada', conRed(async () => {
  const env = entorno({ STOCK_ESCRITURA_EXIGIR: 'todo' });
  const { datos: { id } } = await llamar(env, '/stock/publish', { headers: FLOTA, body: pieza(1) });
  const antes = JSON.stringify([...env.STOCK_BUCKET.map]);
  for (const [ruta, body] of [['/stock/publish', pieza(2)], ['/stock/upload/init', { mime: 'image/png', size: 9 }], [`/stock/${id}/tags`, { tags: ['otra'] }],
    ['/stock/reasset', { id, base64: btoa('x'), mime: 'image/png' }], ['/hilomusical/push', { base64: btoa('x') }], ['/segmentado/generate', {}], ['/stock/site-capsule', {}], ['/capsula/url/encargar', {}]]) {
    const r = await llamar(env, ruta, { headers: { Origin: 'https://www.admira.studio' }, body });
    assert.equal(r.status, 401, ruta);
    assert.equal(r.datos.error, 'unauthorized', ruta);
  }
  assert.equal(JSON.stringify([...env.STOCK_BUCKET.map]), antes);
}));

test('cada pieza guarda quién la subió: el tipo en público y el nombre en privado', conRed(async () => {
  const env = entorno({ STOCK_ESCRITURA_EXIGIR: 'todo' });
  const { status, datos: { id } } = await llamar(env, '/stock/publish', { headers: PERSONA, body: pieza(3, { subidoPor: { tipo: 'servicio' } }) });
  assert.equal(status, 200);
  assert.deepEqual((await meta(env, id)).subidoPor, { tipo: 'persona', sitio: 'admira.studio' }, 'lo que mande el cliente se ignora');
  const publico = [...env.STOCK_BUCKET.map.values()].map(v => (typeof v === 'string' ? v : new TextDecoder().decode(v))).join('\n');
  assert.ok(!/ana@ejemplo/i.test(publico), 'el bucket es público: ni un correo');
  const a = await autor(env, id);
  assert.equal(a.identificada, true);
  assert.equal(a.alta.quien, 'ana@ejemplo.com');
  assert.equal((await llamar(env, `/stock/autor/${id}`, { method: 'GET' })).status, 401);
  assert.equal((await llamar(env, `/stock/autor/${id}`, { method: 'GET', headers: PERSONA })).status, 401, 'una persona con sesión no ve los correos de otras');
  assert.equal((await llamar(env, '/stock/escritores', { method: 'GET', headers: PERSONA })).status, 401);
}));

test('cambiar etiquetas con credencial conserva la marca; sin ella, la quita', conRed(async () => {
  const env = entorno({ STOCK_ESCRITURA_EXIGIR: 'ninguno' });
  const { datos: { id } } = await llamar(env, '/stock/publish', { headers: FLOTA, body: pieza(4) });
  assert.equal((await llamar(env, `/stock/${id}/tags`, { headers: PERSONA, body: { tags: ['verano'] } })).status, 200);
  assert.equal((await meta(env, id)).subidoPor.tipo, 'flota');
  assert.equal((await llamar(env, `/stock/${id}/tags`, { body: { tags: ['otra'] } })).status, 200);
  assert.equal((await meta(env, id)).subidoPor, null);
  const a = await autor(env, id);
  assert.equal(a.identificada, false);
  assert.equal(a.alta.tipo, 'flota', 'el alta no se pierde');
  assert.deepEqual(a.cambios.map(c => [c.accion, c.tipo, c.quien]), [['etiquetas', 'persona', 'ana@ejemplo.com'], ['etiquetas', 'sin-credencial', null]]);
  // Identificarse después no recupera la marca: nadie ha revisado lo que cambió en medio.
  await llamar(env, `/stock/${id}/tags`, { headers: PERSONA, body: { tags: ['verano'] } });
  assert.equal((await meta(env, id)).subidoPor, null);
}));

test('sustituir el fichero pone a nombre de quien lo sustituye', conRed(async () => {
  const env = entorno({ STOCK_ESCRITURA_EXIGIR: 'ninguno' });
  const { datos: { id } } = await llamar(env, '/stock/publish', { headers: FLOTA, body: pieza(5) });
  assert.equal((await llamar(env, '/stock/reasset', { headers: PERSONA, body: { id, base64: btoa('otro-fichero'), mime: 'image/png' } })).status, 200);
  assert.deepEqual((await meta(env, id)).subidoPor, { tipo: 'persona', sitio: 'admira.studio' });
  assert.equal((await autor(env, id)).alta.quien, 'ana@ejemplo.com');
  await llamar(env, '/stock/reasset', { body: { id, base64: btoa('y-otro'), mime: 'image/png' } });
  assert.equal((await meta(env, id)).subidoPor, null);
}));

test('volver a publicar el mismo fichero no cambia quién lo subió', conRed(async () => {
  const env = entorno({ STOCK_ESCRITURA_EXIGIR: 'ninguno' });
  const uno = await llamar(env, '/stock/publish', { body: pieza(6) });
  const dos = await llamar(env, '/stock/publish', { headers: FLOTA, body: pieza(6) });
  assert.equal(dos.datos.id, uno.datos.id);
  assert.equal((await meta(env, uno.datos.id)).subidoPor, null);
  assert.equal((await autor(env, uno.datos.id)).alta.tipo, 'sin-credencial');
}));

test('reimportar sin credencial el mismo fichero quita la marca si le añade etiquetas', conRed(async () => {
  const env = entorno({ STOCK_ESCRITURA_EXIGIR: 'ninguno', GEMINI_API_KEY: 'x' }), importada = { motor: 'yt-dlp', searchContext: { version: 1, description: 'zapatillas de correr' } };
  const { datos: { id } } = await llamar(env, '/stock/publish', { headers: FLOTA, body: pieza(14, importada) });
  assert.equal((await meta(env, id)).subidoPor.tipo, 'flota');
  const otra = await llamar(env, '/stock/publish', { body: pieza(14, { ...importada, comment: '#otra' }) });
  assert.equal(otra.datos.id, id);
  assert.ok((await meta(env, id)).tags.includes('otra'));
  assert.equal((await meta(env, id)).subidoPor, null);
}));

test('el carril de admiranext queda a nombre del servicio, también al sustituir', conRed(async () => {
  const env = entorno({ STOCK_ESCRITURA_EXIGIR: 'todo' }), headers = { 'X-AdmiraNeXT-Ingest': 'ingest-de-prueba' }, externalId = 'campana:otono:pieza-007';
  const body = n => ({ type: 'video', motor: 'campana', mime: 'video/mp4', title: 'Otoño', externalId, base64: btoa('video-' + n), sourceUrl: `https://www.admiranext.com/tiktok/media/pkg-${'a'.repeat(20)}/${String(n).repeat(64)}` });
  const { datos: { id } } = await llamar(env, '/stock/publish', { headers, body: body(1) });
  const otra = await llamar(env, '/stock/publish', { headers, body: body(2) });
  assert.equal(otra.datos.id, id);
  assert.equal(otra.datos.replaced, true);
  assert.deepEqual((await meta(env, id)).subidoPor, { tipo: 'servicio', sitio: 'admiranext.com' });
}));

test('las publicaciones del propio Worker quedan a nombre del servicio o de quien lo pidió', () => {
  assert.deepEqual(autorPublico(escritorInterno('telegram')), { tipo: 'interno', sitio: null });
  assert.deepEqual(escritorInterno('icqgram', { tipo: 'persona', quien: 'a@b.com', sitio: 'admira.live' }), { tipo: 'persona', quien: 'a@b.com', sitio: 'admira.live', por: 'icqgram' });
  assert.equal(autorPublico(null), null);
  const antigua = { id: 'x' };
  assert.equal(metaTrasCambio(antigua, null), antigua, 'una pieza anterior no gana campos');
});

test('llamar al publicador sin decir quién no identifica a nadie', conRed(async () => {
  const env = entorno();
  const r = await stockPublishHandler(new Request(API + '/stock/publish', { method: 'POST', body: JSON.stringify(pieza(8)) }), env, { waitUntil() {} });
  assert.equal((await meta(env, (await r.json()).id)).subidoPor, null);
}));

test('X-Auth-Probe comprueba la credencial sin escribir', conRed(async () => {
  const env = entorno({ STOCK_ESCRITURA_EXIGIR: 'ninguno' }), sonda = { 'X-Auth-Probe': '1' };
  assert.deepEqual(await llamar(env, '/stock/publish', { headers: { ...FLOTA, ...sonda }, body: pieza(9) }), { status: 200, datos: { ok: true, tipo: 'flota' } });
  assert.equal((await llamar(env, '/stock/publish', { headers: sonda, body: pieza(9) })).status, 401);
  assert.equal((await llamar(env, '/stock/abc-1/tags', { headers: sonda, body: { tags: [] } })).status, 401);
  assert.equal(env.STOCK_BUCKET.map.size, 0);
  assert.equal(env.SIGNAGE_KV.map.size, 0);
}));

test('el informe separa a quien escribe con credencial y sin ella, sin IP ni correos', conRed(async () => {
  const env = entorno({ STOCK_ESCRITURA_EXIGIR: 'ninguno' });
  const script = { 'User-Agent': 'python-requests/2.32.3', 'CF-Connecting-IP': '203.0.113.9' };
  await llamar(env, '/stock/publish', { headers: script, body: pieza(10) });
  await llamar(env, '/stock/publish', { headers: script, body: pieza(11) });
  await llamar(env, '/stock/publish', { headers: PERSONA, body: pieza(12) });
  await llamar(env, '/stock/upload/init', { headers: { 'X-Fleet-Key': 'mal' }, body: { mime: 'image/png', size: 9 } });
  const { datos } = await llamar(env, '/stock/escritores?dias=2', { method: 'GET', headers: FLOTA });
  assert.deepEqual(datos.exige, []);
  assert.deepEqual(datos.sinCredencial.map(f => [f.grupo, f.credencial, f.programa, f.motor, f.dias]).sort(), [['publicar', 'ninguna', 'python-requests', 'adaptador', 1], ['subir', 'no-valida', 'sin-user-agent', '', 1]]);
  assert.deepEqual(datos.conCredencial.map(f => [f.credencial, f.origen, f.quien]), [['persona', 'admira.studio', null]]);
  const guardado = [...env.SIGNAGE_KV.map].filter(([k]) => k.startsWith('stock:escritores:'));
  assert.ok(!/203\.0\.113|ana@/i.test(JSON.stringify(guardado)));
}));

test('el registro tiene tope: cambiar de programa en cada petición no llena KV', async () => {
  _olvidarVistas();
  const env = { SIGNAGE_KV: new KV() }, aviso = console.warn;
  console.warn = () => {};
  try {
    for (let i = 0; i < 400; i++) await registrarEscritura(env, { req: new Request(API, { headers: { 'User-Agent': `bot${i}/1` } }), grupo: 'publicar', escritor: null });
  } finally { console.warn = aviso; }
  assert.equal(env.SIGNAGE_KV.map.size, 200);
  assert.equal((await informeEscrituras(env, 1)).sinCredencial.length, 200);
  _olvidarVistas();
});

test('agrupa los programas por nombre', () => {
  assert.equal(programaDe('Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'), 'navegador');
  assert.equal(programaDe('Mozilla/5.0 (compatible; PixeriaAdaptador/1.0)'), 'PixeriaAdaptador');
  assert.equal(programaDe('curl/8.7.1'), 'curl');
  assert.equal(programaDe(''), 'sin-user-agent');
});

test('borrar una pieza borra también su registro', conRed(async () => {
  const env = entorno({ NOTIFY_KEY: 'n1' });
  const { datos: { id } } = await llamar(env, '/stock/publish', { headers: FLOTA, body: pieza(13) });
  assert.ok(env.SIGNAGE_KV.map.has(`stock:autor:${id}`));
  assert.equal((await llamar(env, `/stock/${id}`, { method: 'DELETE', headers: { 'X-Notify-Key': 'n1' } })).status, 200);
  assert.ok(!env.SIGNAGE_KV.map.has(`stock:autor:${id}`));
}));
