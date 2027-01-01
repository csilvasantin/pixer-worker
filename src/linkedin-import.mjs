// Importación pública de LinkedIn, sin iniciar sesión ni usar cookies.
import { durationSeconds } from './import-duration.mjs';

const BOT_UA = 'Mozilla/5.0 (compatible; AdmiraBot/1.0; +https://www.pixeria.com)';
const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const MAX_VIDEO = 200 * 1024 * 1024;

function parseUrl(raw, base) {
  try { return new URL(String(raw), base); } catch { return null; }
}
const isShort = u => /^(www\.)?lnkd\.in$/i.test(u?.hostname || '');
const isLinkedIn = u => /(^|\.)linkedin\.com$/i.test(u?.hostname || '');
const safe = u => u && u.protocol === 'https:' && !u.username && !u.password && !u.port;

export function isLinkedInLink(raw) {
  const u = parseUrl(raw);
  if (u && u.protocol === 'http:') u.protocol = 'https:';
  return Boolean(safe(u) && (isShort(u) || isLinkedIn(u)));
}

export function decodeEntities(s) {
  return String(s ?? '').replace(/&(#x[0-9a-f]+|#\d+|amp|quot|apos|lt|gt);/gi, (all, e) => {
    const k = e.toLowerCase();
    if (k[0] === '#') {
      const n = k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
    }
    return { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' }[k] ?? all;
  });
}

const TAG = () => /<(meta|video|source|iframe|article|link|img|title)\b((?:"[^"]*"|'[^']*'|[^'">])*)>/gi;
function attributes(s) {
  const a = {};
  for (const m of String(s).matchAll(/([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+)))?/g)) {
    a[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return a;
}
function tags(html, names) {
  const wanted = new Set(names);
  const out = [];
  for (const m of String(html).matchAll(TAG())) {
    const tag = m[1].toLowerCase();
    if (wanted.has(tag)) out.push({ tag, index: m.index, raw: m[0], ...{ attrs: attributes(m[2]) } });
  }
  return out;
}

function decodePath(s) { try { return decodeURIComponent(s); } catch { return s; } }
export function linkedInUrn(raw) {
  const u = parseUrl(raw);
  if (!u || !isLinkedIn(u)) return null;
  const path = decodePath(u.pathname);
  let m = path.match(/urn:li:(activity|ugcPost|share):(\d{10,})/i)
    || path.match(/(?:^|[-_/])(activity|ugcPost|share)-(\d{10,})/i);
  if (!m && /\/(authwall|login|uas\/login|checkpoint)/i.test(path)) {
    for (const k of ['session_redirect', 'redirect', 'redirect_uri', 'fromSignIn', 'trkSignup']) {
      const v = u.searchParams.get(k);
      if (v) {
        const target = parseUrl(v, 'https://www.linkedin.com');
        if (target && isLinkedIn(target) && !/\/(authwall|login|uas\/login|checkpoint)/i.test(target.pathname)) {
          const found = linkedInUrn(target.toString());
          if (found) return found;
        }
      }
    }
  }
  if (!m) {
    const v = u.searchParams.get('highlightedUpdateUrn') || '';
    m = v.match(/urn:li:(activity|ugcPost|share):(\d{10,})/i);
  }
  if (!m) return null;
  const type = m[1].toLowerCase() === 'ugcpost' ? 'ugcPost' : m[1].toLowerCase();
  return { type, id: m[2], urn: `urn:li:${type}:${m[2]}` };
}

function urnOf(s) {
  const m = String(s || '').match(/urn:li:(activity|ugcPost|share):(\d{10,})/i);
  if (!m) return null;
  const type = m[1].toLowerCase() === 'ugcpost' ? 'ugcPost' : m[1].toLowerCase();
  return { type, id: m[2], urn: `urn:li:${type}:${m[2]}` };
}

export function cleanLinkedInUrl(raw) {
  const u = parseUrl(raw);
  if (!u) return raw;
  u.protocol = 'https:';
  u.hash = '';
  for (const k of [...u.searchParams.keys()]) {
    if (/^(utm_|rcm$|trk|tracking|lipi$|ref)/i.test(k)) u.searchParams.delete(k);
  }
  return u.toString();
}

function mediaUrl(raw) {
  if (typeof raw !== 'string') return null;
  let s = decodeEntities(raw.trim()).replace(/\\\//g, '/');
  const u = parseUrl(s);
  if (!safe(u) || !/(^|\.)licdn\.com$/i.test(u.hostname)) return null;
  return u.toString();
}
function imageUrl(raw, base) {
  if (!raw) return null;
  if (Array.isArray(raw)) return imageUrl(raw[0], base);
  if (typeof raw === 'object') return imageUrl(raw.url || raw.contentUrl, base);
  const u = parseUrl(decodeEntities(String(raw)), base);
  return safe(u) ? u.toString() : null;
}

function isoDuration(s) {
  const m = String(s || '').match(/^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i);
  if (!m) return null;
  return durationSeconds((+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0));
}

function videoThumbnail(url) {
  return /(?:dms\.licdn\.com\/playlist\/vid\/|\/(?:videocover|thumbnail-with-play-button))/i.test(String(url || ''));
}

export function rankLinkedInVideos(candidates) {
  const unique = new Map();
  for (const c of candidates) {
    const url = mediaUrl(c.url);
    if (!url) continue;
    const type = String(c.type || '').toLowerCase();
    const u = new URL(url);
    if (type && !['video/mp4', 'application/mp4'].includes(type.split(';')[0])) continue;
    if (/\.(?:m3u8|mpd|jpe?g|png|webp|gif)(?:$|\/)/i.test(u.pathname)) continue;
    if (videoThumbnail(url) && !/\/mp4[-_/]/i.test(u.pathname)) continue;
    const isMp4 = type.includes('mp4') || /\/mp4[-_/]|\.mp4$/i.test(u.pathname);
    if (!isMp4) continue;
    const q = u.pathname.match(/mp4[-_](\d+)p/i);
    const resolution = q ? +q[1] : (+c.resolution || 0);
    const bitrate = +c.bitrate || 0;
    const prev = unique.get(url);
    unique.set(url, { url, type: 'video/mp4', resolution: Math.max(resolution, prev?.resolution || 0), bitrate: Math.max(bitrate, prev?.bitrate || 0) });
  }
  return [...unique.values()].sort((a, b) => b.resolution - a.resolution || b.bitrate - a.bitrate);
}

export function parseLinkedInPage(htmlInput, pageUrl, expected = null) {
  const html = String(htmlInput || '');
  const all = tags(html, ['meta', 'link', 'article']);
  const meta = {};
  for (const t of all) if (t.tag === 'meta') {
    const k = (t.attrs.property || t.attrs.name || '').toLowerCase();
    if (k && t.attrs.content != null && !(k in meta)) meta[k] = t.attrs.content;
  }
  const canonicalTag = all.find(t => t.tag === 'link' && /\bcanonical\b/i.test(t.attrs.rel || ''));
  const canonical = linkedInUrn(canonicalTag?.attrs.href || '') ? cleanLinkedInUrl(canonicalTag.attrs.href) : null;

  const articles = all.filter(t => t.tag === 'article');
  const mainArticles = articles.filter(t => /main-feed-activity(?:-card|-embed-card)/.test(t.attrs.class || ''));
  let main = mainArticles[0] || articles[0] || null;
  if (expected) {
    const matching = (mainArticles.length ? mainArticles : articles).find(t =>
      ['data-activity-urn', 'data-attributed-urn', 'data-featured-activity-urn', 'data-urn']
        .some(k => urnOf(t.attrs[k])?.id === expected.id));
    if (matching) main = matching;
  }
  const aliases = new Map();
  const addAlias = x => { if (x) aliases.set(x.id, x); };
  addAlias(expected);
  addAlias(linkedInUrn(pageUrl));

  if (main) {
    const ids = ['data-activity-urn', 'data-attributed-urn', 'data-featured-activity-urn', 'data-urn']
      .map(k => urnOf(main.attrs[k])).filter(Boolean);
    if (expected && ids.length && !ids.some(x => x.id === expected.id)) {
      return { kind: 'unknown', candidates: [], aliases: [...aliases.values()], image: null, pageUrl };
    }
    ids.forEach(addAlias);
  }

  let scope = html;
  if (main) {
    let depth = 1;
    let end = html.length;
    const scan = /<\/?article\b(?:(?:"[^"]*"|'[^']*'|[^'">])*)>/gi;
    scan.lastIndex = main.index + main.raw.length;
    for (let m; (m = scan.exec(html)); ) {
      if (/^<\/article/i.test(m[0])) depth--; else depth++;
      if (depth === 0) { end = m.index; break; }
    }
    scope = html.slice(main.index, end);
  }

  const candidates = [];
  let hasVideo = false;
  let thumbnail = null;
  let duration = null;
  let title = null;
  let ldImage = null;
  let recognized = Boolean(main && mainArticles.includes(main)) || /^d_public_post(?:_embed)?$/.test(meta.pagekey || '');
  let embed = null;

  const add = (url, type = '', bitrate = 0, resolution = 0) => {
    if (url) candidates.push({ url, type, bitrate, resolution });
  };

  for (const v of tags(scope, ['video'])) {
    hasVideo = true;
    const a = v.attrs;
    thumbnail ||= imageUrl(a['data-poster-url'] || a.poster, pageUrl);
    if (a['data-sources']) {
      try {
        const sources = JSON.parse(a['data-sources']);
        if (Array.isArray(sources)) for (const s of sources) {
          add(s?.src || s?.url, s?.type || '', +(s?.['data-bitrate'] || s?.bitrate || 0), +(s?.height || 0));
        }
      } catch {}
    }
    if (a.src) add(a.src, a.type || (/mp4/i.test(a.src) ? 'video/mp4' : ''), 0);
    const close = scope.indexOf('</video>', v.index);
    const inner = close >= 0 ? scope.slice(v.index + v.raw.length, close) : '';
    for (const s of tags(inner, ['source'])) add(s.attrs.src, s.attrs.type || '', +(s.attrs['data-bitrate'] || 0));
  }
  if (/data-test-id=["']feed-native-video-content["']/i.test(scope)) hasVideo = true;
  for (const f of tags(scope, ['iframe'])) {
    const u = parseUrl(f.attrs.src || f.attrs['data-src'] || '');
    if (u && /(^|\.)(youtube\.com|youtube-nocookie\.com|vimeo\.com)$/i.test(u.hostname) && /embed|player|video/.test(u.href)) hasVideo = true;
  }

  const roots = [];
  for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const d = JSON.parse(m[1].trim());
      const list = Array.isArray(d) ? d : [d];
      for (const x of list) {
        if (!x || typeof x !== 'object') continue;
        roots.push(x);
        if (Array.isArray(x['@graph'])) roots.push(...x['@graph']);
      }
    } catch {}
  }
  const types = x => [].concat(x?.['@type'] || []).map(String);
  const visitVideo = (v, depth = 0) => {
    if (!v || typeof v !== 'object' || depth > 5) return;
    if (Array.isArray(v)) { for (const x of v) visitVideo(x, depth + 1); return; }
    if (types(v).includes('VideoObject')) {
      hasVideo = true;
      thumbnail ||= imageUrl(v.thumbnailUrl, pageUrl);
      duration ||= isoDuration(v.duration);
      if (v.contentUrl) {
        const u = mediaUrl(v.contentUrl);
        add(v.contentUrl, v.encodingFormat || (u && /\/playlist\/vid\/|\.mp4(?:$|\?)/i.test(u) && !/m3u8|mpd/.test(u) ? 'video/mp4' : ''), 0);
      }
      if (v.embedUrl) {
        const e = linkedInUrn(v.embedUrl);
        if (e) { addAlias(e); embed ||= e; }
      }
      if (v.encoding) visitVideo(v.encoding, depth + 1);
      if (v.encodings) visitVideo(v.encodings, depth + 1);
    }
  };
  for (const r of roots) {
    if (!r || typeof r !== 'object') continue;
    const ts = types(r);
    if (!ts.some(t => ['VideoObject', 'SocialMediaPosting', 'DiscussionForumPosting', 'Article', 'NewsArticle', 'BlogPosting'].includes(t))) continue;
    const rid = linkedInUrn(r['@id'] || r.url || '');
    if (rid && aliases.size && !aliases.has(rid.id)) {
      // No se mezclan publicaciones relacionadas.
      continue;
    }
    recognized = true;
    addAlias(rid);
    title ||= typeof r.headline === 'string' ? r.headline : (typeof r.name === 'string' ? r.name : null);
    ldImage ||= imageUrl(r.image, pageUrl);
    visitVideo(r);
    visitVideo(r.video);
    visitVideo(r.sharedContent);
    if (r.mainEntity && typeof r.mainEntity === 'object') visitVideo(r.mainEntity);
  }

  for (const k of ['og:video', 'og:video:url', 'og:video:secure_url', 'twitter:player:stream']) {
    if (!meta[k]) continue;
    hasVideo = true;
    const mime = meta['og:video:type'] || '';
    const u = mediaUrl(meta[k]);
    if (u && !/m3u8|mpd/.test(new URL(u).pathname)) add(meta[k], mime === 'video/mp4' || !mime ? 'video/mp4' : mime);
  }

  // Algunas variantes guardan las fuentes en JSON escapado dentro del post principal.
  if (!rankLinkedInVideos(candidates).length && (hasVideo || main)) {
    const normalized = decodeEntities(scope).replace(/\\u002[fF]/g, '/').replace(/\\\//g, '/');
    for (const m of normalized.matchAll(/https:\/\/(?:[a-z0-9-]+\.)*licdn\.com\/[^\s"'<>\\]+/gi)) {
      if (/\/mp4[-_]\d+p|\.mp4(?:\?|$)/i.test(m[0])) add(m[0], 'video/mp4');
    }
  }

  let image = imageUrl(meta['og:image'] || meta['og:image:url'] || meta['twitter:image'], pageUrl) || ldImage;
  if (!image && main) {
    for (const im of tags(scope, ['img'])) {
      const candidate = imageUrl(im.attrs['data-delayed-url'] || im.attrs.src || im.attrs['data-src'], pageUrl);
      if (candidate && /feedshare|article-cover|shrink_/i.test(candidate) && !/profile-displayphoto/i.test(candidate)) {
        image = candidate; break;
      }
    }
  }
  if (videoThumbnail(image) || videoThumbnail(ldImage)) hasVideo = true;
  const ranked = rankLinkedInVideos(candidates);
  if (ranked.length) hasVideo = true;

  const publicUrn = linkedInUrn(meta['lnkd:url'] || '') || linkedInUrn(canonical || '');
  if (publicUrn && (!expected || aliases.has(publicUrn.id) || recognized)) {
    if (!expected || aliases.has(publicUrn.id)) addAlias(publicUrn);
  }
  const kind = hasVideo ? 'video' : recognized ? 'image' : 'unknown';
  return {
    kind, candidates: ranked, image: kind === 'unknown' ? null : image,
    thumbnail: thumbnail || image || null, duration,
    title: title || meta['og:title'] || null,
    aliases: [...aliases.values()], pageUrl: cleanLinkedInUrl(pageUrl),
    canonical, embed,
  };
}

async function readLimited(r, max) {
  if (!r.body) return '';
  const reader = r.body.getReader();
  const chunks = []; let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) {
        const keep = value.subarray(0, Math.max(0, value.byteLength - (size - max)));
        chunks.push(keep);
        await reader.cancel().catch(() => {});
        break;
      }
      chunks.push(value);
    }
  } finally { try { reader.releaseLock(); } catch {} }
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.byteLength, 0));
  let p = 0;
  for (const c of chunks) { out.set(c, p); p += c.byteLength; }
  return new TextDecoder().decode(out);
}

function htmlRedirect(html, base) {
  for (const t of tags(html, ['meta'])) {
    if ((t.attrs['http-equiv'] || '').toLowerCase() === 'refresh') {
      const m = String(t.attrs.content || '').match(/url\s*=\s*['"]?([^'"]+)/i);
      if (m) return parseUrl(m[1].trim(), base);
    }
  }
  return null;
}

async function fetchPage(start, fetchImpl, ua) {
  let current = parseUrl(start);
  if (current && current.protocol === 'http:') current.protocol = 'https:';
  const seen = [];
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  try {
    for (let hop = 0; hop < 6; hop++) {
      if (!safe(current)) return { status: 0, url: current?.href || start, seen, error: 'redirect-invalid' };
      if (!isShort(current) && !isLinkedIn(current)) {
        const previous = seen.length ? parseUrl(seen[seen.length - 1]) : null;
        if (previous && isShort(previous)) return { external: current.href, url: current.href, seen };
        return { status: 0, url: current.href, seen, error: 'redirect-outside-linkedin' };
      }
      seen.push(current.href);
      const r = await fetchImpl(current.href, {
        headers: { 'User-Agent': ua, Accept: 'text/html', 'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8' },
        redirect: 'manual', signal: ctrl.signal,
      });
      if (r.status >= 300 && r.status < 400 && r.headers.get('Location')) {
        const next = parseUrl(r.headers.get('Location'), current.href);
        try { await r.body?.cancel(); } catch {}
        if (next && next.protocol === 'http:' && (isLinkedIn(next) || isShort(next))) next.protocol = 'https:';
        current = next;
        continue;
      }
      if (!r.ok) {
        try { await r.body?.cancel(); } catch {}
        return { status: r.status, url: current.href, seen };
      }
      const html = await readLimited(r, 3 * 1024 * 1024);
      if (isShort(current)) {
        const next = htmlRedirect(html, current.href);
        if (next) { current = next; continue; }
      }
      return { status: r.status, url: current.href, html, seen };
    }
    return { status: 0, url: current?.href || start, seen, error: 'too-many-redirects' };
  } catch (e) {
    return { status: 0, url: current?.href || start, seen, error: String(e?.name || 'fetch-error') };
  } finally { clearTimeout(timer); }
}

export async function resolveLinkedIn(link, { fetchImpl = fetch } = {}) {
  const base = { kind: 'unknown', candidates: [], image: null, aliases: [], attempts: [] };
  if (!isLinkedInLink(link)) return { ...base, kind: 'external', external: link };
  const aliases = new Map();
  const remember = xs => { for (const x of xs || []) if (x) aliases.set(x.id, x); };
  remember([linkedInUrn(link)].filter(Boolean));
  const queue = [];
  const visited = new Set();
  let initial = link;
  const first = parseUrl(link); first.protocol = 'https:'; initial = first.href;
  queue.push({ url: initial, ua: BOT_UA });
  let result = { ...base };
  let videoHint = false;
  let imageResult = null;
  let fallbackAdded = false;

  while (queue.length && visited.size < 5) {
    const job = queue.shift();
    const key = job.url + '|' + job.ua;
    if (visited.has(key)) continue;
    visited.add(key);
    const page = await fetchPage(job.url, fetchImpl, job.ua);
    if (page.external) return { ...base, kind: 'external', external: page.external };
    for (const u of page.seen || []) remember([linkedInUrn(u)].filter(Boolean));
    const expected = linkedInUrn(job.url) || [...aliases.values()][0] || null;
    // El identificador de la variante redirigida puede diferir, pero ambos son del mismo post.
    let parsed = { kind: 'unknown', candidates: [], aliases: [] };
    const login = /\/(authwall|login|uas\/login|checkpoint)(?:\/|$|\?)/i.test(parseUrl(page.url || '')?.pathname || '');
    if (page.html && !login) {
      parsed = parseLinkedInPage(page.html, page.url, expected);
      if (parsed.kind === 'unknown' && expected) {
        // La redirección pública puede convertir ugcPost/share en activity.
        const redirected = [...(page.seen || [])].reverse().map(linkedInUrn).find(Boolean);
        if (redirected && redirected.id !== expected.id) parsed = parseLinkedInPage(page.html, page.url, redirected);
      }
    }
    remember(parsed.aliases);
    result.attempts.push({ status: page.status || 0, kind: parsed.kind, login });
    if (parsed.kind === 'video') {
      videoHint = true;
      if (parsed.candidates.length) {
        return { ...base, ...parsed, aliases: [...aliases.values()], attempts: result.attempts };
      }
      result = { ...result, ...parsed, attempts: result.attempts };
    } else if (parsed.kind === 'image' && !videoHint) {
      imageResult = parsed;
      return { ...base, ...parsed, aliases: [...aliases.values()], attempts: result.attempts };
    }
    if (!fallbackAdded) {
      const ids = [...aliases.values()];
      // Preferir activity, si se conoce; conservar ugcPost/share en caso contrario.
      ids.sort((a, b) => Number(b.type === 'activity') - Number(a.type === 'activity'));
      const id = ids[0];
      if (id) {
        fallbackAdded = true;
        queue.push({ url: `https://www.linkedin.com/embed/feed/update/${id.urn}`, ua: BOT_UA });
        queue.push({ url: `https://www.linkedin.com/feed/update/${id.urn}/`, ua: BROWSER_UA });
        if (ids[1]) queue.push({ url: `https://www.linkedin.com/embed/feed/update/${ids[1].urn}`, ua: BROWSER_UA });
      }
    } else if (queue.length === 0 && !visited.has(initial + '|' + BROWSER_UA) && !isShort(parseUrl(initial))) {
      queue.push({ url: cleanLinkedInUrl(initial), ua: BROWSER_UA });
    }
  }
  // Si el primer intento fue un acortador que falló y no se pudo identificar el post, se reintenta.
  if (!aliases.size && isShort(first)) {
    const page = await fetchPage(initial, fetchImpl, BROWSER_UA);
    if (page.external) return { ...base, kind: 'external', external: page.external };
    const expected = [...(page.seen || [])].reverse().map(linkedInUrn).find(Boolean) || null;
    if (page.html) {
      const p = parseLinkedInPage(page.html, page.url, expected);
      return { ...base, ...p, attempts: [...result.attempts, { status: page.status || 0, kind: p.kind }] };
    }
    if (expected) {
      const e = await fetchPage(`https://www.linkedin.com/embed/feed/update/${expected.urn}`, fetchImpl, BOT_UA);
      if (e.html) return { ...base, ...parseLinkedInPage(e.html, e.url, expected), attempts: result.attempts };
    }
  }
  return { ...result, kind: videoHint ? 'video' : (imageResult ? 'image' : 'unknown'), aliases: [...aliases.values()] };
}

function concat(chunks) {
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.byteLength, 0));
  let p = 0; for (const c of chunks) { out.set(c, p); p += c.byteLength; }
  return out;
}

async function storeResponse(bucket, key, r, options) {
  const type = (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (type && !['video/mp4', 'application/mp4', 'application/octet-stream', 'binary/octet-stream'].includes(type)) throw new Error('linkedin-not-mp4');
  const declared = Number(r.headers.get('content-length') || 0);
  if (declared > MAX_VIDEO) throw new Error('linkedin-video-too-big');
  if (!r.body) throw new Error('linkedin-video-empty');
  const reader = r.body.getReader();
  const initial = []; let initialSize = 0;
  while (initialSize < 12) {
    const { done, value } = await reader.read();
    if (done) break;
    initial.push(value); initialSize += value.byteLength;
  }
  const head = concat(initial);
  if (head.length < 12 || String.fromCharCode(...head.subarray(4, 8)) !== 'ftyp') {
    await reader.cancel().catch(() => {});
    throw new Error('linkedin-not-mp4');
  }
  let size = head.length;
  let sent = false;
  const stream = new ReadableStream({
    async pull(c) {
      try {
        if (!sent) { sent = true; c.enqueue(head); return; }
        const { done, value } = await reader.read();
        if (done) {
          if (declared && !r.headers.get('content-encoding') && size !== declared) throw new Error('linkedin-video-incomplete');
          c.close(); return;
        }
        size += value.byteLength;
        if (size > MAX_VIDEO) throw new Error('linkedin-video-too-big');
        c.enqueue(value);
      } catch (e) { await reader.cancel().catch(() => {}); c.error(e); }
    },
    cancel(reason) { return reader.cancel(reason); },
  });
  if (declared > 0 && !r.headers.get('content-encoding') && typeof globalThis.FixedLengthStream === 'function') {
    const fixed = new globalThis.FixedLengthStream(declared);
    await Promise.all([stream.pipeTo(fixed.writable), bucket.put(key, fixed.readable, options)]);
  } else if (typeof globalThis.FixedLengthStream !== 'function' || !declared || r.headers.get('content-encoding')) {
    // Sin longitud conocida se limita la memoria; las CDN de LinkedIn envían Content-Length.
    const chunks = []; let n = 0;
    const rd = stream.getReader();
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      n += value.byteLength;
      if (n > 48 * 1024 * 1024) { await rd.cancel(); throw new Error('linkedin-video-length-unknown'); }
      chunks.push(value);
    }
    await bucket.put(key, concat(chunks), options);
  }
  const saved = await bucket.head(key);
  if (!saved || saved.size !== size || size <= 0) throw new Error('linkedin-video-store-failed');
  return size;
}

const boxName = (b, p) => String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7]);
function boxHeader(b, p = 0) {
  if (b.length - p < 8) throw new Error('mp4-invalid-box');
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let size = v.getUint32(p), header = 8;
  if (size === 1) {
    if (b.length - p < 16) throw new Error('mp4-invalid-box');
    size = Number(v.getBigUint64(p + 8)); header = 16;
  }
  return { size, header, name: boxName(b, p) };
}

export async function inspectStoredMp4(bucket, key) {
  const head = await bucket.head(key);
  if (!head) throw new Error('mp4-missing');
  const total = head.size;
  const read = async (offset, length) => {
    const o = await bucket.get(key, { range: { offset, length: Math.min(length, total - offset) } });
    if (!o) throw new Error('mp4-missing');
    return new Uint8Array(await o.arrayBuffer());
  };
  let moov = null;
  for (let p = 0, n = 0; p + 8 <= total && n < 100; n++) {
    const b = await read(p, Math.min(16, total - p));
    const h = boxHeader(b);
    const size = h.size || total - p;
    if (size < h.header || p + size > total) throw new Error('mp4-invalid-size');
    if (h.name === 'moov') {
      if (size > 16 * 1024 * 1024) throw new Error('mp4-metadata-too-big');
      moov = await read(p, size);
      break;
    }
    p += size;
  }
  if (!moov) throw new Error('mp4-moov-missing');
  let width = 0, height = 0, duration = null;
  const walk = (start, end, depth) => {
    if (depth > 3) return;
    for (let p = start; p + 8 <= end;) {
      const h = boxHeader(moov, p);
      const size = h.size || end - p;
      if (size < h.header || p + size > end) throw new Error('mp4-invalid-size');
      const v = new DataView(moov.buffer, moov.byteOffset + p, size);
      const d = h.header;
      if (h.name === 'moov' || h.name === 'trak') walk(p + d, p + size, depth + 1);
      if (h.name === 'mvhd' && size >= d + 20) {
        const version = moov[p + d];
        const at = d + (version === 1 ? 20 : 12);
        if (version === 0 && at + 8 <= size) duration = durationSeconds(v.getUint32(at + 4) / v.getUint32(at));
        if (version === 1 && at + 12 <= size) duration = durationSeconds(Number(v.getBigUint64(at + 4)) / v.getUint32(at));
      }
      if (h.name === 'tkhd' && size >= 52) {
        let w = Math.round(v.getUint32(size - 8) / 65536);
        let ht = Math.round(v.getUint32(size - 4) / 65536);
        const matrix = size - 44;
        const a = v.getInt32(matrix), b = v.getInt32(matrix + 4);
        const c = v.getInt32(matrix + 12), dd = v.getInt32(matrix + 16);
        if (a === 0 && dd === 0 && (b !== 0 || c !== 0)) [w, ht] = [ht, w];
        if (w * ht > width * height) { width = w; height = ht; }
      }
      p += size;
    }
  };
  walk(0, moov.length, 0);
  if (!width || !height) throw new Error('mp4-video-track-missing');
  return { width, height, durationSeconds: duration, size: total };
}

async function fetchMedia(url, fetchImpl, signal) {
  let current = parseUrl(url);
  for (let i = 0; i < 4; i++) {
    if (!safe(current) || !/(^|\.)licdn\.com$/i.test(current.hostname)) throw new Error('linkedin-media-host');
    const r = await fetchImpl(current.href, { redirect: 'manual', signal, headers: { 'User-Agent': BOT_UA, Accept: 'video/mp4,video/*;q=0.9,*/*;q=0.5' } });
    if (r.status >= 300 && r.status < 400 && r.headers.get('Location')) {
      const next = parseUrl(r.headers.get('Location'), current.href);
      try { await r.body?.cancel(); } catch {}
      current = next;
      continue;
    }
    if (!r.ok) {
      try { await r.body?.cancel(); } catch {}
      throw new Error('linkedin-media-' + r.status);
    }
    return r;
  }
  throw new Error('linkedin-media-redirects');
}

export async function storeLinkedInVideo(bucket, resolved, { key, fetchImpl = fetch } = {}) {
  const target = key || `uploads/linkedin-${crypto.randomUUID()}.mp4`;
  let last = new Error('linkedin-video-unavailable');
  for (const c of (resolved.candidates || []).slice(0, 3)) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 120000);
    try {
      const r = await fetchMedia(c.url, fetchImpl, ctrl.signal);
      await storeResponse(bucket, target, r, { httpMetadata: { contentType: 'video/mp4', cacheControl: 'public, max-age=31536000, immutable' } });
      const info = await inspectStoredMp4(bucket, target);
      return { key: target, ...info, durationSeconds: info.durationSeconds || resolved.duration || null };
    } catch (e) {
      last = e;
      await bucket.delete(target).catch(() => {});
      console.warn(JSON.stringify({ message: 'linkedin video download failed', resolution: c.resolution || null, detail: String(e?.message || e).slice(0, 160) }));
    } finally { clearTimeout(timer); }
  }
  throw last;
}

function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export async function linkedInPoster(resolved, { fetchImpl = fetch } = {}) {
  const src = resolved.thumbnail || resolved.image;
  if (!src) return null;
  try {
    const r = await fetchMedia(src, fetchImpl, AbortSignal.timeout(10000));
    const type = (r.headers.get('content-type') || '').split(';')[0].toLowerCase();
    if (!['image/jpeg', 'image/webp'].includes(type) || Number(r.headers.get('content-length') || 0) > 400 * 1024) {
      await r.body?.cancel().catch(() => {});
      return null;
    }
    const bytes = new Uint8Array(await r.arrayBuffer());
    if (bytes.length < 200 || bytes.length > 400 * 1024) return null;
    return { bytes, mime: type, ext: type === 'image/webp' ? 'webp' : 'jpg', data: `data:${type};base64,${toBase64(bytes)}` };
  } catch { return null; }
}

export function repairableLinkedInImage(meta) {
  return Boolean(meta && !meta.oculto && meta.type === 'image' && meta.motor === 'Telegram Import'
    && isLinkedInLink(meta.prompt) && !meta.capsuleSource && !meta.capsula && !meta.parentId);
}
