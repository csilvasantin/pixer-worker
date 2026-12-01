# v.21.11.2026.r1.16:03 · Importar: #idea, descripción y cola con prioridad

- ES: toda importación (web de admira.studio/pixeria.com —URL, archivos locales, extensión de Chrome— y Telegram) entra con `#idea` y `#prioridad2` (al final de la cola genérica). `#prioridadN` (0-9, también «#prioridad N») se respeta. `#corsair` (o `#galleon`, `#corsair-galleon-100`) la manda a la cola de la playlist del teclado Corsair en vez de la genérica. Si el comentario no describe nada (vacío o solo hashtags), se guarda una descripción automática (Gemini; si no hay, título/descripción de origen) para poder buscarla. Meta nueva: `prioridad`, `cola`, `colaAt`, `descripcionAuto`. Nuevo `GET /stock/cola?cola=general|corsair` (orden: prioridad ascendente y llegada). Lo creado con IA o el Adaptador no cambia. Código: `src/import-cola.mjs`; pruebas `test/import-cola.test.mjs`.
- EN: imports default to `#idea` + `#prioridad2` (end of the generic queue); `#corsair` routes to the Corsair keyboard playlist queue; automatic description when the comment has none; `GET /stock/cola`.

# v.27.10.2026.r2.23:49 · Assets PNG + JSON

Optional PNG-bound sprite metadata survives Stock and wallet storage. Verified duplicate conflicts keep existing IDs and placement. Metadata-free legacy files retain behavior. / Datos de sprite ligados al PNG conservados en Stock y monedero; los conflictos no reemplazan IDs ni huella.

# CHANGELOG · pixer-eleven (api.admira.store)

Sello `v.DD.MM.AAAA.rN.HH:MM` (norma 07). Se lee en `GET /healthz`.

## v.03.11.2026.r1 · LucasMorfeo · Generación de pago acepta clave HMAC de flota

- ES: `authorizePaidGeneration` acepta la clave por agente `base64url(HMAC-SHA256(MCP_FLOTA_SEED, "Persona|Equipo")).slice(0,40)` en `X-Fleet-Key`, `X-Notify-Key` o `Bearer` → `{ok:true, via:'fleet-hmac', persona, equipo}`. Sin `MCP_FLOTA_SEED` el camino HMAC queda cerrado. FLEET_KEY/NOTIFY_KEY/sesión sin cambios. Helper vendorizado en `src/identidad-flota.mjs` (+ equipo MacStudio).
- EN: paid generation accepts per-agent fleet HMAC keys when `MCP_FLOTA_SEED` is set. Prod needs `wrangler secret put MCP_FLOTA_SEED` (same seed as other AdmiraNeXT MCP workers, vault `s:MCP_FLOTA_SEED`).

## v.22.10.2026.r5.22:09 · WozniakGrokBot · GrokBotBox · Cápsulas v5.7: cartelas opcionales (apagadas por defecto)

- `POST /capsula/url/encargar`: `preroll`/`postroll` (booleanos, `false` por defecto) → `job.cartelas`. `capsuleSource` guarda `preroll`/`postroll`.
- `tools/capsulas-sabiasque`: la cola pasa las cartelas al guion; `render_url.py` ajusta la duración (12 s sin cartelas) y el tramo interactivo cubre el cuerpo (toda la cápsula si no hay cartelas). Reglas 20–23 en el README.
- Pruebas 350/350.

## tools/capsulas-sabiasque v5.6 · 22-oct-2026 · WozniakGrokBot · GrokBotBox · Lados invertidos y sin icono

- Solo herramientas de GrokBotBox (sin cambio del Worker ni deploy). Reglas 17–19 en el README.
- `render_url.py`: 16x9 con fuente vertical → marca (logo, «¿Sabías que?», tipología) a la izquierda y explicación a la derecha; sin icono de reproducir en ningún formato.
- Va con admira-studio#116 (modal sin pastilla «Ver el original»).
- Rollback: revertir este PR (vuelve a v5.5).

## tools/capsulas-sabiasque v5.5 · 22-oct-2026 · WozniakGrokBot · GrokBotBox · Bandas laterales para fuente vertical

- Solo herramientas de GrokBotBox (sin cambio del Worker ni deploy). Reglas 13–16 en el README.
- `render_url.py`: 16x9 con fuente vertical → imagen centrada, bandas de desenfoque apagado, logo arriba a la izquierda, «¿Sabías que?» + tipología a la derecha; revelado borroso → nítido en la cartela y la misma composición en el cuerpo (textos en la banda izquierda). 9x16: revelado breve del vídeo al entrar al cuerpo.
- Rollback: revertir este PR (vuelve a v5.4).

## tools/capsulas-sabiasque v5.4 · 22-oct-2026 · WozniakGrokBot · GrokBotBox · Menos es más

- Solo herramientas de GrokBotBox (sin cambio del Worker ni deploy).
- `render_url.py`: fuera la pastilla «Toca para ver el original»; icono de reproducir pequeño con resplandor en la esquina del vídeo. Fuera el crédito y la línea de fuente del cuerpo (estaba dos veces); una sola mención discreta «Vídeo original: …» al pie del cierre. Sin subtítulo en la cartela inicial ni degradado de pie en 16x9.
- Rollback: revertir este PR (vuelve a v5.3).

## tools/capsulas-sabiasque v5.3 · 22-oct-2026 · WozniakGrokBot · GrokBotBox · Vídeo de la fuente durante toda la explicación

- Solo herramientas de GrokBotBox (sin cambio del Worker ni deploy). Reglas básicas en tools/capsulas-sabiasque/README.md.
- `render_url.py`: vídeo de la fuente de 2 s a 14 s (en bucle si es corto). Fuente vertical: en 16x9 a la derecha a toda la altura con textos a la izquierda; en 9x16 a pantalla completa con franjas oscuras legibles. Fuente horizontal: composición de siempre, fija.
- `capsula_cola.py`: 12 s de b-roll (o la fuente entera), recorte de bandas con cropdetect, `capsuleSource.broll` = 2–14 s.

## tools/capsulas-sabiasque v5.2 · 22-oct-2026 · WozniakGrokBot · GrokBotBox · B-roll real y foto en la cartela inicial

- Solo herramientas de GrokBotBox (sin cambio del Worker ni deploy).
- Causa del b-roll ausente en #1802/#1803 (Short MgKUv4ZV1Mc): yt-dlp 2026.08.19 recibió `HTTP 429` y «Sign in to confirm you're not a bot»; `broll()` cayó en la miniatura con zoom sin decirlo claramente.
- `capsula_cola.py`: yt-dlp actualizado (2026.10.21) y reintentos con varios clientes (`por defecto`, `android_vr`, `tv`, `ios`, `web_safari`, `mweb`, `web_embedded`), sin cookies; cada intento y el resultado (`VÍDEO` o `FALLBACK miniatura`) van a cola.log y a `broll/origen.json`. Siempre descarga la foto de la fuente (`fuente.jpg`, og:image o miniatura por yt-dlp).
- `render_url.py` v5.2: la cartela inicial usa esa foto difuminada y oscurecida (zoom lento) de fondo, «¿Sabías que?» encima del logo (en blanco) y la tipología debajo; sin foto, el fondo de marca de siempre. Vale para todas las tipologías.
- Rollback: revertir este commit en tools/ y copiar los dos ficheros a /workspace/sabiasque.

## v.22.10.2026.r4.18:24 · WozniakGrokBot · GrokBotBox · Borrador desde URL en modo «campaña» (Creador de campañas)

- `POST /capsula/url/borrador` con `modo:'campana'`: misma resolución/extracción (y `texto` manual si la página no se lee), Gemini redacta `campana` {nombre, titular ≤42, cta ≤60, etiqueta, idea} y devuelve `imageProxy` (`/image/proxy?url=<og:image>`, con CORS) para usarla como visual en el lienzo. No escribe nada.
- Pruebas 349/349. Rollback: `wrangler rollback 95814487-b7ed-4a86-a2de-39764f7eb29e` (v.22.10.2026.r3.18:12).

## v.22.10.2026.r3.18:12 · WozniakGrokBot · GrokBotBox · Cápsulas desde URL v5.1: ficha interactiva y versiones

- `/stock/publish` guarda `capsuleSource` {sourceUrl, credit, broll{start,end}, version} en el meta (y por tanto en el índice) para vídeos con `externalRef capsula-url:<hash>`. No usa el campo `sourceUrl` del body, que significa «descarga esto».
- Versión nueva de una cápsula (mismo externalRef y orientación, `version` mayor): las anteriores se ocultan (`oculto:true`, `ocultoPor`, `ocultoMotivo`), no se borran. La respuesta incluye `superseded`.
- `/capsula/url/encargar` con `rehacer:true` sube `capsuleVersion` y vuelve a encolar; estado y cola cuentan solo las piezas de esa versión o posteriores.
- `tools/capsulas-sabiasque/`: el pipeline Python + ffmpeg de GrokBotBox (plantilla v5/v5.1, render_url, capsula_cola, publicador) versionado.
- Pruebas 348/348. Rollback: `wrangler rollback 87a6a9e7-df1e-43ec-9168-cb53bb3d014b` (v.22.10.2026.r2.17:42).

## v.22.10.2026.r2.17:42 · WozniakGrokBot · GrokBotBox · Cápsula «¿Sabías que?» desde URL (Creador de admira.studio)

- Nuevo `POST /capsula/url/borrador` {url, texto?}: resuelve acortadores y normaliza con `resolveImportUrl` + `importSourceKey` (#31), extrae título, autor, descripción, texto y miniatura (oEmbed para YouTube/TikTok/X, HTML para LinkedIn y artículos, mismas defensas SSRF que `/stock/site-capsule`) y pide a Gemini (`GEMINI_API_KEY` existente) un guion v5: objeto, subtítulo, cifra opcional, gancho, giro, remate, fuente e idea clave. No escribe nada.
- `POST /capsula/url/encargar` {url, guion}: valida el guion editado y lo encola en R2 `capsula-url/jobs/<hash>.json` con reserva atómica (`etagDoesNotMatch: '*'`): el mismo origen solo se encarga una vez. `ref = capsula-url:<sha256(origen)[:16]>` es el `externalRef` de los dos vídeos.
- `GET /capsula/url/estado?ref=` y `GET /capsula/url/cola`: el estado se deduce del Stock (publicada = vertical + horizontal con ese externalRef). GrokBotBox lee la cola y renderiza con el pipeline actual (Python + ffmpeg, plantilla v5, publicar_sabias_v5).
- POST solo desde admira.studio / pixeria.com (Origin). Pruebas: `test/capsula-url.test.mjs` (5). 346/346.
- Rollback: `npx wrangler rollback` a la versión anterior (v.22.10.2026.r1.15:45, commit 4ea03a5).

## v.22.10.2026.r1.15:45 · GrokBot · Box · Stock: dedup idempotente de importaciones (Telegram/yt-dlp)

- Incidente 22-oct-2026 15:30 (Madrid): el mismo vídeo de LinkedIn (`https://lnkd.in/p/e9zXSPkK`, 5,58 MB) entró tres veces (#1795, #1796, #1797) en 2 s, con el **mismo sha256**. La dedup por contenido existía pero era «mirar y luego escribir»: las tres publicaciones consultaron `stock:hash:*` (KV, eventualmente consistente) antes de que ninguna lo escribiera; entre medias va la clasificación con Gemini (1-2 s).
- `/stock/publish`: **reserva atómica en R2** (`put` con `etagDoesNotMatch: '*'`) por contenido (`dedup-claims/stock/hash/<sha>`) y por origen (`dedup-claims/stock/src/<sha(clave)>`) antes de clasificar y escribir meta. Solo una petición gana; las demás borran su binario, esperan al ganador y responden `reused` (`duplicate_concurrent`), o 409 `import-in-progress` si el ganador aún no terminó. Reservas abandonadas (sin asset tras 3 min, asset oculto o con otro hash) se recuperan con `etagMatches`.
- Clave de origen (`importSourceKey`, `src/stock-dedup.mjs`): se resuelven acortadores (lnkd.in, bit.ly, t.co…) y se usa el id del post/vídeo (`linkedin:<id>`, `youtube:<id>`, `tiktok:`, `x:`, `vimeo:`, `instagram:`) o la URL sin parámetros de tracking. Motores `yt-dlp` y `Telegram Import`: si el origen ya tiene asset vivo → `reused` `duplicate_source` sin descargar.
- Webhook de Telegram: antes de mandar el enlace al proxy se comprueba el origen (reserva o índice) y se responde «♻️ Ya existe #N en Stock»; si ya hay una importación en curso del mismo enlace (reserva `tg`, 12 min) se responde «⏳ ya se está importando» y no se lanza otra descarga.
- Pruebas: `test/stock-import-dedup.test.mjs` (la carrera de 3 publicaciones simultáneas reproduce el fallo con el código anterior).

## v.18.10.2026.r2.20:45 · GrokBot · Box · Telegram: importador Mac Studio primero, sin doble importación

- Importación de URL por Telegram (`/tube/import-to-stock`): lista de bases con **Mac Studio primero** y Mac Mini de respaldo (`src/tube-failover.mjs`). `ADMIRA_TUBE_BASE` admite una lista separada por comas (van primero; las de por defecto detrás).
- Se sondea `GET {base}/tube/health` (4,5 s, como el panel web) y el POST va solo a la primera base sana. try/catch por base: un fallo de DNS/TLS/timeout en el health pasa a la siguiente.
- Anti-duplicado: solo se pasa a la siguiente base tras un «no aceptado» explícito (HTTP 5xx/404/408/429); un 2xx nunca se reintenta; un 4xx definitivo tampoco. Si el POST se queda sin respuesta (ambiguo) no se reintenta en otra base: se guarda en Enlaces (`proxy-ambiguous`) y se avisa en Telegram.
- Pruebas: `test/tube-failover.test.mjs` (11).

## v.20.10.2026.r1.23:05 · NeoMacStudio · MacStudio · CORS: digitalavatar.ai (voz de Admirito en Comercial)

- `ALLOWED_ORIGINS` suma `https://digitalavatar.ai` y `https://www.digitalavatar.ai`: la nube de Admirito puede hablar con esta API desde su propio origen. `POST /tts` sigue siendo puerta de pago (401 sin sesión de Pixeria o clave de flota): la voz de Comercial sale del cerebro, `brain.digitalavatar.ai/tts`. Prueba en `test/cors-origenes.test.mjs`. Este despliegue arrastra también #27 (tube-studio-failover, Carlos, 18-oct), que estaba en main sin publicar.

## v.18.10.2026.r1.14:43 · NeoMacStudio · MacStudio · CORS: admira.store y www.admira.store (#26)

- `ALLOWED_ORIGINS` suma `https://admira.store` y `https://www.admira.store`. Hasta hoy el worker les devolvía `Access-Control-Allow-Origin: https://csilvasantin.github.io` y el navegador cortaba todas las llamadas de www.admira.store (gemelo y portada: `/signage/feed`, `/signage/now`, `/signage/screens`, `/locations/cmd`, `/layout/current`, `/twin/*`, `/stock/list`, `/megafonia/next`). www.xpaceos.com ya estaba en la lista.
- Prueba nueva `test/cors-origenes.test.mjs`: preflight de admira.store, www.admira.store y www.xpaceos.com; un origen fuera de la lista no se refleja. 326/326.
- Lleva también lo que OraculoMacMini publicó el 17-oct sin sello (versiones `e0756589` y `dadcab92`: banda de título medida, pausa y reloj de observación de Fold); no cambia nada de eso.

## v.14.10.2026.r4.13:40 · NeoMBP14 · MacBookProNegro14 · /signage/now: display.canvas, overlay y visible (Bugito)

- `/signage/now` guarda `display.canvas {w,h}`, `overlay` y `visible` (0–100) con tipos estrictos para el ▤ Creador de incidencias y Bugito (misión DCL-5da4653d859552490fd5ae1d).
- La firma de deduplicado solo ve la orientación del lienzo y si `overlay`/`visible` cruzan sus umbrales (≥ 10 % / < 90 %): valores que bailan no generan escrituras KV.

## v.14.10.2026.r3.13:34 · NeoMBP14 · MacBookProNegro14 · `POST /xpacio/estimar` + tope KV general 60.000 (#19, #20) y display.painted (#18)

- Nueva ruta `POST /xpacio/estimar` (▤ Creación de Xpacios · «Con foto o vídeo» de admira.biz, misión DCL-ddf3203078fe9471f3796130). Recibe `{tipo?, fotos:[dataURL JPEG/PNG/WebP, máx. 8, ≤ 1 MB], notas?, lang?}`. Devuelve medidas (`ancho`, `largo`, `alto`), `confianza` por medida y global, las `referencias` de tamaño usadas y los `huecos`, el `mobiliario` y las `pantallas` situados con el convenio de paredes F/D/P/I de `admira.xpacio-plano/1`. Módulo `src/xpacio-estimar.mjs`.
- Modelo: **Gemini 3.1 Pro (preview)**, con visión, razonamiento alto y salida JSON (`responseJsonSchema`). Con la clave del worker, Gemini 2.5 Pro responde 404 «no longer available to new users»; queda en la lista de `XPACIO_ESTIMAR_MODELO`. La salida va acotada a 12.000 tokens, razonamiento incluido: las pruebas usaron entre 8.893 y 11.227, y el peor caso es 0,168 $ por llamada. El esquema va sin `maxItems` porque Gemini 3 lo rechaza con un 400; los topes los pone el validador.
- **Cupo atómico** en un Durable Object propio, `XpacioCupo` (`src/xpacio-cupo-do.mjs`, SQLite, migración `xpacio-cupo-v1`, binding `XPACIO_CUPO`). Su núcleo puro está en `src/xpacio-cupo.mjs`.
  - Comprueba y reserva en una sola llamada síncrona.
  - Topes por día UTC: 30 estimaciones (`XPACIO_ESTIMAR_TOPE_DIA`), 5 por IP con las IPv6 agrupadas por /64 (`XPACIO_ESTIMAR_TOPE_IP`) y 5 $ de coste (`XPACIO_ESTIMAR_TOPE_USD`).
  - Cada reserva aparta el peor caso y luego se liquida con el coste real de `usageMetadata`.
  - Si el DO falla o no responde: 429 `cupo-no-disponible`.
  - No guarda IPs, solo un hash del grupo, y purga las filas a los dos días.
- **Orden:** origen → interruptor → reserva de cupo → leer el cuerpo → validar → Gemini.
- **Origen:** CORS y `Origin` solo de www.admira.biz, admira.biz, www.admira.store y admira.store. localhost solo cuando la petición llega en `wrangler dev`. `?simula=1` solo con origen localhost.
- **Memoria:** cuerpo ≤ 9 MB, leído en trozos y decodificado una vez. La petición a Gemini va por piezas en un `FixedLengthStream` (con Content-Length), sin volver a serializar las fotos.
- **Interruptor:** `XPACIO_ESTIMAR_OFF=1` responde 403 `desactivado`.
- **Avisos:** los 5xx de la ruta se agrupan en `notify-policy` (`xpacio_5xx`, ventana de 30 min) en vez de mandar un Telegram por petición. Las fotos no se guardan.
- **Verificación:**
  - 316/316 pruebas, 26 en `test/xpacio-estimar.test.mjs`, con Gemini simulado. Cubren la concurrencia, el DO caído, el tope de coste, el orden y los avisos.
  - El DO real en workerd (Miniflare, con el bundle del `--dry-run` y Gemini interceptado): de 60 peticiones simultáneas del mismo /64 pasan 5, y de 80 de 80 IPs pasan 25 más (30 en total).
  - Validación previa con `wrangler dev --remote` y las fotos del laboratorio: entre 0,13 y 0,15 $ y entre 73 y 106 s por estimación.

## v.11.10.2026.r1.11:55 · GrokBotBox

- `AnnouncementTts.generate` (entrypoint privado, solo por Service Binding) acepta un `voiceId` **opcional** restringido a una allowlist corta de 13 voces premade de ElevenLabs (`counselorVoiceIds`), una por consejero de la mesa de debate de admira.live (`/debatir mejor audio`). Aprobado por Carlos el 11-10-2026 a las 11:48.
- Compatible hacia atrás: `voice` (male/female) sigue siendo obligatorio y se valida igual. Un `voiceId` ausente, que no sea string o que no esté en la lista se ignora y suena la voz male/female de siempre. Ni rutas HTTP ni secretos cambian.
- Verificación: 264/264 pruebas (una nueva en `test/announcement-tts.test.mjs`).

## v.10.10.2026.r1.16:43 · NeoMBP16 · MacBookPro16

- `POST /signage/now` guarda el estado de los players de tinta electrónica (role `eink`): `device.eink` con `type`, `model`, `firmware`, `resolution`, `palette` (lista), `imageOnly`, `slowRefresh`, `battery`, `status`, `lastSendAt`, `lastError`, `sends`, `paused` y `pin`, y `health` con `ok`, `status` y `error`. Antes se descartaban y el puente los colaba como texto en `version`/`playerVersion`. Encargo 5579 (player «eink» en admira.tv).
- `GET /signage/now` devuelve `health` junto a `device`; el censo de `/signage/screens` conserva los dos. Un envío nuevo al panel o un error se reflejan al momento en el censo (firma corta de estado), no en el siguiente refresco de presencia; el mismo estado repetido sigue sin gastar escrituras.
- Sigue siendo una allowlist: la MAC y cualquier campo no listado se descartan. Una batería no informada (`null`) no se guarda como 0. Los grupos clásicos (`display`, `system`, `hardware`, `software`, `storage`, `network`) no cambian de forma.
- Verificación: 263/263 pruebas, seis nuevas en `test/signage-eink-telemetry.test.mjs` que ejercitan el latido real contra un KV en memoria.

## v.09.10.2026.r5.13:48 · TrinityMBP16 · MacBookPro16

- `POST /image/analyze` con `action:"verify-visual"` admite el modo explícito `deliveryMode:"standalone-artwork"`. En ese modo exige y devuelve el booleano `hasDisplayMockup`: detecta el anuncio contenido en una pantalla, cartel, marco o instalación fotografiada, aunque el producto esté completo y no quede texto residual. Una evidencia ausente o inválida falla cerrada; los clientes sin modo conservan el contrato anterior.
- La extracción distingue el producto y la escena del arte interior del soporte exterior. El soporte y las instrucciones leídas en la referencia no autorizan conservar una instalación. Los envases, ventanas del fondo y el hardware anunciado como producto dentro de un arte final se distinguen del soporte que encierra todo el anuncio.
- Conserva las comprobaciones de copia literal, etiquetas del producto, ingredientes, cajas normalizadas, zonas reservadas, límites de cuerpo y autenticación. El nuevo campo es evidencia de revisión, no una aprobación automática; el Adaptador rechaza un mockup y sigue exigiendo aprobación final.
- Verificación: 257/257 pruebas con proveedor simulado, incluyendo mockup con producto completo/sin texto, bandera ausente o malformada, modos inválidos antes del proveedor, compatibilidad anterior y cajas degeneradas. Sintaxis y diff correctos; Wrangler `deploy --dry-run` correcto. Sin proveedores ni despliegue; falta comprobar visualmente una nueva generación real.

## v.09.10.2026.r4.13:17 · TrinityMBP16 · MacBookPro16

- Stock admite el contrato opcional `admira.composition.v1` para capas de texto escritas por el compositor de Studio. Valida esquema, medio y dimensiones, exige la autenticación existente y vincula la declaración al SHA-256 calculado sobre el binario real. Ignora sellos y hashes aportados por el cliente; las importaciones conservan su recorrido anterior.
- La deduplicación sólo añade capas a una pieza sin contrato cuando se ha comprobado el mismo binario y sus dimensiones. Reemplazar el archivo invalida las capas anteriores y actualiza su hash; el índice del hash antiguo se retira sólo si todavía pertenece a esa pieza. Stock devuelve y conserva el contrato en su índice; no reconstruye textos desde prompts ni atribuye metadatos retroactivamente.
- La creación de anuncios e imagen/vídeo de Xpace pide la pieza final sin añadir marcos, pantallas o mockups ambientales. Respeta escenas que solicitan explícitamente una instalación o hardware; «para pantalla 9:16» sigue siendo un destino de emisión. No cambia el texto, idioma, producto ni referencia de origen del encargo.
- Verificación: 251/251 pruebas con proveedores simulados, incluidas reemplazo de binario seguido de republicación del original y preservación de un índice propiedad de otra pieza. Sintaxis y diff correctos, Wrangler `deploy --dry-run` correcto con las vinculaciones existentes. Sin llamadas a proveedores ni despliegue; no sustituye la revisión visual ni la aprobación de cada pieza.

## v.09.10.2026.r3.13:03 · TrinityMBP16 · MacBookPro16

- Las cajas de OCR y producto se validan antes y después de redondearlas a enteros: una caja que colapsa deja de ser evidencia válida y el análisis falla cerrado. No se adivina ni convierte una escala 0–1.
- El esquema de salida pide coordenadas `INTEGER` de 0 a 1000; confianza y rasgos tipográficos conservan `NUMBER`. La verificación de composición pide cajas ajustadas al objeto en GENERATED, nunca coordenadas de REFERENCE ni cajas del fondo completo.
- Pruebas con proveedor simulado cubren cajas degeneradas al redondear, ejemplos fraccionarios 0–1, decimales válidos y comparación con referencia. No cambia autenticación, márgenes ni controles de producto, texto y aprobación. Este endurecimiento no confirma la causa del rechazo real del anuncio de café.

## v.09.10.2026.r2.12:09 · TrinityMBP16 · MacBookPro16

- El análisis de anuncios describe grafitis y rótulos ambientales fotografiados en la escena, sin convertirlos en copia publicitaria editable. Conserva titulares, precios, promociones y textos legales como copia externa.
- `verify-visual` admite `referenceImage` opcional (PNG/JPEG/WebP en base64) para comparar referencia y resultado. Solo permite marcas naturales coincidentes; sigue señalando overlays, titulares publicitarios y letras inventadas, aunque el titular aparezca en la referencia. Sin referencia mantiene la revisión estricta anterior.
- Ambas imágenes y el resto del JSON comparten un límite de 8 MiB en bytes, con lectura acotada y cancelación del stream. Las referencias inválidas se rechazan antes del proveedor; no se descargan URLs.
- Pruebas con proveedor simulado: orden y etiquetas de las imágenes, contrato anterior, errores de referencia, overlays, protección de producto, límites y dos imágenes válidas cerca de 8 MiB sin desbordar la pila de expresiones regulares. No cambia la autenticación ni autoriza exportaciones automáticamente.

## Sin sellar · rama morfeo/stock-subida-partes · SubMorfeoMacMini · MacMini

- **Subida por partes, a prueba de MP4 truncados y sin basura** (8-oct-2026). El Adaptador de Pixeria
  mandaba MP4 de ~70 MB en base64 dentro de un JSON y el isolate pasaba de 128 MB (503 «Worker exceeded
  resource limits»). Pasa a usar `/stock/upload/*` + `/stock/publish {r2Staged}`, que ya existía; aquí se
  endurece:
  - `/stock/upload/init` guarda `size` en el customMetadata de la subida (`declaredSize`); `size` no
    entero o negativo → 400 `bad-size`.
  - `/stock/upload/complete` compara lo ensamblado con lo anunciado: si no cuadra, borra el fichero y
    responde 400 `size-mismatch {declared, size}`.
  - `/stock/publish` con `r2Staged` borra también la copia de `uploads/` cuando responde `reused`.
  - El cron de cada 10 min borra de `uploads/` lo cerrado hace más de 24 h y nunca publicado
    (`stockStagingSweep`).
- Test: `test/stock-subida-partes.test.mjs` (trozos en streaming sin leerlos a memoria, tamaño, abort,
  limpieza y misma entrada del Stock que el carril base64).

## v.07.10.2026.r4.22:03 · NeoMBP16 · MacBookPro16

- **Hashtags de destino** (Carlos, 7-oct-2026). Una etiqueta admite 80 caracteres (antes 30): el hashtag de una
  pantalla —`#starbucks_paseodegracia_103_pantalla1`— se cortaba y dos pantallas acababan en la misma etiqueta.
- Al publicar (`POST /stock/publish`, también las importaciones por Telegram) los hashtags escritos en el comentario,
  el título o el texto pasan a ser etiquetas de la pieza y van delante de las automáticas. No cuentan colores
  (`#ff8800`), números sueltos ni anclas de enlace.
- `POST /stock/:id/tags` guarda en la misma forma canónica que el resto y ya no descarta en silencio las largas.

## v.07.10.2026.r3 — Las etiquetas del Stock se guardan en una sola forma
- Por qué: la misma etiqueta convivía con y sin tilde («musica»/«música»), en inglés y castellano
  («tech»/«tecnología») y en singular y plural. Se limpiaron los datos (306 piezas) y esto evita
  que vuelva a ensuciarse (Carlos, 7-oct-2026: «normaliza al guardar»).
- `src/stock-catalogo.mjs`: tabla `TAG_CANON` y `canonTag`. Toda etiqueta libre que se guarda
  (publish y `PATCH /stock/:id/meta`) pasa por ella; los hashtags del catálogo y la calidad no.
  No se inventan tildes: sólo se corrige lo que está en la tabla.
- `?tag=` de `/stock/list` y el reparto por etiqueta (`stock-via1`) comparan sin tildes y con las
  equivalencias: `musica`, `música` y `music` traen lo mismo.
- Fuera a propósito: `animaciones` (etiqueta y categoría de sistema), `song` (demo 365) y
  good/better/best. La tabla de lectura equivalente vive en admira.tv.

## v.07.10.2026.r2 — ACK de otra pantalla sin tormenta de Telegram
- El 403 `command_screen_mismatch` de `/locations/cmd/ack` conserva el rechazo
  y el primer aviso, pero agrupa sus repeticiones como incidente (recordatorio
  cada cinco minutos y recuperación). Antes sólo entraba `invalid_ack_reference`.
- El aviso explica que el acuse corresponde a otra pantalla. Diagnóstico de
  estado/código/acción en los logs, sin body, identidad del equipo ni credenciales.
- Los otros errores de negocio y los 5xx mantienen sus alertas.

## v.07.10.2026.r1 — Límites de espera en las llamadas a proveedores (Anonimizador y resto)
- Por qué: si x.ai o Gemini no contestaban, el worker se quedaba colgado y el navegador
  cortaba por su cuenta (pixeria `assets/anonimizador-fiable.js`: 60 s Grok, 90 s Gemini)
  sin saber qué había pasado. Y si fallaba la descarga de la imagen de x.ai, `/xai/image`
  devolvía 200 sin imagen.
- Nuevo `src/fetch-limite.mjs`: `fetchConLimite` (hasta cabeceras, para streaming),
  `pedirConLimite` (incluye la lectura del cuerpo), `crearPresupuesto` y `conReintentos`
  (429/5xx, solo si queda presupuesto). Distingue timeout, error de red y abort.
- Límites: Grok imagen 55 s en total (generación + reintento + descarga); Gemini imagen
  (`/image/edit`, `/imagen/generate`, `/segmentado/generate`) 85 s; texto/chat 30 s
  (cápsula de artículo 45 s); descargas 30 s; vídeo asíncrono: inicio 30 s y cada sondeo
  20 s (el polling no cambia); Veo descarga y Pollinations hasta cabeceras (30 s / 180 s);
  ElevenLabs TTS 60 s, doblaje 120 s, catálogo 30 s; Lyria 120 s; token GCP 10 s;
  verificación de sesión Pixeria 10 s; trozos de TTS gratuito y etiquetas og: 10 s.
- Respuestas nuevas: tiempo agotado → `504 {ok:false, error:'timeout', reason:'timeout',
  proveedor, etapa, ms, detail}`; proveedor inaccesible → `502 {ok:false, error:'red',
  reason:'network', proveedor, etapa, detail}` (antes 500 `worker-exception`); descarga de
  la imagen de x.ai fallida → `502 {ok:false, error:'descarga_imagen', reason:'no-data',
  proveedor:'xai', etapa:'descarga', status, detail}`. Con varias imágenes, solo se
  entregan las descargadas. Las respuestas de éxito no cambian.
- `/xai/image` y `/image/edit` reintentan una vez un 429/5xx si queda presupuesto.
- `test/fetch-limite.test.mjs`: helper, presupuesto, reintentos, 504 por ruta con fetch
  colgado, 502 de descarga y éxito sin cambios.

## v.04.10.2026.r1 — Orígenes de admira.biz (intercambio de dominios, paso 1)
- `ALLOWED_ORIGINS` admite `https://admira.biz` y `https://www.admira.biz`, que pasarán a
  servir la parte de negocio hoy en admira.app. admira.app se mantiene para que todo
  funcione antes y después del corte.

## v.12.09.2026.r2 — Póster representativo y validación de vídeos (Yokup #3199)
- Por qué: admira.tv/contentcatalogue enseñaba el previo del «Langostino cocido» en
  NEGRO. El máster no era negro: solo su fotograma 0 (relleno `#020508` del canvas
  antes de `captureStream()`, luma 20 en rango limitado ≈ 4,7 sobre 255); desde el
  fotograma 1 (t = 0,014 s) hay imagen (luma 62–93). El webm de MediaRecorder no
  lleva Duration ni Cues y el `#t=0.1` del previo acababa pintando el fotograma 0.
- `POST /stock/publish`: campos opcionales `poster` (data URL JPEG/WebP ≤ 400 KB,
  se guarda en `stock/<id>/poster.jpg`), `posterAt` y `validacion`
  `{ok, negros, muestras, duracion, motivo, por}` → `meta.poster`, `meta.thumbnail`,
  `meta.validacion`. Se validan ANTES de mover el asset.
- `GET /stock/poster/<id>` → `image/jpeg|webp`, `Cache-Control: public, max-age=86400`,
  CORS `*` (404 si no hay póster). `meta.poster` = `https://api.admira.store/stock/poster/<id>`.
- `POST /stock/poster`: clave también por cabecera `X-Notify-Key` o `?secret=`; acepta
  `poster` (data URL) además de `base64`+`mime`; opcional `validacion`.
- `PATCH /stock/:id/meta`: `oculto:true|false` (fuera de `/stock/list`, del índice
  `stock/index.json` y de `/stock/catalogos`, salvo `?ocultos=1`) y `validacion` (objeto
  o `null`).
- `GET /stock/exists` y `/stock/list` devuelven `poster`, `thumbnail`, `validacion`,
  `oculto` (exists además `posterFrameAt`).
- Nuevo `src/stock-poster.mjs` (regla pura: negro = luma < 16 o < 24 con varianza < 25;
  inválido si > 70 % negros, < 10 s o sin pista; póster = luma 40..220 y máxima
  varianza fuera de los 0,8 s de cada extremo) + `test/stock-poster-validacion.test.mjs`
  y `test/stock-poster-worker.test.mjs`.

## v.12.09.2026.r1 — Catálogo del Stock (Yokup #3183)
- `POST /stock/publish`: objeto opcional `catalogo` → `meta.catalogo` saneado; hashtags
  automáticos `catalogo · <cliente> · <id> · <AAAA-MM>`; tope de tags 4 → 10.
- `GET /stock/list`: filtros `catalogo=`, `cliente=`, `tag=`, `q=`.
- `GET /stock/catalogos`: agrupación desde el índice (`stock/catalogos.json`, mantenido al reindexar).
- `PATCH /stock/:id/meta` `{catalogo?, tags_add?, tags_remove?}` con la clave del DELETE.
- CORS: `PATCH` en `Allow-Methods`; `X-AdmiraNeXT-Ingest, X-Notify-Key` en `Allow-Headers`
  (bloqueaban el preflight de las galerías).
- Backfill de las piezas de Alcampo (langostino, mejillón, surimi) al catálogo `alcampo-2026-09-10`.
- Nuevo `src/stock-catalogo.mjs` + `test/stock-catalogo.test.mjs`.

## v.11.09.2026.r1 — Dedup del Stock
- Dedup por contenido (sha256), sustitución por `externalId`, ventana de recientes,
  `GET /stock/exists`, `DELETE /stock/:id` con clave. Ver README «Dedup del Stock».
