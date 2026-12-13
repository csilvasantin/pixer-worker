// Reintento automático de «Enlaces» y vigilancia de los importadores (13-dic-2026).
//
// Por qué: el 13-dic el Mac Studio se reinició con Tailscale parado y el Mac Mini llevaba
// desde el 20-nov devolviendo 401 (Guardia sin cabecera). El bot contestó «Ningún importador
// disponible», guardó los enlaces en Enlaces… y nadie los volvió a mirar ni se enteró de que
// los dos Macs estaban mudos. Módulo puro (sin red ni KV) para poder testearlo.

export const TUBE_RETRY_MAX = 5;                         // intentos automáticos por enlace
export const TUBE_RETRY_WINDOW_MS = 24 * 60 * 60 * 1000; // sólo enlaces de las últimas 24 h
export const TUBE_RETRY_MIN_GAP_MS = 4 * 60 * 1000;      // no reintentar el mismo antes de 4 min
export const TUBE_DOWN_ALERT_MS = 10 * 60 * 1000;        // los dos mudos 10 min → una alerta
export const TUBE_WATCH_KEY = 'tube-importers-watch';
export const TUBE_LINK_PREFIX = 'stock/link-';

// Milisegundos de creación a partir de la clave R2 «stock/link-<ts>-<rnd>/meta.json».
export function linkKeyTs(key) {
  const m = /^stock\/link-(\d{12,14})-[a-z0-9]+\/meta\.json$/.exec(String(key || ''));
  return m ? Number(m[1]) : 0;
}

// ¿Este registro de Enlaces se puede reintentar ahora? Sólo los «proxy-unavailable»: ahí el
// importador dijo «no» de forma explícita, así que no hay riesgo de doble importación. Los
// «proxy-ambiguous» (pudo aceptarse) y los «job-error» (yt-dlp falló) NUNCA.
export function retryCandidate(meta, now = Date.now(), { max = TUBE_RETRY_MAX, windowMs = TUBE_RETRY_WINDOW_MS, gapMs = TUBE_RETRY_MIN_GAP_MS } = {}) {
  if (!meta || meta.type !== 'link') return false;
  // Pedido de ICQGram (13-dic-2026): nace «pendiente» y se lanza igual que un «proxy-unavailable».
  const pedido = meta.state === 'pendiente' && meta.phase === 'pedido';
  if (!pedido && (meta.state !== 'failed' || meta.phase !== 'proxy-unavailable')) return false;
  if (!/^https?:\/\//i.test(String(meta.url || meta.prompt || ''))) return false;
  const created = Date.parse(meta.createdAt || '') || 0;
  if (!created || now - created > windowMs) return false;
  const n = Number(meta.autoRetries) || 0;
  if (n >= max) return false;
  const last = Date.parse(meta.lastAutoRetryAt || '') || 0;
  if (last && now - last < gapMs) return false;
  return true;
}

// Registro en vuelo (reintento aceptado por un importador) que hay que seguir.
export function retryInFlight(meta) {
  return !!(meta && meta.type === 'link' && meta.state === 'reintentando' && meta.retryJobId && meta.retryBase);
}

// Máquina de estados de la alerta «ningún importador sano».
// prev: { downSince, alerted } · devuelve { next, alert: 'down' | 'up' | null }.
export function tubeWatchStep(prev, anyHealthy, now = Date.now(), thresholdMs = TUBE_DOWN_ALERT_MS) {
  const p = prev && typeof prev === 'object' ? prev : {};
  if (anyHealthy) {
    return { next: { downSince: 0, alerted: false }, alert: p.alerted ? 'up' : null };
  }
  const downSince = Number(p.downSince) || now;
  if (!p.alerted && now - downSince >= thresholdMs) {
    return { next: { ...p, downSince, alerted: true, alertedAt: now }, alert: 'down' };
  }
  return { next: { ...p, downSince, alerted: !!p.alerted }, alert: null };
}

// Nombre legible de una base sin exponer direcciones.
export function tubeBaseLabel(base) {
  const b = String(base || '');
  if (/macstudio/i.test(b)) return 'Mac Studio';
  if (/macmini/i.test(b)) return 'Mac Mini';
  try { return new URL(b).hostname.split('.')[0]; } catch { return 'importador'; }
}
