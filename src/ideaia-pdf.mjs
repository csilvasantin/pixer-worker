// PDF de una idea, generado dentro del Worker. Solo se guarda en el KV privado de admira.live.
const SPECIAL = {
  '€': 0x80, '‚': 0x82, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94,
  '•': 0x95, '–': 0x96, '—': 0x97, '→': 0x3e, '✓': 0x2d,
};
function encode(s) {
  let out = '';
  for (const ch of String(s ?? '')) {
    let c = SPECIAL[ch] ?? ch.codePointAt(0);
    if (c < 32) c = 32;
    if (c > 255 || (c >= 127 && c < 160 && !(ch in SPECIAL))) c = 63;
    out += c.toString(16).padStart(2, '0');
  }
  return out;
}

function wrap(text, width) {
  const lines = [];
  for (const para of String(text ?? '').split(/\n|\r?\n|\r/).length ? String(text ?? '').split(/\r?\n/) : []) {
    let line = '';
    for (let word of para.split(/\s+/).filter(Boolean)) {
      while (word.length > width) {
        if (line) { lines.push(line); line = ''; }
        lines.push(word.slice(0, width));
        word = word.slice(width);
      }
      if (!line) line = word;
      else if (line.length + 1 + word.length <= width) line += ' ' + word;
      else { lines.push(line); line = word; }
    }
    lines.push(line);
  }
  return lines;
}

export function buildIdeaPdf(idea) {
  const pages = [[]];
  let y = 790;
  const next = () => { pages.push([]); y = 790; };
  const add = (text, { size = 10.5, bold = false, gap = 5 } = {}) => {
    if (text == null || text === '') return;
    const width = Math.floor(485 / (size * (bold ? 0.56 : 0.50)));
    const lines = wrap(text, width);
    if (bold && y < 100) next();
    for (const line of lines) {
      if (y < 58) next();
      pages[pages.length - 1].push({ line, size, bold, y });
      y -= size + 3.5;
    }
    y -= gap;
  };
  const h = (t) => { if (y < 115) next(); y -= 5; add(t, { size: 13, bold: true, gap: 3 }); };
  add('#ideaIA ' + idea.pieza + ' · ' + idea.consejero + ' · ' + idea.dia, { size: 10, bold: true, gap: 8 });
  add(idea.titulo, { size: 19, bold: true, gap: 7 });
  add(idea.lema, { size: 12 });
  add(idea.resumen);
  if (idea.motivoAsignacion) add('Asignación: ' + idea.motivoAsignacion, { size: 9.5 });
  h('Fuente original');
  const o = idea.original || {};
  add([o.titulo, o.canal].filter(Boolean).join(' · '), { bold: true, gap: 2 });
  add(o.texto, { gap: o.url ? 2 : 5 });
  add(o.url, { size: 9 });
  h('Adaptación a AdmiraNeXT');
  add(idea.adaptacion);
  h('Plan de acción');
  for (const [n, p] of (idea.plan || []).entries()) {
    add((n + 1) + '. ' + p.accion, { bold: true, gap: 2 });
    add([p.pata, p.responsable, [p.desde, p.hasta].filter(Boolean).join(' – ')].filter(Boolean).join(' · '), { size: 9.5, gap: 2 });
    if (p.hechoCuando) add('Hecho cuando: ' + p.hechoCuando, { size: 9.5 });
  }
  h('Primer encargo propuesto (sin lanzar)');
  const e = idea.primerEncargo || {};
  add(e.texto);
  add([e.agente, e.equipo, e.pata, [e.desde, e.hasta].filter(Boolean).join(' – ')].filter(Boolean).join(' · '), { size: 9.5 });
  if (e.hechoCuando) add('Hecho cuando: ' + e.hechoCuando, { size: 9.5 });
  add('Solo se ejecuta cuando Carlos decide desarrollar la idea. Su implementación termina con una demo en Win95.', { size: 9.5 });
  if (Array.isArray(idea.versiones) && idea.versiones.length) {
    h('Versiones gráficas (#version)');
    for (const v of idea.versiones) {
      add([v.estiloNombre || v.estilo, v.num ? 'Stock #' + v.num : null].filter(Boolean).join(' · '), { bold: true, gap: 2 });
      if (v.stock) add(v.stock, { size: 9 });
    }
  }

  const objs = [];
  const put = (s) => { objs.push(s); return objs.length; };
  put('<< /Type /Catalog /Pages 2 0 R >>');
  put('');
  const regular = put('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const bold = put('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const kids = [];
  pages.forEach((p, idx) => {
    let stream = '0.05 0.25 0.35 rg 0 842 m 595 842 l 595 818 l 0 818 l h f\n';
    stream = '0.05 0.25 0.35 rg\n0 826 595 16 re f\n0 0 0 rg\n';
    for (const l of p) stream += 'BT /' + (l.bold ? 'F2' : 'F1') + ' ' + l.size + ' Tf 50 ' + l.y.toFixed(1) + ' Td <' + encode(l.line) + '> Tj ET\n';
    stream += 'BT /F1 8 Tf 50 32 Td <' + encode('AdmiraNeXT · #ideaIA ' + idea.pieza + ' · ' + (idx + 1) + '/' + pages.length) + '> Tj ET\n';
    const content = put('<< /Length ' + stream.length + ' >>\nstream\n' + stream + 'endstream');
    kids.push(put('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ' + regular + ' 0 R /F2 ' + bold + ' 0 R >> >> /Contents ' + content + ' 0 R >>'));
  });
  objs[1] = '<< /Type /Pages /Kids [' + kids.map(k => k + ' 0 R').join(' ') + '] /Count ' + kids.length + ' >>';
  let pdf = '%PDF-1.4\n';
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(pdf.length); pdf += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; });
  const xref = pdf.length;
  pdf += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n';
  for (const off of offsets) pdf += String(off).padStart(10, '0') + ' 00000 n \n';
  pdf += 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
  return new TextEncoder().encode(pdf);
}

export function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x6000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x6000));
  return btoa(s);
}
