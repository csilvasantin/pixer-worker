// Same matching rules in Studio and the Stock API. No fuzzy matching in routing.
function createStockSearch() {
  const fold = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
  const tokens = value => fold(value).match(/[\p{L}\d]+/gu) || [];
  const stop = new Set('a al de del el la las lo los un una unos unas para por sobre en con y que the a an about of and in on for with'.split(' '));
  const vocabulary = new Map();
  for (const list of [
    'musica music muscia', 'cancion canciones song songs', 'tecnologia technology tech',
    'programacion programar programador programadora programadores programadoras programming coder coders coding programmer programmers',
    'robot robotica robotics robots', 'humanoide humanoides humanoid humanoids',
    'bipedo bipeda bipedal', 'electrico electrica electric', 'inteligente smart', 'tienda tiendas shop shops store stores',
    'videojuegos videojuego gaming videogame videogames', 'retro vintage retrogaming',
    'cocina cooking gastronomia', 'receta recipe recipes recetas', 'patata patatas papa papas potato potatoes',
    'movil moviles smartphone smartphones telefono telefonos celulares celular phone phones',
    'app apps aplicacion aplicaciones application applications', 'pantalla pantallas screen screens displays display',
    'pelicula peliculas film films movie movies cine cinema', 'fotografia photography', 'animacion animation',
    'deporte deportes sports sport', 'futbol football soccer', 'baloncesto basketball',
    'inteligencia intelligence', 'imagen imagenes image images', 'tecnologico tecnologica technological',
    'digital digitales', 'publicidad advertising', 'negocio business', 'charla charlas talk talks conferencia conferencias',
    'carteleria signage', 'gestion management', 'aprendizaje learning', 'ia ai',
    'anos years', 'video videos', 'viaje viajes travel', 'historia history'
  ]) {
    const group = list.split(' ');
    for (const word of group) vocabulary.set(word,group[0]);
  }
  const base = word => vocabulary.get(word) || (word.length >= 5 && /[aeiou]s$/.test(word) ? word.slice(0,-1) : word);
  const normalize = value => tokens(value).map(base).join(' ');
  const phrases = [
    [/\b(?:artificial intelligence|inteligencia artificial)\b/g,'ia'],
    [/\b(?:digital signage|carteleria digital|pantallas? digitales?)\b/g,'carteleria digital'],
    [/\b(?:machine learning|aprendizaje automatico)\b/g,'aprendizaje automatico'],
    [/\b(?:retro ?gaming|videojuegos? retro)\b/g,'videojuegos retro'],
    [/\bvideo games?\b/g,'videojuegos'],
    [/\b(?:1980s|80s|anos 80|ochenta)\b/g,'anos 80'],
    [/\b(?:1990s|90s|anos 90|noventa)\b/g,'anos 90']
  ];
  function concepts(words) {
    let line = words.join(' ');
    for (const [pattern,replacement] of phrases) line = line.replace(pattern,replacement);
    return line.split(' ').filter(Boolean);
  }
  // One insertion, deletion, substitution or transposition. Codes and short words stay exact.
  function near(a,b) {
    if (a.length<5 || b.length<5 || Math.abs(a.length-b.length)>1 || !/^[a-z]+$/.test(a) || !/^[a-z]+$/.test(b)) return false;
    if (a.length>b.length) [a,b]=[b,a];
    let i=0;
    while (i<a.length && a[i]===b[i]) i++;
    if (a.length<b.length) return a.slice(i)===b.slice(i+1);
    return a.slice(i+1)===b.slice(i+1) || (a[i]===b[i+1] && a[i+1]===b[i] && a.slice(i+2)===b.slice(i+2));
  }
  const number = n => String(n ?? '').replace(/^0+(?=\d)/,'');
  // Common public hashtags omit spaces. Decode known word boundaries without
  // treating arbitrary fragments inside names, numbers or destinations as words.
  const compounds = /^(receta|cocina|robot|tecnologia|inteligencia|videojuegos|pantalla|programacion|carteleria)(?:de|con)?(espanola|casera|facil|humanoide|artificial|retro|digital|electrico|avanzada|papas|patatas)$/;
  const cache = new WeakMap();
  function index(item,aliases) {
    const tags=Array.isArray(item.tags) ? item.tags : [];
    const cat=item.catalogo || {};
    const extra=[item.id,item.type,item.motor,cat.id,cat.cliente,cat.nombre,cat.producto,cat.proyecto,cat.desde,cat.hasta];
    const stamp=[item.title,item.comment,item.prompt,...extra,tags.join('\n'),aliases.join('\n')].join('\0');
    const prev=cache.get(item);
    if(prev?.stamp===stamp) return prev;
    const exact=new Set(), words=new Map(), stems=new Map(), compact=new Set();
    function add(map,key,weight){ if(key && (map.get(key)||0)<weight) map.set(key,weight); }
    function field(value,weight,isTag=false) {
      if(!value) return;
      const clean=fold(value).replace(/^#+/,'');
      if(isTag) exact.add(clean);
      let parts=tokens(clean);
      const split=isTag && clean.match(compounds);
      if(split) parts=parts.concat(split[1],split[2]);
      if(isTag && parts.length>1) compact.add(parts.join(''));
      if(isTag && /^[a-z]+s$/.test(clean)) compact.add(clean.slice(0,-1));
      for(const token of parts) add(words,token,weight);
      if(parts.includes('ia') || parts.includes('ai')) {
        add(stems,'inteligencia',weight);
        add(stems,'artificial',weight);
      }
      for(const token of concepts(parts)) add(stems,base(token),weight);
    }
    for(const tag of new Set([...tags,...aliases])) field(tag,11,true);
    field(item.title,10); field(item.comment,6); field(item.prompt,4);
    for(const value of extra) field(value,4);
    const record={stamp,exact,words,stems,compact};
    cache.set(item,record);
    return record;
  }
  function prepare(query,{numericTags=false}={}) {
    const refs=[], codes=[], plain=[];
    for(const part of fold(query).split(/\s+/).filter(Boolean)) {
      if(/^#?\d+$/.test(part)) refs.push(part);
      else if ((part.startsWith('#') && /[\d_:]/.test(part)) ||
               /^#?(?:palacioprensacallao|fnaccallao|admiranext|ventilador|tecla|iphone-?duo|winamp|admiramediaplayer)/.test(part))
        codes.push(part.replace(/^#/,''));
      else plain.push(...tokens(part));
    }
    if(plain.length>1 && /^(?:busca|buscar|busco|encuentra|quiero|muestrame|find|show)$/.test(plain[0])) {
      plain.shift();
      if(plain.length>1 && /^(?:videos?|imagenes|fotos?|clips?|contenidos?)$/.test(plain[0])) plain.shift();
    }
    const expanded=concepts(plain);
    const terms=[...new Set(expanded.filter(word=>!stop.has(word)))];
    if(!terms.length && plain.length) terms.push(...plain);
    const joined=plain.join('');
    const combined=expanded.map(base).join('');
    const supported=terms.map(base).join('');
    function score(item,aliases=[]) {
      if(!item || typeof item!=='object') return 0;
      const {exact,words,stems,compact}=index(item,aliases);
      for(const ref of refs) {
        const val=ref.replace(/^#/,'');
        if(number(item.num)!==number(val) && !(!ref.startsWith('#') && words.has(val)) && !(numericTags && exact.has(val))) return 0;
      }
      for(const code of codes) if(!exact.has(code) && fold(item.catalogo?.id)!==code && !(/^\d{4}-\d{2}-\d{2}$/.test(code) && fold(item.catalogo?.id).endsWith('-'+code))) return 0;
      let total=1+refs.length*40+codes.length*35;
      if(joined && (exact.has(joined) || compact.has(joined) || exact.has(combined) || compact.has(combined) || (supported.length>=5 && compact.has(supported)))) return total+terms.length*14;
      for(const term of terms) {
        const stem=base(term);
        let best=Math.max(words.get(term)||0,(stems.get(stem)||0)*0.82);
        if(!best && term.length>=4 && /^[a-z]+$/.test(term)) {
          for(const [word,weight] of words) {
            if(word.startsWith(term) && /^[a-z]+$/.test(word)) best=Math.max(best,weight*0.68);
            else if(near(term,word) || near(stem,base(word))) best=Math.max(best,weight*0.45);
          }
        }
        if(!best) return 0;
        total+=best;
      }
      return total;
    }
    return {score};
  }
  const technical=/^(?:vertical|horizontal|portrait|landscape|square|cuadrado|subtitles|subtitulos|bueno|mejor|good|best|adaptar|adaptacion|formato|content-language|par|prioridad\d*|bucle|duracion|instalacion|direccion|campana|capsula|video|imagen|audio|ventilador\d*|tecla\d*|admiranext\d*)(?:$|[-:])/;
  function prioritize(tags,item,query='',aliases=t=>t) {
    const q=query && prepare(query);
    const title=tokens(item.title).join('');
    const pool=tags.map((tag,i)=>{
      const key=fold(tag).replace(/^#/,'');
      const parts=normalize(key).split(' ').filter(t=>t.length>2 && !stop.has(t));
      const match=q && q.score({tags:[tag]},aliases([tag]));
      let weight=technical.test(key) ? -20 : 5;
      if(match) weight+=40+match;
      const compound=tokens(key).join('');
      if(compound.length>=4 && title.includes(compound)) weight+=3;
      if(parts.length===2) weight+=0.6;
      if(/^(?:all-new-|meet-|whats-new-|nuevo-)/.test(key)) weight-=6;
      return {tag,parts,compound,weight:weight-i*0.18};
    });
    const used=new Set(), first=[];
    while(first.length<4 && pool.length) {
      const value=p=>p.weight-1.6*p.parts.filter(t=>used.has(t)).length-
        (p.compound.length>=4 && first.some(t=>tokens(t).join('').includes(p.compound))?6:0);
      const best=pool.reduce((a,b)=>value(b)>value(a)?b:a);
      first.push(best.tag);
      best.parts.forEach(t=>used.add(t));
      pool.splice(pool.indexOf(best),1);
    }
    return first.concat(pool.map(p=>p.tag));
  }
  return {normalize,prepare,prioritize,matches:(item,q)=>prepare(q).score(item)>0};
}
export const stockSearch=createStockSearch();
