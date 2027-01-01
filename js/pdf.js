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
const cache = new Map();
export async function renderPdf(id, i, w) {
  const key = `${id}/${i}/${w}`;
  if (cache.has(key)) { const v = cache.get(key); cache.delete(key); cache.set(key, v); return v; }
  const pr = (async () => {
    const page = await (await docFor(id)).getPage(i + 1);
    const viewport = page.getViewport({ scale: w / page.getViewport({ scale: 1 }).width });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height);
    await page.render({ canvas, viewport }).promise;
    return canvas;
  })();
  cache.set(key, pr); pr.catch(() => cache.delete(key));
  if (cache.size > 14) cache.delete(cache.keys().next().value);
  return pr;
}
