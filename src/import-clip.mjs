// Canonical wire format, shared with Tube and Stock. Single clips retain their old identity.
function pointPair(value) {
  if (!value || Array.isArray(value) || typeof value.start !== 'number' || typeof value.end !== 'number'
      || 'segments' in value || 'transition' in value) throw Error('invalid-clip');
  const start = Math.round(value.start * 1000) / 1000, end = Math.round(value.end * 1000) / 1000;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start || end > 604800) throw Error('invalid-clip');
  return {start, end};
}
export function normalizeClip(value) {
  if (value == null) return null;
  if (typeof value !== 'object' || Array.isArray(value)) throw Error('invalid-clip');
  if (!('segments' in value)) return pointPair(value);
  const {segments,transition}=value;
  if ('start' in value || 'end' in value || !Array.isArray(segments) || segments.length<2 || segments.length>32
    || !['cut','fade'].includes(transition)) throw Error('invalid-clip');
  const parts=Array.from(segments,pointPair);
  if(parts.some((p,i)=>p.end-p.start<0.09999 || i>0 && parts[i-1].end>p.start)) throw Error('invalid-clip');
  return {segments:parts,transition};
}
export function clipPlan(value) {
  const clip=normalizeClip(value);
  const parts=clip.segments || [clip];
  let duration=0;
  const spans=parts.map(({start,end},i)=>{
    const fade=i && clip.transition==='fade' ? Math.floor(1000*Math.min(0.5,(end-start)/2,(parts[i-1].end-parts[i-1].start)/2))/1000 : 0;
    const offset=Math.round((duration-fade)*1000)/1000;
    duration=Math.round((offset+end-start)*1000)/1000;
    return {start,end,fade,offset};
  });
  return {spans,duration};
}
export function sameClip(a, b) {
  try { return JSON.stringify(normalizeClip(a)) === JSON.stringify(normalizeClip(b)); } catch { return false; }
}
export function clipSourceKey(source, type, clip) {
  const normalized=normalizeClip(clip);
  if(normalized?.segments) return source+':'+type+':edit:'+normalized.transition+':'+normalized.segments.map(p=>Math.round(p.start*1000)+'-'+Math.round(p.end*1000)).join(',');
  return source+':'+type+(normalized ? ':clip:'+Math.round(normalized.start*1000)+':'+Math.round(normalized.end*1000) : '');
}
