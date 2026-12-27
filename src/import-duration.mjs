// Seconds measured on the finished file. Invalid metadata must never block an import.
export function durationSeconds(value) {
  if (!Number.isFinite(value) || value <= 0 || value > 604800) return null;
  return Math.round(value * 1000) / 1000 || null;
}

// Older Tube nodes and browsers may omit the measurement. Read the MP4 movie
// header during the existing upload, including a moov box after the media data.
// Keep at most 48 bytes and skip unrelated boxes using their declared sizes.
export function movieClock() {
  const header = new Uint8Array(48);
  const view = new DataView(header.buffer);
  let offset = 0, start = 0, used = 0, need = 8, boxes = 0;
  let movieEnd = null, seconds = null, stopped = false;
  function push(chunk) {
    if (stopped || !(chunk instanceof Uint8Array)) return;
    const end = offset + chunk.length;
    while (start + used < end) {
      const from = start + used - offset, count = Math.min(need - used, chunk.length - from);
      header.set(chunk.subarray(from, from + count), used);
      used += count;
      if (used < need) break;
      const wide = view.getUint32(0) === 1;
      const size = wide ? 16 : 8;
      if (used < size) { need = size; continue; }
      const length = wide ? Number(view.getBigUint64(8)) : view.getUint32(0);
      if (length < size || !Number.isSafeInteger(start + length) ||
          (movieEnd !== null && start + length > movieEnd)) { stopped = true; break; }
      const name = String.fromCharCode(...header.subarray(4,8));
      if (movieEnd !== null && name === 'mvhd') {
        if (length < size + 32) { stopped = true; break; }
        if (used < size + 32) { need = size + 32; continue; }
        const version = header[size];
        const at = size + (version === 1 ? 20 : 12);
        const scale = view.getUint32(at);
        const ticks = version === 1 ? view.getBigUint64(at + 4) : view.getUint32(at + 4);
        if (version <= 1 && scale && ticks !== 0xffffffff && ticks !== 0xffffffffffffffffn)
          seconds = durationSeconds(Number(ticks) / scale);
        stopped = true;
        break;
      }
      if (++boxes > 32) { stopped = true; break; }
      if (movieEnd === null && name === 'moov') {
        movieEnd = start + length;
        start += size;
      } else start += length;
      if (movieEnd !== null && start + 8 > movieEnd) { stopped = true; break; }
      used = 0;
      need = 8;
    }
    offset = end;
  }
  return {push, seconds: () => seconds};
}
