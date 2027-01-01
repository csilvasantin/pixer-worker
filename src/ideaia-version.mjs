// #ideaIA + #version (Carlos, 1-ene-2027): si un contenido importado por Telegram lleva
// las dos etiquetas, además de registrar la idea del consejero se genera una versión
// gráfica con el mismo concepto y otro estilo. Todo es idempotente: una versión por
// pieza y estilo, identificada por un id determinista.

import { fromTelegram, isIdeaIA, isPrivateEmail } from './telegram-ideaia.mjs';
import { buildIdeaPdf, toBase64 } from './ideaia-pdf.mjs';
import { upsertStockIndex, STOCK_INDEX_KEY } from './stock-index.mjs';
import { siguienteNum, etiquetasHonestas, NUM_KV_KEY } from './stock-via1.mjs';

const KV_IDEAS = 'ideas-consejeros:v1';
const ROOT = 'private/ideaia-version/';
const PUBLIC_BASE = 'https://stock.admira.store';
const WORKER_BASE = 'https://api.admira.store';
const MAX_REF = 6 * 1024 * 1024;
const MAX_ATTEMPTS = 4;

export const VERSION_STYLES = [
  { id: 'isometrico-3d', nombre: '3D isométrico', prompt: 'clean isometric 3D illustration, soft studio lighting, miniature diorama look, smooth rounded shapes, pastel palette' },
  { id: 'cartoon-admiritos', nombre: 'cartoon Admirito', prompt: 'friendly flat cartoon style like a children animation, bold outlines, bright cheerful colours, simple expressive characters' },
  { id: 'pixel-retro', nombre: 'pixel art retro', prompt: 'retro 16-bit pixel art, limited palette, crisp pixels, video game scene' },
  { id: 'acuarela', nombre: 'acuarela', prompt: 'soft watercolour painting on textured paper, loose brush strokes, gentle colour washes' },
  { id: 'papel-recortado', nombre: 'papel recortado', prompt: 'layered cut-paper collage, visible paper texture and soft shadows between layers, craft look' },
  { id: 'neon-nocturno', nombre: 'neón nocturno', prompt: 'night scene with glowing neon lines, deep blue and magenta lighting, cinematic atmosphere' },
];

const clean = (v, max = 400) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const tagsOf = m => (Array.isArray(m?.tags) ? m.tags : []).map(t => String(t).replace(/^#/, '').toLowerCase());

export function hasVersionTag(...texts) {
  return texts.some(t => /(?:^|[^\p{L}\p{N}_])#versi[oó]n(?![\p{L}\p{N}_])/iu.test(String(t ?? '')));
}

export function wantsVersion(m) {
  if (!m || !m.id || m.oculto) return false;
  if (m.motor === 'ideaia-version' || tagsOf(m).includes('version-grafica')) return false;
  if (m.motor === 'adaptador' || tagsOf(m).includes('formato-alterno')) return false;
  const version = hasVersionTag(m.comment, m.title, m.routingSource?.comment) || tagsOf(m).includes('version') || tagsOf(m).includes('versión');
  if (!version) return false;
  if (isPrivateEmail(m)) return isIdeaIA(m) || true;
  return fromTelegram(m) && isIdeaIA(m);
}

export function styleById(id) {
  const k = String(id || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  return VERSION_STYLES.find(s => s.id === k || s.nombre.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '') === k) || null;
}

// Estilo distinto del original: se descartan los estilos que ya describen la pieza original.
export function chooseStyle(description, used = []) {
  const d = String(description || '').toLowerCase();
  const looks = [
    ['isometrico-3d', /isometr|3d render|render 3d|\b3d\b/],
    ['pixel-retro', /pixel/],
    ['acuarela', /acuarel|watercolou?r/],
    ['papel-recortado', /papel recortado|paper cut|collage/],
    ['neon-nocturno', /neon|neón/],
    ['cartoon-admiritos', /cartoon plano|flat cartoon/],
  ];
  const avoid = new Set(looks.filter(([, re]) => re.test(d)).map(([id]) => id));
  // El original de prueba es dibujo a línea sobre papel: cualquiera de la lista es distinto,
  // pero el 3D isométrico es el contraste más claro con un dibujo plano.
  return VERSION_STYLES.find(s => !used.includes(s.id) && !avoid.has(s.id)) || VERSION_STYLES.find(s => !used.includes(s.id)) || null;
}

export function versionId(sourceId, styleId) {
  return 'version-' + sourceId + '-' + styleId;
}

async function getJson(bucket, key) {
  const o = await bucket.get(key);
  return o ? await o.json() : null;
}
async function putJson(bucket, key, value) {
  return bucket.put(key, JSON.stringify(value), { httpMetadata: { contentType: 'application/json', cacheControl: 'private, no-store' } });
}

async function sha256Hex(bytes) {
  const d = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function sniffImage(bytes) {
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[8] === 0x57) return 'image/webp';
  return '';
}

export function imageSize(bytes) {
  try {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (sniffImage(bytes) === 'image/png') return { width: v.getUint32(16), height: v.getUint32(20) };
    if (sniffImage(bytes) === 'image/jpeg') {
      let p = 2;
      while (p + 9 < bytes.length) {
        if (bytes[p] !== 0xff) { p++; continue; }
        const marker = bytes[p + 1];
        const len = v.getUint16(p + 2);
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: v.getUint16(p + 5), width: v.getUint16(p + 7) };
        p += 2 + len;
      }
    }
  } catch {}
  return null;
}

async function referenceImage(env, m) {
  const bucket = env.STOCK_BUCKET;
  const keys = [];
  if (isPrivateEmail(m) && m.privateEmailKey) keys.push(m.privateEmailKey);
  if (m.type === 'image' && m.assetKey) keys.push(m.assetKey);
  keys.push('stock/' + m.id + '/poster.jpg', 'stock/' + m.id + '/poster.webp');
  if (m.type !== 'image' && m.assetKey && /^image\//.test(m.mime || '')) keys.push(m.assetKey);
  for (const key of keys) {
    const head = await bucket.head(key);
    if (!head || !head.size || head.size > MAX_REF) continue;
    const o = await bucket.get(key);
    if (!o) continue;
    const bytes = new Uint8Array(await o.arrayBuffer());
    const mime = sniffImage(bytes);
    if (mime) return { key, bytes, mime, dataUrl: 'data:' + mime + ';base64,' + toBase64(bytes) };
  }
  return null;
}

async function describeReference(env, ref, m, idea, fetchImpl) {
  const fallback = {
    descripcion: clean([idea?.original?.texto, m.title, m.comment].filter(Boolean).join(' · '), 900),
    estiloOriginal: '',
  };
  if (!env.XAI_KEY || !ref) return fallback;
  try {
    const r = await fetchImpl('https://api.x.ai/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + env.XAI_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'grok-4-fast-non-reasoning', temperature: 0,
        messages: [{ role: 'user', content: [
          { type: 'image_url', image_url: { url: ref.dataUrl } },
          { type: 'text', text: 'Describe this image in Spanish for an illustrator who must redraw the same concept in a different style. Reply ONLY JSON: {"descripcion":"what is shown, characters, objects, layout, any readable text, max 120 words","estiloOriginal":"short description of the visual style, e.g. dibujo a línea, foto realista, 3D, pixel art"}' },
        ] }],
      }),
      signal: AbortSignal.timeout(40000),
    });
    if (!r.ok) return fallback;
    const d = await r.json();
    const text = d?.choices?.[0]?.message?.content || '';
    const j = JSON.parse((/\{[\s\S]*\}/.exec(text) || ['{}'])[0]);
    return {
      descripcion: clean(j.descripcion, 1200) || fallback.descripcion,
      estiloOriginal: clean(j.estiloOriginal, 200),
    };
  } catch { return fallback; }
}

export function buildVersionPrompt({ idea, source, style, descripcion, estiloOriginal, aspect }) {
  const concept = [
    idea?.titulo && 'Idea: ' + idea.titulo,
    idea?.lema && 'Lema: ' + idea.lema,
    idea?.resumen && 'Concepto: ' + idea.resumen,
    idea?.original?.texto && 'Fuente: ' + idea.original.texto,
  ].filter(Boolean).map(x => clean(x, 600)).join('\n');
  return [
    'Create a NEW graphic version of the reference image. Keep the SAME concept, story and main elements, but render it in a clearly DIFFERENT visual style.',
    'New style: ' + style.nombre + ' — ' + style.prompt + '.',
    estiloOriginal ? 'Original style (do not copy it): ' + estiloOriginal + '.' : '',
    descripcion ? 'Reference content: ' + descripcion : '',
    concept,
    'Keep the composition readable as a poster. ' + (aspect === 'vertical' ? 'Vertical portrait format.' : aspect === 'horizontal' ? 'Horizontal landscape format.' : ''),
    'Do not add logos, watermarks or brand names. Any text must be short and in Spanish only if the reference has text; otherwise no text.',
    source?.orientacion ? '' : '',
  ].filter(Boolean).join('\n').slice(0, 3800);
}

async function generateImage(env, prompt, ref, aspect, fetchImpl) {
  if (!env.XAI_KEY) throw new Error('sin-xai-key');
  const body = {
    model: 'grok-imagine-image-quality',
    prompt,
    response_format: 'b64_json',
  };
  if (ref) body.images = [{ url: ref.dataUrl, type: 'image_url' }];
  if (aspect === 'vertical') body.aspect_ratio = '9:16';
  if (aspect === 'horizontal') body.aspect_ratio = '16:9';
  const url = ref ? 'https://api.x.ai/v1/images/edits' : 'https://api.x.ai/v1/images/generations';
  if (!ref) body.model = 'grok-imagine-image';
  let r = await fetchImpl(url, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.XAI_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120000),
  });
  let d = await r.json().catch(() => ({}));
  if (!r.ok && body.aspect_ratio) {
    delete body.aspect_ratio;
    r = await fetchImpl(url, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + env.XAI_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120000),
    });
    d = await r.json().catch(() => ({}));
  }
  const item = d?.data?.[0];
  if (!r.ok || !item) throw new Error('xai-' + r.status + ' ' + clean(d?.error?.message || d?.error || d?.code || 'sin imagen', 160));
  let bytes;
  let mime = item.mime_type || '';
  if (item.b64_json) {
    const bin = atob(item.b64_json);
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  } else if (item.url) {
    const ir = await fetchImpl(item.url, { signal: AbortSignal.timeout(30000) });
    if (!ir.ok) throw new Error('xai-descarga-' + ir.status);
    bytes = new Uint8Array(await ir.arrayBuffer());
    mime = ir.headers.get('content-type') || mime;
  }
  if (!bytes || bytes.length < 24 || !sniffImage(bytes)) throw new Error('xai-imagen-vacia');
  mime = sniffImage(bytes) || mime || 'image/jpeg';
  return { bytes, mime, model: body.model };
}

async function readIdeas(kv) {
  const raw = await kv.get(KV_IDEAS, { cacheTtl: 30 });
  if (raw == null) throw new Error('ideas-kv-no-disponible');
  const d = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!d || !Array.isArray(d.ideas)) throw new Error('ideas-kv-invalido');
  return d;
}

function findIdea(doc, source) {
  return doc.ideas.find(i => i.stockId === source.id) || doc.ideas.find(i => Number(i.pieza) === Number(source.num)) || null;
}

async function nextNumber(env, items) {
  let kvLast = null;
  try { kvLast = env.SIGNAGE_KV ? await env.SIGNAGE_KV.get(NUM_KV_KEY) : null; } catch {}
  const num = siguienteNum(items, kvLast);
  try { if (env.SIGNAGE_KV) await env.SIGNAGE_KV.put(NUM_KV_KEY, String(num)); } catch {}
  return num;
}

function projectIndex(meta) {
  return { ...meta, url: meta.assetKey ? PUBLIC_BASE + '/' + meta.assetKey + '?v=' + (meta.size || 0) : meta.url };
}

async function publishVersion(env, { id, source, idea, style, image, prompt, descripcion, estiloOriginal, privateOnly }) {
  const bucket = env.STOCK_BUCKET;
  const ext = image.mime === 'image/png' ? 'png' : image.mime === 'image/webp' ? 'webp' : 'jpg';
  const assetKey = (privateOnly ? ROOT + 'media/' : 'stock/' + id + '/') + (privateOnly ? id + '.' + ext : 'asset.' + ext);
  const existing = await bucket.get((privateOnly ? ROOT + 'meta/' + id + '.json' : 'stock/' + id + '/meta.json'));
  if (existing) return { meta: await existing.json(), reused: true };

  await bucket.put(assetKey, image.bytes, {
    httpMetadata: { contentType: image.mime, cacheControl: privateOnly ? 'private, no-store' : 'public, max-age=31536000, immutable' },
    customMetadata: { motor: 'ideaia-version', type: 'image', id },
  });
  const dims = imageSize(image.bytes);
  const indexObj = await bucket.get(STOCK_INDEX_KEY);
  const indexDoc = indexObj ? await indexObj.json() : { items: [] };
  const items = Array.isArray(indexDoc) ? indexDoc : (indexDoc.items || []);
  const num = privateOnly ? null : await nextNumber(env, items);
  const baseTags = ['ideaia', 'version', 'version-grafica', 'estilo-' + style.id];
  const honest = etiquetasHonestas(baseTags, dims ? { ancho: dims.width, alto: dims.height } : null);
  const now = new Date().toISOString();
  const meta = {
    id,
    type: 'image',
    motor: 'ideaia-version',
    prompt: 'Versión gráfica de #' + (source.num || source.id) + ' · ' + style.nombre,
    title: 'Versión gráfica · ' + clean(idea?.titulo || source.title || '', 120) + ' · ' + style.nombre,
    comment: '#ideaIA #version · versión gráfica de la pieza #' + (source.num || '') + ' (' + source.id + '), idea #' + (idea?.pieza || source.num || '') + ', estilo ' + style.nombre,
    tags: honest.tags,
    orientacion: honest.orientacion,
    ancho: dims?.width || null,
    alto: dims?.height || null,
    quality: 'good',
    audience: 'all',
    category: 'marca',
    mime: image.mime,
    ext,
    size: image.bytes.length,
    thumbnail: null,
    url: privateOnly ? null : WORKER_BASE + '/stock/asset/' + id,
    assetKey,
    contentHash: await sha256Hex(image.bytes),
    createdAt: now,
    num,
    sourceStockId: source.id,
    sourceNum: source.num || null,
    ideaPieza: idea?.pieza || source.num || null,
    ideaStockId: idea?.stockId || source.id,
    estilo: style.id,
    estiloNombre: style.nombre,
    estiloOriginal: estiloOriginal || null,
    modelo: image.model,
    proveedor: 'xai',
    versionPrompt: prompt.slice(0, 2000),
    referencia: descripcion ? clean(descripcion, 600) : null,
    privado: privateOnly || undefined,
  };
  if (privateOnly) {
    await putJson(bucket, ROOT + 'meta/' + id + '.json', meta);
    return { meta, reused: false };
  }
  await bucket.put('stock/' + id + '/meta.json', JSON.stringify(meta), { httpMetadata: { contentType: 'application/json', cacheControl: 'public, max-age=300' } });
  await upsertStockIndex(bucket, meta, projectIndex, { loadMeta: async () => meta });
  return { meta, reused: false };
}

async function attachVersion(env, source, versionMeta, style) {
  const kv = env.RECORTE_KV;
  for (let attempt = 0; attempt < 3; attempt++) {
    const doc = await readIdeas(kv);
    const idea = findIdea(doc, source);
    if (!idea) return { ok: false, motivo: 'idea-no-encontrada' };
    const versiones = Array.isArray(idea.versiones) ? idea.versiones : [];
    if (versiones.some(v => v && v.stockId === versionMeta.id)) {
      return { ok: true, existing: true, pieza: idea.pieza };
    }
    const entry = {
      stockId: versionMeta.id,
      num: versionMeta.num || null,
      estilo: style.id,
      estiloNombre: style.nombre,
      url: versionMeta.privado ? null : PUBLIC_BASE + '/' + versionMeta.assetKey,
      stock: versionMeta.privado ? null : 'https://www.admira.studio/stock.html?highlight=' + versionMeta.id,
      sourceStockId: source.id,
      privado: Boolean(versionMeta.privado),
      creada: versionMeta.createdAt,
      modelo: versionMeta.modelo,
    };
    const updated = { ...idea, versiones: [...versiones, entry] };
    const ideas = doc.ideas.map(i => (i === idea ? updated : i));
    await kv.put(KV_IDEAS, JSON.stringify({ ...doc, ideas }));
    const check = await readIdeas(kv);
    const again = findIdea(check, source);
    if (again && (again.versiones || []).some(v => v && v.stockId === versionMeta.id)) {
      try {
        await kv.put('ideas-consejeros:pdf:' + again.pieza, toBase64(buildIdeaPdf(again)));
      } catch (e) { console.warn('[ideaia-version] pdf: ' + String(e?.message || e).slice(0, 120)); }
      return { ok: true, existing: false, pieza: again.pieza };
    }
  }
  throw new Error('version-no-verificada-en-kv');
}

export async function createGraphicVersion(env, sourceId, opts = {}) {
  const bucket = env.STOCK_BUCKET;
  const fetchImpl = opts.fetchImpl || fetch;
  const source = await getJson(bucket, 'stock/' + sourceId + '/meta.json');
  if (!source) return { ok: false, error: 'pieza-no-encontrada' };
  if (!opts.force && !wantsVersion(source) && !opts.requested) return { ok: false, error: 'sin-etiquetas-ideaia-version' };

  const doc = await readIdeas(env.RECORTE_KV);
  const idea = findIdea(doc, source);
  if (!idea) return { ok: false, pendiente: true, error: 'idea-aun-no-registrada' };

  const stateKey = ROOT + 'state/' + source.id + '.json';
  const state = (await getJson(bucket, stateKey)) || { attempts: 0, versions: [] };
  const used = (idea.versiones || []).map(v => v.estilo).filter(Boolean);
  let style = opts.style ? styleById(opts.style) : null;
  if (opts.style && !style) return { ok: false, error: 'estilo-desconocido', estilos: VERSION_STYLES.map(s => s.id) };
  if (!style) {
    const doneSame = (state.versions || []).find(v => v.stockId);
    if (!opts.another && doneSame) style = styleById(doneSame.estilo);
    if (!style) style = chooseStyle(state.estiloOriginal || '', opts.another ? used : []);
  }
  if (!style) return { ok: false, error: 'sin-estilo-disponible' };
  const id = versionId(source.id, style.id);
  const privateOnly = isPrivateEmail(source);

  const already = privateOnly
    ? await getJson(bucket, ROOT + 'meta/' + id + '.json')
    : await getJson(bucket, 'stock/' + id + '/meta.json');
  if (already) {
    const attached = await attachVersion(env, source, already, style);
    return { ok: true, reused: true, id, estilo: style.id, pieza: attached.pieza, num: already.num || null, attached: attached.ok };
  }
  if (!opts.force && state.nextTry && state.nextTry > Date.now()) return { ok: false, pendiente: true, error: 'reintento-programado' };
  if (!opts.force && state.attempts >= MAX_ATTEMPTS) return { ok: false, error: 'demasiados-intentos', detail: state.error || null };

  const lockKey = ROOT + 'lock/' + id + '.json';
  const lock = await bucket.put(lockKey, JSON.stringify({ at: new Date().toISOString() }), {
    onlyIf: { etagDoesNotMatch: '*' },
    httpMetadata: { contentType: 'application/json', cacheControl: 'private, no-store' },
  });
  if (!lock) {
    const prev = await bucket.head(lockKey);
    const age = prev?.uploaded ? Date.now() - new Date(prev.uploaded).getTime() : 0;
    if (age < 10 * 60 * 1000) return { ok: false, pendiente: true, error: 'version-en-curso' };
    await bucket.delete(lockKey);
    return { ok: false, pendiente: true, error: 'bloqueo-caducado' };
  }

  try {
    const ref = await referenceImage(env, source);
    const desc = await describeReference(env, ref, source, idea, fetchImpl);
    const aspect = source.orientacion === 'horizontal' ? 'horizontal' : source.orientacion === 'vertical' ? 'vertical' : (source.alto > source.ancho ? 'vertical' : source.ancho > source.alto ? 'horizontal' : 'cuadrado');
    const prompt = buildVersionPrompt({ idea, source, style, descripcion: desc.descripcion, estiloOriginal: desc.estiloOriginal, aspect });
    const image = await generateImage(env, prompt, ref, aspect, fetchImpl);
    image.model = image.model;
    const published = await publishVersion(env, { id, source, idea, style, image, prompt, descripcion: desc.descripcion, estiloOriginal: desc.estiloOriginal, privateOnly });
    const attached = await attachVersion(env, source, published.meta, style);
    const versions = [...(state.versions || []).filter(v => v.stockId !== id), { stockId: id, estilo: style.id, num: published.meta.num || null, at: new Date().toISOString() }];
    await putJson(bucket, stateKey, { status: 'hecha', attempts: state.attempts || 0, estiloOriginal: desc.estiloOriginal || null, versions, at: new Date().toISOString() });
    console.log(JSON.stringify({ message: 'ideaia-version-creada', source: source.id, id, estilo: style.id, pieza: attached.pieza || null }));
    return { ok: true, id, estilo: style.id, estiloNombre: style.nombre, num: published.meta.num || null, pieza: attached.pieza || idea.pieza, attached: attached.ok, privado: privateOnly, ancho: published.meta.ancho, alto: published.meta.alto, mime: published.meta.mime };
  } catch (e) {
    const attempts = (state.attempts || 0) + 1;
    await putJson(bucket, stateKey, { ...state, status: 'error', attempts, error: clean(e?.message || e, 200), nextTry: Date.now() + Math.min(60, 2 ** attempts) * 60 * 1000, at: new Date().toISOString() });
    console.warn('[ideaia-version] ' + clean(e?.message || e, 200));
    return { ok: false, error: clean(e?.message || e, 200) };
  } finally {
    await bucket.delete(lockKey).catch(() => {});
  }
}

export async function runIdeaVersions(env, opts = {}) {
  if (!env?.STOCK_BUCKET || !env?.RECORTE_KV) return { ok: false, motivo: 'sin-almacen' };
  const bucket = env.STOCK_BUCKET;
  const resultados = [];
  const requests = [];
  for (const q of (await bucket.list({ prefix: ROOT + 'request/' })).objects || []) {
    const v = await getJson(bucket, q.key);
    if (v?.id) requests.push({ key: q.key, ...v });
  }
  const indexObj = await bucket.get(STOCK_INDEX_KEY);
  const indexDoc = indexObj ? await indexObj.json() : { items: [] };
  const items = Array.isArray(indexDoc) ? indexDoc : (indexDoc.items || []);
  const todo = [];
  for (const r of requests) todo.push({ id: r.id, style: r.style || null, another: Boolean(r.another), requested: true, key: r.key });
  // Pedidos desde el botón derecho de Contenidos en Win95 (Carlos, 1-ene-2027 21:53).
  try {
    const listed = await env.RECORTE_KV.list({ prefix: 'contenidos-acciones:version:' });
    for (const k of listed.keys || []) {
      const raw = await env.RECORTE_KV.get(k.name);
      let v = null;
      try { v = raw ? JSON.parse(raw) : null; } catch { v = null; }
      if (!v || !v.job || v.estado === 'hecha' || v.estado === 'error') continue;
      const id = k.name.slice('contenidos-acciones:version:'.length);
      if (!id || todo.some(t => t.id === id && t.kvKey)) continue;
      todo.unshift({ id, another: true, requested: true, kvKey: k.name, job: v.job });
    }
  } catch (e) { console.warn('[ideaia-version] kv contenidos: ' + String(e?.message || e).slice(0, 120)); }
  if (!opts.onlyRequests) {
    for (const m of items) {
      if (!wantsVersion(m)) continue;
      if (todo.some(t => t.id === m.id)) continue;
      todo.push({ id: m.id });
    }
  }
  let hechos = 0;
  const max = opts.max || 1;
  for (const t of todo) {
    if (hechos >= max) break;
    const state = await getJson(bucket, ROOT + 'state/' + t.id + '.json');
    if (!t.requested && !t.another && state?.status === 'hecha' && !opts.force) continue;
    if (!t.requested && state?.status === 'error' && state.nextTry > Date.now() && !opts.force) continue;
    const r = await createGraphicVersion(env, t.id, { style: t.style, another: t.another, requested: t.requested, force: opts.force, fetchImpl: opts.fetchImpl });
    resultados.push({ source: t.id, ...r });
    if (r.ok || !r.pendiente) hechos++;
    if (t.key && (r.ok || (!r.pendiente && !r.ok))) await bucket.delete(t.key);
    if (t.kvKey && (r.ok || !r.pendiente)) {
      const estado = r.ok ? 'hecha' : 'error';
      const jobKey = 'contenidos-acciones:job:' + t.job;
      let job = {};
      try { job = JSON.parse(await env.RECORTE_KV.get(jobKey) || '{}'); } catch { job = {}; }
      const done = { ...job, job: t.job, op: 'version', pieza: t.id, estado, resultado: r.id || null, num: r.num || null, estilo: r.estilo || null, error: r.ok ? undefined : (r.error || 'error'), terminado: new Date().toISOString() };
      await env.RECORTE_KV.put(jobKey, JSON.stringify(done));
      await env.RECORTE_KV.put(t.kvKey, JSON.stringify({ job: t.job, estado }));
    }
  }
  return { ok: true, resultados };
}
