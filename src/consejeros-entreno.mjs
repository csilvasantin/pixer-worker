/* Carril cerrado de admira.live: reutiliza PEDIDO_URL_KEY, sin credenciales nuevas.
 * Sólo añade las etiquetas canónicas de un consejero a su vídeo de entrenamiento. */
import { secretoIgual } from './pedido-url.mjs';
import { applyMetaPatch, canonTag } from './stock-catalogo.mjs';
export const CONSEJEROS_ENTRENO = Object.freeze({
 csilva:['Carlos Silva','Silva'], sjobs:['Steve Jobs','Jobs'], swozniak:['Steve Wozniak','Woz'], wdisney:['Walt Disney','Disney'], glucas:['George Lucas','Lucas'], wbuffett:['Warren Buffett','Buffett'], drams:['Dieter Rams','Rams'], emusk:['Elon Musk','Musk'], jhuang:['Jensen Huang','Huang'], jlasseter:['John Lasseter','Lasseter'], jive:['Jony Ive','Ive'], rreynolds:['Ryan Reynolds','Reynolds'], mmurati:['Mira Murati','Murati'], cbonomi:['Carlo Bonomi','Bonomi'],
});
const limpiarNombre = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9]/g,'');
export function etiquetasEntreno(tag) {
 const c=CONSEJEROS_ENTRENO[tag]; if(!c) return null;
 return [...new Set([tag,'entrenar-consejero','entreno'+c[1],'consejero','consejero'+c[1],'consejero'+limpiarNombre(c[0])].map(canonTag))];
}
function fuenteSegura(value) {
 let u; try{u=new URL(value);}catch{return null;}
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.href.length>2000) return null;
 if(['youtube.com','www.youtube.com','m.youtube.com','youtu.be'].includes(u.hostname)) {
  const id=u.hostname==='youtu.be'?u.pathname.slice(1):u.pathname==='/watch'?u.searchParams.get('v'):/^\/(shorts|embed|live)\/([\w-]{11})\/?$/.exec(u.pathname)?.[2];
  return /^[\w-]{11}$/.test(id||'')?{url:'https://www.youtube.com/watch?v='+id,studio:false}:null;
 }
 if(['admira.studio','www.admira.studio'].includes(u.hostname)&&/^\/capsulas\/[a-z0-9-]+\.mp4$/.test(u.pathname))return {url:'https://admira.studio'+u.pathname,studio:true};
 return null;
}
const json=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'private, no-store'}});
export async function entrenoStockHandler(req,env,ctx,deps) {
 if(!env.PEDIDO_URL_KEY)return json({ok:false,error:'pedido-no-configurado'},503);
 if(!await secretoIgual(req.headers.get('X-Admira-Pedido')||'',env.PEDIDO_URL_KEY))return json({ok:false,error:'unauthorized'},401);
 if(req.method==='GET')return json({ok:true,servicio:'consejeros-entreno',version:1});
 let b;try{const raw=await req.text();if(raw.length>4000)return json({ok:false,error:'too-big'},413);b=JSON.parse(raw);}catch{return json({ok:false,error:'bad-json'},400);}
 const tag=String(b?.tag||'').replace(/^#/,'').toLowerCase(),tags=etiquetasEntreno(tag),fuente=fuenteSegura(b?.url);
 if(!tags||!fuente||(b.assetId&&!/^[a-zA-Z0-9-]{1,120}$/.test(b.assetId)))return json({ok:false,error:'entreno-invalido'},400);
 if(!env.STOCK_BUCKET)return json({ok:false,error:'sin-almacen'},503);
 let meta=b.assetId?await deps.leer(b.assetId):await deps.encontrar(fuente.url);
 if(meta) {
  const matches=[meta.prompt,meta.sourceUrl,meta.url,meta.externalRef].some(u=>fuenteSegura(u)?.url===fuente.url);
  if(!matches)return json({ok:false,error:'fuente-no-coincide'},409);
 }
 if(!meta&&fuente.studio&&!b.assetId) {
  const r=await deps.publicar(fuente.url,tags,CONSEJEROS_ENTRENO[tag][0]);
  const d=await r.json().catch(()=>({}));if(!r.ok||!d.id)return json({ok:false,error:'importacion-studio-sin-confirmar'},502);
  meta=await deps.leer(d.id);
 }
 if(!meta||meta.oculto||meta.type!=='video')return json({ok:false,error:'video-no-en-stock'},404);
 const before=Array.isArray(meta.tags)?meta.tags:[];
 const patched=applyMetaPatch(meta,{tags_add:tags});
 const after=new Set((patched.meta?.tags||[]).map(t=>canonTag(t).toLowerCase()));
 // Nunca quitar etiquetas de otros entrenos/campañas para hacer sitio.
 if(patched.error||[...before,...tags].some(t=>!after.has(canonTag(t).toLowerCase())))return json({ok:false,error:'sin-espacio-etiquetas'},409);
 const nombre=CONSEJEROS_ENTRENO[tag][0],nombres=[...new Set([...(Array.isArray(meta.entrenoConsejeros)?meta.entrenoConsejeros:[]),nombre])];
 const changed=patched.changed||JSON.stringify(nombres)!==JSON.stringify(meta.entrenoConsejeros);
 if(changed) {
  meta={...patched.meta,entrenoConsejeros:nombres};
  await env.STOCK_BUCKET.put('stock/'+meta.id+'/meta.json',JSON.stringify(meta),{httpMetadata:{contentType:'application/json',cacheControl:'public, max-age=300'}});
  ctx.waitUntil(deps.reindexar().catch(()=>{}));
 }
 return json({ok:true,id:meta.id,tipo:'video',tags:meta.tags,consejero:nombre,changed});
}
