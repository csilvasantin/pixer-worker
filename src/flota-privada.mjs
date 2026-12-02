// Encargo #8073 (Carlos, 2-dic-2026): la API de flota no enseña direcciones de red ni huellas de equipo a
// quien no se identifica. /signage/screens y GET /signage/now siguen respondiendo igual a los players y a los
// paneles (presencia, qué emite, versión, pantalla), pero sin credencial se quitan:
//   · la IP pública del player (__ip → ip) que guarda POST /signage/now;
//   · el nombre del equipo (machine), el User-Agent y la telemetría de red/sistema del dispositivo.
// Con clave de flota (FLEET_KEY / NOTIFY_KEY / clave HMAC de agente) o sesión válida (authorizePaidGeneration)
// la respuesta sale completa, como antes.

/** Copia de un registro screen:<id> sin direcciones ni huellas. */
export function screenPublica(s) {
  if (!s || typeof s !== 'object') return s;
  const { user_agent, machine, ip, __ip, ...resto } = s;
  if (resto.device) resto.device = devicePublico(resto.device);
  return resto;
}

/** device sin red ni identificadores: se quedan pantalla, versión de player y e-ink. */
export function devicePublico(d) {
  if (!d || typeof d !== 'object') return d;
  const { network, system, ...resto } = d;
  if (resto.software && typeof resto.software === 'object') {
    const { userAgent, ...sw } = resto.software;
    resto.software = sw;
  }
  return resto;
}

/** Cuerpo de GET /signage/now sin la IP ni las huellas del equipo. */
export function nowPublico(body) {
  if (!body || typeof body !== 'object') return body;
  return { ...body, ip: null, device: devicePublico(body.device) };
}

/** ¿Quien llama puede ver la flota completa? Sin credencial ni lo intenta (nada de red). */
export async function flotaCompleta(req, env, authorize) {
  const h = req && req.headers;
  if (!h || !(h.get('Authorization') || h.get('X-Fleet-Key') || h.get('X-Notify-Key'))) return false;
  try { return !!(await authorize(req, env)).ok; } catch { return false; }
}

// Token de sesión de admira.tv (iss admira.tv, encargo #5979): se comprueba en su /auth/verify, como ya se hace
// con admira.store, xpaceos y admira.studio. Sólo para LEER la flota completa: no abre generación de pago.
const VERIFICA_TV = 'https://admira.tv/auth/verify';
const ORIGENES_TV = new Set(['https://admira.tv', 'https://www.admira.tv']);
const vistos = new Map();   // token → exp (ms), por isolate; evita una verificación por cada sondeo del panel

export async function tokenAdmiraTv(req, fetchImpl = fetch, now = Date.now()) {
  if (!ORIGENES_TV.has(req.headers.get('Origin') || '')) return false;
  const bearer = (/^Bearer\s+(\S{20,4096})$/i.exec(req.headers.get('Authorization') || '') || [])[1];
  if (!bearer) return false;
  const exp = vistos.get(bearer);
  if (exp && exp > now) return true;
  try {
    const r = await fetchImpl(VERIFICA_TV, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: bearer }), signal: AbortSignal.timeout(5000) });
    const d = await r.json().catch(() => ({}));
    if (!(r.ok && d && d.ok)) return false;
    if (vistos.size > 500) vistos.clear();
    vistos.set(bearer, Math.min(now + 5 * 60 * 1000, (Number(d.exp) || 0) * 1000));
    return true;
  } catch { return false; }
}

/** Autorización para leer la flota completa: token de admira.tv o lo mismo que la generación de pago (flota/sesión). */
export function autorizaFlota(authorizePaid, fetchImpl = fetch) {
  return async (req, env) => ((await tokenAdmiraTv(req, fetchImpl)) ? { ok: true, via: 'admira.tv' } : authorizePaid(req, env));
}
