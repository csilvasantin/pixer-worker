# Quién escribe en el Stock

Quien escribe en el Stock se identifica con una credencial que ya existe, y la pieza guarda quién la subió. El código está en `src/stock-identidad.mjs`; las pruebas, en `test/stock-identidad.test.mjs`.

## Qué credencial mandar

| Quién | Cabecera | De dónde sale |
|---|---|---|
| Una persona, desde una web | `Authorization: Bearer <token>` | `GET /auth/api-token` de la web en la que tiene la sesión. Dura 15 minutos |
| El servidor de una web | `Authorization: Bearer <token>` | Lo firma para quien tiene la sesión, como hace Admira Studio en `functions/_stock-proxy.js` |
| Un agente de la flota | `X-Fleet-Key: <clave>` | Su clave por persona y equipo |
| Los servicios de admiranext | `X-AdmiraNeXT-Ingest: <clave>` | La que ya usan |

Firman tokens admira.studio, pixeria.com, xpaceos.com, admira.store y admira.tv. AInimation usa los de pixeria.com, con su ventana de acceso. No hace falta crear claves nuevas. Con el token hay que mandar también el `Origin` de la web que lo firmó, porque dice quién tiene que comprobarlo; el navegador lo pone solo.

Para comprobar una credencial sin escribir nada, añade `X-Auth-Probe: 1`. Responde `200 {ok, tipo}` o `401`:

```bash
curl -s -X POST https://api.admira.store/stock/publish -H "X-Fleet-Key: $CLAVE" -H 'X-Auth-Probe: 1'
```

En una subida por partes basta con mandarla en `/stock/upload/init`. Para el `/stock/publish` del final de una subida larga, pide un token nuevo.

## Configuración

`STOCK_ESCRITURA_EXIGIR` acepta una lista de grupos (`publicar`, `subir`, `editar`, `sustituir`, `derivar`), `todo` o `ninguno`. Se guarda con `wrangler secret put`, no en este repositorio. Un valor que no se entiende cuenta como `todo`. `grupoEscritura` dice qué rutas tiene cada grupo.

`GET /stock/escritores?dias=14`, con credencial de máquina, resume quién escribe: grupo, web de origen, programa, motor, red y último día. No guarda IP ni contenido, y caduca a los 45 días.

## Qué se guarda de cada pieza

- **Público**, en su `meta.json` y en el índice: `subidoPor: {tipo, sitio}`. `tipo` es `persona`, `agente`, `flota`, `servicio` o `interno` (Telegram, ICQGram y clips, que publica el propio Worker). Es `null` si no consta quién la subió o quién la cambió después. Nunca lleva nombres ni correos.
- **Privado**, en KV: quién la subió (`alta`) y los últimos 20 cambios (`cambios`). Se lee con `GET /stock/autor/<id>` y credencial de máquina.

Las piezas anteriores a este cambio no tienen `subidoPor`, y su `alta` sale `null`.

## Límites

- `sitio` sale del `Origin`: es una pista, no una prueba.
- KV tarda hasta un minuto en reflejar un cambio. Si alguien edita dos veces seguidas la misma pieza desde sitios distintos, puede perderse una línea de `cambios`. `alta` y `subidoPor` no se ven afectados.
