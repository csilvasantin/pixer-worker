import test from 'node:test';
import assert from 'node:assert/strict';
import { entrenoStockHandler,etiquetasEntreno } from '../src/consejeros-entreno.mjs';
const url='https://www.youtube.com/watch?v=Abcdef12345',key='fixture-no-es-un-secreto';
function entorno(meta={id:'video-fixture',type:'video',prompt:url,tags:['campana','entrenoJobs'],routingTags:['campana']}) {
 let value=structuredClone(meta),writes=0,publicaciones=0; const pending=[];
 const env={PEDIDO_URL_KEY:key,STOCK_BUCKET:{put:async(k,v)=>{writes++;value=JSON.parse(v);}}},ctx={waitUntil:p=>pending.push(p)};
 const deps={leer:async id=>value?.id===id?value:null,encontrar:async()=>value,reindexar:async()=>{},publicar:async(source,tags)=>{publicaciones++;value={id:'studio-fixture',type:'video',prompt:source,tags};return Response.json({ok:true,id:value.id});}};
 const req=(b={},token=key)=>new Request('https://api.admira.store/stock/pedido/entreno',{method:'POST',headers:{'X-Admira-Pedido':token},body:JSON.stringify({tag:'csilva',url,assetId:meta?.id,...b})});
 return {env,ctx,deps,req,get value(){return value},get writes(){return writes},get publicaciones(){return publicaciones}};
}
test('exige la credencial existente y no acepta etiquetas libres ni consejeros desconocidos',async()=>{
 const e=entorno();assert.equal((await entrenoStockHandler(e.req({},''),e.env,e.ctx,e.deps)).status,401);
 assert.equal((await entrenoStockHandler(e.req({tag:'desconocido',tags:['emergencia']}),e.env,e.ctx,e.deps)).status,400);assert.equal(e.writes,0);
});
test('la prueba de conexión autenticada no importa ni modifica ninguna pieza',async()=>{
 const e=entorno();const r=await entrenoStockHandler(new Request('https://api.admira.store/stock/pedido/entreno',{headers:{'X-Admira-Pedido':key}}),e.env,e.ctx,e.deps);
 assert.deepEqual(await r.json(),{ok:true,servicio:'consejeros-entreno',version:1});assert.equal(e.writes,0);assert.equal(e.publicaciones,0);
});
test('vídeo existente: añade etiquetas y nombre sin quitar otras, y el reenvío es idempotente',async()=>{
 const e=entorno(),r=await entrenoStockHandler(e.req(),e.env,e.ctx,e.deps),d=await r.json();assert.equal(r.status,200);assert.equal(d.id,'video-fixture');
 for(const t of ['campana','entrenojobs','consejero','consejerosilva','consejerocarlossilva','csilva','entrenosilva'])assert.ok(d.tags.map(x=>x.toLowerCase()).includes(t),t);
 assert.ok(e.value.routingTags.includes('consejerosilva'));assert.deepEqual(e.value.entrenoConsejeros,['Carlos Silva']);assert.equal(e.publicaciones,0);
 await entrenoStockHandler(e.req(),e.env,e.ctx,e.deps);assert.equal(e.writes,1);
});
test('no etiqueta otro vídeo, enlaces, audio o una URL privada',async()=>{
 for(const meta of [{id:'a',type:'video',prompt:'https://youtu.be/Zyxwvut9876',tags:[]},{id:'a',type:'audio',prompt:url,tags:[]},{id:'a',type:'link',prompt:url,tags:[]}]){
  const e=entorno(meta);assert.ok((await entrenoStockHandler(e.req(),e.env,e.ctx,e.deps)).status>=400);assert.equal(e.writes,0);
 }
 const e=entorno();assert.equal((await entrenoStockHandler(e.req({url:'https://127.0.0.1/x'}),e.env,e.ctx,e.deps)).status,400);
});
test('sin espacio no borra etiquetas previas ni confirma el etiquetado',async()=>{
 const e=entorno({id:'a',type:'video',prompt:url,tags:Array.from({length:22},(_,i)=>'campana'+i)});
 assert.equal((await entrenoStockHandler(e.req(),e.env,e.ctx,e.deps)).status,409);assert.equal(e.writes,0);
});
test('Studio: sólo importa MP4 del directorio de cápsulas y confirma la pieza real',async()=>{
 const e=entorno(null),r=await entrenoStockHandler(e.req({url:'https://admira.studio/capsulas/conocimiento-good-es.mp4',assetId:undefined}),e.env,e.ctx,e.deps);
 assert.equal(r.status,200);assert.equal(e.publicaciones,1);assert.equal((await r.json()).tipo,'video');
 for(const source of ['https://admira.studio/otro.mp4','https://evil.example/capsulas/falso.mp4'])assert.equal((await entrenoStockHandler(e.req({url:source}),e.env,e.ctx,e.deps)).status,400);
 assert.ok(etiquetasEntreno('wdisney').includes('consejerowaltdisney'));
});
