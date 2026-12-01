// IMPORTAR → #idea + descripción + cola con prioridad (Carlos, 21-nov-2026):
// «por defecto tiene que ponerse el #idea y en comentarios una descripción del vídeo para luego poder buscar
//  y en #prioridad por defecto 2 que es al final de la cola genérica o si asignamos una playlist a la cola de
//  esa playlist, por ejemplo #corsair se iría a la cola de la playlist de corsair el teclado … directamente a
//  la hora de importar #prioridad2».
//
// Vale para todo lo que entra por un importador (web de admira.studio/pixeria.com: URL, archivos locales y la
// extensión de Chrome; y Telegram: enlaces y adjuntos), porque todos acaban en POST /stock/publish con uno de
// los motores de IMPORT_MOTORS. Lo creado con IA o el Adaptador no entra en ninguna cola.
//
// · #idea siempre.
// · #prioridadN (también «#prioridad N», «#prioridad-N» o «#prioridad:N»), N de 0 a 9; sin indicarla, 2.
//   Prioridad 2 = al final de la cola (la cola se ordena por prioridad ascendente y, dentro de la misma
//   prioridad, por orden de llegada: lo último en llegar queda el último).
// · Cola: la de la playlist si el texto o las etiquetas nombran una (COLAS_PLAYLIST, p. ej. #corsair);
//   si no, la genérica ('general').
import { cleanTag, STOCK_TAGS_MAX } from './stock-catalogo.mjs';

export const PRIORIDAD_DEFECTO = 2;
export const COLA_GENERAL = 'general';
// Playlists que tienen cola propia: clave = nombre de la cola, valor = etiquetas que la nombran. Las mismas
// que el player del teclado lee del Stock (admira-tv assets/galleon-schedule.mjs · taggedForScreen).
export const COLAS_PLAYLIST = Object.freeze({
  corsair: Object.freeze(['corsair', 'galleon', 'corsair-galleon-100']),
});
const MOTORES = new Set(['yt-dlp', 'import', 'local', 'telegram import']);

export function esImportacion(motor) {
  return MOTORES.has(String(motor || '').trim().toLowerCase());
}

const fold = t => cleanTag(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const PRIORIDAD_TEXTO = /(?:^|[\s,;:(«"'¡¿>])#prioridad[\s:_-]*(\d)(?![\p{L}\p{N}])/iu;
const PRIORIDAD_TAG = /^prioridad[\s:_-]*(\d)$/;
const PRIORIDAD_SUELTA = /^prioridad(?:[\s:_-]*\d)?$/;

/** Prioridad explícita en el texto o en las etiquetas (0-9), o null. */
export function prioridadExplicita(texts = [], tags = []) {
  for (const text of texts) {
    const m = PRIORIDAD_TEXTO.exec(String(text || ''));
    if (m) return Number(m[1]);
  }
  for (const t of Array.isArray(tags) ? tags : []) {
    const m = PRIORIDAD_TAG.exec(fold(t));
    if (m) return Number(m[1]);
  }
  return null;
}

/** Cola de playlist nombrada en el texto (#corsair) o en las etiquetas, o la genérica. */
export function colaDe(texts = [], tags = []) {
  const vistos = new Set((Array.isArray(tags) ? tags : []).map(fold));
  for (const text of texts) {
    for (const m of String(text || '').matchAll(/(?:^|[\s,;:(«"'¡¿>])#([\p{L}\p{N}][\p{L}\p{N}_-]{1,79})/gu)) vistos.add(fold(m[1]));
  }
  for (const [cola, alias] of Object.entries(COLAS_PLAYLIST)) if (alias.some(a => vistos.has(a))) return cola;
  return COLA_GENERAL;
}

/** Texto libre del comentario: sin hashtags ni espacios sobrantes. Vacío = el usuario no ha descrito nada. */
export function textoLibre(comment) {
  return String(comment || '')
    .replace(/(^|[\s,;:(«"'¡¿>])#prioridad[\s:_-]*\d(?![\p{L}\p{N}])/giu, '$1')
    .replace(/(^|[\s,;:(«"'¡¿>])#[\p{L}\p{N}][\p{L}\p{N}_:-]*/gu, '$1')
    .replace(/\s+/g, ' ').trim();
}

/** Lo que una importación lleva por defecto: prioridad, cola y las etiquetas obligatorias. */
export function importDefaults({ comment = '', title = '', prompt = '', tags = [] } = {}) {
  const texts = [comment, title];
  const explicita = prioridadExplicita(texts, tags);
  const prioridad = explicita == null ? PRIORIDAD_DEFECTO : explicita;
  const cola = colaDe([comment, title, prompt], tags);
  const required = ['idea', `prioridad${prioridad}`, ...(cola === COLA_GENERAL ? [] : [cola])];
  return { prioridad, prioridadExplicita: explicita != null, cola, required };
}

/**
 * Etiquetas finales: se respeta el orden que ya traen (los hashtags del operador van delante, son destino) y se
 * añaden detrás las obligatorias que falten (idea, prioridadN, cola), que nunca se recortan. Se retiran otras
 * prioridadX contradictorias. Si sobra, se caen las últimas no obligatorias (las automáticas); `keep` protege además
 * la de calidad y las de orientación.
 */
export function withImportTags(tags, defaults, max = STOCK_TAGS_MAX, keep = []) {
  const req = defaults.required.map(cleanTag);
  const fixed = new Set([...req, ...(Array.isArray(keep) ? keep : []).map(cleanTag)]);
  const list = [...new Set((Array.isArray(tags) ? tags : []).map(cleanTag)
    .filter(t => t && (req.includes(t) || !PRIORIDAD_SUELTA.test(fold(t)))))];
  for (const t of req) if (!list.includes(t)) list.push(t);
  const limit = Math.max(max, req.length);
  for (let i = list.length - 1; list.length > limit && i >= 0; i--) if (!fixed.has(list[i])) list.splice(i, 1);
  return list;
}

/** Comentario guardado: el del usuario si describe algo; si no, la descripción automática + sus hashtags. */
export function importComment(comment, descripcion) {
  const original = String(comment || '').trim();
  if (textoLibre(original)) return { comment: original, auto: false };
  const desc = String(descripcion || '').replace(/\s+/g, ' ').trim().slice(0, 600);
  if (!desc) return { comment: original || null, auto: false };
  return { comment: original ? `${desc}\n${original}` : desc, auto: true };
}

/** Descripción de respaldo si no hay IA: título, descripción de origen o de dónde viene. */
export function descripcionRespaldo({ title = '', sourceDescription = '', prompt = '', type = '', motor = '' } = {}) {
  const t = String(title || '').replace(/\s+/g, ' ').trim();
  const d = String(sourceDescription || '').replace(/\s+/g, ' ').trim();
  if (t && d) return `${t} — ${d}`.slice(0, 400);
  if (t || d) return (t || d).slice(0, 400);
  const tipo = { video: 'Vídeo', audio: 'Audio', image: 'Imagen' }[type] || 'Contenido';
  const a = type === 'image' ? 'a' : 'o';
  let host = '';
  try { host = new URL(String(prompt)).hostname.replace(/^www\./, ''); } catch {}
  if (host) return `${tipo} importad${a} de ${host}`;
  return String(motor).toLowerCase() === 'telegram import' ? `${tipo} recibid${a} por Telegram` : `${tipo} importad${a}`;
}

/** Orden de una cola: prioridad ascendente (sin prioridad = 2) y, a igualdad, por llegada (el más antiguo primero). */
export function ordenCola(a, b) {
  const pa = Number.isInteger(a?.prioridad) ? a.prioridad : PRIORIDAD_DEFECTO;
  const pb = Number.isInteger(b?.prioridad) ? b.prioridad : PRIORIDAD_DEFECTO;
  if (pa !== pb) return pa - pb;
  const ta = String(a?.colaAt || a?.createdAt || ''), tb = String(b?.colaAt || b?.createdAt || '');
  return ta.localeCompare(tb) || String(a?.id || '').localeCompare(String(b?.id || ''));
}

/** Piezas de una cola (general o de playlist) en orden de emisión, con su posición. */
export function colaItems(items, cola = COLA_GENERAL) {
  const nombre = String(cola || COLA_GENERAL).toLowerCase();
  return (Array.isArray(items) ? items : [])
    .filter(it => it && it.cola === nombre && !it.oculto)
    .sort(ordenCola)
    .map((it, i) => ({ posicion: i + 1, id: it.id, num: it.num || null, title: it.title || null, comment: it.comment || null,
      type: it.type || null, prioridad: Number.isInteger(it.prioridad) ? it.prioridad : PRIORIDAD_DEFECTO, cola: it.cola,
      colaAt: it.colaAt || it.createdAt || null, tags: it.tags || [] }));
}
