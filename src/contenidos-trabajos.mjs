// Trabajos del botón derecho de Contenidos. Estado inmediato y coherente en R2 privado.
// El coordinador serializa deduplicación y cambios; cada trabajo de IA tiene su propia alarma.
import { createGraphicVersion, resolveContent, contentReference, linkContent, imageSize } from './ideaia-version.mjs';
import { toBase64 } from './ideaia-pdf.mjs';
import { upsertStockIndex, STOCK_INDEX_KEY } from './stock-index.mjs';
import { siguienteNum, etiquetasHonestas, NUM_KV_KEY } from './stock-via1.mjs';
import { withPrivateStorage } from './private-storage.mjs';

const ROOT = 'private/contenidos-trabajos/';
const BASE = 'https://stock.admira.store';
const enc = new TextEncoder();
const JOB = /^(fmt|ver|ani)-[A-Za-z0-9_-]{3,120}$/;
const PIEZA = /^[A-Za-z0-9_.:-]{3,160}$/;
const now = () => new Date().toISOString();
const short = (e, n = 240) => String(e?.message || e || 'error').replace(/\s+/g, ' ').slice(0, n);
const finalizado = j => j && (j.estado === 'hecha' || j.estado === 'error');
const activo = j => j && !finalizado(j);

export const PASOS = {
  cola: [0, 'En cola'],
  analizando: [10, 'Analizando original'],
  estilo: [25, 'Eligiendo estilo'],
  generando: [40, 'Generando'],
  subiendo: [80, 'Subiendo a Stock'],
  enlazando: [90, 'Enlazando a la idea'],
  listo: [100, 'Listo'],
};
const ESTIMADOS = { transformar: 30, version: 60, animacion: 180 };

const response = (o, status = 200) => Response.json(o, {
  status, headers: { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow, noarchive' },
});
async function get(bucket, key) { const o = await bucket.get(key); return o ? o.json() : null; }
async function put(bucket, key, value) {
  return bucket.put(key, JSON.stringify(value), { httpMetadata: { contentType: 'application/json', cacheControl: 'private, no-store' } });
}
async function hash(data) {
  const bytes = typeof data === 'string' ? enc.encode(data) : data;
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2, '0')).join('');
}
export async function animationId(sourceId) { return 'animacion-' + (await hash(sourceId)).slice(0, 24); }

export async function firmaContenidos(secret, tiempo, ruta, body) {
  const root = await crypto.subtle.importKey('raw', enc.encode(String(secret)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const derived = await crypto.subtle.sign('HMAC', root, enc.encode('admira-contenidos-trabajos-v1'));
  const key = await crypto.subtle.importKey('raw', derived, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const bytes = typeof body === 'string' ? enc.encode(body) : new Uint8Array(body);
  const prefix = enc.encode(tiempo + '\n' + ruta + '\n');
  const all = new Uint8Array(prefix.length + bytes.length);
  all.set(prefix); all.set(bytes, prefix.length);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', key, all))].map(b => b.toString(16).padStart(2, '0')).join('');
}

function igual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

function stub(env, name) {
  if (!env.CONTENIDOS_TRABAJOS) throw new Error('servicio de trabajos no configurado');
  return env.CONTENIDOS_TRABAJOS.get(env.CONTENIDOS_TRABAJOS.idFromName(name));
}
async function interno(env, name, ruta, body) {
  const r = await stub(env, name).fetch('https://contenidos' + ruta, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}),
  });
  return r;
}
export async function coordinar(env, body) {
  const r = await interno(env, 'coordinador', '/coordinador', body);
  return await r.json();
}

export function publico(j) {
  if (!j) return null;
  const { proveedorId, proveedoresProbados, ...out } = j;
  return out;
}

function textoPaso(j) {
  if (j.paso === 'estilo') return 'Eligiendo estilo: ' + (j.estiloNombre || 'automático');
  if (j.paso === 'generando') return j.op === 'transformar' ? 'Generando el nuevo formato' : j.op === 'animacion' ? (j.clipIA ? 'Generando vídeo · montaje final de 15 s' : 'Generando vídeo') : 'Generando imagen';
  return (PASOS[j.paso] || PASOS.cola)[1];
}

function cambiarPaso(j, paso, extra = {}) {
  const def = PASOS[paso];
  if (!def) throw new Error('paso no válido');
  const next = { ...j, ...extra, paso, actualizado: now() };
  const pct = Number(extra.progreso);
  next.progreso = Math.max(Number(j.progreso) || 0, Number.isFinite(pct) && extra.progreso != null ? Math.min(100, pct) : def[0]);
  if (paso !== 'listo') {
    if (next.estado !== 'error') next.estado = paso === 'cola' ? 'pendiente' : 'procesando';
    next.progreso = Math.min(99, next.progreso);
  }
  if (paso !== 'cola' && !next.iniciado) next.iniciado = now();
  next.texto = textoPaso(next);
  const hist = Array.isArray(j.historial) ? j.historial.slice() : [];
  if (!hist.length || hist[hist.length - 1].paso !== paso) hist.push({ paso, texto: next.texto, fecha: now() });
  next.historial = hist.slice(-20);
  return next;
}

function claveDedup(j) {
  if (j.op === 'transformar') return 'transformar:' + j.pieza + ':' + j.formato + ':' + j.modo;
  return j.op + ':' + j.pieza;
}

export function mp4Info(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out = { width: 0, height: 0, duration: 0, valid: false };
  function walk(start, end, depth) {
    let p = start;
    while (p + 8 <= end) {
      let size = v.getUint32(p);
      const type = String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7]);
      let head = 8;
      if (size === 1) {
        if (p + 16 > end) break;
        size = Number(v.getBigUint64(p + 8)); head = 16;
      } else if (size === 0) size = end - p;
      if (size < head || p + size > end) break;
      const d = p + head;
      if (type === 'ftyp') out.valid = true;
      if ((type === 'moov' || type === 'trak') && depth < 4) walk(d, p + size, depth + 1);
      if (type === 'mvhd' && size >= head + 32) {
        const ver = b[d];
        const ts = ver === 1 ? v.getUint32(d + 20) : v.getUint32(d + 12);
        const du = ver === 1 ? Number(v.getBigUint64(d + 24)) : v.getUint32(d + 16);
        if (ts) out.duration = du / ts;
      }
      if (type === 'tkhd' && size >= head + 8) {
        const w = v.getUint32(p + size - 8) / 65536;
        const h = v.getUint32(p + size - 4) / 65536;
        if (w * h > out.width * out.height) { out.width = Math.round(w); out.height = Math.round(h); }
      }
      p += size;
    }
  }
  walk(0, b.length, 0);
  return out;
}

function fromBase64(s) {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function b64url(bytes) {
  return toBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function vertexAuth(env) {
  if (!env.GCP_SA_KEY) throw new Error('Vertex no configurado');
  const sa = JSON.parse(env.GCP_SA_KEY);
  const t = Math.floor(Date.now() / 1000);
  const input = b64url(enc.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: sa.private_key_id }))) + '.' +
    b64url(enc.encode(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/cloud-platform', aud: 'https://oauth2.googleapis.com/token', iat: t, exp: t + 3600 })));
  const pem = String(sa.private_key || '').replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const key = await crypto.subtle.importKey('pkcs8', fromBase64(pem), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(input));
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=' + encodeURIComponent(input + '.' + b64url(new Uint8Array(sig))),
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new Error('Vertex autenticación ' + r.status);
  const d = await r.json();
  return { token: d.access_token, base: 'https://us-central1-aiplatform.googleapis.com/v1/projects/' + encodeURIComponent(sa.project_id) + '/locations/us-central1/publishers/google/models/veo-3.1-fast-generate-001' };
}

async function errorHttp(r, name) {
  let d = '';
  try { d = await r.text(); } catch {}
  let detail = '';
  try {
    const j = JSON.parse(d);
    detail = typeof j.error === 'string' ? j.error : (j.error?.message || j.message || j.code || '');
  } catch {}
  return new Error(name + ' ' + r.status + (detail ? ': ' + short(detail, 140) : ''));
}

function aspecto(source) {
  const w = Number(source.ancho || source.width), h = Number(source.alto || source.height);
  if (w && h) {
    const ratio = w / h;
    const opciones = [['9:16', 9 / 16], ['2:3', 2 / 3], ['3:4', 3 / 4], ['1:1', 1], ['4:3', 4 / 3], ['3:2', 3 / 2], ['16:9', 16 / 9], ['21:9', 21 / 9]];
    return opciones.sort((a, b) => Math.abs(Math.log(a[1] / ratio)) - Math.abs(Math.log(b[1] / ratio)))[0][0];
  }
  return source.orientacion === 'horizontal' ? '16:9' : '9:16';
}

async function siguienteNumero(env) {
  const doc = await get(env.STOCK_BUCKET, STOCK_INDEX_KEY);
  const items = Array.isArray(doc) ? doc : (doc?.items || []);
  let last = null;
  try { last = env.SIGNAGE_KV ? await env.SIGNAGE_KV.get(NUM_KV_KEY) : null; } catch {}
  const num = siguienteNum(items, last);
  try { if (env.SIGNAGE_KV) await env.SIGNAGE_KV.put(NUM_KV_KEY, String(num)); } catch {}
  return num;
}

function elemento(meta, sourceId) {
  const ms = Date.parse(meta.createdAt || '') || Date.now();
  const dia = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms);
  const hora = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ms);
  const video = meta.type === 'video';
  return {
    id: meta.id, num: Number(meta.num) || 0, titulo: String(meta.title || meta.id).slice(0, 200),
    clase: meta.motor === 'ideaia-version' ? 'version' : meta.motor === 'adaptador' ? 'adaptacion' : 'creado',
    medio: video ? 'video' : 'imagen', tipo: video ? 'video' : 'image', motor: meta.motor || '',
    dia, hora, ms,
    url: BASE + '/' + (meta.assetKey || 'stock/' + meta.id + '/asset.' + (video ? 'mp4' : 'jpg')),
    poster: video && meta.poster ? (String(meta.poster).startsWith('https://') ? meta.poster : BASE + '/' + meta.poster) : '',
    stock: 'https://www.admira.studio/stock.html?highlight=' + encodeURIComponent(meta.id),
    origen: sourceId, idea: Number(meta.ideaPieza) || 0,
  };
}

async function resultadoMeta(env, j, meta) {
  if (meta.privado) return {
    resultado: meta.id, num: meta.num || null, privado: true, miniatura: null,
    ancho: meta.ancho || null, alto: meta.alto || null, elemento: null,
  };
  const e = elemento(meta, j.pieza);
  let miniatura = e.medio === 'imagen' ? e.url : e.poster || j.miniatura || null;
  if (e.medio === 'video' && !e.poster && await env.STOCK_BUCKET.head('stock/' + meta.id + '/poster.jpg')) {
    e.poster = BASE + '/stock/' + meta.id + '/poster.jpg';
    miniatura = e.poster;
  }
  return { resultado: meta.id, num: meta.num || null, ancho: meta.ancho || null, alto: meta.alto || null, duracion: meta.durationSeconds || null, elemento: e, miniatura };
}

const PROMPT = 'Bring this image to life as a continuous cinematic shot. The characters and objects visibly move naturally within the scene, while the camera moves gently. Preserve the original composition, characters, objects and all existing text throughout the shot. Keep the original orientation and framing. No new text, no speech, no scene cuts.';
const ORDEN = ['xai', 'cloudflare', 'vertex'];

export class ContenidosTrabajos {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = withPrivateStorage(env);
    this.cola = Promise.resolve();
    this.corriendo = false;
  }

  serial(fn) {
    const p = this.cola.then(fn, fn);
    this.cola = p.catch(() => {});
    return p;
  }
  key(id) { return ROOT + 'job/' + id + '.json'; }
  leer(id) { return JOB.test(String(id || '')) ? get(this.env.STOCK_BUCKET, this.key(id)) : Promise.resolve(null); }

  async guardar(j) {
    j.actualizado = j.actualizado || now();
    await put(this.env.STOCK_BUCKET, this.key(j.job), j);
    return j;
  }

  async indice() {
    const x = await this.ctx.storage.get('trabajos');
    if (x && Array.isArray(x)) return x;
    // Recuperación del índice si se reconstruye el coordinador.
    const list = await get(this.env.STOCK_BUCKET, ROOT + 'indice.json');
    return Array.isArray(list) ? list : [];
  }
  async guardarIndice(lista) {
    // Conserva todos los activos y los 150 terminados más recientes.
    let terminados = 0;
    const out = [];
    for (const x of lista) {
      if (x.estado === 'hecha' || x.estado === 'error') { terminados++; if (terminados > 150) continue; }
      out.push(x);
    }
    await this.ctx.storage.put('trabajos', out);
  }

  async persist(j) {
    await this.guardar(j);
    const lista = await this.indice();
    const prev = lista.findIndex(x => x.job === j.job);
    const item = { job: j.job, op: j.op, estado: j.estado, mac: Boolean(j.mac && activo(j)), creado: j.creado };
    if (prev < 0) lista.unshift(item); else lista[prev] = item;
    await this.guardarIndice(lista);
    return j;
  }

  async fetch(req) {
    try {
      const path = new URL(req.url).pathname;
      if (path === '/programar') {
        const b = await req.json();
        await this.ctx.storage.put('job', b.job);
        const actual = await this.ctx.storage.getAlarm();
        if (!this.corriendo) await this.ctx.storage.setAlarm(Date.now() + (Number(b.ms) || 1));
        else if (!actual) await this.ctx.storage.setAlarm(Date.now() + 10 * 60 * 1000);
        return response({ ok: true });
      }
      if (path === '/archivo') {
        // Subida de la animación alternativa generada en Mac Studio.
        const u = new URL(req.url);
        const id = u.searchParams.get('job') || '';
        const bytes = new Uint8Array(await req.arrayBuffer());
        return await this.serial(async () => {
          const j = await this.leer(id);
          if (!j || j.op !== 'animacion') return response({ ok: false, error: 'trabajo no encontrado' }, 404);
          if (j.estado === 'hecha') return response({ ok: true, trabajo: publico(j) });
          if (!j.mac || j.estado !== 'procesando' || j.procesadorId !== u.searchParams.get('procesador'))
            return response({ ok: false, error: 'trabajo no asignado a este procesador' }, 409);
          const info = mp4Info(bytes);
          if (!info.valid || bytes.length > 20 * 1024 * 1024) return response({ ok: false, error: 'vídeo no válido' }, 400);
          try {
            const ctx = await resolveContent(this.env, j.pieza);
            if (!ctx || ctx.privado) throw new Error('la pieza original no está disponible para animarla');
            if (Math.abs(info.duration - 15) > 0.05) throw new Error('el vídeo final debe durar exactamente 15 segundos');
            const ref = await contentReference(this.env, ctx.source);
            const real = ref ? imageSize(ref.bytes) : null;
            const sw = Number(real?.width || ctx.source.ancho || ctx.source.width);
            const sh = Number(real?.height || ctx.source.alto || ctx.source.height);
            if (sw && sh && Math.abs(Math.log((info.width / info.height) / (sw / sh))) > 0.035)
              throw new Error('el vídeo final no conserva la proporción de la imagen original');
            const n = await this.persist(cambiarPaso(j, 'subiendo'));
            const ia = j.clipIA ? { proveedor: j.proveedorIA || 'xai', modelo: j.modeloIA || 'grok-imagine-video' } : { proveedor: 'ffmpeg', modelo: 'ffmpeg-ken-burns' };
            const meta = await this.publicarAnimacion(n, ctx, bytes, { ...ia, poster: ref });
            const final = await this.terminarEnlazando(n, meta);
            await this.env.STOCK_BUCKET.delete(ROOT + 'clip/' + id + '.mp4').catch(() => {});
            return response({ ok: true, trabajo: publico(final) });
          } catch (e) {
            const cur = await this.leer(id);
            await this.fallo(cur || j, e);
            return response({ ok: false, error: short(e) }, 500);
          }
        });
      }
      if (path !== '/coordinador') return response({ ok: false, error: 'ruta' }, 404);
      const b = await req.json();
      return await this.serial(async () => {
        const r = await this.accion(b);
        return response(r, r.status || 200);
      });
    } catch (e) {
      return response({ ok: false, error: short(e) }, 500);
    }
  }

  dedupKey(j) { return ROOT + 'dedup/' + encodeURIComponent(claveDedup(j)).replace(/%/g, '_') + '.json'; }

  async programar(id, ms = 1) {
    const r = await interno(this.env, 'job:' + id, '/programar', { job: id, ms });
    if (!r.ok) throw new Error('no se pudo iniciar el trabajo');
  }

  async iniciar(j) {
    await this.persist(j);
    if (j.op !== 'transformar') await this.programar(j.job);
    return j;
  }

  async accion(b) {
    const env = this.env;
    if (b.accion === 'crear') {
      const input = b.trabajo || {};
      const id = String(input.job || '');
      if (!JOB.test(id) || !PIEZA.test(String(input.pieza || '')) || !['version', 'animacion', 'transformar'].includes(input.op))
        return { ok: false, error: 'trabajo no válido', status: 400 };
      const same = await this.leer(id);
      if (same) {
        if (same.op !== 'transformar' && same.estado === 'pendiente') await this.programar(same.job);
        return { ok: true, trabajo: publico(same), reutilizado: true };
      }
      const dedup = this.dedupKey(input);
      const previous = await get(env.STOCK_BUCKET, dedup);
      const prev = previous?.job ? await this.leer(previous.job) : null;
      if (prev && (activo(prev) || (input.op !== 'version' && prev.estado === 'hecha'))) {
        if (prev.op !== 'transformar' && prev.estado === 'pendiente') await this.programar(prev.job);
        return { ok: true, trabajo: publico(prev), reutilizado: true };
      }
      const fecha = input.creado && Number.isFinite(Date.parse(input.creado)) ? input.creado : now();
      const j = {
        job: id, op: input.op, pieza: String(input.pieza), estado: 'pendiente',
        paso: 'cola', texto: 'En cola', progreso: 0, creado: fecha, actualizado: now(),
        estimadoSegundos: ESTIMADOS[input.op], intento: 1,
        procesador: input.op === 'transformar' ? 'Mac Studio' : 'Pixer · Cloudflare',
        mac: input.op === 'transformar',
        historial: [{ paso: 'cola', texto: 'En cola', fecha }],
      };
      if (input.op === 'transformar') {
        j.formato = String(input.formato || ''); j.modo = String(input.modo || 'fondo');
        j.procesadorId = null;
      }
      await this.persist(j);
      await put(env.STOCK_BUCKET, dedup, { job: id });
      if (j.op !== 'transformar') await this.programar(id);
      return { ok: true, trabajo: publico(j), inicioInmediato: true };
    }

    if (b.accion === 'leer') {
      const j = await this.leer(b.job);
      return j ? { ok: true, trabajo: publico(j) } : { ok: false, error: 'trabajo no encontrado', status: 404 };
    }
    if (b.accion === 'interno') {
      const j = await this.leer(b.job);
      return j ? { ok: true, trabajo: j } : { ok: false, error: 'trabajo no encontrado', status: 404 };
    }
    if (b.accion === 'lista' || b.accion === 'mac' || b.accion === 'recuperar') {
      const lista = await this.indice();
      const out = [];
      for (const x of lista) {
        if (b.accion === 'mac' && !x.mac) continue;
        if (b.accion === 'recuperar' && (x.estado === 'hecha' || x.estado === 'error')) continue;
        const j = await this.leer(x.job);
        if (!j) continue;
        if (b.accion === 'mac') {
          if (j.mac && (j.estado === 'pendiente' || (j.estado === 'procesando' && j.procesadorId === b.procesador)))
            out.push({ job: j.job, op: j.op, pieza: j.pieza, formato: j.formato, modo: j.modo, estado: j.estado, creado: j.creado, procesador: j.procesadorId || null, central: true, intento: j.intento, clipIA: Boolean(j.clipIA), proveedorIA: j.proveedorIA || null });
        } else if (b.accion === 'recuperar') {
          if (j.mac) {
            if (Date.now() - Date.parse(j.actualizado || j.creado) > 30 * 60 * 1000 && j.estado === 'pendiente')
              await this.fallo(j, 'Mac Studio no ha recogido el trabajo en 30 minutos. Comprueba que el servicio esté activo y pulsa Reintentar.');
          } else if (Date.now() - Date.parse(j.actualizado || j.creado) > 12 * 60 * 1000) {
            await this.programar(j.job);
          }
        } else {
          out.push(publico(j));
          if (out.length >= 30) break;
        }
      }
      return { ok: true, trabajos: out };
    }

    if (b.accion === 'actualizar') {
      const j = await this.leer(b.job);
      if (!j) return { ok: false, error: 'trabajo no encontrado', status: 404 };
      const patch = { ...(b.patch || {}) };
      delete patch.job;
      let n;
      if (b.paso) n = cambiarPaso(j, b.paso, patch);
      else n = { ...j, ...patch, actualizado: now() };
      await this.persist(n);
      return { ok: true, trabajo: n };
    }

    if (b.accion === 'reintentar') {
      const j = await this.leer(b.job);
      if (!j) return { ok: false, error: 'trabajo no encontrado', status: 404 };
      if (j.estado !== 'error') return { ok: true, trabajo: publico(j), reutilizado: true };
      const dedup = this.dedupKey(j);
      const d = await get(env.STOCK_BUCKET, dedup);
      if (d?.job && d.job !== j.job) {
        const other = await this.leer(d.job);
        if (other && activo(other)) return { ok: true, trabajo: publico(other), reutilizado: true };
      }
      const n = {
        ...j, estado: 'pendiente', paso: 'cola', texto: 'En cola', progreso: 0, error: null,
        creado: now(), actualizado: now(), iniciado: null, terminado: null,
        intento: (j.intento || 1) + 1,
        historial: [{ paso: 'cola', texto: 'En cola · reintento', fecha: now() }],
        procesador: j.op === 'transformar' ? 'Mac Studio' : 'Pixer · Cloudflare',
        procesadorId: null, mac: j.op === 'transformar',
      };
      // Si ya existe el clip de IA, Mac Studio vuelve a montarlo sin generar otro.
      if (n.op === 'animacion' && n.clipIA && !n.resultado) {
        Object.assign(n, { mac: true, procesador: 'Mac Studio · ffmpeg + IA' });
        await this.persist(n);
        await put(env.STOCK_BUCKET, dedup, { job: n.job });
        return { ok: true, trabajo: publico(n) };
      }
      // Si ya se publicó, el reintento solo termina el enlace.
      if (!n.resultado) {
        delete n.proveedor; delete n.proveedorId; delete n.proveedoresProbados; delete n.aviso;
      }
      await this.persist(n);
      await put(env.STOCK_BUCKET, dedup, { job: n.job });
      if (n.op !== 'transformar') await this.programar(n.job);
      return { ok: true, trabajo: publico(n) };
    }

    if (b.accion === 'mac-informe') {
      const j = await this.leer(b.job);
      if (!j) return { ok: false, error: 'trabajo no encontrado', status: 404 };
      const procesador = String(b.procesador || '');
      if (!/^[A-Za-z0-9_-]{1,40}$/.test(procesador)) return { ok: false, error: 'procesador', status: 400 };
      if (j.estado === 'hecha') return { ok: true, estado: j.estado, trabajo: publico(j) };
      if (!j.mac) return { ok: false, error: 'trabajo no asignado a Mac Studio', status: 409 };
      if (b.estado === 'procesando' && b.reclamar) {
        if (j.estado !== 'pendiente' && !(j.estado === 'procesando' && j.procesadorId === procesador))
          return { ok: false, error: 'trabajo no disponible', status: 409 };
        const ctx = await resolveContent(env, j.pieza);
        const extra = { procesador: 'Mac Studio', procesadorId: procesador };
        if (ctx) {
          extra.miniatura = ctx.thumbnail;
          extra.origenTitulo = String(ctx.source.title || '').slice(0, 200);
          extra.origenNum = Number(ctx.source.num) || null;
          extra.consejero = ctx.idea?.consejero || null;
          extra.idea = ctx.idea?.pieza || null;
        }
        if (j.clipIA) extra.procesador = 'Mac Studio · ' + (j.proveedorIA === 'vertex' ? 'Vertex Veo' : j.proveedorIA === 'cloudflare' ? 'Cloudflare' : 'Grok Imagine');
        let n = cambiarPaso(j, j.clipIA ? 'generando' : 'analizando', extra);
        n.progreso = Math.max(j.progreso || 0, 10);
        await this.persist(n);
        return { ok: true, estado: n.estado, trabajo: publico(n) };
      }
      if (j.estado !== 'procesando' || j.procesadorId !== procesador)
        return { ok: false, error: 'trabajo no asignado a este procesador', status: 409 };
      if (b.estado === 'procesando') {
        const paso = ['analizando', 'estilo', 'generando', 'subiendo', 'enlazando'].includes(b.paso) ? b.paso : j.paso;
        const extra = {};
        if (b.progreso != null && Number.isFinite(Number(b.progreso))) extra.progreso = Math.max(0, Math.min(89, Number(b.progreso)));
        if (b.estiloNombre) extra.estiloNombre = short(b.estiloNombre, 100);
        const n = await this.persist(cambiarPaso(j, paso, extra));
        return { ok: true, estado: n.estado, trabajo: publico(n) };
      }
      if (b.estado === 'error') {
        const n = await this.fallo(j, b.error || 'error');
        return { ok: true, estado: n.estado, trabajo: publico(n) };
      }
      if (b.estado === 'hecha') {
        if (j.op !== 'transformar') return { ok: false, error: 'la animación debe subirse al servicio', status: 400 };
        const id = String(b.resultado || '');
        if (!PIEZA.test(id)) return { ok: false, error: 'resultado', status: 400 };
        try {
          const ctx = await resolveContent(env, j.pieza);
          let meta = await get(env.STOCK_BUCKET, 'stock/' + id + '/meta.json');
          if (!meta) {
            const doc = await get(env.STOCK_BUCKET, STOCK_INDEX_KEY);
            meta = (Array.isArray(doc) ? doc : doc?.items || []).find(x => x.id === id) || null;
          }
          if (!meta && b.elemento?.url?.startsWith(BASE + '/stock/')) {
            meta = {
              id, num: Number(b.num) || null, title: b.elemento.titulo || '', type: b.elemento.medio === 'imagen' ? 'image' : 'video',
              motor: 'adaptador', assetKey: b.elemento.url.slice(BASE.length + 1).split('?')[0],
              ancho: Number(b.ancho) || null, alto: Number(b.alto) || null, createdAt: now(),
            };
          }
          if (!meta) throw new Error('el resultado no aparece en Stock');
          const enlazado = {
            ...meta, sourceStockId: meta.sourceStockId || j.pieza,
            ancho: meta.ancho || Number(b.ancho) || null, alto: meta.alto || Number(b.alto) || null,
            ...(ctx?.idea && !meta.ideaPieza ? { ideaPieza: ctx.idea.pieza, ideaStockId: ctx.idea.stockId } : {}),
          };
          if (await env.STOCK_BUCKET.head('stock/' + id + '/meta.json') && (!meta.sourceStockId || (ctx?.idea && !meta.ideaPieza))) {
            await env.STOCK_BUCKET.put('stock/' + id + '/meta.json', JSON.stringify(enlazado), { httpMetadata: { contentType: 'application/json', cacheControl: 'public, max-age=300' } });
            await upsertStockIndex(env.STOCK_BUCKET, enlazado, m => ({ ...m, url: m.assetKey ? BASE + '/' + m.assetKey + '?v=' + (m.size || 0) : m.url }), { loadMeta: async () => enlazado });
          }
          const guardado = { ...j, resultado: id, transformacionMeta: j.op === 'transformar' ? enlazado : undefined };
          const n = await this.terminarEnlazando(guardado, enlazado);
          return { ok: true, estado: n.estado, trabajo: publico(n) };
        } catch (e) {
          const cur = await this.leer(j.job);
          const n = await this.fallo({ ...(cur || j), resultado: id }, e);
          return { ok: true, estado: n.estado, trabajo: publico(n) };
        }
      }
      return { ok: false, error: 'estado', status: 400 };
    }
    return { ok: false, error: 'acción no válida', status: 400 };
  }

  async fallo(j, e) {
    const n = { ...j, estado: 'error', error: short(e, 300), texto: 'Error', terminado: now(), actualizado: now() };
    return this.persist(n);
  }

  async publicarAnimacion(j, ctx, bytes, info) {
    const env = this.env;
    const id = await animationId(j.pieza);
    const existing = await get(env.STOCK_BUCKET, 'stock/' + id + '/meta.json');
    if (existing) return existing;
    const mp4 = mp4Info(bytes);
    if (!mp4.valid) throw new Error('el proveedor no devolvió un vídeo MP4 válido');
    const width = mp4.width || Number(ctx.source.ancho) || 720;
    const height = mp4.height || Number(ctx.source.alto) || 1280;
    const assetKey = 'stock/' + id + '/asset.mp4';
    await env.STOCK_BUCKET.put(assetKey, bytes, {
      httpMetadata: { contentType: 'video/mp4', cacheControl: 'public, max-age=31536000, immutable' },
      customMetadata: { motor: 'contenidos-animacion', type: 'video', id },
    });
    let poster = null;
    if (info.poster?.mime === 'image/jpeg') {
      poster = 'stock/' + id + '/poster.jpg';
      await env.STOCK_BUCKET.put(poster, info.poster.bytes, { httpMetadata: { contentType: 'image/jpeg', cacheControl: 'public, max-age=31536000, immutable' } });
    }
    const honest = etiquetasHonestas(['animacion', 'animación', 'derivado-de-' + j.pieza, 'contenidos', 'good'], { ancho: width, alto: height });
    const meta = {
      id, type: 'video', motor: 'contenidos-animacion',
      prompt: 'Animación de #' + (ctx.source.num || ctx.source.id),
      title: 'Animación · ' + short(ctx.source.title || ctx.source.id, 140),
      comment: 'Animación de la pieza #' + (ctx.source.num || '') + ' (' + ctx.source.id + ') creada desde Contenidos.',
      tags: honest.tags, orientacion: honest.orientacion, ancho: width, alto: height,
      quality: 'good', audience: 'all', category: 'marca', mime: 'video/mp4', ext: 'mp4',
      size: bytes.length, thumbnail: poster ? BASE + '/' + poster : null, poster: poster ? BASE + '/' + poster : null,
      url: 'https://api.admira.store/stock/asset/' + id, assetKey,
      contentHash: await hash(bytes), createdAt: now(), num: await siguienteNumero(env),
      sourceStockId: ctx.source.id, sourceNum: ctx.source.num || null,
      ideaPieza: ctx.idea?.pieza || null, ideaStockId: ctx.idea?.stockId || null,
      durationSeconds: Math.round((mp4.duration || 8) * 100) / 100,
      modelo: info.modelo, proveedor: info.proveedor,
    };
    await env.STOCK_BUCKET.put('stock/' + id + '/meta.json', JSON.stringify(meta), { httpMetadata: { contentType: 'application/json', cacheControl: 'public, max-age=300' } });
    await upsertStockIndex(env.STOCK_BUCKET, meta, m => ({ ...m, url: BASE + '/' + m.assetKey + '?v=' + m.size }), { loadMeta: async () => meta });
    return meta;
  }

  async terminarEnlazando(j, meta) {
    let n = cambiarPaso(j, 'enlazando', await resultadoMeta(this.env, j, meta));
    await this.persist(n);
    let enlace;
    if (j.op === 'version') {
      // createGraphicVersion ya enlazó la versión; repetirlo es idempotente y verifica el enlace.
      enlace = await linkContent(this.env, j.pieza, meta);
    } else enlace = await linkContent(this.env, j.pieza, meta);
    n = cambiarPaso(n, 'listo', {
      estado: 'hecha', progreso: 100, error: null, terminado: now(),
      idea: enlace.pieza || null, sinIdea: Boolean(enlace.sinIdea),
    });
    // Los metadatos temporales de transformación no son necesarios una vez terminado.
    delete n.transformacionMeta;
    return this.persist(n);
  }

  async cambio(id, paso, patch = {}) {
    const r = await coordinar(this.env, { accion: 'actualizar', job: id, paso, patch });
    if (!r.ok) throw new Error(r.error || 'no se pudo guardar el progreso');
    return r.trabajo;
  }
  async patch(id, patch) { return this.cambio(id, null, patch); }

  async alarm() {
    const id = await this.ctx.storage.get('job');
    if (!id) return;
    this.corriendo = true;
    let repetir = null;
    try {
      const r = await coordinar(this.env, { accion: 'interno', job: id });
      const j = r.trabajo;
      if (!j || finalizado(j) || j.mac) return;
      await this.ctx.storage.setAlarm(Date.now() + 10 * 60 * 1000);
      if (j.resultado) {
        let meta = await get(this.env.STOCK_BUCKET, 'stock/' + j.resultado + '/meta.json');
        if (!meta && j.privado) meta = await get(this.env.STOCK_BUCKET, 'private/ideaia-version/meta/' + j.resultado + '.json');
        if (!meta) meta = j.transformacionMeta || null;
        if (meta) {
          await linkContent(this.env, j.pieza, meta);
          const datos = await resultadoMeta(this.env, j, meta);
          await this.cambio(id, 'listo', { ...datos, estado: 'hecha', progreso: 100, error: null, terminado: now() });
          return;
        }
      }
      if (j.op === 'transformar') return;
      if (j.op === 'version') await this.version(j);
      else if (j.op === 'animacion') repetir = await this.animacion(j);
    } catch (e) {
      if (e instanceof Espera) repetir = 5000;
      else {
        try { await this.patch(id, { estado: 'error', error: short(e, 300), texto: 'Error', terminado: now() }); } catch {}
      }
    } finally {
      this.corriendo = false;
      if (repetir) await this.ctx.storage.setAlarm(Date.now() + repetir);
      else await this.ctx.storage.deleteAlarm();
    }
  }

  async analizar(j) {
    await this.cambio(j.job, 'analizando');
    const ctx = await resolveContent(this.env, j.pieza);
    if (!ctx) throw new Error('No se encontró la pieza original en Stock.');
    await this.patch(j.job, {
      miniatura: ctx.thumbnail,
      origenTitulo: short(ctx.source.title || ctx.source.id, 200),
      origenNum: Number(ctx.source.num) || null,
      consejero: ctx.idea?.consejero || null,
      idea: ctx.idea?.pieza || null,
      procesador: (ctx.idea?.consejero ? ctx.idea.consejero + ' · ' : '') + 'Pixer',
    });
    return ctx;
  }

  async version(j) {
    await this.analizar(j);
    const r = await createGraphicVersion(this.env, j.pieza, {
      requested: true, another: true, manual: true,
      style: j.estilo || undefined,
      onProgress: (paso, extra) => this.cambio(j.job, paso, extra),
    });
    if (!r.ok) {
      if (r.pendiente && (r.error === 'version-en-curso' || r.error === 'bloqueo-caducado')) {
        await this.patch(j.job, { aviso: 'Otra generación de esta pieza está terminando; se continuará automáticamente.' });
        throw new Espera();
      }
      throw new Error(r.detail ? r.error + ': ' + r.detail : r.error || 'No se pudo crear la versión gráfica.');
    }
    const meta = r.privado
      ? await get(this.env.STOCK_BUCKET, 'private/ideaia-version/meta/' + r.id + '.json')
      : await get(this.env.STOCK_BUCKET, 'stock/' + r.id + '/meta.json');
    if (!meta) throw new Error('La versión gráfica no aparece en Stock.');
    const datos = await resultadoMeta(this.env, j, meta);
    await this.cambio(j.job, 'listo', {
      ...datos, estado: 'hecha', progreso: 100, error: null, aviso: null, terminado: now(),
      estilo: r.estilo, idea: r.pieza || null, sinIdea: !r.pieza,
    });
  }

  async animacion(j0) {
    let j = j0;
    const env = this.env;
    let ctx;
    if (!j.proveedorId) ctx = await this.analizar(j);
    else {
      ctx = await resolveContent(env, j.pieza);
      if (!ctx) throw new Error('No se encontró la pieza original en Stock.');
    }
    const { source } = ctx;
    if (ctx.privado) throw new Error('Esta pieza es privada. No se puede crear una animación pública a partir de ella.');
    if (source.type !== 'image' && source.type !== 'video') throw new Error('Solo se pueden animar imágenes y vídeos con un fotograma disponible.');
    const existente = await get(env.STOCK_BUCKET, 'stock/' + await animationId(j.pieza) + '/meta.json');
    if (existente) {
      const enlace = await linkContent(env, j.pieza, existente);
      await this.cambio(j.job, 'listo', { ...await resultadoMeta(env, j, existente), estado: 'hecha', progreso: 100, error: null, terminado: now(), idea: enlace.pieza || null, sinIdea: Boolean(enlace.sinIdea) });
      return null;
    }
    const ref = await contentReference(env, source);
    const actualSize = ref ? imageSize(ref.bytes) : null;
    const aspect = actualSize ? aspecto({ ...source, ancho: actualSize.width, alto: actualSize.height }) : aspecto(source);

    if (!j.proveedorId) {
      await this.cambio(j.job, 'estilo', { estilo: 'movimiento-suave', estiloNombre: 'movimiento del contenido · 15 s · ' + aspect, formato: aspect, duracionObjetivo: 15 });
      await this.cambio(j.job, 'generando');
    }

    // Una iteración comprueba el proveedor actual. Si falla, inicia el siguiente.
    for (let giro = 0; giro < 6; giro++) {
      const actual = await coordinar(env, { accion: 'interno', job: j.job });
      j = actual.trabajo;
      try {
        if (!j.proveedorId) {
          const probados = Array.isArray(j.proveedoresProbados) ? j.proveedoresProbados : [];
          let elegido = null;
          for (const p of ORDEN) if (!probados.includes(p)) { elegido = p; break; }
          if (!elegido || !ref) return await this.aMac(j);
          j = await this.patch(j.job, { proveedoresProbados: [...probados, elegido], proveedor: elegido });
          if (elegido === 'cloudflare') {
            // Workers AI no ofrece generación de vídeo de forma nativa; solo se usa si hay un modelo configurado.
            if (!env.AI || !env.CONTENIDOS_CLOUDFLARE_VIDEO_MODEL) throw new Error('Cloudflare Workers AI sin modelo de vídeo configurado');
            const d = await env.AI.run(env.CONTENIDOS_CLOUDFLARE_VIDEO_MODEL, { prompt: PROMPT, image: ref.dataUrl, duration: 15, aspect_ratio: aspect });
            const data = d?.video?.bytesBase64Encoded || d?.video_base64 || d?.b64_json;
            if (typeof data === 'string') return await this.guardarVideo(j, ctx, ref, fromBase64(data), 'cloudflare', env.CONTENIDOS_CLOUDFLARE_VIDEO_MODEL);
            const url = d?.video?.url || d?.url;
            if (!url) throw new Error('Cloudflare no devolvió un vídeo');
            return await this.descargarVideo(j, ctx, ref, url, 'cloudflare', env.CONTENIDOS_CLOUDFLARE_VIDEO_MODEL);
          }
          if (elegido === 'xai') {
            if (!env.XAI_KEY) throw new Error('xAI no configurado');
            const pedir = duration => fetch('https://api.x.ai/v1/videos/generations', {
              method: 'POST', headers: { authorization: 'Bearer ' + env.XAI_KEY, 'content-type': 'application/json' },
              body: JSON.stringify({ model: 'grok-imagine-video', prompt: PROMPT, image: { url: ref.dataUrl }, duration, aspect_ratio: aspect, resolution: '720p' }),
              signal: AbortSignal.timeout(60000),
            });
            let r = await pedir(15);
            if (r.status === 400 || r.status === 422) r = await pedir(10);
            if (!r.ok) throw await errorHttp(r, 'xAI');
            const d = await r.json();
            if (!d.request_id) throw new Error('xAI no devolvió el identificador del vídeo');
            j = await this.patch(j.job, { proveedorId: d.request_id, proveedorInicio: now(), procesador: (ctx.idea?.consejero ? ctx.idea.consejero + ' · ' : '') + 'Pixer · Grok Imagine' });
            return 3000;
          }
          if (elegido === 'vertex') {
            const auth = await vertexAuth(env);
            const r = await fetch(auth.base + ':predictLongRunning', {
              method: 'POST', headers: { authorization: 'Bearer ' + auth.token, 'content-type': 'application/json' },
              body: JSON.stringify({
                instances: [{ prompt: PROMPT, image: { bytesBase64Encoded: toBase64(ref.bytes), mimeType: ref.mime } }],
                parameters: { sampleCount: 1, durationSeconds: 8, aspectRatio: aspect === '16:9' || aspect === '4:3' || aspect === '3:2' || aspect === '21:9' ? '16:9' : '9:16', resolution: '720p', generateAudio: false },
              }),
              signal: AbortSignal.timeout(60000),
            });
            if (!r.ok) throw await errorHttp(r, 'Vertex Veo');
            const d = await r.json();
            if (!d.name) throw new Error('Vertex Veo no devolvió la operación');
            j = await this.patch(j.job, { proveedorId: d.name, proveedorInicio: now(), procesador: (ctx.idea?.consejero ? ctx.idea.consejero + ' · ' : '') + 'Pixer · Vertex Veo' });
            return 5000;
          }
        }

        if (Date.now() - Date.parse(j.proveedorInicio || j.creado) > 8 * 60 * 1000) throw new Error('el proveedor de vídeo tardó demasiado');
        if (j.proveedor === 'xai') {
          let r;
          try {
            r = await fetch('https://api.x.ai/v1/videos/' + encodeURIComponent(j.proveedorId), {
              headers: { authorization: 'Bearer ' + env.XAI_KEY }, signal: AbortSignal.timeout(30000),
            });
          } catch { return 5000; }
          if (r.status === 429 || r.status >= 500) return 5000;
          if (!r.ok) throw await errorHttp(r, 'xAI');
          const d = await r.json();
          const status = String(d.status || d.state || '').toLowerCase();
          if (['failed', 'expired', 'error'].includes(status)) throw new Error('xAI: ' + short(d.error?.message || d.error || status, 160));
          if (!['done', 'completed', 'succeeded'].includes(status)) {
            if (Number.isFinite(Number(d.progress)) && d.progress != null)
              await this.cambio(j.job, 'generando', { progreso: 40 + Math.round(Math.max(0, Math.min(100, Number(d.progress))) * 0.38) });
            return 3000;
          }
          const url = d.video?.url || d.url;
          if (!url) throw new Error('xAI terminó sin devolver el vídeo');
          return await this.descargarVideo(j, ctx, ref, url, 'xai', 'grok-imagine-video');
        }
        if (j.proveedor === 'vertex') {
          const auth = await vertexAuth(env);
          const r = await fetch(auth.base + ':fetchPredictOperation', {
            method: 'POST', headers: { authorization: 'Bearer ' + auth.token, 'content-type': 'application/json' },
            body: JSON.stringify({ operationName: j.proveedorId }), signal: AbortSignal.timeout(60000),
          });
          if (r.status === 429 || r.status >= 500) return 5000;
          if (!r.ok) throw await errorHttp(r, 'Vertex Veo');
          const d = await r.json();
          if (d.error) throw new Error('Vertex Veo: ' + short(d.error.message || 'error', 160));
          if (!d.done) return 5000;
          const video = d.response?.videos?.[0] || d.response?.generatedSamples?.[0]?.video;
          if (video?.bytesBase64Encoded) return await this.guardarVideo(j, ctx, ref, fromBase64(video.bytesBase64Encoded), 'vertex', 'veo-3.1-fast-generate-001');
          throw new Error('Vertex Veo terminó sin devolver el vídeo');
        }
        throw new Error('proveedor de vídeo desconocido');
      } catch (e) {
        if (e instanceof ErrorPublicacion) throw e;
        const aviso = short(e, 180);
        await this.patch(j.job, {
          proveedorId: null,
          aviso: aviso + '. Se probará otro método.',
        });
        if (!j.proveedorId && !(j.proveedoresProbados || []).length) throw e;
      }
    }
    const actual = await coordinar(env, { accion: 'interno', job: j.job });
    return await this.aMac(actual.trabajo);
  }

  async aMac(j) {
    await this.cambio(j.job, 'generando', {
      mac: true, estado: 'pendiente', procesador: 'Mac Studio · ffmpeg', procesadorId: null,
      proveedor: 'ffmpeg', proveedorId: null, estilo: 'ken-burns', estiloNombre: 'Ken Burns con paralaje · 15 s',
      aviso: (j.aviso ? j.aviso + ' ' : '') + 'Animación alternativa con Mac Studio.',
    });
    // El procesador de Mac solo recoge pendientes.
    await this.patch(j.job, { estado: 'pendiente', mac: true });
    return null;
  }

  async descargarVideo(j, ctx, ref, url, proveedor, modelo) {
    const u = new URL(url);
    if (u.protocol !== 'https:') throw new Error('dirección de vídeo no válida');
    const r = await fetch(u.href, { signal: AbortSignal.timeout(120000) });
    if (!r.ok) throw new Error('no se pudo descargar el vídeo generado (' + r.status + ')');
    const bytes = new Uint8Array(await r.arrayBuffer());
    return this.guardarVideo(j, ctx, ref, bytes, proveedor, modelo);
  }

  async guardarVideo(j, ctx, ref, bytes, proveedor, modelo) {
    const info = mp4Info(bytes);
    if (!info.valid) throw new Error('el proveedor no devolvió un vídeo MP4 válido');
    try {
      // Mac Studio termina el vídeo: 15 s exactos, H.264 y formato de la imagen original.
      await this.env.STOCK_BUCKET.put(ROOT + 'clip/' + j.job + '.mp4', bytes, {
        httpMetadata: { contentType: 'video/mp4', cacheControl: 'private, no-store' },
      });
      await this.cambio(j.job, 'generando', {
        progreso: 62, clipIA: true, proveedorIA: proveedor, modeloIA: modelo,
        duracionIA: Math.round(info.duration * 100) / 100,
        mac: true, procesador: (ctx.idea?.consejero ? ctx.idea.consejero + ' · ' : '') + 'Mac Studio · montaje de 15 s',
        procesadorId: null, proveedorId: null,
      });
      await this.patch(j.job, { estado: 'pendiente', mac: true });
      return null;
    } catch (e) { throw new ErrorPublicacion(short(e, 300)); }
  }
}

class ErrorPublicacion extends Error {}
class Espera extends Error {
  constructor() { super('espera'); }
}

export async function contenidosTrabajosHandler(req, env0) {
  const env = withPrivateStorage(env0);
  if (req.method !== 'POST') return response({ ok: false, error: 'método' }, 405);
  if (!env.PEDIDO_URL_KEY) return response({ ok: false, error: 'servicio no configurado' }, 503);
  const u = new URL(req.url);
  const len = Number(req.headers.get('content-length') || 0);
  const max = u.pathname.endsWith('/archivo') ? 20 * 1024 * 1024 : 64 * 1024;
  if (len > max) return response({ ok: false, error: 'tamaño' }, 413);
  const body = new Uint8Array(await req.arrayBuffer());
  if (body.length > max) return response({ ok: false, error: 'tamaño' }, 413);
  const tiempo = req.headers.get('x-contenidos-tiempo') || '';
  if (!/^\d{10,16}$/.test(tiempo) || Math.abs(Date.now() - Number(tiempo)) > 5 * 60 * 1000)
    return response({ ok: false, error: 'no autorizado' }, 401);
  const esperada = await firmaContenidos(env.PEDIDO_URL_KEY, tiempo, u.pathname + u.search, body);
  if (!igual(req.headers.get('x-contenidos-firma') || '', esperada)) return response({ ok: false, error: 'no autorizado' }, 401);

  if (u.pathname === '/contenidos-trabajos/archivo') {
    return stub(env, 'coordinador').fetch('https://contenidos/archivo' + u.search, { method: 'POST', body });
  }
  if (u.pathname === '/contenidos-trabajos/clip') {
    const id = u.searchParams.get('job') || '';
    const procesador = u.searchParams.get('procesador') || '';
    const r = await coordinar(env, { accion: 'interno', job: id });
    const j = r.trabajo;
    if (!j || !j.clipIA || !j.mac || j.estado !== 'procesando' || j.procesadorId !== procesador)
      return response({ ok: false, error: 'clip no disponible para este procesador' }, 404);
    const o = await env.STOCK_BUCKET.get(ROOT + 'clip/' + id + '.mp4');
    if (!o) return response({ ok: false, error: 'clip no encontrado' }, 404);
    return new Response(o.body, { headers: { 'content-type': 'video/mp4', 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow' } });
  }
  let b;
  try { b = JSON.parse(new TextDecoder().decode(body)); } catch { return response({ ok: false, error: 'json' }, 400); }
  // Las acciones internas solo las usa el propio trabajador.
  if (!['crear', 'leer', 'lista', 'mac', 'reintentar', 'mac-informe'].includes(b.accion))
    return response({ ok: false, error: 'acción no permitida' }, 403);
  return stub(env, 'coordinador').fetch('https://contenidos/coordinador', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b),
  });
}
