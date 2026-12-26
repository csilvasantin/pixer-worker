// Source positions are seconds; round once to milliseconds for every service.
export function normalizeClip(value) {
  if (value == null) return null;
  if (typeof value !== 'object' || Array.isArray(value)
      || typeof value.start !== 'number' || typeof value.end !== 'number') throw Error('invalid-clip');
  const start = Math.round(value.start * 1000) / 1000;
  const end = Math.round(value.end * 1000) / 1000;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start || end > 604800) throw Error('invalid-clip');
  return {start, end};
}
export function sameClip(a, b) {
  try { return JSON.stringify(normalizeClip(a)) === JSON.stringify(normalizeClip(b)); } catch { return false; }
}
export function clipSourceKey(source, type, clip) {
  const normalized=normalizeClip(clip);
  return source+':'+type+(normalized ? ':clip:'+Math.round(normalized.start*1000)+':'+Math.round(normalized.end*1000) : '');
}
