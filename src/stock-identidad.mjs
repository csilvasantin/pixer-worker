// Quién escribe en el Stock (19-dic-2026). Ver docs/stock-identidad.md.
//
// Toda escritura se identifica con una credencial que YA existe (no hay secretos nuevos):
//   · persona   → token de sesión de 15 min que firma cada web (/auth/api-token), en Authorization: Bearer
//   · agente    → clave por persona y equipo de la flota, en X-Fleet-Key, o la sesión de agente de una web
//   · servicio  → X-AdmiraNeXT-Ingest, el carril de admiranext
//   · flota     → clave compartida de la flota
//   · interno   → el propio Worker (Telegram, cápsulas, clips), sin pasar por la puerta
//
// Qué grupos de rutas exigen credencial lo dice STOCK_ESCRITURA_EXIGIR, que se configura fuera del repositorio
// (`wrangler secret put`): una lista de GRUPOS, "todo" o "ninguno".
//
// Lo que se guarda:
//   · meta.subidoPor = {tipo, sitio}: PÚBLICO (los metas y el índice se sirven en abierto). Solo dice que la
//     pieza entró identificada y que nadie la ha cambiado después sin identificarse. Nunca lleva nombres ni correos.
//   · KV stock:autor:<id> y stock:cambios:<id>: PRIVADO. Quién la subió y quién la ha cambiado después. Se lee
//     con GET /stock/autor/<id>.

import { authorizePaidGeneration } from './paid-auth.mjs';
import { secretoIgual } from './pedido-url.mjs';

export const GRUPOS = ['publicar', 'subir', 'editar', 'sustituir', 'derivar'];
export const ESCRITOR_FLOTA = { tipo: 'flota', quien: 'flota', sitio: null };
const CORREO_AGENTES = 'agentes@silicio.admiranext.com';

// Dos claves, no una: KV puede devolver una lectura atrasada, y así un cambio de etiquetas nunca pisa el alta.
const ALTA_PREFIJO = 'stock:autor:';
const CAMBIOS_PREFIJO = 'stock:cambios:';
const AVISO_PREFIJO = 'stock:escritores:';
const AVISO_TTL_S = 45 * 24 * 3600;
const AVISO_CADA_MS = 10 * 60 * 1000;
const AVISO_CLASES_MAX = 200;   // por isolate y día: variar el User-Agent no puede vaciar el cupo de KV
const CAMBIOS_MAX = 20;

// Grupo de una ruta que escribe en el Stock, o null si esta puerta no la cubre. No están aquí:
//  · /stock/upload/{part,complete,abort}: solo sirven con el uploadId que entrega /init, que sí está cubierta.
//  · las que ya tenían clave: interactive, poster, reindex, recategorize, pedido, PATCH meta, DELETE, capsula PUT.
//  · rating y track: votos y contadores anónimos a propósito; no tocan etiquetas, textos ni ficheros.
export function grupoEscritura(metodo, ruta) {
  if (String(metodo || '').toUpperCase() !== 'POST') return null;
  const p = String(ruta || '');
  if (p === '/stock/publish') return 'publicar';
  if (p === '/stock/upload/init') return 'subir';
  if (p === '/stock/reasset') return 'sustituir';
  if (/^\/stock\/[^/]+\/tags$/.test(p)) return 'editar';
  if (['/hilomusical/push', '/segmentado/generate', '/stock/site-capsule', '/capsula/url/encargar'].includes(p)) return 'derivar';
  return null;
}

// Cuando todos los que escriben manden su credencial, esto pasa a 'todo'.
const EXIGIR_POR_DEFECTO = 'ninguno';

// Una errata no puede dejar una puerta abierta sin que nadie se entere: un valor que no se entiende cuenta como 'todo'.
export function exigeCredencial(env, grupo) {
  const palabras = String((env && env.STOCK_ESCRITURA_EXIGIR) || EXIGIR_POR_DEFECTO).toLowerCase().split(/[\s,;]+/).filter(Boolean);
  if (palabras.length === 1 && palabras[0] === 'ninguno') return false;
  return palabras.includes(grupo) || !palabras.every(p => GRUPOS.includes(p));
}

const presentaCredencial = req => ['X-AdmiraNeXT-Ingest', 'X-Fleet-Key', 'X-Notify-Key', 'Authorization'].some(h => req.headers.get(h));

const sitioDe = req => {
  try { return new URL(req.headers.get('Origin') || '').hostname.replace(/^www\./, '').slice(0, 80); } catch { return ''; }
};

// admira.tv firma con su propia clave y comprueba sus tokens, como las demás webs. Va aquí y no en paid-auth.mjs
// porque identificarse en el Stock no da derecho a generar pagando.
async function correoDeAdmiraTv(req, fetchImpl) {
  const token = (/^Bearer\s+(\S+)$/i.exec(req.headers.get('Authorization') || '') || [])[1];
  if (!token || token.length > 4096 || sitioDe(req) !== 'admira.tv') return '';
  try {
    const r = await fetchImpl('https://admira.tv/auth/verify', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }), signal: AbortSignal.timeout(10000),
    });
    const d = await r.json();
    return r.ok && d.ok ? String(d.email || '') : '';
  } catch { return ''; }
}

// {tipo, quien, sitio} o null. Lanza solo si lo hace la verificación remota, que ya se traga sus errores.
export async function identificarEscritor(req, env, fetchImpl = fetch) {
  const ingest = req.headers.get('X-AdmiraNeXT-Ingest') || '';
  if (ingest && env && env.ADMIRANEXT_INGEST_TOKEN && await secretoIgual(ingest, env.ADMIRANEXT_INGEST_TOKEN)) {
    return { tipo: 'servicio', quien: 'admiranext', sitio: 'admiranext.com' };
  }
  const auth = await authorizePaidGeneration(req, env, fetchImpl);
  if (auth.via === 'fleet') return ESCRITOR_FLOTA;
  if (auth.via === 'fleet-hmac') return { tipo: 'agente', quien: `${auth.persona}|${auth.equipo}`, sitio: null };
  const correo = String(auth.ok ? auth.email || '' : await correoDeAdmiraTv(req, fetchImpl)).trim().toLowerCase();
  if (!correo) return null;
  const sitio = sitioDe(req) || null;
  if (correo === CORREO_AGENTES) return { tipo: 'agente', quien: correo, sitio };
  return { tipo: 'persona', quien: correo, sitio };
}

// El propio Worker publica (bot de Telegram, cápsulas, clips…). `detras` es quien lo pidió, si se sabe.
export function escritorInterno(servicio, detras = null) {
  return detras && detras.quien ? { ...detras, por: servicio } : { tipo: 'interno', quien: servicio, sitio: null };
}

export const autorPublico = escritor => (escritor ? { tipo: escritor.tipo, sitio: escritor.sitio || null } : null);

const autorPrivado = (escritor, at) => ({
  tipo: escritor ? escritor.tipo : 'sin-credencial', quien: escritor ? escritor.quien : null,
  sitio: (escritor && escritor.sitio) || null, ...(escritor && escritor.por ? { por: escritor.por } : {}), at,
});

// KV_WRITES_OFF es el cortacircuitos de la casa: con él puesto tampoco se escribe esto.
const kvEscribible = env => !!env.SIGNAGE_KV && String(env.KV_WRITES_OFF || '') !== '1';
const leerJson = async (env, clave) => { try { return JSON.parse(await env.SIGNAGE_KV.get(clave) || 'null'); } catch { return null; } };

// Alta de una pieza, o fichero nuevo en una que ya estaba.
export async function guardarAlta(env, id, escritor, at = new Date().toISOString()) {
  if (kvEscribible(env) && id) await env.SIGNAGE_KV.put(ALTA_PREFIJO + id, JSON.stringify(autorPrivado(escritor, at)));
}

// Cambio de etiquetas o de ficha: se guardan los últimos CAMBIOS_MAX.
export async function guardarCambio(env, id, accion, escritor, at = new Date().toISOString()) {
  if (!kvEscribible(env) || !id) return;
  const cambios = [...((await leerJson(env, CAMBIOS_PREFIJO + id)) || []), { accion, ...autorPrivado(escritor, at) }];
  await env.SIGNAGE_KV.put(CAMBIOS_PREFIJO + id, JSON.stringify(cambios.slice(-CAMBIOS_MAX)));
}

// alta:null = pieza anterior a este registro.
export async function leerAutor(env, id) {
  const [alta, cambios] = await Promise.all([leerJson(env, ALTA_PREFIJO + id), leerJson(env, CAMBIOS_PREFIJO + id)]);
  return { alta, cambios: cambios || [] };
}

export async function olvidarAutor(env, id) {
  if (kvEscribible(env)) await Promise.all([env.SIGNAGE_KV.delete(ALTA_PREFIJO + id), env.SIGNAGE_KV.delete(CAMBIOS_PREFIJO + id)]);
}

// Un cambio sin credencial quita la marca pública de la pieza; uno identificado la deja como estaba.
export function metaTrasCambio(meta, escritor) {
  return escritor || !meta.subidoPor ? meta : { ...meta, subidoPor: null };
}

// ─── Registro de quién escribe, con y sin credencial ─────────────────────────────────────────────
// Sirve para saber a quién se rompería antes de exigir. Se agrupa por clase de cliente: una entrada por
// grupo, origen, programa, motor y red al día. No se guardan IP ni el contenido de la petición.

const vistas = new Map();   // clase → última escritura en KV de este isolate

// «python-requests/2.32.3» → «python-requests»; un navegador → «navegador».
export function programaDe(ua) {
  const s = String(ua || '').trim();
  if (!s) return 'sin-user-agent';
  const propio = /\(compatible;\s*([A-Za-z0-9._-]{2,40})/.exec(s);
  if (propio) return propio[1];
  if (/^Mozilla\/5\.0 .*(Chrome|Safari|Firefox|Gecko)\//.test(s)) return 'navegador';
  return s.split(/[\s/(]/)[0].replace(/[^A-Za-z0-9._-]/g, '').slice(0, 40) || 'otro';
}

export async function registrarEscritura(env, { req, grupo, escritor, motor = '', rechazada = false }, ahora = Date.now()) {
  const dia = new Date(ahora).toISOString().slice(0, 10);
  const clase = {
    grupo, credencial: escritor ? escritor.tipo : presentaCredencial(req) ? 'no-valida' : 'ninguna', rechazada,
    quien: escritor && escritor.tipo !== 'persona' ? escritor.quien : null,   // de las personas basta el tipo
    origen: sitioDe(req) || 'sin-origen', programa: programaDe(req.headers.get('User-Agent')),
    motor: String(motor || '').slice(0, 60), red: String((req.cf && req.cf.asOrganization) || '').slice(0, 60),
  };
  if (!escritor) console.warn(JSON.stringify({ message: 'stock-escritura-sin-credencial', ...clase }));
  if (!kvEscribible(env)) return;
  const clave = `${dia}:${JSON.stringify(clase)}`;
  if (ahora - (vistas.get(clave) || 0) < AVISO_CADA_MS) return;
  for (const k of vistas.keys()) if (!k.startsWith(dia)) vistas.delete(k);
  if (!vistas.has(clave) && vistas.size >= AVISO_CLASES_MAX) return;
  vistas.set(clave, ahora);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(clave)));
  const huella = Array.from(digest.slice(0, 8)).map(b => b.toString(16).padStart(2, '0')).join('');
  await env.SIGNAGE_KV.put(`${AVISO_PREFIJO}${dia}:${huella}`, JSON.stringify({ ...clase, ultima: new Date(ahora).toISOString() }), { expirationTtl: AVISO_TTL_S });
}

export async function informeEscrituras(env, dias = 14, ahora = Date.now()) {
  const clases = new Map();
  for (let d = 0; d < dias; d++) {
    const dia = new Date(ahora - d * 86400000).toISOString().slice(0, 10);
    let cursor;
    do {
      const pagina = await env.SIGNAGE_KV.list({ prefix: `${AVISO_PREFIJO}${dia}:`, limit: 1000, cursor });
      const filas = await Promise.all((pagina.keys || []).map(k => env.SIGNAGE_KV.get(k.name)));
      for (const fila of filas) {
        let f; try { f = JSON.parse(fila || 'null'); } catch { f = null; }
        if (!f) continue;
        const { ultima, ...clase } = f, clave = JSON.stringify(clase), previa = clases.get(clave);
        clases.set(clave, { ...clase, dias: (previa ? previa.dias : 0) + 1, ultima: previa && previa.ultima > ultima ? previa.ultima : ultima });
      }
      cursor = pagina.list_complete === false ? pagina.cursor : undefined;
    } while (cursor);
  }
  const filas = [...clases.values()].sort((a, b) => String(b.ultima).localeCompare(String(a.ultima)));
  const identificada = f => !['ninguna', 'no-valida'].includes(f.credencial);
  return { sinCredencial: filas.filter(f => !identificada(f)), conCredencial: filas.filter(identificada) };
}

// Solo máquinas de la casa: el registro lleva correos y una persona con sesión puede ser de un cliente.
export const puedeVerAutores = escritor => !!escritor && ['servicio', 'agente', 'flota'].includes(escritor.tipo);

export function _olvidarVistas() { vistas.clear(); }   // solo para las pruebas
