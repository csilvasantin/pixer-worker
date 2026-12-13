// Pedidos de contenido por URL desde fuera de Telegram (ICQGram de admira.live/windows95), 13-dic-2026.
//
// Carlos (13-dic 13:27): «escribiendo una url … empiece la descarga automáticamente pero desde dentro de
// ICQGram … para que cualquiera que quiera hacer una petición de contenido … se vea dentro de admira.studio
// en Stock y posteriormente se pueda reproducir en admira.tv con conexión a internet o no».
//
// El navegador NUNCA habla con este worker: lo hace la Pages Function de admira.live
// (/api/win95/pedido-url), que ya verificó la sesión de Google (Directorio NeXT) y firma la petición con el
// secret PEDIDO_URL_KEY (cabecera X-Admira-Pedido). Aquí sólo reglas puras (sin red ni KV) para testearlas.

export const PEDIDO_ORIGENES = Object.freeze(['icqgram']);
export const PEDIDO_MAX_URL = 2000;
export const PEDIDO_MAX_COMENTARIO = 500;
export const PEDIDO_TAG = 'icqgram';
export const PEDIDO_KV_TTL_S = 7 * 24 * 3600;
export const PEDIDO_RATE_HORA = 60;   // tope global por hora (además del tope por persona en admira.live)

const MSG_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{3,119}$/;
const IMAGEN_PATH = /\.(jpe?g|png|gif|webp|bmp|avif|heic|heif|tiff?)$/i;
const IMAGEN_QUERY = /[?&](?:format|ext|type)=(?:jpe?g|png|gif|webp|avif|heic)\b/i;
// Etiquetas que en el importador ENRUTAN (cola de playlist, prioridad de emisión, cápsula). Desde ICQGram no:
// un pedido entra al final de la cola general y alguien decide luego en Stock.
const ETIQUETAS_RUTA = /(^|[\s,;:(«"'¡¿>])#(prioridad[\s:_-]*\d?|capsula|cápsula|formato|corsair|galleon|corsair-galleon-100|emergencia)(?![\p{L}\p{N}])/giu;

/** Host que nunca se manda a descargar (red interna, Tailscale, literales privados). */
export function hostPrivado(hostname) {
  const h = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!h || h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.ts.net') || h.endsWith('.lan')) return true;
  if (/^\d+$/.test(h)) return true;   // 2130706433 = 127.0.0.1
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
  }
  if (h.includes(':')) return true;   // IPv6 literal: no hace falta para contenido público
  return false;
}

/** Primera URL http(s) del texto, sin la puntuación final pegada. null si no hay. */
export function extraerUrl(texto) {
  const m = String(texto || '').match(/https?:\/\/[^\s<>"']+/i);
  return m ? m[0].replace(/[).,;:!?»]+$/, '') : null;
}

/** URL pública válida para descargar, normalizada; o null. */
export function urlPublica(valor) {
  const s = String(valor || '').trim();
  if (!s || s.length > PEDIDO_MAX_URL) return null;
  let u;
  try { u = new URL(s); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (u.username || u.password) return null;
  if (u.port && !['80', '443'].includes(u.port)) return null;
  if (hostPrivado(u.hostname)) return null;
  u.hash = '';
  return u.toString();
}

export function esImagenDirecta(url) {
  try { const u = new URL(url); return IMAGEN_PATH.test(u.pathname) || IMAGEN_QUERY.test(u.search); } catch { return false; }
}

/** Comentario del pedido: quién lo pide y desde dónde, el texto libre sin la URL y sin etiquetas de ruta, y #icqgram. */
export function comentarioPedido({ comentario, url, nombre, origen }) {
  let libre = String(comentario || '');
  if (url) libre = libre.split(url).join(' ');
  libre = libre.replace(/https?:\/\/[^\s]+/gi, ' ').replace(ETIQUETAS_RUTA, '$1$2').replace(/\s+/g, ' ').trim().slice(0, PEDIDO_MAX_COMENTARIO);
  const quien = String(nombre || '').replace(/[\r\n#<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'alguien';
  const desde = origen === 'icqgram' ? 'ICQGram' : String(origen || 'web');
  return [libre, 'Pedido por ' + quien + ' · ' + desde + ' #' + PEDIDO_TAG].filter(Boolean).join('\n');
}

/** Valida el cuerpo que manda admira.live. Devuelve { ok:true, pedido } o { ok:false, error }. */
export function validarPedido(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, error: 'cuerpo-invalido' };
  const origen = String(body.origen || '').toLowerCase();
  if (!PEDIDO_ORIGENES.includes(origen)) return { ok: false, error: 'origen-no-admitido' };
  const msgId = String(body.msgId || '');
  if (!MSG_ID.test(msgId)) return { ok: false, error: 'msgId-invalido' };
  const url = urlPublica(body.url || extraerUrl(body.texto));
  if (!url) return { ok: false, error: 'url-no-publica' };
  const p = body.pedidoPor && typeof body.pedidoPor === 'object' ? body.pedidoPor : {};
  const email = String(p.email || '').toLowerCase().trim().slice(0, 200);
  const nombre = String(p.nombre || '').trim().slice(0, 80);
  if (!email && !nombre) return { ok: false, error: 'falta-pedidoPor' };
  const texto = String(body.comentario || body.texto || '').slice(0, 2000);
  const formato = /\b(audio|mp3)\b/i.test(texto) ? 'audio' : 'video';
  return { ok: true, pedido: { origen, msgId, url, formato, email, nombre: nombre || email.split('@')[0], comentario: comentarioPedido({ comentario: texto, url, nombre: nombre || email.split('@')[0], origen }), imagen: esImagenDirecta(url) } };
}

/** Comparación en tiempo constante de dos secretos (vía SHA-256, sin depender de timingSafeEqual de Workers). */
export async function secretoIgual(dado, esperado) {
  if (!dado || !esperado) return false;
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(String(dado))), crypto.subtle.digest('SHA-256', enc.encode(String(esperado)))]);
  const x = new Uint8Array(a), y = new Uint8Array(b);
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}

export const claveIdempotencia = (origen, msgId) => 'pedido-url:' + origen + ':' + msgId;
export const claveRate = (now = Date.now()) => 'pedido-url:rate:' + Math.floor(now / 3600000);

/** Estado visible de un registro de Enlaces creado por un pedido (o del asset publicado). */
export function estadoPedido(meta) {
  if (!meta) return { estado: 'desconocido' };
  if (meta.type && meta.type !== 'link') return { estado: 'publicado', id: meta.id, num: meta.num || null };
  const base = { id: meta.id, num: meta.num || null };
  if (meta.state === 'reintentado' || meta.phase === 'auto-retry-published') return { ...base, estado: 'publicado', assetId: meta.assetId || null };
  if (meta.state === 'resuelto') return { ...base, estado: 'ya-en-stock', assetId: meta.resolvedBy || null };
  if (meta.state === 'reintentando') return { ...base, estado: 'descargando' };
  if (meta.state === 'pendiente') return { ...base, estado: 'en-cola', intentos: Number(meta.autoRetries) || 0 };
  if (meta.state === 'failed') return { ...base, estado: meta.phase === 'proxy-unavailable' ? 'en-cola' : 'fallido', detalle: String(meta.detail || '').slice(0, 200) };
  return { ...base, estado: 'en-cola' };
}

const ADMITIDAS = 'YouTube, Vimeo, X, TikTok, Instagram, LinkedIn, Suno o Telegram';
/** Motivo legible de un pedido fallido (Carlos, 13-12-2026 14:31): código + aviso en español para el hilo. */
export function motivoFallo(meta) {
  const d = [meta && meta.detail, meta && meta.phase].map(v => String(v || '')).join(' ');
  if (/host not allowed|host-not-allowed|allowed/i.test(d)) return { motivo: 'host-no-admitido', mensaje: 'Esa web no está admitida. Prueba con ' + ADMITIDAS + '.' };
  if (/url-no-publica|private address|dirección privada/i.test(d)) return { motivo: 'url-no-publica', mensaje: 'Esa dirección no es una web pública: no se puede descargar.' };
  if (/private video|login required|sign in|members-only|age|restricted|video unavailable|not available|removed|does not exist|404/i.test(d) && !/proxy status 404/i.test(d)) return { motivo: 'no-disponible', mensaje: 'El contenido no está disponible: puede ser privado, estar borrado o pedir iniciar sesión.' };
  if (/too large|demasiado grande|413|filesize/i.test(d)) return { motivo: 'demasiado-grande', mensaje: 'El archivo es demasiado grande para descargarlo.' };
  if (/unsupported url/i.test(d)) return { motivo: 'url-no-admitida', mensaje: 'Ese enlace no se puede descargar. Prueba con ' + ADMITIDAS + '.' };
  if (/proxy-unavailable|no healthy|ningún importador/i.test(d)) return { motivo: 'importador-no-disponible', mensaje: 'El importador no está disponible ahora mismo. Vuelve a pedirlo en unos minutos.' };
  if (/proxy-ambiguous|perdió el trabajo|sin respuesta/i.test(d)) return { motivo: 'sin-confirmar', mensaje: 'No pude confirmar la descarga. Mira en Stock antes de volver a pedirlo, para no duplicarlo.' };
  if (/proxy-rejected/i.test(d)) return { motivo: 'rechazado', mensaje: 'El importador rechazó el enlace. Revisa que sea público y de una web admitida.' };
  return { motivo: 'fallo-descarga', mensaje: 'No se pudo descargar el contenido. Queda en Enlaces de Stock para revisarlo.' };
}
