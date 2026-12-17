// PresenceClock — reloj de presencia de pantallas en un Durable Object (sin KV).
// /signage/screens leía last_seen del registro KV screen:<id>, que nowUpsertScreenLoc
// sólo reescribe cada HB_REFRESH_MS (270 s) para no agotar el tope diario de KV.
// Resultado: un player vivo que late cada 45-60 s salía con age_seconds 60-270 y
// admira.live/control (umbral 60 s) lo pintaba "sin heartbeat". Este DO guarda el
// último latido de CADA POST en memoria (persistencia SQLite como mucho cada 30 s
// por pantalla) y /signage/screens lo superpone. KV no gasta ni un write más.
// Sin import de cloudflare:workers (index.js se testea con node --test): DO clásico por fetch.

const PERSIST_EVERY_MS = 30 * 1000;
const MAX_SCREENS = 500;

export class PresenceClock {
  constructor(ctx, env) {
    this.ctx = ctx; this.env = env;
    this.observations = new Map();
    this.seen = new Map();      // screen -> last_seen (ms)
    this.persisted = new Map(); // screen -> último ms escrito en storage
    ctx.blockConcurrencyWhile(async () => {
      const stored = await ctx.storage.get('seen');
      if (stored && typeof stored === 'object') {
        for (const [k, v] of Object.entries(stored)) { this.seen.set(k, v); this.persisted.set(k, v); }
      }
    });
  }
  async beat(screen, ts) {
    screen = String(screen || '').slice(0, 60);
    if (!/^[a-z0-9_-]+$/i.test(screen)) return false;
    ts = Number(ts) || Date.now();
    if ((this.seen.get(screen) || 0) >= ts) return true;
    this.seen.set(screen, ts);
    if (this.seen.size > MAX_SCREENS) {
      const oldest = [...this.seen.entries()].sort((a, b) => a[1] - b[1]).slice(0, this.seen.size - MAX_SCREENS);
      for (const [k] of oldest) { this.seen.delete(k); this.persisted.delete(k); this.observations.delete(k); }
    }
    if (ts - (this.persisted.get(screen) || 0) >= PERSIST_EVERY_MS) {
      this.persisted.set(screen, ts);
      await this.ctx.storage.put('seen', Object.fromEntries(this.seen));
    }
    return true;
  }
  async all() { return Object.fromEntries(this.seen); }
  async fetch(req) {
    if (req.method === 'POST') {
      const b = await req.json().catch(() => ({}));
      const ok = await this.beat(b.screen, b.ts);
      if (ok && this.seen.get(b.screen) === b.ts && Number.isFinite(b.ts) && typeof b.fingerprint === 'string' && b.fingerprint.length <= 20000 &&
          b.ts >= (this.observations.get(b.screen)?.ts || 0)) {
        const playhead = {};
        for (const k of ['position', 'offset', 'startedAt', 'ts']) {
          if (typeof b.playhead?.[k] === 'number' && Number.isFinite(b.playhead[k]) && b.playhead[k] >= 0) playhead[k] = b.playhead[k];
        }
        this.observations.set(b.screen, { ts: b.ts, fingerprint: b.fingerprint, ...(Object.keys(playhead).length ? {playhead} : {}) });
      }
      return Response.json({ ok });
    }
    const url=new URL(req.url);
    if(url.pathname==='/observation')return Response.json(this.observations.get(url.searchParams.get('screen'))||null);
    return Response.json(await this.all());
  }
}

function stub(env) {
  return env.PRESENCE_CLOCK ? env.PRESENCE_CLOCK.get(env.PRESENCE_CLOCK.idFromName('signage')) : null;
}
export async function presenceBeat(env, screen, ts, fingerprint, playhead) {
  const s = stub(env); if (!s) return false;
  try {
    const r = await s.fetch('https://presence/beat', { method: 'POST', body: JSON.stringify({ screen, ts, fingerprint, playhead }) });
    return !!(await r.json()).ok;
  } catch { return false; }
}
export async function presenceAll(env) {
  const s = stub(env); if (!s) return null;
  try { return await (await s.fetch('https://presence/all')).json(); } catch { return null; }
}

// Última medición real en memoria del DO; la firma impide rejuvenecer una pieza distinta.
// Tras reiniciar el DO se usa KV hasta el siguiente POST (no se inventa una posición).
export async function presenceObservation(env,screen){
 const s=stub(env);if(!s)return null;
 try{return await(await s.fetch('https://presence/observation?screen='+encodeURIComponent(screen))).json();}catch{return null;}
}
