// Draws a page (paper, PDF, ink, objects) on any canvas. Page units: A4 is 794 x 1123.
import { getStroke } from '../vendor/perfect-freehand.js';
import * as db from './db.js';
import { renderPdf } from './pdf.js';

export const W = 794, H = 1123, LINE = 36;
export const INK = ['#1B1D24', '#2346D8', '#C2314A', '#0F7C5A', '#7A3FB0', '#E07A1F'];
export const GLOW = ['#FFD43B', '#FF8FB8', '#7BE0A3', '#7CC8FF', '#FFB067'];
export const WASHI = ['#F59BB5', '#8CC7B5', '#F3C649', '#9DB2EE'];
export const STICKERS = ['star', 'heart', 'check', 'question', 'bulb', 'arrow', 'flower', 'exam', 'important', 'remember'];
const FONT = '"Readex Pro", system-ui, sans-serif';

const paths = new WeakMap();
/** Ballpoint: one even line along the pen's path. Jitter between close points is averaged out; the ends never move, so the tip never trails. */
function linePath(it) {
  let p = paths.get(it); if (p) return p;
  let q = it.pts; const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 4;
  for (let n = 0; n < 2; n++) q = q.map((b, i) => { const a = q[i - 1], z = q[i + 1]; return a && z && near(a, b) && near(b, z) ? [(a[0] + 2 * b[0] + z[0]) / 4, (a[1] + 2 * b[1] + z[1]) / 4] : b; });
  p = new Path2D(); p.moveTo(q[0][0], q[0][1]);
  for (let i = 1; i < q.length - 1; i++) p.quadraticCurveTo(q[i][0], q[i][1], (q[i][0] + q[i + 1][0]) / 2, (q[i][1] + q[i + 1][1]) / 2);
  const e = q.at(-1); p.lineTo(e[0] + (q.length < 2 ? 0.01 : 0), e[1]);
  paths.set(it, p); return p;
}
function strokePath(it) {
  let p = paths.get(it);
  if (p) return p;
  const hl = it.t === 'hl', real = it.pen === true;
  const o = getStroke(it.pts, { size: it.s, thinning: hl ? 0 : { fountain: 0.72, pencil: 0.2 }[it.k] ?? 0.35, smoothing: 0.5, streamline: 0.2, simulatePressure: !hl && !real, last: true });
  p = new Path2D();
  if (o.length) {
    p.moveTo(o[0][0], o[0][1]);
    for (let i = 0; i < o.length; i++) {
      const a = o[i], b = o[(i + 1) % o.length];
      p.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    }
    p.closePath();
  }
  paths.set(it, p); return p;
}

// ---- photos
const images = new Map();
export async function loadImage(id) {
  if (images.has(id)) return images.get(id);
  const pr = (async () => {
    const f = await db.get('files', id);
    if (!f) return null;
    const url = URL.createObjectURL(new Blob([f.data], { type: f.type }));
    const im = new Image(); im.src = url;
    try { await im.decode(); } catch { return null; }
    images.set(id, im); return im;
  })();
  images.set(id, pr); return pr;
}
/** Resolves once every photo and the PDF background of a page can be drawn. */
export async function loadAssets(page, pdfW) {
  const [pdf] = await Promise.all([page.pdf ? renderPdf(page.pdf.file, page.pdf.i, pdfW) : null, ...page.items.filter(i => i.t === 'img').map(i => loadImage(i.file))]);
  return pdf;
}

// ---- text
const isRtl = s => { const m = s.match(/[A-Za-z\u0590-\u08FF]/); return m ? m[0] > '\u058F' : document.documentElement.dir === 'rtl'; };
const layouts = new WeakMap();
const mctx = document.createElement('canvas').getContext('2d');
function layout(it) {
  let l = layouts.get(it);
  if (l) return l;
  mctx.font = `${it.s}px ${FONT}`;
  const lines = [];
  for (const para of it.text.split('\n')) {
    let cur = '';
    for (const w of para.split(' ')) {
      const n = cur ? cur + ' ' + w : w;
      if (cur && mctx.measureText(n).width > it.w) { lines.push([cur, isRtl(para)]); cur = w; } else cur = n;
    }
    lines.push([cur, isRtl(para)]);
  }
  l = { lines, lh: it.s * 1.5 }; layouts.set(it, l); return l;
}
export function bounds(it) {
  if (it.t === 'text') { const l = layout(it); return { x: it.x, y: it.y, w: it.w, h: l.lines.length * l.lh }; }
  return { x: it.x, y: it.y, w: it.w, h: it.h };
}

// ---- stickers
const LABELS = { exam: ['امتحان', 'Exam', '#C2314A'], important: ['مهم', 'Important', '#2346D8'], remember: ['للحفظ', 'Memorize', '#0F7C5A'] };
export const stickerSize = k => LABELS[k] ? [170, 62] : [84, 84];
export function drawSticker(c, k, x, y, w, h, lang) {
  c.save(); c.translate(x, y);
  const L = LABELS[k];
  if (L) {
    c.scale(w / 170, h / 62);
    c.fillStyle = '#fff'; c.beginPath(); c.roundRect(0, 0, 170, 62, 14); c.fill();
    c.fillStyle = L[2]; c.beginPath(); c.roundRect(5, 5, 160, 52, 10); c.fill();
    c.fillStyle = '#fff'; c.font = `700 28px "Baloo Bhaijaan 2", ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.direction = lang === 'ar' ? 'rtl' : 'ltr'; c.fillText(lang === 'ar' ? L[0] : L[1], 85, 33); c.restore(); return;
  }
  c.scale(w / 84, h / 84); c.lineJoin = c.lineCap = 'round';
  const shape = (d, fill) => { const p = new Path2D(d); c.strokeStyle = '#fff'; c.lineWidth = 9; c.stroke(p); c.fillStyle = fill; c.fill(p); };
  const line = (d, col, lw) => { c.strokeStyle = col; c.lineWidth = lw; c.stroke(new Path2D(d)); };
  if (k === 'star') shape('M42 8l10.500 21.500 23.500 3.400-17 16.600 4 23.500-21-11.100-21 11.100 4-23.500-17-16.600 23.500-3.400z', '#F3B61F');
  if (k === 'heart') shape('M42 74C14 54 8 40 10 28c2-16 24-20 32-4 8-16 30-12 32 4 2 12-4 26-32 46z', '#E2577A');
  if (k === 'check') { shape('M42 8a34 34 0 1 0 .1 0z', '#1C9A6C'); line('M26 43l11 11 21-23', '#fff', 8); }
  if (k === 'question') { shape('M42 8a34 34 0 1 0 .1 0z', '#7A3FB0'); line('M32 33c0-14 21-14 21-1 0 9-11 9-11 18M42 61h.1', '#fff', 8); }
  if (k === 'bulb') { shape('M42 8c-32 0-30 32-14 44v12h28V52c16-12 18-44-14-44z', '#FFD43B'); line('M31 74h22M34 40l8-7 8 7M42 34v28', '#16264C', 4); }
  if (k === 'arrow') { line('M12 60C22 28 44 24 70 32M54 16l17 16-19 14', '#fff', 17); line('M12 60C22 28 44 24 70 32M54 16l17 16-19 14', '#2346D8', 8); }
  if (k === 'flower') {
    const ring = (r, col) => { c.fillStyle = col; for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; c.beginPath(); c.arc(42 + 20 * Math.cos(a), 42 + 20 * Math.sin(a), r, 0, 7); c.fill(); } };
    ring(18, '#fff'); ring(14, '#7CA6F5'); c.fillStyle = '#FFD43B'; c.beginPath(); c.arc(42, 42, 11, 0, 7); c.fill();
  }
  c.restore();
}

function drawTape(c, it) {
  c.save(); c.translate(it.x1, it.y1); c.rotate(Math.atan2(it.y2 - it.y1, it.x2 - it.x1));
  const len = Math.hypot(it.x2 - it.x1, it.y2 - it.y1), s = it.s;
  c.beginPath(); c.roundRect(-4, -s / 2, len + 8, s, 4);
  if (it.open) {
    c.globalAlpha = 0.16; c.fillStyle = it.c; c.fill(); c.globalAlpha = 0.9;
    c.strokeStyle = it.c; c.lineWidth = 2; c.setLineDash([8, 6]); c.stroke();
  } else {
    c.fillStyle = it.c; c.fill(); c.clip(); c.strokeStyle = 'rgba(255,255,255,.38)'; c.lineWidth = 6;
    c.beginPath(); for (let x = -s; x < len + s; x += 22) { c.moveTo(x, s / 2); c.lineTo(x + s, -s / 2); } c.stroke();
  }
  c.restore();
}

export const paperColor = dark => dark ? '#232427' : '#fff';
function drawPlanner(c, page, dark) {
  const { w, h, paper, rtl } = page, loc = page.lang === 'ar' ? 'ar-EG' : 'en-GB', ink = dark ? '#E6E7EB' : '#33363F', M = 30;
  const put = (s, x, y, size, weight = 500, align = rtl ? 'right' : 'left') => { c.font = `${weight} ${size}px ${FONT}`; c.fillStyle = ink; c.textAlign = align; c.textBaseline = 'middle'; c.direction = rtl ? 'rtl' : 'ltr'; c.fillText(s, x, y); };
  const side = rtl ? w - M : M, first = page.lang === 'ar' ? 6 : 0; // Arabic weeks start on Saturday
  const dayName = (i, f) => new Intl.DateTimeFormat(loc, { weekday: f }).format(new Date(2027, 0, 3 + i)); // 3 Jan 2027 is a Sunday
  c.strokeStyle = dark ? '#55585F' : '#8D919B'; c.lineWidth = 1.5;
  if (paper === 'month') {
    const d1 = new Date(page.y, page.m, 1), n = new Date(page.y, page.m + 1, 0).getDate(), lead = (d1.getDay() - first + 7) % 7, cw = (w - 2 * M) / 7, top = 170, rh = (h - top - M) / 6, nf = new Intl.NumberFormat(loc);
    put(new Intl.DateTimeFormat(loc, { month: 'long', year: 'numeric' }).format(d1), side, 74, 44, 700);
    c.beginPath(); for (let i = 0; i <= 7; i++) { c.moveTo(M + i * cw, top); c.lineTo(M + i * cw, h - M); } for (let i = 0; i <= 6; i++) { c.moveTo(M, top + i * rh); c.lineTo(w - M, top + i * rh); } c.stroke();
    const col = i => rtl ? 6 - i : i;
    for (let i = 0; i < 7; i++) put(dayName((i + first) % 7, page.lang === 'ar' ? 'long' : 'short'), M + (col(i) + 0.5) * cw, 146, 19, 500, 'center');
    for (let d = 1; d <= n; d++) { const k = lead + d - 1, x = M + col(k % 7) * cw; put(nf.format(d), rtl ? x + cw - 10 : x + 10, top + Math.floor(k / 7) * rh + 20, 20); }
  } else if (paper === 'week') {
    const top = 60, rh = (h - top - M) / 7;
    c.beginPath(); for (let i = 0; i <= 7; i++) { c.moveTo(M, top + i * rh); c.lineTo(w - M, top + i * rh); } c.stroke();
    for (let i = 0; i < 7; i++) put(dayName((i + first) % 7, 'long'), side, top + i * rh + 24, 21, 600);
  } else {
    c.beginPath();
    for (let y = 100; y < h - 40; y += 62) { c.roundRect(rtl ? w - M - 30 : M, y - 15, 30, 30, 7); const a = rtl ? M : M + 46; c.moveTo(a, y + 20); c.lineTo(a + w - 2 * M - 46, y + 20); }
    c.stroke();
  }
}
export function drawPaper(c, page, dark) {
  const { w, h, paper, rtl } = page;
  c.fillStyle = paperColor(dark); c.fillRect(0, 0, w, h);
  if (['month', 'week', 'todo'].includes(paper)) return drawPlanner(c, page, dark);
  if (page.pdf || paper === 'blank') return;
  c.lineWidth = 1; c.strokeStyle = dark ? '#3D4047' : '#D3DCE6'; c.beginPath();
  const top = 90;
  if (paper === 'lined' || paper === 'cornell') {
    const end = paper === 'cornell' ? h - 200 : h - 30;
    for (let y = top; y <= end; y += LINE) { c.moveTo(0, y); c.lineTo(w, y); }
  } else if (paper === 'grid') {
    for (let y = 28; y < h; y += 28) { c.moveTo(0, y); c.lineTo(w, y); }
    for (let x = 28; x < w; x += 28) { c.moveTo(x, 0); c.lineTo(x, h); }
  }
  c.stroke();
  if (paper === 'dots') {
    c.fillStyle = dark ? '#54575F' : '#B4BFCC';
    for (let y = 28; y < h; y += 28) for (let x = 28; x < w; x += 28) c.fillRect(x - 1.2, y - 1.2, 2.4, 2.4);
  }
  c.strokeStyle = dark ? '#7A4650' : '#E79AAA'; c.lineWidth = 1.5; c.beginPath();
  if (paper === 'lined') { const x = rtl ? w - 70 : 70; c.moveTo(x, 0); c.lineTo(x, h); }
  if (paper === 'cornell') { const x = rtl ? w - 230 : 230; c.moveTo(0, top); c.lineTo(w, top); c.moveTo(x, top); c.lineTo(x, h - 190); c.moveTo(0, h - 190); c.lineTo(w, h - 190); }
  c.stroke();
}
/** Underline styles: drawn straight from the first point of the stroke to the last. */
function drawRule(c, it, col) {
  const a = it.pts[0], z = it.pts.at(-1), len = Math.hypot(z[0] - a[0], z[1] - a[1]), lw = Math.max(2.5, it.s * 0.16), A = Math.max(1, it.s * 0.2);
  c.save(); c.translate(a[0], a[1]); c.rotate(Math.atan2(z[1] - a[1], z[0] - a[0])); c.strokeStyle = col; c.lineWidth = lw; c.lineCap = c.lineJoin = 'round'; c.beginPath();
  if (it.k === 'dash') { c.setLineDash([lw * 3.5, lw * 3]); c.moveTo(0, 0); c.lineTo(len, 0); }
  if (it.k === 'double') { c.moveTo(0, -lw * 1.2); c.lineTo(len, -lw * 1.2); c.moveTo(0, lw * 1.2); c.lineTo(len, lw * 1.2); }
  if (it.k === 'wave') { c.moveTo(0, 0); for (let x = 2; x <= len; x += 2) c.lineTo(x, Math.sin(x / (A * 1.1)) * A); }
  if (it.k === 'zigzag') { c.moveTo(0, 0); for (let x = A * 1.4, i = 1; x <= len; x += A * 1.4, i++) c.lineTo(x, i % 2 ? -A : A); }
  c.stroke(); c.restore();
}
export function drawItem(c, it, dark) {
  const col = dark && (it.c === INK[0] || it.c === '#16264C') ? '#F1F2F6' : it.c; // black ink turns white on dark paper
  if (it.t === 'pen' || it.t === 'hl') {
    c.globalAlpha = it.t === 'hl' ? 0.4 : it.k === 'pencil' ? 0.62 : 1;
    if (it.t === 'hl' && it.k && it.k !== 'solid') { c.globalAlpha = 1; drawRule(c, it, col); return; }
    if (it.shape) { c.strokeStyle = col; c.lineWidth = it.s * 0.8; c.lineJoin = c.lineCap = 'round'; c.beginPath(); it.pts.forEach((p, i) => i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); c.stroke(); }
    else if (it.t === 'pen' && (it.k || 'ball') === 'ball') { c.strokeStyle = col; c.lineWidth = it.s * 0.8; c.lineJoin = c.lineCap = 'round'; c.stroke(linePath(it)); }
    else { c.fillStyle = col; c.fill(strokePath(it)); }
    c.globalAlpha = 1;
  } else if (it.t === 'img') {
    const im = images.get(it.file);
    if (im instanceof HTMLImageElement) c.drawImage(im, it.x, it.y, it.w, it.h);
    else { c.fillStyle = '#E8EEF4'; c.fillRect(it.x, it.y, it.w, it.h); }
  } else if (it.t === 'stk') drawSticker(c, it.k, it.x, it.y, it.w, it.h, it.lang);
  else if (it.t === 'text') {
    const l = layout(it); c.font = `${it.s}px ${FONT}`; c.fillStyle = col; c.textBaseline = 'middle';
    l.lines.forEach(([s, r], i) => { c.direction = r ? 'rtl' : 'ltr'; c.textAlign = r ? 'right' : 'left'; c.fillText(s, r ? it.x + it.w : it.x, it.y + l.lh * (i + 0.5)); });
  } else if (it.t === 'tape') drawTape(c, it);
}
const ORDER = ['img', 'hl', 'pen', 'stk', 'text', 'tape'];
export function drawItems(c, items, dark) { for (const k of ORDER) for (const it of items) if (it.t === k) drawItem(c, it, dark); }
export function drawPage(c, page, pdf, dark = false, sharp = null) {
  dark &&= !page.pdf; drawPaper(c, page, dark);
  if (pdf) c.drawImage(pdf, 0, 0, page.w, page.h);
  if (sharp?.page === page) c.drawImage(sharp.cv, sharp.x, sharp.y, sharp.w, sharp.h);
  c.save(); c.beginPath(); c.rect(0, 0, page.w, page.h); c.clip(); drawItems(c, page.items, dark); c.restore();
}
export async function thumb(page, w, canvas = document.createElement('canvas'), dark = false) {
  const pdf = await loadAssets(page, w * 2).catch(() => null);
  canvas.width = w * 2; canvas.height = Math.round(w * 2 * page.h / page.w);
  const c = canvas.getContext('2d'); c.scale(w * 2 / page.w, w * 2 / page.w); drawPage(c, page, pdf, dark);
  return canvas;
}

// ---- selection
export function itemBox(it) {
  if (it.pts) { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const [x, y] of it.pts) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } const p = it.s / 2; return { x: a - p, y: b - p, w: c - a + it.s, h: d - b + it.s }; }
  if (it.t === 'tape') return { x: Math.min(it.x1, it.x2), y: Math.min(it.y1, it.y2) - it.s / 2, w: Math.abs(it.x2 - it.x1), h: Math.abs(it.y2 - it.y1) + it.s };
  return bounds(it);
}
export const moveItem = (it, dx, dy) => it.pts ? { ...it, pts: it.pts.map(p => [p[0] + dx, p[1] + dy, p[2]]) } : it.t === 'tape' ? { ...it, x1: it.x1 + dx, x2: it.x2 + dx, y1: it.y1 + dy, y2: it.y2 + dy } : { ...it, x: it.x + dx, y: it.y + dy };
export function inLoop(items, loop) {
  const inside = (x, y) => { let r = false; for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) { const [a, b] = loop[i], [c, d] = loop[j]; if (b > y !== d > y && x < (c - a) * (y - b) / (d - b) + a) r = !r; } return r; };
  return items.filter(it => it.pts ? it.pts.filter(p => inside(p[0], p[1])).length > it.pts.length / 2 : (b => inside(b.x + b.w / 2, b.y + b.h / 2))(itemBox(it))).map(i => i.id);
}
/** Turns a rough stroke into a line, triangle, rectangle or ellipse. Returns null when it looks like none of them. */
export function neaten(pts) {
  if (pts.length < 5) return null;
  const D = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), a = pts[0], z = pts.at(-1);
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), diag = Math.hypot(x1 - x0, y1 - y0);
  if (diag < 24) return null;
  let len = 0; for (let i = 1; i < pts.length; i++) len += D(pts[i - 1], pts[i]);
  const trace = c => c.slice(1).flatMap((q, i) => { const p = c[i], n = Math.max(1, Math.round(D(p, q) / 8)); return Array.from({ length: n }, (_, k) => [p[0] + (q[0] - p[0]) * (k + 1) / n, p[1] + (q[1] - p[1]) * (k + 1) / n, 0.5]); });
  const path = c => [[...c[0].slice(0, 2), 0.5], ...trace(c)];
  if (D(a, z) > len * 0.22) {
    if (Math.max(...pts.map(p => segDist(p[0], p[1], a[0], a[1], z[0], z[1]))) > D(a, z) * 0.1) return null;
    const flat = Math.abs(z[1] - a[1]) < Math.abs(z[0] - a[0]) * 0.06, tall = Math.abs(z[0] - a[0]) < Math.abs(z[1] - a[1]) * 0.06;
    return path([a, [tall ? a[0] : z[0], flat ? a[1] : z[1]]]);
  }
  const rdp = l => { let m = 0, k = 0; for (let i = 1; i < l.length - 1; i++) { const d = segDist(l[i][0], l[i][1], l[0][0], l[0][1], l.at(-1)[0], l.at(-1)[1]); if (d > m) { m = d; k = i; } } return m > diag * 0.07 ? [...rdp(l.slice(0, k + 1)).slice(0, -1), ...rdp(l.slice(k))] : [l[0], l.at(-1)]; };
  let far = 0; pts.forEach((p, i) => { if (D(p, a) > D(pts[far], a)) far = i; });
  let v = [...rdp(pts.slice(0, far + 1)).slice(0, -1), ...rdp(pts.slice(far)).slice(0, -1)];
  v = v.filter((p, i) => i === 0 || D(p, v[i - 1]) > diag * 0.12);
  v = v.filter((p, i) => { const q = v[(i + v.length - 1) % v.length], r = v[(i + 1) % v.length], t = Math.abs(Math.atan2(p[1] - q[1], p[0] - q[0]) - Math.atan2(r[1] - p[1], r[0] - p[0])); return Math.min(t, 2 * Math.PI - t) > 0.5; });
  if (v.length === 3) return path([...v, v[0]]);
  if (v.length === 4) {
    const straight = v.every((p, i) => { const q = v[(i + 1) % 4], dx = Math.abs(p[0] - q[0]), dy = Math.abs(p[1] - q[1]); return Math.min(dx, dy) < Math.max(dx, dy) * 0.25; });
    return path(straight ? [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]] : [...v, v[0]]);
  }
  let rx = (x1 - x0) / 2, ry = (y1 - y0) / 2; if (Math.abs(rx - ry) < Math.max(rx, ry) * 0.15) rx = ry = (rx + ry) / 2;
  return Array.from({ length: 73 }, (_, i) => [(x0 + x1) / 2 + rx * Math.cos(i * Math.PI / 36), (y0 + y1) / 2 + ry * Math.sin(i * Math.PI / 36), 0.5]);
}

// ---- hit tests
const segDist = (px, py, ax, ay, bx, by) => {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
  const k = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0;
  return Math.hypot(px - ax - k * dx, py - ay - k * dy);
};
export const tapeAt = (items, x, y) => items.findLast(i => i.t === 'tape' && segDist(x, y, i.x1, i.y1, i.x2, i.y2) < i.s / 2 + 5);
export const objectAt = (items, x, y) => [...items].reverse().sort((a, b) => ORDER.indexOf(b.t) - ORDER.indexOf(a.t)).find(i => {
  if (!['img', 'text', 'stk'].includes(i.t)) return false;
  const b = bounds(i); return x >= b.x - 8 && y >= b.y - 8 && x <= b.x + b.w + 8 && y <= b.y + b.h + 8;
});
/** Returns the same array when nothing was touched. */
export function erase(items, x, y, r, part) {
  let hit = false; const out = [];
  for (const it of items) {
    if (it.t === 'tape' && segDist(x, y, it.x1, it.y1, it.x2, it.y2) < it.s / 2) { hit = true; continue; }
    if (it.t !== 'pen' && it.t !== 'hl') { out.push(it); continue; }
    const R = r + it.s / 2, p = it.pts;
    const bad = p.length === 1 ? [Math.hypot(p[0][0] - x, p[0][1] - y) < R] : p.slice(1).map((b, i) => segDist(x, y, p[i][0], p[i][1], b[0], b[1]) < R);
    if (!bad.includes(true)) { out.push(it); continue; }
    hit = true;
    if (!part || p.length === 1) continue;
    let run = [p[0]];
    const flush = () => { if (run.length > 1) out.push({ ...it, id: db.uid(), pts: run }); };
    bad.forEach((b, i) => { if (b) { flush(); run = [p[i + 1]]; } else run.push(p[i + 1]); });
    flush();
  }
  return hit ? out : items;
}
