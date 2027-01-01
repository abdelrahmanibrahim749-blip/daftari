import * as db from './db.js';
import { drawPage, drawItems, loadAssets } from './draw.js';
import { t } from './i18n.js';
import { toast, untoast, offerFile, safeName } from './ui.js';

const PT = 0.75, scaleOf = p => Math.min(2, Math.sqrt(14e6 / (p.w * p.h)));
const bytes = async (canvas, type, q) => (await new Promise(r => canvas.toBlob(r, type, q))).arrayBuffer();
function surface(p) {
  const c = document.createElement('canvas'); const k = scaleOf(p); c.width = Math.round(p.w * k); c.height = Math.round(p.h * k);
  const x = c.getContext('2d'); x.scale(k, k); return [c, x];
}
export async function makePdf(pages, onstep = () => {}) {
  const { PDFDocument } = await import('../vendor/pdf-lib.js');
  const out = await PDFDocument.create(); const sources = new Map();
  for (const [n, p] of pages.entries()) {
    onstep(n + 1, pages.length);
    if (p.pdf) {
      if (!sources.has(p.pdf.file)) {
        const f = await db.get('files', p.pdf.file);
        sources.set(p.pdf.file, await PDFDocument.load(f.data).catch(() => null));
      }
      const src = sources.get(p.pdf.file);
      const sp = src?.getPage(p.pdf.i); const m = sp?.getMediaBox(), k = sp?.getCropBox();
      // Plain pages keep their real text; rotated or cropped ones are drawn as pictures below.
      if (sp && sp.getRotation().angle % 360 === 0 && ['x', 'y', 'width', 'height'].every(a => Math.abs(m[a] - k[a]) < 0.5)) {
        const [copy] = await out.copyPages(src, [p.pdf.i]); out.addPage(copy);
        if (p.items.length) {
          await loadAssets({ ...p, pdf: null });
          const [c, x] = surface(p); drawItems(x, p.items);
          copy.drawImage(await out.embedPng(await bytes(c, 'image/png')), { x: m.x, y: m.y, width: m.width, height: m.height });
          c.width = 0;
        }
        continue;
      }
    }
    const pdf = await loadAssets(p, Math.round(p.w * scaleOf(p)));
    const [c, x] = surface(p); drawPage(x, p, pdf);
    const pg = out.addPage([p.w * PT, p.h * PT]);
    pg.drawImage(await out.embedJpg(await bytes(c, 'image/jpeg', 0.9)), { x: 0, y: 0, width: p.w * PT, height: p.h * PT });
    c.width = 0;
  }
  return new Blob([await out.save()], { type: 'application/pdf' });
}
export async function exportNotebook(nb, pages) {
  try {
    const blob = await makePdf(pages, (x, y) => toast(t('making', { x, y }), 0));
    untoast(); offerFile(blob, safeName(nb.name || t('untitled')) + '.pdf');
  } catch (e) { console.error(e); toast(t('exportFail')); }
}
