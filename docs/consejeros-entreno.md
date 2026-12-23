# Vídeo de entrenamiento en Stock

`POST /stock/pedido/entreno` usa el mismo `X-Admira-Pedido` y `PEDIDO_URL_KEY` del carril de pedidos de admira.live. Sin esa credencial devuelve 401. No cambia ninguna clave ni abre edición libre del Stock.

Cuerpo: `{tag:"csilva",url:"https://www.youtube.com/watch?v=…",assetId:"…"}`. El consejero se resuelve en una lista cerrada; no acepta etiquetas arbitrarias. Comprueba que la fuente corresponde al vídeo indicado, añade `consejero`, `consejeroSilva`, `consejeroCarlosSilva`, `csilva`, `entrenoSilva` y `entrenar-consejero`, y conserva las demás etiquetas. Guarda también `entrenoConsejeros:["Carlos Silva",…]` en los metadatos. Si falta espacio, responde 409 sin quitar etiquetas para hacer sitio.

Devuelve `{ok,id,tipo:"video",tags,consejero,changed}` después de guardar. La lista/indexación se regenera en segundo plano. Los reenvíos conservan el id y no descargan el mismo vídeo otra vez. También se actualizan las etiquetas de ruta cuando existen.

Para un MP4 público de `https://admira.studio/capsulas/…`, sin `assetId`, permite archivarlo con el publicador existente si todavía no está en Stock. Sólo admite este directorio y los enlaces de YouTube; no descarga URLs arbitrarias. El motor `consejero-entreno` participa en la deduplicación por fuente. Para vídeos de YouTube la descarga la sigue haciendo el importador establecido; esta ruta confirma y completa sus etiquetas.

No analiza contenido, llama a modelos ni activa equipos. Las pruebas usan R2 y dependencias simuladas.
