import { workersAI } from './ideaia-fallback.mjs';
// Capturas de email enviadas por Telegram (@AdmiraXPBot) → Idea de consejero en Stock de admira.studio.
// Carlos (30-dic-2026 13:13): «yo subo por pixeria de Telegram algo como esto y el consejero más adecuado
// o el que tenga menos trabajo, la analiza y propone como cualquier idea y guardamos la idea en Stock de
// admira.studio al ser email si los queremos ver en pantalla completa pideme un password que será como el
// de Telegram para que no cualquiera pueda ver los emails que suelen ser privados».

export const PRIVATE_EMAIL_PREFIX = 'private/ideas-email/';

export const COUNCILLORS = Object.freeze([
  { id: 'musk', persona: 'Elon Musk', corto: 'Elon', mesa: 'actuales', inbox: 'Elon',
    especialidad: 'escala, negocio, alianzas estratégicas, plataformas IoT, DOOH programático, medición masiva de audiencia exterior, automatización, crecimiento' },
  { id: 'huang', persona: 'Jensen Huang', corto: 'Jensen', mesa: 'actuales', inbox: 'Jensen',
    especialidad: 'IA, analítica masiva de datos, visión por computador, GPUs, gemelos digitales, simulación, infraestructura de cómputo' },
  { id: 'murati', persona: 'Mira Murati', corto: 'Mira', mesa: 'actuales', inbox: 'Mira',
    especialidad: 'modelos generativos, agentes IA, privacidad y gobernanza de datos, evaluación de IA aplicada' },
  { id: 'ive', persona: 'Jony Ive', corto: 'Jony', mesa: 'actuales', inbox: 'Jony',
    especialidad: 'diseño industrial, hardware, acabados, interfaz física, estética, simplicidad' },
  { id: 'jobs', persona: 'Steve Jobs', corto: 'Jobs', mesa: 'leyendas', inbox: 'Jobs',
    especialidad: 'producto, narrativa comercial, propuesta de valor para agencias y anunciantes, experiencia integral, presentaciones' },
  { id: 'wozniak', persona: 'Steve Wozniak', corto: 'Wozniak', mesa: 'leyendas', inbox: 'Wozniak',
    especialidad: 'ingeniería práctica, hardware embebido, sensores, cámaras, protocolos, integración técnica directa' },
  { id: 'disney', persona: 'Walt Disney', corto: 'Disney', mesa: 'leyendas', inbox: 'Disney',
    especialidad: 'experiencia en tienda y parque, emoción, entretenimiento, storytelling, magia en espacios físicos' },
  { id: 'lucas', persona: 'George Lucas', corto: 'Lucas', mesa: 'leyendas', inbox: 'Lucas',
    especialidad: 'cine, efectos visuales, mundos virtuales, vídeo generativo, producción audiovisual' },
  { id: 'lasseter', persona: 'John Lasseter', corto: 'Lasseter', mesa: 'actuales', inbox: 'Lasseter',
    especialidad: 'animación 3D, personajes, avatares digitales, dirección creativa' },
]);

const INBOX_PUBLIC_URL = 'https://bot.yokup.com/api/public/inbox';

function norm(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

export function findCouncillor(name) {
  const k = norm(name);
  if (!k) return null;
  return COUNCILLORS.find(c =>
    c.id === k ||
    norm(c.persona) === k ||
    norm(c.corto) === k ||
    (k === 'woz' && c.id === 'wozniak') ||
    norm(c.persona).includes(k)
  ) || null;
}

export function diaMadrid(isoOrNow = new Date()) {
  const d = isoOrNow instanceof Date ? isoOrNow : new Date(isoOrNow);
  const parts = {};
  for (const x of new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(d)) parts[x.type] = x.value;
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function hasIdeaEmailFlag(caption) {
  return /(^|\s)#(idea|email|ideaia)\b/iu.test(String(caption || ''));
}

export async function fetchCouncillorWorkloads(fetchImpl = fetch) {
  const cargas = {};
  await Promise.all(COUNCILLORS.map(async (c) => {
    try {
      const r = await fetchImpl(`${INBOX_PUBLIC_URL}?persona=${encodeURIComponent(c.inbox)}`, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(4000),
      });
      if (!r.ok) { cargas[c.id] = 0; return; }
      const d = await r.json();
      const items = (d && (d.items || d.encargos)) || [];
      cargas[c.id] = items.filter(it => {
        const st = String(it && it.status || '').toLowerCase();
        return st !== 'done' && st !== 'cancelled';
      }).length;
    } catch {
      cargas[c.id] = 0;
    }
  }));
  return cargas;
}

export function chooseCouncillor({ sugerido, afinidadTema, motivoTema, cargas = {} }) {
  const matched = findCouncillor(sugerido);
  const score = Number(afinidadTema) || 0;
  if (matched && score >= 0.65) {
    const open = Number(cargas[matched.id] ?? 0);
    return {
      consejero: matched,
      criterio: 'tema',
      motivoAsignacion: `Elegido por afinidad temática (${Math.round(score * 100)}%): ${String(motivoTema || matched.especialidad).trim()}. Carga actual: ${open} encargo(s) activo(s).`,
    };
  }
  const ordenados = [...COUNCILLORS].sort((a, b) => {
    const ca = Number(cargas[a.id] ?? 0);
    const cb = Number(cargas[b.id] ?? 0);
    if (ca !== cb) return ca - cb;
    if (matched && a.id === matched.id) return -1;
    if (matched && b.id === matched.id) return 1;
    return 0;
  });
  const elegido = ordenados[0];
  const open = Number(cargas[elegido.id] ?? 0);
  return {
    consejero: elegido,
    criterio: 'menor-carga',
    motivoAsignacion: `Asignado por menor carga de trabajo actual (${open} encargo(s) activo(s)) al no haber un único especialista dominante.`,
  };
}

function cleanText(v, max = 400) {
  return String(v || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function escXml(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function wrapLines(text, maxChars = 42, maxLines = 2) {
  const words = cleanText(text, 200).split(' ').filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length <= maxChars) cur = (cur + ' ' + w).trim();
    else {
      if (cur) lines.push(cur);
      cur = w;
      if (lines.length >= maxLines - 1) break;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) {
    lines[maxLines - 1] = lines[maxLines - 1].slice(0, Math.max(4, maxChars - 1)) + '…';
  }
  return lines;
}

/**
 * Vista previa redactada/difuminada para el Stock: NUNCA revela remitente, dirección
 * ni cuerpo del email. Solo muestra la tarjeta de Idea privada con candado.
 */
export function buildRedactedEmailPreviewSvg({ num, consejero, titulo, dia }) {
  const titleLines = wrapLines(titulo || 'Idea desde email privado', 38, 2);
  const badge = num ? `IDEA #${num} · EMAIL PRIVADO` : 'IDEA · EMAIL PRIVADO';
  const sub = `${consejero?.persona || 'Consejo AdmiraNeXT'} · ${dia || diaMadrid()}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500" width="800" height="500" role="img" aria-label="Email privado protegido con contraseña">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0a120d"/>
      <stop offset="100%" stop-color="#111d15"/>
    </linearGradient>
    <filter id="blur" x="-10%" y="-10%" width="120%" height="120%">
      <feGaussianBlur stdDeviation="7"/>
    </filter>
  </defs>
  <rect width="800" height="500" fill="url(#bg)"/>
  <!-- Silueta difuminada genérica (sin texto real del email) -->
  <g filter="url(#blur)" opacity="0.34">
    <rect x="64" y="48" width="672" height="404" rx="16" fill="#18271d" stroke="#2d4c36" stroke-width="2"/>
    <circle cx="116" cy="108" r="24" fill="#4f8f5c"/>
    <rect x="158" y="92" width="230" height="16" rx="8" fill="#76b900"/>
    <rect x="158" y="118" width="160" height="12" rx="6" fill="#88a894"/>
    <rect x="96" y="168" width="540" height="14" rx="7" fill="#c7e2cf"/>
    <rect x="96" y="198" width="590" height="12" rx="6" fill="#92b09c"/>
    <rect x="96" y="224" width="510" height="12" rx="6" fill="#92b09c"/>
    <rect x="96" y="250" width="560" height="12" rx="6" fill="#92b09c"/>
    <rect x="96" y="294" width="430" height="12" rx="6" fill="#789683"/>
    <rect x="96" y="320" width="470" height="12" rx="6" fill="#789683"/>
    <rect x="96" y="366" width="190" height="18" rx="9" fill="#d94e7a"/>
  </g>
  <!-- Tarjeta central de privacidad -->
  <rect x="100" y="92" width="600" height="316" rx="18" fill="rgba(7,14,10,0.86)" stroke="#76b900" stroke-width="2"/>
  <rect x="132" y="122" width="248" height="30" rx="15" fill="rgba(118,185,0,0.16)" stroke="rgba(118,185,0,0.55)"/>
  <text x="256" y="142" text-anchor="middle" fill="#b7f457" font-family="system-ui,-apple-system,sans-serif" font-size="13" font-weight="700" letter-spacing="0.8">${escXml(badge)}</text>
  <text x="646" y="145" text-anchor="end" fill="#76b900" font-family="system-ui,-apple-system,sans-serif" font-size="24">🔒</text>
  <text x="132" y="206" fill="#eef7f0" font-family="system-ui,-apple-system,sans-serif" font-size="26" font-weight="700">${escXml(titleLines[0] || '')}</text>
  ${titleLines[1] ? `<text x="132" y="242" fill="#eef7f0" font-family="system-ui,-apple-system,sans-serif" font-size="26" font-weight="700">${escXml(titleLines[1])}</text>` : ''}
  <text x="132" y="294" fill="#9bc7a8" font-family="system-ui,-apple-system,sans-serif" font-size="17" font-weight="600">${escXml(sub)}</text>
  <rect x="132" y="330" width="536" height="44" rx="10" fill="rgba(118,185,0,0.10)" stroke="rgba(118,185,0,0.35)"/>
  <text x="400" y="357" text-anchor="middle" fill="#d2f3a0" font-family="system-ui,-apple-system,sans-serif" font-size="14" font-weight="600">Contenido oculto · Pantalla completa requiere contraseña de Telegram</text>
</svg>`;
}

export async function detectEmailScreenshot(env, { base64, mime, caption = '', fetchImpl = fetch }) {
  const forced = hasIdeaEmailFlag(caption);
  if (!env || !env.GEMINI_API_KEY) {
    if (!forced) return { esEmail: false, reason: 'missing-gemini-key' };
    return {
      esEmail: true, confianza: 0.7,
      remitente: 'Remitente en captura', remitenteEmail: '', empresa: '',
      asunto: cleanText(caption.replace(/(^|\s)#(idea|email|ideaia)\b/giu, ''), 120) || 'Idea desde email',
      fecha: diaMadrid(), cuerpo: '', resumenEmail: cleanText(caption, 300),
      tema: 'oportunidad de negocio AdmiraNeXT',
      consejeroSugerido: '', afinidadTema: 0, motivoTema: '',
    };
  }
  const councillorsList = COUNCILLORS.map(c => `- ${c.persona}: ${c.especialidad}`).join('\n');
  const prompt = `Analiza esta imagen adjunta enviada al bot de Pixeria de AdmiraNeXT.
Caption opcional del usuario: "${cleanText(caption, 200)}".

1. Determina si la imagen es una CAPTURA DE UN EMAIL (Gmail, Outlook, Apple Mail, webmail, correo electrónico con remitente, asunto y cuerpo).
2. Si ES un email (o si el usuario puso #idea o #email), extrae exactamente:
   - remitente (nombre completo del remitente)
   - remitenteEmail (dirección de correo si aparece)
   - empresa (empresa o marca del remitente si aparece)
   - asunto (asunto del correo)
   - fecha (fecha/hora que aparece en el correo)
   - cuerpo (texto completo del correo)
   - resumenEmail (síntesis objetiva en español de 2-3 frases sin incluir contraseñas ni tokens)
   - tema (palabras clave del tema)
   - consejeroSugerido: elige el consejero MÁS adecuado entre estos 9:
${councillorsList}
   - afinidadTema: número de 0 a 1 (usa >=0.75 si encaja claramente con ese consejero, <0.65 si es genérico y mejor asignar por menor carga)
   - motivoTema: 1 frase breve explicando por qué encaja ese consejero.

Responde SOLO JSON válido con las claves:
{"esEmail":boolean,"confianza":number,"remitente":string,"remitenteEmail":string,"empresa":string,"asunto":string,"fecha":string,"cuerpo":string,"resumenEmail":string,"tema":string,"consejeroSugerido":string,"afinidadTema":number,"motivoTema":string}`;

  let txt = '{}';
  let detected;
  try {
    const r = await fetchImpl('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent', {
      method: 'POST',
      headers: { 'x-goog-api-key': env.GEMINI_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{
          parts: [
            { text: prompt },
            { inline_data: { mime_type: mime || 'image/png', data: base64 } },
          ],
        }],
        generationConfig: { temperature: 0.1, responseMimeType: 'application/json' },
      }),
      signal: AbortSignal.timeout(25000),
    });
    if (!r.ok) throw new Error(`gemini-vision-${r.status}`);
    const d = await r.json();
    txt = d?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    if (env.AI) JSON.parse(txt);
  } catch (e) {
    if (!env.AI) throw e;
    detected = await workersAI(env, prompt, [{ inline_data: { mime_type: mime || 'image/png', data: base64 } }],
      x => x && typeof x.esEmail === 'boolean');
    txt = JSON.stringify(detected);
  }
  let parsed = {};
  try { parsed = JSON.parse(txt); } catch { parsed = {}; }
  const esEmail = Boolean(parsed.esEmail) || forced;
  return {
    esEmail,
    confianza: Number(parsed.confianza) || (esEmail ? 0.9 : 0),
    remitente: cleanText(parsed.remitente, 120),
    remitenteEmail: cleanText(parsed.remitenteEmail, 120),
    empresa: cleanText(parsed.empresa, 80),
    asunto: cleanText(parsed.asunto, 160),
    fecha: cleanText(parsed.fecha, 60),
    cuerpo: String(parsed.cuerpo || '').trim().slice(0, 4000),
    resumenEmail: cleanText(parsed.resumenEmail, 600),
    tema: cleanText(parsed.tema, 200),
    consejeroSugerido: cleanText(parsed.consejeroSugerido, 60),
    afinidadTema: Number(parsed.afinidadTema) || 0,
    motivoTema: cleanText(parsed.motivoTema, 220),
  };
}

export async function generateCouncillorIdea(env, { consejero, emailData, motivoAsignacion, dia, fetchImpl = fetch }) {
  const fallback = {
    titulo: cleanText(`${emailData.empresa ? emailData.empresa + ': ' : ''}${emailData.asunto || 'Oportunidad desde email'}`, 120),
    lema: cleanText(`Evaluación de ${consejero.persona} sobre oportunidad recibida por email.`, 150),
    resumen: cleanText(emailData.resumenEmail || `${consejero.persona} propone evaluar la oportunidad recibida por email ("${emailData.asunto}") para integrarla en AdmiraNeXT.`, 1000),
    original: {
      titulo: cleanText(emailData.asunto || 'Email recibido', 180),
      canal: cleanText(`Email · ${emailData.empresa || emailData.remitente || 'Contacto externo'}`, 80),
      texto: cleanText(emailData.resumenEmail || emailData.cuerpo || emailData.asunto, 850),
      url: '',
    },
    adaptacion: cleanText(`Integrar la propuesta de ${emailData.empresa || 'este contacto'} dentro del ecosistema AdmiraNeXT (admira.studio, admira.store, admira.app y XpaceOS) con un piloto acotado y medible.`, 850),
    primerEncargo: {
      agente: 'trinity', equipo: 'admiranext01', entrega: 'cli',
      pata: 'admira.app / admira.studio',
      desde: dia, hasta: dia,
      texto: cleanText(`Preparar dossier técnico y piloto de integración para la propuesta "${emailData.asunto}" recibida por email, con criterios de éxito y demo en Win95.`, 1500),
      hechoCuando: 'Ficha de viabilidad, arquitectura de integración y demo interactiva en Win95 revisadas por Carlos.',
    },
    acciones: [
      { pata: 'admira.app', accion: 'Validar encaje con circuitos DOOH y medición por soporte', responsable: 'Trinity (AdmiraNeXT01)', hechoCuando: 'Documento de encaje listo' },
    ],
  };

  if (!env || !env.GEMINI_API_KEY) return fallback;

  const prompt = `Eres ${consejero.persona} en el Consejo de AdmiraNeXT (Carlos Silva Santin).
Has recibido una captura de email como fuente de una nueva Idea (#ideaIA) para el Stock de admira.studio.
Motivo de asignación: ${motivoAsignacion}

Datos extraídos del email:
- Remitente: ${emailData.remitente} (${emailData.empresa || 'sin empresa'})
- Fecha: ${emailData.fecha}
- Asunto: ${emailData.asunto}
- Resumen: ${emailData.resumenEmail}
- Cuerpo: ${emailData.cuerpo.slice(0, 2000)}

Propón una IDEA concreta y accionable para AdmiraNeXT (sus 5 patas: admira.studio, admira.store, admira.tv, admira.app, admira.biz y XpaceOS) en el mismo formato que las ideas nocturnas #ideaIA, hablando con la mirada de ${consejero.persona}, en español claro y conciso.
NUNCA pongas direcciones de email privadas, contraseñas, tokens ni datos personales sensibles en titulo, lema, resumen ni original.texto (puedes mencionar la empresa y el tipo de propuesta, pero no el correo electrónico literal).
En primerEncargo: agente DEBE ser uno de "trinity", "neo", "morfeo", "oraculo"; equipo DEBE ser "admiranext01", "admiranext02", "admiranext04" o "admiranext05" (NUNCA admiranext03).

Devuelve SOLO JSON válido:
{
  "titulo": "título concreto y atractivo en español (máx 90 caracteres)",
  "lema": "frase corta con tu enfoque como consejero (máx 140 caracteres)",
  "resumen": "resumen ejecutivo de 3-4 frases en español",
  "original": {
    "titulo": "asunto sintetizado del email",
    "canal": "Email · <empresa o remitente sin dirección de correo>",
    "texto": "qué propone el email en 2-3 frases objetivas sin dirección de correo"
  },
  "adaptacion": "cómo se adapta y qué aporta a AdmiraNeXT en 2-4 frases",
  "primerEncargo": {
    "agente": "trinity|neo|morfeo|oraculo",
    "equipo": "admiranext01|admiranext02|admiranext04|admiranext05",
    "entrega": "cli",
    "pata": "pata(s) de AdmiraNeXT",
    "desde": "${dia}",
    "hasta": "${dia}",
    "texto": "primer encargo concreto y construible",
    "hechoCuando": "criterio verificable de cierre"
  },
  "acciones": [
    {"pata":"...", "accion":"...", "responsable":"...", "hechoCuando":"..."}
  ]
}`;

  try {
    const r = await fetchImpl('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent', {
      method: 'POST',
      headers: { 'x-goog-api-key': env.GEMINI_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.35, responseMimeType: 'application/json' },
      }),
      signal: AbortSignal.timeout(25000),
    });
    let parsed;
    try {
      if (!r.ok) throw new Error('gemini-email-' + r.status);
      const d = await r.json();
      parsed = JSON.parse(d?.candidates?.[0]?.content?.parts?.[0]?.text || '{}');
    } catch (e) {
      if (!env.AI) return fallback;
      parsed = await workersAI(env, prompt, [], x => x && typeof x === 'object' && Boolean(x.titulo));
    }
    const agente = ['trinity', 'neo', 'morfeo', 'oraculo'].includes(norm(parsed?.primerEncargo?.agente))
      ? norm(parsed.primerEncargo.agente) : 'trinity';
    const eqRaw = norm(parsed?.primerEncargo?.equipo).replace(/ /g, '');
    const equipo = ['admiranext01', 'admiranext02', 'admiranext04', 'admiranext05'].includes(eqRaw)
      ? eqRaw : 'admiranext01';
    return {
      titulo: cleanText(parsed.titulo || fallback.titulo, 120),
      lema: cleanText(parsed.lema || fallback.lema, 150),
      resumen: cleanText(parsed.resumen || fallback.resumen, 1100),
      original: {
        titulo: cleanText(parsed?.original?.titulo || fallback.original.titulo, 180),
        canal: cleanText(parsed?.original?.canal || fallback.original.canal, 80),
        texto: cleanText(parsed?.original?.texto || fallback.original.texto, 850),
        url: '',
      },
      adaptacion: cleanText(parsed.adaptacion || fallback.adaptacion, 850),
      primerEncargo: {
        agente, equipo, entrega: 'cli',
        pata: cleanText(parsed?.primerEncargo?.pata || fallback.primerEncargo.pata, 80),
        desde: cleanText(parsed?.primerEncargo?.desde || dia, 30),
        hasta: cleanText(parsed?.primerEncargo?.hasta || dia, 30),
        texto: cleanText(parsed?.primerEncargo?.texto || fallback.primerEncargo.texto, 2400),
        hechoCuando: cleanText(parsed?.primerEncargo?.hechoCuando || fallback.primerEncargo.hechoCuando, 400),
      },
      acciones: Array.isArray(parsed.acciones) ? parsed.acciones.slice(0, 6).map(a => ({
        pata: cleanText(a?.pata, 60),
        accion: cleanText(a?.accion, 240),
        responsable: cleanText(a?.responsable, 80),
        hechoCuando: cleanText(a?.hechoCuando, 180),
      })) : fallback.acciones,
    };
  } catch {
    if (env.AI) {
      try {
        // Se genera en el cron con el consejero ya asignado; no se publica la captura privada.
        const parsed = await workersAI(env, prompt, [], x => x && typeof x === 'object' && Boolean(x.titulo));
        return { ...fallback, ...Object.fromEntries(['titulo', 'lema', 'resumen', 'adaptacion'].filter(k => typeof parsed[k] === 'string').map(k => [k, cleanText(parsed[k], 1000)])) };
      } catch { /* conserva el respaldo */ }
    }
    return fallback;
  }
}

export function extForImageMime(mime) {
  const m = String(mime || '').toLowerCase();
  if (m.includes('png')) return 'png';
  if (m.includes('webp')) return 'webp';
  if (m.includes('gif')) return 'gif';
  return 'jpg';
}

export async function processTelegramEmailIdea(env, req, {
  bytes, mime, base64, caption = '',
  nextNumFn, upsertIndexFn, stockIndexItemFn, fetchImpl = fetch,
}) {
  const b64 = base64 || (() => {
    let s = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode(...bytes.subarray(i, i + chunk));
    return btoa(s);
  })();

  const emailData = await detectEmailScreenshot(env, { base64: b64, mime, caption, fetchImpl });
  if (!emailData.esEmail) return { isEmail: false, emailData };

  const now = new Date();
  const hora = now.toISOString();
  const dia = diaMadrid(now);
  const cargas = await fetchCouncillorWorkloads(fetchImpl);
  const asignacion = chooseCouncillor({
    sugerido: emailData.consejeroSugerido,
    afinidadTema: emailData.afinidadTema,
    motivoTema: emailData.motivoTema,
    cargas,
  });
  const consejero = asignacion.consejero;
  const propuesta = await generateCouncillorIdea(env, {
    consejero, emailData, motivoAsignacion: asignacion.motivoAsignacion, dia, fetchImpl,
  });

  const ts = Date.now();
  const id = `${ts}-${Math.random().toString(36).slice(2, 8)}`;
  const num = await nextNumFn();
  const ext = extForImageMime(mime);
  const privateEmailKey = `${PRIVATE_EMAIL_PREFIX}${id}.${ext}`;
  const previewSvg = buildRedactedEmailPreviewSvg({ num, consejero, titulo: propuesta.titulo, dia });
  const previewBytes = new TextEncoder().encode(previewSvg);
  const assetKey = `stock/${id}/asset.svg`;

  // 1) Captura original del email → prefijo PRIVADO en R2 (nunca enmarcado en stock/index.json)
  await env.STOCK_BUCKET.put(privateEmailKey, bytes, {
    httpMetadata: { contentType: mime || 'image/png', cacheControl: 'private, no-store' },
  });
  // 2) Tarjeta redactada/difuminada → asset público seguro en Stock
  await env.STOCK_BUCKET.put(assetKey, previewBytes, {
    httpMetadata: { contentType: 'image/svg+xml; charset=utf-8', cacheControl: 'public, max-age=3600' },
  });

  const consejeroTag = norm(consejero.corto).replace(/\s+/g, '-');
  const ideaRecord = {
    pieza: num,
    dia,
    consejero: consejero.persona,
    consejeroId: consejero.id,
    hora,
    stockId: id,
    fuente: 'email',
    origen: 'imagen',
    emailPrivado: true,
    titulo: propuesta.titulo,
    lema: propuesta.lema,
    resumen: propuesta.resumen,
    original: propuesta.original,
    adaptacion: propuesta.adaptacion,
    primerEncargo: { ...propuesta.primerEncargo, de: consejero.persona },
    acciones: propuesta.acciones,
    motivoAsignacion: asignacion.motivoAsignacion,
    criterioAsignacion: asignacion.criterio,
    cargasConsejeros: cargas,
    emailMeta: {
      empresa: emailData.empresa || '',
      fecha: emailData.fecha || '',
      tema: emailData.tema || '',
    },
  };

  const meta = {
    id,
    num,
    type: 'idea',
    ideaSource: 'email',
    origen: 'imagen',
    ideaPrivate: true,
    privateEmailKey,
    privateEmailMime: mime || 'image/png',
    motor: 'Telegram Idea Email',
    title: propuesta.titulo,
    prompt: propuesta.lema,
    comment: propuesta.resumen,
    tags: ['idea', 'ideaia', 'email', consejeroTag].filter(Boolean),
    mime: 'image/svg+xml',
    assetKey,
    size: previewBytes.length,
    width: 800,
    height: 500,
    orientacion: 'horizontal',
    createdAt: hora,
    idea: ideaRecord,
  };

  await env.STOCK_BUCKET.put(`stock/${id}/meta.json`, JSON.stringify(meta), {
    httpMetadata: { contentType: 'application/json', cacheControl: 'private, max-age=60' },
  });
  await upsertIndexFn(meta, stockIndexItemFn);

  return {
    isEmail: true,
    id,
    num,
    consejero,
    asignacion,
    cargas,
    emailData: {
      remitente: emailData.remitente,
      empresa: emailData.empresa,
      asunto: emailData.asunto,
      fecha: emailData.fecha,
      tema: emailData.tema,
    },
    idea: ideaRecord,
    stockUrl: `https://www.admira.studio/stock.html?type=idea&highlight=${id}`,
  };
}
