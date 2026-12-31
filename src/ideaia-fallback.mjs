// Proveedores alternativos cuando la API directa de Gemini no está disponible.
export function parseJson(text) {
  if (text && typeof text === 'object') return text;
  let s = String(text || '').trim().replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  if (s.startsWith('```')) s = s.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  try { return JSON.parse(s); } catch {
    const a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a >= 0 && b > a) return JSON.parse(s.slice(a, b + 1));
    throw new Error('ia-json-invalido');
  }
}
export function timeout(promise, ms, name = 'ia') {
  let t;
  return Promise.race([
    promise,
    new Promise((_, reject) => { t = setTimeout(() => reject(new Error(name + '-tiempo')), ms); }),
  ]).finally(() => clearTimeout(t));
}
const warn = e => console.warn('[ideaia-respaldo] ' + String(e?.message || e).slice(0, 200));

function responseText(d) {
  const v = d?.choices?.[0]?.message?.content ?? d?.response ?? d?.result?.response;
  if (Array.isArray(v)) return v.map(x => x?.text || '').join('');
  return v;
}

export async function workersAI(env, prompt, parts = [], validate = () => true) {
  if (!env?.AI) throw new Error('workers-ai-no-configurado');
  const images = parts.filter(p => p.inline_data?.mime_type?.startsWith('image/'));
  const content = images.length
    ? [{ type: 'text', text: prompt }, ...images.map(p => ({ type: 'image_url', image_url: { url: 'data:' + p.inline_data.mime_type + ';base64,' + p.inline_data.data } }))]
    : prompt;
  let last;
  for (const model of ['@cf/google/gemma-4-26b-a4b-it', '@cf/meta/llama-4-scout-17b-16e-instruct']) {
    try {
      const d = await timeout(env.AI.run(model, {
        messages: [{ role: 'user', content }], temperature: 0.3, max_tokens: 6000,
      }), 60000, 'workers-ai');
      const parsed = parseJson(responseText(d));
      if (!validate(parsed)) throw new Error('ia-respuesta-incompleta');
      return parsed;
    } catch (e) { last = e; warn(e); }
  }
  throw last || new Error('workers-ai-error');
}

function b64url(bytes) {
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}
const enc64 = s => b64url(new TextEncoder().encode(s));

async function vertex(env, prompt, parts, fetchImpl, validate) {
  const sa = JSON.parse(env.GCP_SA_KEY);
  const now = Math.floor(Date.now() / 1000);
  const input = enc64(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: sa.private_key_id })) + '.' +
    enc64(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/cloud-platform', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const pem = String(sa.private_key || '').replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const key = await crypto.subtle.importKey('pkcs8', Uint8Array.from(atob(pem), c => c.charCodeAt(0)),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(input));
  const tr = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=' + encodeURIComponent(input + '.' + b64url(sig)),
    signal: AbortSignal.timeout(10000),
  });
  if (!tr.ok) throw new Error('vertex-token-' + tr.status);
  const token = (await tr.json()).access_token;
  const media = parts.filter(p => p.inline_data).map(p => ({
    inline_data: { mime_type: p.inline_data.mime_type.replace('audio/mp3', 'audio/mpeg').replace('video/mov', 'video/quicktime'), data: p.inline_data.data },
  }));
  const r = await fetchImpl('https://us-central1-aiplatform.googleapis.com/v1/projects/' + encodeURIComponent(sa.project_id) +
    '/locations/us-central1/publishers/google/models/gemini-2.5-flash:generateContent', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }, ...media] }],
      generationConfig: { temperature: 0.3, responseMimeType: 'application/json', maxOutputTokens: 8192, thinkingConfig: { thinkingBudget: 0 } } }),
    signal: AbortSignal.timeout(60000),
  });
  if (!r.ok) throw new Error('vertex-' + r.status);
  const d = await r.json();
  const parsed = parseJson((d?.candidates?.[0]?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join(''));
  if (!validate(parsed)) throw new Error('ia-respuesta-incompleta');
  return parsed;
}

async function enrich(env, prompt, parts, context) {
  if (!env.AI || !context) return { prompt, parts };
  if (context.enriched) return context.enriched;
  const extra = [];
  const media = parts.filter(p => p.inline_data);
  const images = parts.filter(p => p.inline_data?.mime_type.startsWith('image/'));
  for (const p of media) {
    const { mime_type: mime, data } = p.inline_data;
    if (mime.startsWith('audio/') || mime.startsWith('video/')) {
      try {
        // Whisper transcribe el audio; si el contenedor de vídeo no es compatible, quedan la página y los subtítulos.
        const r = await timeout(env.AI.run('@cf/openai/whisper-large-v3-turbo', { audio: data, task: 'transcribe', vad_filter: true }), 45000, 'whisper');
        if (r?.text) extra.push('Transcripción del audio:\n' + String(r.text).slice(0, 8000));
      } catch (e) { warn(e); }
    } else if (mime === 'application/pdf' && typeof env.AI.toMarkdown === 'function') {
      try {
        const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
        const r = await timeout(env.AI.toMarkdown({ name: 'fuente.pdf', blob: new Blob([bytes], { type: 'application/pdf' }) }), 30000, 'pdf');
        if (r?.data) extra.push('Contenido del PDF:\n' + String(r.data).slice(0, 10000));
      } catch (e) { warn(e); }
    }
  }
  const m = context.m;
  if (m && !context.privado && m.type === 'video' && !images.length && env.STOCK_BUCKET) {
    for (const [name, mime] of [['poster.jpg', 'image/jpeg'], ['poster.webp', 'image/webp']]) {
      try {
        const o = await env.STOCK_BUCKET.get('stock/' + m.id + '/' + name);
        if (o && o.size > 0 && o.size < 4 * 1024 * 1024) {
          const { toBase64 } = await import('./ideaia-pdf.mjs');
          images.push({ inline_data: { mime_type: mime, data: toBase64(new Uint8Array(await o.arrayBuffer())) } });
          break;
        }
      } catch (e) { warn(e); }
    }
  }
  context.enriched = { prompt: extra.length ? prompt + '\n' + extra.join('\n') : prompt, parts: images, extra };
  return context.enriched;
}

async function chat(url, key, model, prompt, parts, fetchImpl, validate, label) {
  const content = [{ type: 'text', text: prompt }];
  for (const p of parts) {
    const d = p.inline_data;
    if (!d) continue;
    if (d.mime_type.startsWith('image/')) content.push({ type: 'image_url', image_url: { url: 'data:' + d.mime_type + ';base64,' + d.data } });
    else if (label === 'openrouter' && d.mime_type.startsWith('video/')) content.push({ type: 'video_url', video_url: { url: 'data:' + d.mime_type + ';base64,' + d.data } });
  }
  const r = await fetchImpl(url, {
    method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, messages: [{ role: 'user', content: content.length > 1 ? content : prompt }], temperature: 0.3, max_tokens: 5000 }),
    signal: AbortSignal.timeout(45000),
  });
  if (!r.ok) throw new Error(label + '-' + r.status);
  const parsed = parseJson(responseText(await r.json()));
  if (!validate(parsed)) throw new Error('ia-respuesta-incompleta');
  return parsed;
}

export async function fallbackAsk(env, prompt, parts, fetchImpl, validate, errors, context) {
  const disabled = context?.disabled || new Set();
  const attempt = async (name, fn) => {
    if (disabled.has(name)) return null;
    try {
      const value = await fn();
      console.log(JSON.stringify({ message: 'ideaia-respaldo-ok', proveedor: name }));
      return { value };
    } catch (e) {
      const msg = String(e?.message || e);
      errors.push(msg.slice(0, 120));
      warn(msg);
      if (/-(401|402|403)$/.test(msg)) disabled.add(name);
      return null;
    }
  };
  const e = await enrich(env, prompt, parts, context);
  const p = e.extra?.length ? prompt + '\n' + e.extra.join('\n') : prompt;
  const images = context ? e.parts : parts;
  if (env.AI) {
    const r = await attempt('workers-ai', () => workersAI(env, p, images, validate));
    if (r) return r.value;
  }
  if (env.GCP_SA_KEY) {
    const r = await attempt('vertex', () => vertex(env, prompt, parts, fetchImpl, validate));
    if (r) return r.value;
  }
  if (env.OPENROUTER_KEY) {
    // Primero un modelo gratuito multimodal; si no responde, el modelo de texto que ya usa Pixeria.
    let r = await attempt('openrouter', () => chat('https://openrouter.ai/api/v1/chat/completions', env.OPENROUTER_KEY,
      'google/gemma-4-31b-it:free', p, parts, fetchImpl, validate, 'openrouter'));
    if (r) return r.value;
    r = await attempt('openrouter-texto', () => chat('https://openrouter.ai/api/v1/chat/completions', env.OPENROUTER_KEY,
      env.NEMOTRON_MODEL || 'nvidia/nemotron-3-nano-30b-a3b:free', p, [], fetchImpl, validate, 'openrouter'));
    if (r) return r.value;
  }
  if (env.XAI_KEY) {
    const r = await attempt('xai', () => chat('https://api.x.ai/v1/chat/completions', env.XAI_KEY,
      'grok-4.20-0309-non-reasoning', p, images, fetchImpl, validate, 'xai'));
    if (r) return r.value;
  }
  throw new Error(errors.join(', ') || 'ia-no-configurada');
}
