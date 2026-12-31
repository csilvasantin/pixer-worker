import {WorkerEntrypoint} from 'cloudflare:workers';
import {generateAnnouncement} from './announcement-tts.mjs';
import {generateAdvertisingImage} from './advertising-image.mjs';
import {startMedia,getMedia,storedAnnouncement} from './xpace-media.mjs';
import worker from './index.js';
import {withPrivateStorage} from './private-storage.mjs';
export default {
  fetch(req, env, ctx) { return worker.fetch(req, withPrivateStorage(env), ctx); },
  scheduled(event, env, ctx) { return worker.scheduled(event, withPrivateStorage(env), ctx); },
};
// Cupo atómico de POST /xpacio/estimar (DCL-ddf3203078fe9471f3796130).
export {XpacioCupo} from './xpacio-cupo-do.mjs';
export {PresenceClock} from './presence-clock.mjs';
// No public route. Pages binds this entrypoint, never the full Worker.
export class AnnouncementTts extends WorkerEntrypoint {
  async generate(input) { const work=input?.archive ? storedAnnouncement(this.env,input,this.ctx) : generateAnnouncement(this.env,input);this.ctx.waitUntil(work);return work; }
  async generateImage(input) { const work=input?.owner ? startMedia(this.env,{...input,kind:'image'},this.ctx) : generateAdvertisingImage(this.env,input);this.ctx.waitUntil(work);return work; }
  async startVideo(input) { return startMedia(this.env,{...input,kind:'video'},this.ctx); }
  async getMedia(input) { return getMedia(this.env,input,this.ctx); }
}
