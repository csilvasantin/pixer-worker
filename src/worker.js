import {WorkerEntrypoint} from 'cloudflare:workers';
import {generateAnnouncement} from './announcement-tts.mjs';
import {generateAdvertisingImage} from './advertising-image.mjs';
import {startMedia,getMedia,storedAnnouncement} from './xpace-media.mjs';
import worker from './index.js';
import {withPrivateStorage} from './private-storage.mjs';
import {contenidosTrabajosHandler, coordinar} from './contenidos-trabajos.mjs';
const recuperarContenidos = env => coordinar(env, { accion: 'recuperar' });
export default {
  fetch(req, env, ctx) {
    const path = new URL(req.url).pathname;
    if (path === '/contenidos-trabajos' || path === '/contenidos-trabajos/archivo' || path === '/contenidos-trabajos/clip') return contenidosTrabajosHandler(req, env);
    return worker.fetch(req, withPrivateStorage(env), ctx);
  },
  scheduled(event, env, ctx) {
    if (event?.cron === '*/2 * * * *' && env.CONTENIDOS_TRABAJOS) ctx.waitUntil(recuperarContenidos(withPrivateStorage(env)).catch(e => console.warn('[contenidos] recuperación: ' + String(e?.message || e).slice(0, 160))));
    return worker.scheduled(event, withPrivateStorage(env), ctx);
  },
};
// Cupo atómico de POST /xpacio/estimar (DCL-ddf3203078fe9471f3796130).
export {XpacioCupo} from './xpacio-cupo-do.mjs';
export {PresenceClock} from './presence-clock.mjs';
export {ContenidosTrabajos} from './contenidos-trabajos.mjs';
// No public route. Pages binds this entrypoint, never the full Worker.
export class AnnouncementTts extends WorkerEntrypoint {
  async generate(input) { const work=input?.archive ? storedAnnouncement(this.env,input,this.ctx) : generateAnnouncement(this.env,input);this.ctx.waitUntil(work);return work; }
  async generateImage(input) { const work=input?.owner ? startMedia(this.env,{...input,kind:'image'},this.ctx) : generateAdvertisingImage(this.env,input);this.ctx.waitUntil(work);return work; }
  async startVideo(input) { return startMedia(this.env,{...input,kind:'video'},this.ctx); }
  async getMedia(input) { return getMedia(this.env,input,this.ctx); }
}
