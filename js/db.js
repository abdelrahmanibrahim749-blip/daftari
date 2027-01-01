// Everything lives in IndexedDB on the device.
const STORES = ['folders', 'notebooks', 'pages', 'files', 'cards'];
let dbp;
function open() {
  return dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open('daftari', 1);
    r.onupgradeneeded = () => {
      for (const s of STORES) {
        const st = r.result.createObjectStore(s, { keyPath: 'id' });
        if (s === 'pages' || s === 'cards') st.createIndex('nb', 'nb');
      }
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => { dbp = null; rej(r.error); };
  });
}
const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
export const get = async (s, id) => req((await open()).transaction(s).objectStore(s).get(id));
export const all = async s => req((await open()).transaction(s).objectStore(s).getAll());
export const keys = async s => req((await open()).transaction(s).objectStore(s).getAllKeys());
export const byNb = async (s, nb) => req((await open()).transaction(s).objectStore(s).index('nb').getAll(nb));
/** ops: [['put', store, value] | ['del', store, id]] applied atomically */
export async function write(ops) {
  const db = await open();
  if (!ops.length) return;
  return new Promise((res, rej) => {
    const tx = db.transaction([...new Set(ops.map(o => o[1]))], 'readwrite');
    for (const [k, s, v] of ops) k === 'put' ? tx.objectStore(s).put(v) : tx.objectStore(s).delete(v);
    tx.oncomplete = () => res();
    tx.onerror = tx.onabort = () => rej(tx.error || new Error('write failed'));
  });
}
export const put = (s, v) => write([['put', s, v]]);
export const del = (s, id) => write([['del', s, id]]);

const filesOf = (pages, nbs) => {
  const ids = new Set(nbs.flatMap(n => (n.recs || []).map(r => r.file)));
  for (const p of pages) {
    if (p.pdf) ids.add(p.pdf.file);
    for (const i of p.items) if (i.file) ids.add(i.file);
  }
  return ids;
};
export async function deleteNotebook(id) {
  const [pages, cards] = await Promise.all([byNb('pages', id), byNb('cards', id)]);
  await write([['del', 'notebooks', id], ...pages.map(p => ['del', 'pages', p.id]), ...cards.map(c => ['del', 'cards', c.id])]);
}
/** Remove stored photos and PDFs that no page uses any more. */
export async function cleanFiles() {
  const [pages, nbs, ids] = await Promise.all([all('pages'), all('notebooks'), keys('files')]);
  const used = filesOf(pages, nbs);
  await write(ids.filter(i => !used.has(i)).map(i => ['del', 'files', i]));
}

// Backup file: "DAFTARI1" + uint32 header length + JSON header + raw file bytes
const MAGIC = 'DAFTARI1';
export async function backup() {
  const head = {}; const parts = [];
  for (const s of STORES) if (s !== 'files') head[s] = await all(s);
  head.files = [];
  for (const id of filesOf(head.pages, head.notebooks)) {
    const f = await get('files', id);
    if (!f) continue;
    head.files.push({ id, type: f.type, size: f.data.byteLength });
    parts.push(new Blob([f.data]));
  }
  const json = new TextEncoder().encode(JSON.stringify(head));
  const len = new DataView(new ArrayBuffer(4)); len.setUint32(0, json.length);
  return new Blob([MAGIC, len.buffer, json, ...parts], { type: 'application/octet-stream' });
}
/** A backup may come from anyone, so check every value the screens use before saving any of it. */
function check(head) {
  const bad = () => { throw new Error('bad backup'); };
  const str = (o, req, opt = []) => { if (!o || typeof o !== 'object' || Array.isArray(o)) bad(); for (const k of req) if (typeof o[k] !== 'string') bad(); for (const k of opt) if (o[k] != null && typeof o[k] !== 'string') bad(); };
  const nums = (o, ...ks) => { for (const k of ks) if (o[k] != null && !Number.isFinite(o[k])) bad(); };
  const list = (v, fn) => { if (!Array.isArray(v)) bad(); v.forEach(fn); };
  str(head, []);
  list(head.files, f => { str(f, ['id'], ['type']); if (!Number.isSafeInteger(f.size) || f.size < 0) bad(); });
  list(head.folders, f => { str(f, ['id', 'name'], ['color']); nums(f, 'created'); if (f.color && !/^#[0-9a-f]{6}$/i.test(f.color)) delete f.color; });
  list(head.notebooks, n => {
    str(n, ['id'], ['name', 'folder', 'paper', 'kind', 'thumb']); nums(n, 'cover', 'created', 'updated', 'at', 'trash');
    list(n.pageIds, i => typeof i === 'string' || bad());
    if (n.recs != null) list(n.recs, r => { str(r, ['file']); nums(r, 'at', 'dur'); });
    if (n.thumb && !/^data:image\/(jpeg|png);base64,[a-z0-9+/=]+$/i.test(n.thumb)) delete n.thumb;
  });
  const range = (v, lo, hi) => { if (!(Number.isFinite(v) && v >= lo && v <= hi)) bad(); };
  const item = i => {
    str(i, ['t'], ['c', 'text', 'k', 'file']); const need = { pen: ['s'], hl: ['s'], tape: ['s', 'x1', 'y1', 'x2', 'y2'], text: ['s', 'x', 'y', 'w'], img: ['x', 'y', 'w', 'h'], stk: ['x', 'y', 'w', 'h'] }[i.t]; if (!need) bad();
    for (const k of ['s', 'w', 'h']) if (i[k] != null || need.includes(k)) range(i[k], 0.1, 1e4);
    for (const k of ['x', 'y', 'x1', 'y1', 'x2', 'y2']) if (i[k] != null || need.includes(k)) range(i[k], -1e5, 1e5);
    if (i.t === 'img') str(i, ['file']); if (i.t === 'text') str(i, ['text']); if (i.t === 'stk') str(i, ['k']);
    if (i.t === 'pen' || i.t === 'hl') { if (!i.pts?.length) bad(); list(i.pts, p => { if (!Array.isArray(p)) bad(); range(p[0], -1e5, 1e5); range(p[1], -1e5, 1e5); }); }
  };
  list(head.pages, p => {
    str(p, ['id', 'nb'], ['paper']); range(p.w, 1, 5000); range(p.h, 1, 1e5); if (p.pdf != null) { str(p.pdf, ['file']); if (!Number.isInteger(p.pdf.i) || p.pdf.i < 0) bad(); }
    if (p.y != null) range(p.y, 1900, 3000); if (p.m != null) range(p.m, 0, 11);
    // One damaged drawing must not cost someone the whole backup.
    list(p.items, () => {}); p.items = p.items.filter(i => { try { item(i); return true; } catch { return false; } });
  });
  list(head.cards, c => { str(c, ['id', 'nb', 'front', 'back']); nums(c, 'due', 'created'); c.due ??= 0; c.box = Number.isInteger(c.box) && c.box >= 0 && c.box <= 5 ? c.box : 0; });
  const owner = new Map(head.pages.map(p => [p.id, p.nb]));
  for (const n of head.notebooks) { n.pageIds = n.pageIds.filter(i => owner.get(i) === n.id); if (!n.pageIds.length) bad(); }
}
export async function restore(file) {
  if (await file.slice(0, 8).text() !== MAGIC) throw new Error('not a backup');
  const n = new DataView(await file.slice(8, 12).arrayBuffer()).getUint32(0);
  const head = JSON.parse(await file.slice(12, 12 + n).text());
  check(head);
  let at = 12 + n;
  if (at + head.files.reduce((a, f) => a + f.size, 0) !== file.size) throw new Error('incomplete backup');
  // Ids are random, so the same id under another notebook is never a real backup.
  for (const s of ['pages', 'cards']) { const old = new Map((await all(s)).map(v => [v.id, v.nb])); if (head[s].some(v => old.has(v.id) && old.get(v.id) !== v.nb)) throw new Error('bad backup'); }
  for (const f of head.files) {
    if (!await get('files', f.id)) await put('files', { id: f.id, type: f.type, data: await file.slice(at, at + f.size).arrayBuffer() });
    at += f.size;
  }
  // Never let an older backup replace a notebook that was edited later.
  const mine = new Map((await all('notebooks')).map(n => [n.id, n]));
  const take = new Set(head.notebooks.filter(n => !mine.has(n.id) || mine.get(n.id).updated <= n.updated).map(n => n.id));
  const ops = head.folders.map(f => ['put', 'folders', f]);
  for (const n of head.notebooks) if (take.has(n.id)) ops.push(['put', 'notebooks', n]);
  for (const s of ['pages', 'cards']) for (const v of head[s]) if (take.has(v.nb)) ops.push(['put', s, v]);
  await write(ops);
  return take.size;
}
