import * as db from './db.js';
let lib;
const base = new URL('../vendor/', import.meta.url).href;
async function pdfjs() {
  lib ||= await import('../vendor/pdfjs/pdf.min.js');
  lib.GlobalWorkerOptions.workerSrc = base + 'pdfjs/pdf.worker.min.js';
  return lib;
}
export async function openPdf(data) {
  const l = await pdfjs();
  // pdf.js takes ownership of the bytes, so it gets a copy.
  return l.getDocument({ data: new Uint8Array(data.slice(0)), wasmUrl: base + 'pdfjs/wasm/', standardFontDataUrl: base + 'pdfjs/standard_fonts/' }).promise;
}
let cur = null; // one open document at a time keeps memory low on phones
function docFor(id) {
  if (cur?.id === id) return cur.doc;
  cur?.doc.then(d => (d.loadingTask ?? d).destroy()).catch(() => {});
  const doc = (async () => openPdf((await db.get('files', id)).data))();
  cur = { id, doc }; doc.catch(() => { if (cur?.doc === doc) cur = null; });
  return doc;
}
/** Drawing a PDF page waits while someone is writing, so ink never stutters. */
export const gate = { busy: () => false };
function run(page, opts) {
  const task = page.render(opts);
  task.onContinue = go => { const wait = () => gate.busy() ? setTimeout(wait, 100) : go(); wait(); };
  return task;
}
/** Draws only part of a page, very sharp, for zooming in. x, y, w, h are in pixels of a page that is `full` pixels wide. */
export async function renderPart(id, i, full, x, y, w, h, stale) {
  const page = await (await docFor(id)).getPage(i + 1); if (stale()) return null;
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  const task = run(page, { canvas, viewport: page.getViewport({ scale: full / page.getViewport({ scale: 1 }).width, offsetX: -x, offsetY: -y }) });
  const look = setInterval(() => { if (stale()) task.cancel(); }, 60);
  try { await task.promise; return canvas; } catch (e) { if (e?.name === 'RenderingCancelledException') return null; throw e; } finally { clearInterval(look); }
}
const ROOM = 30e6; // pixels of finished pages kept ready; tablets close pages that use too much memory
const cache = new Map(), sizes = new Map();
export async function renderPdf(id, i, w) {
  const key = `${id}/${i}/${w}`;
  if (cache.has(key)) { const v = cache.get(key); cache.delete(key); cache.set(key, v); return v; }
  const pr = (async () => {
    const page = await (await docFor(id)).getPage(i + 1);
    const viewport = page.getViewport({ scale: w / page.getViewport({ scale: 1 }).width });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height);
    await run(page, { canvas, viewport }).promise;
    return canvas;
  })();
  cache.set(key, pr); sizes.set(key, w * w * 1.42); pr.catch(() => cache.delete(key));
  let used = [...cache.keys()].reduce((n, k) => n + sizes.get(k), 0);
  for (const k of cache.keys()) { if (used <= ROOM || k === key) break; used -= sizes.get(k); cache.delete(k); sizes.delete(k); }
  return pr;
}
