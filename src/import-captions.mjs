// Only real WebVTT tracks generate language tags. Translation requests remain separate.
export function cleanCaptions(value) {
  if(value == null)return {};
  if(typeof value!=='object'||Array.isArray(value)||Object.keys(value).length>4)throw Error('invalid-captions');
  const tracks={};
  for(const [lang,vtt] of Object.entries(value)){
    if(!/^[a-z]{2,3}$/.test(lang)||typeof vtt!=='string'||vtt.length>1200000||!vtt.startsWith('WEBVTT\n\n')
        ||!vtt.includes(' --> ')||/[\0\r]/.test(vtt))throw Error('invalid-captions');
    tracks[lang]=vtt;
  }
  return tracks;
}
export function captionTags(tags,languages) {
  const actual=languages.flatMap(lang=>lang==='es'?['subtitulos']:lang==='en'?['subtitles']:[]);
  return [...new Set([...actual,...(tags||[]).filter(t=>!/^#?(sin-subt[ií]tulos|subt[ií]tulos|subtitles)$/i.test(t))])];
}
