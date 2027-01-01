import * as db from './db.js';
import { t, lang, setLang, applyLang, count, num, when } from './i18n.js';
import { h, ib, icon, sheet, row, confirmSheet, toast, untoast, pick, offerFile, seg, isDark, theme, applyTheme } from './ui.js';
import { openEditor, newPage, newBoard, PAPERS, PLANS } from './editor.js';
import { openPdf } from './pdf.js';
import { W, thumb } from './draw.js';
import { exportNotebook } from './export.js';
import { cardsView, due } from './cards.js';

const COLORS = ['#C2314A', '#0F7C7A', '#D99A12', '#6C4FB3', '#3F7F3A', '#2F78C4', '#E58CA8', '#3A3F4B'];
const PATTERNS = ['plain', 'gingham', 'stripes', 'spots', 'daisies', 'waves']; // our own cover designs, drawn in CSS
const COVER_N = COLORS.length * PATTERNS.length;
const coverOf = n => ({ color: COLORS[(n || 0) % COLORS.length], pattern: PATTERNS[Math.floor((n || 0) / COLORS.length) % PATTERNS.length] });
const FOLDERS = ['#4C9BF5', '#3DBB6C', '#9A83F0', '#F2A33A', '#EE7C9B'];
const root = document.getElementById('app');
const go = path => { if (location.hash.slice(2) === path) route(); else location.hash = '/' + path; };
let dispose = null, folder = null, filter = 'all', seq = 0;

async function route() {
  const n = ++seq; const d = dispose; dispose = null; if (d) await d();
  document.querySelectorAll('dialog').forEach(x => x.close());
  const [kind, id] = location.hash.slice(2).split('/');
  if (n !== seq) return;
  if (kind === 'n') { const x = await openEditor(root, id, go); if (n === seq) dispose = x; else x?.(); }
  else if (kind === 'cards') await cardsView(root, id, go);
  else await library();
}

const cover = n => { const { color, pattern } = coverOf(n); return h('span.cover-art.' + pattern, { style: `--c:${color}` }); };
const art = n => n.thumb ? h('span.cover-art.page', h('img', { src: n.thumb, alt: '' })) : cover(n.cover);
const kindOf = n => n.pdf ? 'pdf' : n.kind === 'board' ? 'board' : 'nb';
const tile = (n, onmore) => h('li.tile', h('button.open', { onclick: () => n.trash ? onmore() : go('n/' + n.id) }, h('span.pic', art(n)), h('strong', { dir: 'auto' }, n.name || t('untitled')), h('small', when(n.updated))), ib('more', `${t('more')}: ${n.name || t('untitled')}`, onmore));

async function library() {
  const [nbs, folders, cards] = await Promise.all([db.all('notebooks'), db.all('folders'), db.all('cards')]);
  const trash = folder === 'trash', cur = folders.find(f => f.id === folder); if (folder && !cur && !trash) folder = null;
  nbs.sort((a, b) => b.updated - a.updated); folders.sort((a, b) => a.created - b.created);
  const list = nbs.filter(n => trash ? n.trash : !n.trash && (folder ? n.folder === folder : filter !== 'all' || !n.folder) && (filter === 'all' || kindOf(n) === filter));
  const live = new Set(nbs.filter(n => !n.trash).map(n => n.id)), ready = cards.filter(c => due(c) && live.has(c.nb)).length, big = localStorage.getItem('view') === 'list';
  const pill = (v, l) => h('button.chip', { 'aria-pressed': String(filter === v), onclick: () => { filter = v; library(); } }, l);
  const items = [
    !trash && h('li.tile', h('button.open', { onclick: () => createSheet(folders) }, h('span.pic', h('span.cover-art.new', h('i', icon('plus')))), h('strong', t('createNew')))),
    !folder && filter === 'all' && folders.map(f => { const inside = nbs.filter(n => n.folder === f.id && !n.trash); return h('li.tile', h('button.open', { onclick: () => { folder = f.id; library(); } }, h('span.pic', h('span.folder', { style: `--c:${f.color || FOLDERS[0]}` })), h('strong', { dir: 'auto' }, f.name), h('small', when(Math.max(f.created, ...inside.map(n => n.updated))))), ib('more', `${t('more')}: ${f.name}`, () => folderSheet(f))); }),
    list.map(n => tile(n, () => trash ? trashMenu(n) : nbMenu(n, folders)))];
  root.replaceChildren(h('div.lib',
    h('header.lib-head', folder ? ib('back', t('back'), () => { folder = null; library(); }) : ib('menu', t('menu'), () => drawer(folders, ready)),
      h('h1', { dir: folder && !trash ? 'auto' : null }, trash ? t('trash') : cur ? cur.name : t('library')), ib('search', t('search'), searchSheet)),
    !trash && h('nav.chips', pill('all', t('all')), pill('nb', t('filterNb')), pill('pdf', t('filterPdf')), pill('board', t('filterBoard')), ib('grid', t('layoutBtn'), () => { localStorage.setItem('view', big ? 'grid' : 'list'); library(); })),
    ready > 0 && !folder && h('button.due', { onclick: () => go('cards') }, icon('cards'), h('span', count('due', ready)), h('b', t('studyNow'))),
    h('ul.shelf' + (big ? '.list' : ''), items),
    trash && !list.length && h('p.none', t('emptyTrash')),
    !trash && !list.length && (folder || filter !== 'all' || !folders.length) && h('p.none', t(folder ? 'emptyFolder' : filter !== 'all' ? 'emptyFilter' : 'emptyBody'))));
}

function drawer(folders, ready) {
  const to = f => { folder = f; filter = 'all'; library(); };
  sheet(t('app'), close => { const r = (ic, l, fn, cls) => row(ic, l, () => { close(); fn(); }, cls); return [
    r('book', t('library'), () => to(null)), h('h3', t('folder')), folders.map(f => r('folder', f.name, () => to(f.id))), r('plus', t('newFolder'), () => folderSheet()), h('hr'),
    r('cards', t('cards'), () => ready ? go('cards') : toast(t('noDue'))), r('trash', t('trash'), () => to('trash')), r('gear', t('settings'), settings)]; }, 'side');
}

const fold = s => s.toLowerCase().normalize('NFKD').replace(/[\u064B-\u065F\u0670\u0640\u0300-\u036F\u0653-\u0655]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
async function searchSheet() {
  const box = h('div.results'), input = h('input', { type: 'text', inputmode: 'search', enterkeyhint: 'search', autocomplete: 'off', dir: 'auto', placeholder: t('searchPh'), 'aria-label': t('search') });
  let index = [];
  const run = () => {
    const q = fold(input.value.trim()); if (!q) return box.replaceChildren();
    const hits = index.filter(x => x.key.includes(q)).slice(0, 40);
    box.replaceChildren(...hits.length ? hits.map(x => h('button.hit', { onclick: async () => { s.close(); if (x.at != null) await db.put('notebooks', { ...x.nb, at: x.at }); go((x.card ? 'cards/' : 'n/') + x.nb.id); } }, icon(x.card ? 'cards' : x.at != null ? 'text' : 'book'), h('span', h('strong', { dir: 'auto' }, x.text), x.sub && h('small', { dir: 'auto' }, x.sub)))) : [h('p.none', t('noResults'))]);
  };
  const s = sheet(t('search'), () => [input, box], 'tall'); input.addEventListener('input', run); input.focus();
  const [nbs, pages, cards] = await Promise.all([db.all('notebooks'), db.all('pages'), db.all('cards')]), m = new Map(nbs.filter(n => !n.trash).map(n => [n.id, n]));
  const nameOf = n => n.name || t('untitled');
  index = [...[...m.values()].map(nb => ({ nb, text: nameOf(nb) })),
    ...pages.flatMap(p => { const nb = m.get(p.nb), at = nb ? nb.pageIds.indexOf(p.id) : -1; return at < 0 ? [] : p.items.filter(i => i.t === 'text').map(i => ({ nb, at, text: i.text, sub: `${nameOf(nb)}، ${t('thisPage', { x: at + 1 })}`.replace('،', lang === 'ar' ? '،' : ',') })); }),
    ...cards.filter(c => m.has(c.nb)).map(c => ({ nb: m.get(c.nb), card: true, text: c.front, sub: nameOf(m.get(c.nb)), extra: c.back }))].map(x => ({ ...x, key: fold(x.text + ' ' + (x.extra || '')) }));
  run();
}

async function make(name, pages, extra) {
  const now = Date.now(), id = pages[0].nb;
  await db.write([...pages.map(p => ['put', 'pages', p]), ['put', 'notebooks', { id, name, cover: 0, folder: folder === 'trash' ? null : folder, paper: 'lined', pageIds: pages.map(p => p.id), created: now, updated: now, ...extra }]]);
  go('n/' + id);
}
function createSheet() {
  sheet(t('createNew'), close => { const r = (ic, l, fn) => row(ic, l, () => { close(); fn(); }); return [
    r('book', t('newNotebook'), () => nbSheet()), r('pdf', t('importPdf'), importPdf),
    r('board', t('whiteboard'), () => make(t('whiteboard'), [newBoard(db.uid())], { kind: 'board' })),
    r('cal', t('planner', { x: String(new Date().getFullYear()) }), () => { const id = db.uid(), y = new Date().getFullYear(); make(t('planner', { x: String(y) }), [...Array.from({ length: 12 }, (_, m) => newPage(id, 'month', { y, m })), newPage(id, 'week'), newPage(id, 'todo')], { kind: 'plan', at: new Date().getMonth() }); }),
    r('folder', t('newFolder'), () => folderSheet())]; });
}

/** Cover and template previews on top, then a gallery for whichever one is selected. */
function nbSheet(n, folders = []) {
  let c = n ? n.cover || 0 : Math.floor(Math.random() * COVER_N), paper = 'lined', tab = 'cover', fid = n?.folder;
  const name = h('input', { type: 'text', maxlength: 60, dir: 'auto', enterkeyhint: 'done', autocomplete: 'off', placeholder: t('untitled'), 'aria-label': t('titleField'), value: n?.name || '' });
  const top = h('div.previews'), gallery = h('div.gallery');
  const paperPic = p => { const k = h('canvas'); thumb(newPage('x', p), 90, k, isDark()); return h('span.cover-art.page', k); };
  const draw = () => {
    top.replaceChildren(...[['cover', cover(c)], !n && ['template', paperPic(paper)]].filter(Boolean).map(([k, pic]) => h('button.prev', { 'aria-pressed': String(tab === k), onclick: () => { tab = k; draw(); } }, pic, h('small', t(k)))));
    gallery.replaceChildren(...tab === 'cover' ? Array.from({ length: COVER_N }, (_, i) => h('button', { 'aria-label': `${t('cover')} ${num(i + 1)}`, 'aria-pressed': String(i === c), onclick: () => { c = i; draw(); } }, cover(i)))
      : [...PAPERS, ...PLANS].map(p => h('button', { 'aria-pressed': String(p === paper), onclick: () => { paper = p; draw(); } }, paperPic(p), h('small', t(p)))));
  };
  draw();
  sheet(t(n ? 'edit' : 'newNotebook'), close => h('form', { onsubmit: async e => {
    e.preventDefault(); close();
    if (n) { await db.put('notebooks', { ...n, name: name.value.trim(), cover: c, folder: fid || null }); return library(); }
    make(name.value.trim(), [newPage(db.uid(), paper)], { cover: c, paper: PAPERS.includes(paper) ? paper : 'lined' });
  } }, h('div.maker', top, h('div', h('label.field', h('span', t('titleField')), name), h('button.btn.main', { type: 'submit' }, t(n ? 'save' : 'openIt')))),
    n && folders.length > 0 && h('label.field', h('span', t('folder')), h('select', { onchange: e => { fid = e.target.value; } }, h('option', { value: '' }, t('noFolder')), folders.map(f => h('option', { value: f.id, selected: f.id === fid }, f.name)))),
    gallery), 'tall');
}
function nbMenu(n, folders) {
  sheet(n.name || t('untitled'), close => [
    row('pen', t('edit'), () => { close(); nbSheet(n, folders); }),
    row('cards', t('cards'), () => { close(); go('cards/' + n.id); }),
    row('share', t('exportPdf'), async () => { close(); const m = new Map((await db.byNb('pages', n.id)).map(p => [p.id, p])); exportNotebook(n, n.pageIds.map(i => m.get(i)).filter(Boolean)); }),
    row('trash', t('toTrash'), async () => { close(); await db.put('notebooks', { ...n, trash: Date.now() }); toast(t('trashed'), 1600); library(); }, 'red'),
  ]);
}
function trashMenu(n) {
  sheet(n.name || t('untitled'), close => [
    row('undo', t('restoreNb'), async () => { close(); const { trash, ...x } = n; await db.put('notebooks', x); library(); }),
    row('trash', t('deleteForever'), () => { close(); confirmSheet(t('deleteNbQ', { x: n.name || t('untitled') }), t('deleteForever'), async () => { await db.deleteNotebook(n.id); await db.cleanFiles(); library(); }); }, 'red'),
  ]);
}
function folderSheet(f) {
  const name = h('input', { type: 'text', maxlength: 40, dir: 'auto', enterkeyhint: 'done', autocomplete: 'off', value: f?.name || '' });
  let color = f?.color || FOLDERS[Math.floor(Math.random() * FOLDERS.length)]; const sw = h('div.palette'); const draw = () => sw.replaceChildren(...FOLDERS.map((c, i) => h('button.swatch', { 'aria-label': `${t('color')} ${num(i + 1)}`, 'aria-pressed': String(c === color), style: `--c:${c}`, onclick: () => { color = c; draw(); } }))); draw();
  sheet(t(f ? 'renameFolder' : 'newFolder'), close => h('form', { onsubmit: async e => {
    e.preventDefault(); const v = name.value.trim(); if (!v) return name.focus();
    const x = { created: Date.now(), id: db.uid(), ...f, name: v, color }; await db.put('folders', x); close(); library();
  } }, h('label.field', h('span', t('name')), name), sw, h('div.pair',
    f && h('button.btn.danger', { onclick: () => { close(); confirmSheet(t('deleteFolderQ', { x: f.name }), t('deleteFolder'), async () => {
      const inside = (await db.all('notebooks')).filter(n => n.folder === f.id);
      await db.write([['del', 'folders', f.id], ...inside.map(n => ['put', 'notebooks', { ...n, folder: null }])]); folder = null; library();
    }); } }, t('deleteFolder')), h('button.btn.main', { type: 'submit' }, t('save')))));
}

async function importPdf() {
  const f = await pick('application/pdf,.pdf'); if (!f) return;
  toast(t('reading'), 0);
  try {
    const data = await f.arrayBuffer(), doc = await openPdf(data), id = db.uid(), file = db.uid(), pages = [];
    for (let i = 0; i < doc.numPages; i++) {
      const v = (await doc.getPage(i + 1)).getViewport({ scale: 1 });
      pages.push({ ...newPage(id, 'blank'), h: Math.round(W * v.height / v.width), pdf: { file, i } });
    }
    (doc.loadingTask ?? doc).destroy(); const now = Date.now();
    await db.write([['put', 'files', { id: file, type: 'application/pdf', data }], ...pages.map(p => ['put', 'pages', p]),
      ['put', 'notebooks', { id, name: f.name.replace(/\.pdf$/i, '').slice(0, 60), cover: 5, folder: folder === 'trash' ? null : folder, paper: 'lined', pdf: true, pageIds: pages.map(p => p.id), created: now, updated: now }]]);
    untoast(); go('n/' + id);
  } catch (e) { console.error(e); toast(t(e.name === 'PasswordException' ? 'lockedPdf' : e.name === 'QuotaExceededError' ? 'saveFail' : 'badPdf'), 6000); }
}

function settings() {
  const ver = h('p.fine'); window.caches?.keys().then(k => { const v = k.find(x => x.startsWith('daftari-')); if (v) ver.textContent = t('version', { x: v.slice(8, 14) }); }).catch(() => {});
  sheet(t('settings'), close => [
    h('h3', t('language')), seg([['ar', 'العربية'], ['en', 'English']], lang, l => { setLang(l); close(); route(); }, t('language')),
    h('h3', t('theme')), seg([['auto', t('auto')], ['light', t('light')], ['dark', t('dark')]], theme(), applyTheme, t('theme')),
    h('h3', t('backup')), h('p.lead', t('backupBody')),
    row('share', t('backup'), async () => {
      close(); toast(t('making2'), 0);
      try { const b = await db.backup(); untoast(); offerFile(b, `Daftari ${new Date().toISOString().slice(0, 10)}.daftari`); } catch (e) { console.error(e); toast(t('exportFail')); }
    }),
    row('folder', t('restore'), async () => {
      const p = pick(); close(); const f = await p; if (!f) return;
      try { toast(t('restored', { x: await db.restore(f) })); } catch (e) { console.error(e); toast(t(e.name === 'QuotaExceededError' ? 'saveFail' : 'badBackup'), 5000); }
      library();
    }),
    h('p.fine', t('offline')), h('p.fine', t('credit')), ver,
  ]);
}

applyLang(); applyTheme();
// Text is measured on canvas, so fonts must be ready before the first page is drawn.
await Promise.all(['400 20px "Readex Pro"', '700 20px "Baloo Bhaijaan 2"'].flatMap(f => [document.fonts.load(f, 'A'), document.fonts.load(f, 'ع')])).catch(() => {});
addEventListener('hashchange', route);
await route();
navigator.storage?.persist?.().catch(() => {});
// A new version is used straight away: now if the library is showing, otherwise on the way back to it. Writing is never interrupted.
if ('serviceWorker' in navigator) {
  const had = !!navigator.serviceWorker.controller; let fresh = false;
  const idle = () => !location.hash.slice(2) && !document.querySelector('dialog[open]');
  const renew = () => { if (fresh && idle()) { fresh = false; sessionStorage.setItem('updated', '1'); location.reload(); } };
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) { fresh = true; renew(); } });
  addEventListener('hashchange', () => setTimeout(renew, 400));
  navigator.serviceWorker.register('sw.js').then(r => document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') r.update().catch(() => {}); })).catch(e => console.warn('offline mode unavailable', e));
  if (sessionStorage.getItem('updated')) { sessionStorage.removeItem('updated'); toast(t('updated'), 2500); }
}
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
if (ios && !navigator.standalone && !localStorage.getItem('hint')) {
  sheet(t('installTitle'), close => [h('p.lead', t('installBody')), h('button.btn.main', { onclick: () => { localStorage.setItem('hint', '1'); close(); } }, t('gotIt'))]);
}
