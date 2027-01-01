import * as db from './db.js';
import { t, num, rtl, lang, when } from './i18n.js';
import { h, ib, icon, sheet, row, confirmSheet, toast, pick, seg, isDark } from './ui.js';
import { W, H, LINE, INK, GLOW, WASHI, STICKERS, stickerSize, drawSticker, drawPage, drawItem, loadAssets, loadImage, bounds, tapeAt, objectAt, erase, thumb, itemBox, moveItem, inLoop, neaten, paperColor } from './draw.js';
import { exportNotebook } from './export.js';
import { gate, renderPart, renderPdf } from './pdf.js';

export const PAPERS = ['lined', 'grid', 'dots', 'cornell', 'blank'];
export const PLANS = ['month', 'week', 'todo'];
const BOARD = 2400;
export const newPage = (nb, paper, extra) => ({ id: db.uid(), nb, paper, rtl: rtl(), lang, w: W, h: H, items: [], pdf: null, ...(paper === 'month' && { y: new Date().getFullYear(), m: new Date().getMonth() }), ...extra });
export const newBoard = nb => newPage(nb, 'dots', { w: BOARD, h: BOARD, board: true });
const prefs = Object.assign({ custom: [], pen: { c: INK[0], s: 3.5, k: 'ball' }, hl: { c: GLOW[0], s: 26, k: 'solid' }, eraser: { s: 16, part: false }, tape: { c: WASHI[0], s: 40 } }, JSON.parse(localStorage.getItem('tools') || '{}'));
if (prefs.pen.c === '#16264C') prefs.pen.c = INK[0];
if (prefs.v !== 2) { prefs.v = 2; prefs.pen.s = 3.5; } // the first sizes were too thick for handwriting
const savePrefs = () => localStorage.setItem('tools', JSON.stringify(prefs));
/** True when fingers move the page and only the Pencil writes. Automatic once a Pencil is seen, unless changed in the menu. */
const penOnly = () => prefs.finger == null ? !!prefs.pencil : !prefs.finger;
const SIZES = { pen: [2, 3.5, 6], hl: [18, 26, 38], eraser: [9, 16, 30], tape: [30, 40, 60] };
/** The pens standing in the tray; the tip shows the chosen color. */
function instrument(k, col) {
  const S = 'http://www.w3.org/2000/svg', e = document.createElementNS(S, 'svg'); e.setAttribute('viewBox', '0 0 30 64'); e.setAttribute('aria-hidden', 'true');
  const add = (d, fill, line) => { const p = document.createElementNS(S, 'path'); p.setAttribute('d', d); p.setAttribute('fill', fill); if (line) { p.setAttribute('stroke', 'var(--edge)'); p.setAttribute('stroke-width', 1); } e.append(p); };
  const ink = col === INK[0] ? 'var(--ink)' : col;
  if (k === 'pen') { add('M5 64V30L11.500 13h7L25 30v34z', 'var(--barrel)', 1); add('M12 13.500L15 3l3 10.500z', ink); add('M5 42h20v5H5z', ink); }
  if (k === 'hl') { add('M4 64V28l5-7h12l5 7v36z', 'var(--barrel)', 1); add('M9.500 21V10l11-5v16z', col); add('M4 42h22v5H4z', col); }
  if (k === 'eraser') { add('M4 64V26h22v38z', 'var(--barrel)', 1); add('M4 27V12a5 5 0 0 1 5-5h12a5 5 0 0 1 5 5v15z', '#F4A3AC'); }
  return e;
}
const r1 = n => Math.round(n * 10) / 10, r2 = n => Math.round(n * 100) / 100;

export async function openEditor(root, nbId, go) {
  const nb = await db.get('notebooks', nbId);
  if (!nb) return go('');
  const byId = new Map((await db.byNb('pages', nbId)).map(p => [p.id, p]));
  let pages = nb.pageIds.map(i => byId.get(i)).filter(Boolean);
  if (!pages.length) { const p = newPage(nbId, nb.paper || 'lined'); pages = [p]; await db.put('pages', p); }
  let idx = Math.min(nb.at || 0, pages.length - 1), page = pages[idx], pdf = null;
  let tool = 'pen', sel = null, group = null, optsOn = pages.length === 1, full = false, hold, rec = null, live = null, act = null, dead = false;
  let zoomOn = false, box = { x: 0, y: 0, w: 1, h: 1 }, advance;
  const view = { s: 1, x: 0, y: 0, fit: 1 }; let vw = 0, vh = 0;
  const hist = new Map(); const H_ = () => hist.get(page.id) || hist.set(page.id, { u: [], r: [] }).get(page.id);

  // ---- layout
  const cv = h('canvas.stage-cv', { 'aria-label': t('pages') }), top = h('canvas.stage-cv'), stage = h('div.stage', cv, top);
  const dk = () => isDark() && !page.pdf;
  const undoB = ib('undo', t('undo'), () => step('u', 'r')), redoB = ib('redo', t('redo'), () => step('r', 'u'));
  const pageB = h('button.pill-n', { title: t('pages'), onclick: pagesSheet });
  const prevB = ib('back', t('prev'), () => goPage(idx - 1)), nextB = h('button.ib', { onclick: () => idx === pages.length - 1 ? addPage() : goPage(idx + 1) });
  const pager = h('div.pager', prevB, pageB, nextB), recBar = h('div.rec', { hidden: true });
  const opts = h('div.opts'), tools = h('div.tools', { role: 'toolbar', 'aria-label': t('app') });
  const zcv = h('canvas.zoom-cv'), zbar = h('div.zoom-bar', ib('back', t('backward'), () => moveBox(-1)), ib('next', t('forward'), () => moveBox(1)), h('button.btn.small', { onclick: newLine }, icon('enter'), t('newLine')), ib('close', t('close'), () => setZoom(false)));
  const zoomP = h('div.zoom', { hidden: true }, zbar, zcv);
  const bar = h('header.float-bar', ib('back', t('back'), () => go('')), ib('grid', t('pages'), pagesSheet), undoB, redoB, ib('addpage', t('addPage'), paperSheet), ib('cards', t('cards'), () => go('cards/' + nbId)), ib('mic', t('record'), () => rec ? stopRec() : startRec()), ib('more', t('more'), moreSheet));
  stage.append(h('div.head', bar, recBar), h('div.foot', pager, opts, tools));
  root.replaceChildren(h('div.editor', stage, zoomP));
  const c = cv.getContext('2d'), tc = top.getContext('2d'), zc = zcv.getContext('2d');

  // ---- saving
  let timer; const dirty = new Set();
  const touch = (p = page) => { dirty.add(p); clearTimeout(timer); timer = setTimeout(function later() { if (live) timer = setTimeout(later, 400); else flush(); }, 600); }; // never save in the middle of a stroke
  async function flush() {
    clearTimeout(timer);
    if (!dirty.size) return;
    const list = [...dirty]; dirty.clear(); nb.updated = Date.now();
    try { await db.write([...list.map(p => ['put', 'pages', p]), ['put', 'notebooks', nb]]); }
    catch (e) { console.error(e); list.forEach(p => dirty.add(p)); toast(t('saveFail'), 8000); }
  }
  async function saveNb(ops = []) {
    nb.pageIds = pages.map(p => p.id); nb.at = idx; nb.updated = Date.now();
    try { await db.write([...ops, ['put', 'notebooks', nb]]); } catch (e) { console.error(e); toast(t('saveFail'), 8000); }
  }
  const onHide = () => { if (document.visibilityState === 'hidden') { flush(); if (rec) saveRec(rec); } };
  document.addEventListener('visibilitychange', onHide); window.addEventListener('pagehide', flush);

  function commit(prev, added) {
    if (prev === page.items) return;
    const s = H_(); s.u.push(prev); if (s.u.length > 80) s.u.shift(); s.r = [];
    touch(); sync(); if (!(added && stamp(added))) paint(); if (tool === 'tape') options();
  }
  /** Puts one new stroke on the page without redrawing everything. Only when nothing on the page has to stay above it. */
  function stamp(it) {
    const above = it.t === 'hl' ? ['pen', 'stk', 'text', 'tape'] : ['stk', 'text', 'tape'];
    if (raf || page.items.some(i => above.includes(i.t))) return false;
    const d = dpr(), { s, x, y } = view; c.save(); c.setTransform(d * s, 0, 0, d * s, d * x, d * y); c.beginPath(); c.rect(0, 0, page.w, page.h); c.clip(); drawItem(c, it, dk()); c.restore(); overlay(); return true;
  }
  const addItem = it => { const prev = page.items, add = { id: db.uid(), ...it }; page.items = [...prev, add]; commit(prev, add.pts && add); return add; };
  const swap = (id, patch) => { page.items = page.items.map(i => i.id === id ? { ...i, ...patch } : i); };
  function step(from, to) {
    const s = H_(); if (!s[from].length) return;
    s[to].push(page.items); page.items = s[from].pop(); sel = group = null; touch(); sync(); paint(); options();
  }
  function sync() { const s = H_(); undoB.disabled = !s.u.length; redoB.disabled = !s.r.length; }

  // ---- painting
  let raf = 0, oraf = 0; const soon = () => { oraf ||= requestAnimationFrame(() => { oraf = 0; if (!dead) overlay(); }); }, paint = () => { raf ||= requestAnimationFrame(draw); };
  const dpr = () => Math.min(window.devicePixelRatio || 1, 3);
  function draw() {
    raf = 0; if (dead || !vw) return;
    const d = dpr(), { s, x, y } = view;
    c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, vw, vh);
    c.setTransform(d * s, 0, 0, d * s, d * x, d * y);
    c.fillStyle = 'rgba(22,38,76,.07)'; for (const e of [5, 2.5, 1]) c.fillRect(-e / s, (1 - e) / s, page.w + 2 * e / s, page.h + 2 * e / s); // soft edge; a real blur is too slow on a tablet
    drawPage(c, page, pdf, isDark(), sharp); overlay(); sharpen();
  }
  // ---- sharp text when zoomed in: once the view rests, the visible part of a PDF page is drawn again at full detail
  let sharp = null, zsharp = null; const wait = { a: 0, b: 0 }, turn = { a: 0, b: 0 };
  gate.busy = () => !!live && !dead;
  function detail(k, r, px, done) { // r: visible area in page units, px: screen pixels per page unit
    const n = ++turn[k]; clearTimeout(wait[k]); if (!page.pdf || !pdf || px * page.w < pdf.width * 1.12) return;
    const x = Math.max(0, r.x), y = Math.max(0, r.y), w = Math.min(page.w, r.x + r.w) - x, hh = Math.min(page.h, r.y + r.h) - y; if (w < 1 || hh < 1) return;
    const p = page, q = Math.min(px, Math.sqrt(9e6 / (w * hh)));
    const go = async () => {
      if (live) { wait[k] = setTimeout(go, 150); return; }
      const X = Math.floor(x * q), Y = Math.floor(y * q), cw = Math.ceil(w * q), ch = Math.ceil(hh * q);
      const cv = await renderPart(p.pdf.file, p.pdf.i, p.w * q, X, Y, cw, ch, () => dead || n !== turn[k]).catch(e => { console.error(e); return null; });
      if (cv && n === turn[k] && !dead) done({ page: p, cv, x: X / q, y: Y / q, w: cw / q, h: ch / q });
    };
    wait[k] = setTimeout(go, 160);
  }
  let last = '';
  function sharpen() {
    const { s, x, y } = view, key = [page.id, s, x, y, vw, vh, pdf?.width].join(); if (key === last) return; last = key;
    detail('a', { x: -x / s, y: -y / s, w: vw / s, h: vh / s }, s * dpr(), v => { sharp = v; paint(); });
  }
  let zlast = '';
  function sharpenZoom(px) {
    const key = [page.id, box.x, box.y, px, pdf?.width].join(); if (key === zlast) return; zlast = key;
    detail('b', box, px, v => { zsharp = v; if (zoomOn) overlay(); });
  }
  function overlay() {
    const d = dpr(), { s, x, y } = view;
    tc.setTransform(d, 0, 0, d, 0, 0); tc.clearRect(0, 0, vw, vh);
    tc.save(); tc.setTransform(d * s, 0, 0, d * s, d * x, d * y);
    tc.beginPath(); tc.rect(0, 0, page.w, page.h); tc.clip(); if (live) drawItem(tc, live, dk()); tc.restore();
    if (act?.k === 'lasso' || group) {
      tc.strokeStyle = '#2F6BFF'; tc.fillStyle = 'rgba(47,107,255,.08)'; tc.lineWidth = 2; tc.setLineDash([6, 5]); tc.beginPath();
      if (act?.k === 'lasso') act.pts.forEach((p, i) => tc[i ? 'lineTo' : 'moveTo'](p[0] * s + x, p[1] * s + y));
      else { const b = groupBox(); tc.roundRect(b.x * s + x - 6, b.y * s + y - 6, b.w * s + 12, b.h * s + 12, 8); }
      tc.fill(); tc.stroke(); tc.setLineDash([]);
    }
    if (act?.k === 'erase') { tc.strokeStyle = '#5B6A88'; tc.lineWidth = 1.5; tc.beginPath(); tc.arc(act.sx, act.sy, prefs.eraser.s * s, 0, 7); tc.stroke(); }
    const it = selected();
    if (it) {
      const b = screenBox(it); tc.strokeStyle = '#2346D8'; tc.lineWidth = 2; tc.setLineDash([6, 4]); tc.strokeRect(b.x - 6, b.y - 6, b.w + 12, b.h + 12); tc.setLineDash([]);
      tc.fillStyle = '#2346D8'; tc.beginPath(); tc.arc(b.x + b.w + 6, b.y + b.h + 6, 10, 0, 7); tc.fill();
      tc.strokeStyle = '#fff'; tc.beginPath(); tc.moveTo(b.x + b.w + 2, b.y + b.h + 2); tc.lineTo(b.x + b.w + 10, b.y + b.h + 10); tc.stroke();
    }
    if (zoomOn) {
      tc.strokeStyle = '#2346D8'; tc.lineWidth = 2; tc.fillStyle = 'rgba(35,70,216,.07)';
      const a = [box.x * s + x, box.y * s + y, box.w * s, box.h * s]; tc.fillRect(...a); tc.strokeRect(...a); drawZoom();
    }
  }
  const zbase = { cv: document.createElement('canvas') };
  function drawZoom() {
    const d = dpr(), k = zcv.clientWidth / box.w;
    zc.setTransform(1, 0, 0, 1, 0, 0); zc.fillStyle = isDark() ? '#17181B' : '#EDEEF1'; zc.fillRect(0, 0, zcv.width, zcv.height);
    zc.setTransform(d * k, 0, 0, d * k, -box.x * k * d, -box.y * k * d);
    // While writing, reuse a picture of the page and draw only the new stroke.
    const key = [page.id, box.x, box.y, zcv.width, zcv.height, isDark()].join(), same = zbase.key === key && zbase.items === page.items && zbase.pdf === pdf && zbase.zsharp === zsharp; sharpenZoom(k * d);
    if (!same || !live) drawPage(zc, page, pdf, isDark(), zsharp);
    if (live) {
      if (!same) { zbase.cv.width = zcv.width; zbase.cv.height = zcv.height; zbase.cv.getContext('2d').drawImage(zcv, 0, 0); Object.assign(zbase, { key, items: page.items, pdf, zsharp }); }
      else { zc.save(); zc.setTransform(1, 0, 0, 1, 0, 0); zc.drawImage(zbase.cv, 0, 0); zc.restore(); }
      drawItem(zc, live, dk());
    }
  }
  const groupBox = () => { const bs = page.items.filter(i => group.includes(i.id)).map(itemBox), x = Math.min(...bs.map(b => b.x)), y = Math.min(...bs.map(b => b.y)); return { x, y, w: Math.max(...bs.map(b => b.x + b.w)) - x, h: Math.max(...bs.map(b => b.y + b.h)) - y }; };
  const selected = () => sel && page.items.find(i => i.id === sel);
  const screenBox = it => { const b = bounds(it), { s, x, y } = view; return { x: b.x * s + x, y: b.y * s + y, w: b.w * s, h: b.h * s }; };

  const insT = () => bar.offsetTop + bar.offsetHeight + 10, insB = () => stage.clientHeight - tools.offsetTop - tools.parentNode.offsetTop + 10;
  const limS = s => Math.max(view.fit * 0.7, Math.min(Math.max(view.fit * 7, 3.5), s));
  function clamp() {
    view.s = limS(view.s);
    const pw = page.w * view.s, ph = page.h * view.s, m = 12, T = insT(), B = insB();
    view.x = pw <= vw ? (vw - pw) / 2 : Math.max(vw - pw - m, Math.min(m, view.x));
    view.y = ph <= vh - T - B ? T + (vh - T - B - ph) / 2 : Math.max(vh - B - ph, Math.min(T, view.y));
  }
  function fit() {
    view.fit = vw / page.w; view.s = page.board ? vw / W : view.fit;
    if (page.board) { view.x = (vw - page.w * view.s) / 2; view.y = (vh - page.h * view.s) / 2; } else { view.x = 0; view.y = insT(); }
    clamp();
  }
  const ro = new ResizeObserver(() => {
    const w = stage.clientWidth, hh = stage.clientHeight, d = dpr(); if (!w || !hh) return;
    const refit = w !== vw; vw = w; vh = hh;
    for (const k of [cv, top]) { k.width = w * d; k.height = hh * d; }
    if (refit) { fit(); if (page.pdf) assets(); show(); } else clamp();
    if (zoomOn) sizeZoom();
    draw();
  });
  ro.observe(stage);

  // ---- pointers
  const ptr = new Map(); let pinch = null, penDown = false, penAt = -1e9, glide = 0;
  // A hand resting on the screen must never write, move the page or stop the Pencil.
  const palm = e => e.pointerType === 'touch' && prefs.pencil && (e.timeStamp - penAt < (penDown ? 1500 : 350) || Math.max(e.width || 0, e.height || 0) > 70);
  const penSeen = e => { if (e.pointerType === 'pen') { penAt = e.timeStamp; if (!prefs.pencil) { prefs.pencil = true; savePrefs(); if (penOnly()) toast(t('pencilSeen'), 5000); } } };
  // iPad handwriting-to-text (Scribble) swallows quick strokes unless the page claims the touch itself.
  for (const el of [stage, zcv]) for (const k of ['touchstart', 'touchmove']) el.addEventListener(k, e => { if (e.cancelable && !e.target.closest('.head,.foot')) e.preventDefault(); }, { passive: false });
  const pos = (e, el, r = el.getBoundingClientRect()) => { return [e.clientX - r.left, e.clientY - r.top]; };
  const toPage = (x, y) => [(x - view.x) / view.s, (y - view.y) / view.s];
  const point = (x, y, e) => [r2(x), r2(y), e.pointerType === 'pen' ? Math.round(e.pressure * 100) / 100 : 0.5];
  const inkFor = e => ({ t: tool, k: prefs[tool].k, c: prefs[tool].c, s: prefs[tool].s, pen: e.pointerType === 'pen', live: true });

  stage.addEventListener('pointerdown', e => {
    if (e.target.closest('.head,.foot') || e.button > 0) return;
    e.preventDefault(); if (palm(e)) return; cancelAnimationFrame(glide);
    stage.setPointerCapture(e.pointerId); const [x, y] = pos(e, stage);
    if (e.pointerType === 'pen') {
      if (ptr.size) { if (act?.k === 'pan') { view.x = act.vx; view.y = act.vy; slide(0, 0); } else if (act?.k === 'pinch') Object.assign(view, { s: pinch.s, x: pinch.x, y: pinch.y }); ptr.clear(); pinch = null; cancel(); }
      penSeen(e); penDown = true;
    }
    ptr.set(e.pointerId, { x, y });
    if (ptr.size === 2) {
      cancel(); slide(0, 0); const [a, b] = [...ptr.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, s: view.s, x: view.x, y: view.y, at: e.timeStamp, moved: 0 };
      act = { k: 'pinch' }; return;
    }
    if (ptr.size > 1) return;
    const [px, py] = toPage(x, y);
    if (zoomOn) { act = { k: 'box' }; box.x = px - box.w / 2; box.y = py - box.h / 2; clampBox(); overlay(); return; }
    // Once an Apple Pencil is used, fingers move the page instead of writing.
    const mode = penOnly() && e.pointerType === 'touch' && tool !== 'lasso' ? 'pan' : tool;
    if (optsOn && mode !== 'pan' && !sel && !group) { optsOn = full = false; options(); }
    if (mode === 'pen' || mode === 'hl') { act = { k: 'ink', hx: x, hy: y }; live = { ...inkFor(e), pts: [point(px, py, e)] }; overlay(); }
    else if (mode === 'eraser') { act = { k: 'erase', prev: page.items, lx: px, ly: py, sx: x, sy: y }; rub(px, py); overlay(); }
    else if (mode === 'tape') act = { k: 'tape', x: px, y: py, sx: x, sy: y };
    else if (mode === 'pan') act = { k: 'pan', x, y, vx: view.x, vy: view.y, moved: 0, ox: 0, oy: 0, tr: [[e.timeStamp, x, y]] };
    else {
      const gb = group && groupBox();
      if (gb && px > gb.x - 12 && py > gb.y - 12 && px < gb.x + gb.w + 12 && py < gb.y + gb.h + 12) { act = { k: 'gdrag', prev: page.items, x: px, y: py }; return; }
      const cur = selected(), b = cur && screenBox(cur);
      if (b && Math.hypot(x - b.x - b.w - 6, y - b.y - b.h - 6) < 26) { act = { k: 'size', id: sel, prev: page.items, it: cur, x: px, b: bounds(cur) }; return; }
      const o = objectAt(page.items, px, py);
      if (o && o.id === sel) act = { k: 'drag', id: sel, prev: page.items, it: o, x: px, y: py };
      else { sel = group = null; act = { k: 'lasso', pts: [[px, py]], x, y, moved: 0 }; }
    }
  });
  function rub(px, py) {
    const n = Math.max(1, Math.ceil(Math.hypot(px - act.lx, py - act.ly) / prefs.eraser.s)); let items = page.items;
    for (let i = 1; i <= n; i++) items = erase(items, act.lx + (px - act.lx) * i / n, act.ly + (py - act.ly) * i / n, prefs.eraser.s, prefs.eraser.part);
    act.lx = px; act.ly = py; if (items !== page.items) { page.items = items; paint(); }
  }
  // Holding still at the end of a stroke turns it into a neat shape.
  function watchHold(e) {
    if (Math.hypot(e.clientX - (act.cx ?? -99), e.clientY - (act.cy ?? -99)) < 5) return;
    act.cx = e.clientX; act.cy = e.clientY; clearTimeout(hold); const a = act;
    if (act.k !== 'ink') return; // no shapes in the zoom box: that is for writing
    hold = setTimeout(() => {
      if (act !== a || !live) return; const b = itemBox(live); if (Math.hypot(b.w, b.h) * view.s < 110) return; // a slow letter is not a shape
      const p = neaten(live.pts); if (p) { live = { ...live, pts: p, shape: true }; act.done = true; overlay(); } }, 750);
  }
  function extend(e, map) {
    if (act.done) return;
    watchHold(e);
    const ev = e.getCoalescedEvents?.() || []; const l = live.pts;
    for (const q of ev.length ? ev : [e]) {
      const p = point(...map(q), q), z = l.at(-1);
      if (Math.hypot(p[0] - z[0], p[1] - z[1]) > 0.4) { p[2] = r2(z[2] * 0.7 + p[2] * 0.3); l.push(p); }
    }
    live = { ...live }; // new object, so its cached outline is rebuilt
  }
  stage.addEventListener('pointermove', e => {
    if (!ptr.has(e.pointerId) || !act) return;
    penSeen(e);
    const [x, y] = pos(e, stage), [px, py] = toPage(x, y); ptr.set(e.pointerId, { x, y });
    if (act.k === 'pinch' && ptr.size === 2) {
      const [a, b] = [...ptr.values()], d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      pinch.moved = Math.max(pinch.moved, Math.abs(d - pinch.d), Math.hypot(cx - pinch.cx, cy - pinch.cy));
      if (pinch.moved < 8) return;
      const s = limS(pinch.s * d / pinch.d);
      view.s = s; view.x = cx - (pinch.cx - pinch.x) * s / pinch.s; view.y = cy - (pinch.cy - pinch.y) * s / pinch.s; clamp(); paint();
    } else if (act.k === 'ink') { const r = stage.getBoundingClientRect(); extend(e, q => toPage(...pos(q, stage, r))); soon(); }
    else if (act.k === 'erase') { act.sx = x; act.sy = y; rub(px, py); overlay(); }
    else if (act.k === 'tape') {
      if (Math.hypot(x - act.sx, y - act.sy) < 10) return;
      const flat = Math.abs(py - act.y) < Math.abs(px - act.x) * 0.25;
      live = { t: 'tape', x1: r1(act.x), y1: r1(act.y), x2: r1(px), y2: r1(flat ? act.y : py), c: prefs.tape.c, s: prefs.tape.s }; overlay();
    } else if (act.k === 'box') { box.x = px - box.w / 2; box.y = py - box.h / 2; clampBox(); overlay(); }
    else if (act.k === 'lasso') { act.pts.push([px, py]); act.moved = Math.max(act.moved, Math.hypot(x - act.x, y - act.y)); overlay(); }
    else if (act.k === 'gdrag') { const ids = group, dx = r1(px - act.x), dy = r1(py - act.y); page.items = act.prev.map(i => ids.includes(i.id) ? moveItem(i, dx, dy) : i); paint(); }
    else if (act.k === 'pan') { act.moved = Math.max(act.moved, Math.hypot(x - act.x, y - act.y)); act.tr.push([e.timeStamp, x, y]); if (act.tr.length > 6) act.tr.shift();
      if (act.moved > (prefs.pencil ? 14 : 6)) { const wx = act.vx + x - act.x, wy = act.vy + y - act.y; view.x = wx; view.y = wy; clamp(); act.ox = wx - view.x; act.oy = wy - view.y; slide(act.ox * 0.4, act.oy * 0.4); paint(); } }
    else if (act.k === 'drag') {
      const b = bounds(act.it), lim = (v, size, max) => Math.max(30 - size, Math.min(max - 30, v));
      swap(act.id, { x: r1(lim(act.it.x + px - act.x, b.w, page.w)), y: r1(lim(act.it.y + py - act.y, b.h, page.h)) }); paint();
    } else if (act.k === 'size') {
      const w = Math.max(act.it.t === 'text' ? 80 : 36, act.b.w + px - act.x);
      swap(act.id, act.it.t === 'text' ? { w: r1(w) } : { w: r1(w), h: r1(act.it.h * w / act.it.w) }); paint();
    }
  });
  function up(e) {
    if (e.pointerType === 'pen') { penSeen(e); penDown = false; }
    if (!ptr.delete(e.pointerId)) return;
    const a = act;
    if (a?.k === 'pinch') {
      if (!ptr.size) { if (e.type === 'pointerup' && pinch.moved < 8 && e.timeStamp - pinch.at < 300 && e.timeStamp - penAt > 1500) step('u', 'r'); act = null; }
      return;
    }
    act = null;
    if (e.type === 'pointercancel' && !(a?.k === 'ink' && e.pointerType === 'pen' && live?.pts.length > 2)) { // the iPad may cut a Pencil stroke short: keep what was written
      clearTimeout(hold); if (a?.prev) commit(a.prev); live = null; slide(0, 0, true); overlay(); return; }
    if (a?.k === 'ink') finishInk();
    else if (a?.k === 'erase' || a?.k === 'drag' || a?.k === 'size' || a?.k === 'gdrag') { commit(a.prev); overlay(); }
    else if (a?.k === 'pan') endPan(a, e);
    else if (a?.k === 'tape') { if (live) { const l = live; live = null; addItem(l); } else peek(a.x, a.y); }
    else if (a?.k === 'lasso') {
      if (a.moved <= 6) { const [px, py] = toPage(a.x, a.y); if (!peek(px, py)) sel = objectAt(page.items, px, py)?.id || null; }
      else { const ids = inLoop(page.items, a.pts), one = ids.length === 1 && page.items.find(i => i.id === ids[0]); if (one && !one.pts && one.t !== 'tape') sel = one.id; else group = ids.length ? ids : null; }
      options(); overlay();
    }
  }
  /** Shows a pull past the edge of the page without redrawing it. */
  function slide(x, y, smooth) { for (const k of [cv, top]) { k.style.transition = smooth ? 'transform .2s ease-out' : ''; k.style.transform = x || y ? `translate(${x}px,${y}px)` : ''; } }
  /** Lifting the finger turns the page (sideways swipe, or a pull past the top or bottom), peeks under tape, or lets the page glide. */
  function endPan(a, e) {
    if (a.moved <= 6) { slide(0, 0); peek(...toPage(a.x, a.y)); return; }
    const side = Math.abs(a.ox) > Math.abs(a.oy), far = side ? a.ox : a.oy, lim = side ? 70 : 90;
    const d = Math.abs(far) < lim ? 0 : (far < 0 ? 1 : -1) * (side && rtl() ? -1 : 1);
    if (d && !page.board && pages[idx + d]) { slide(0, 0); goPage(idx + d, !side && d < 0); return; }
    slide(0, 0, true);
    const [t0, x0, y0] = a.tr[0], [t1, x1, y1] = a.tr.at(-1), dt = Math.max(1, t1 - t0); if (e.timeStamp - t1 > 60) return;
    let vx = (x1 - x0) / dt, vy = (y1 - y0) / dt, was = performance.now();
    const go = now => { const f = Math.min(40, now - was); was = now; const { x, y } = view; view.x += vx * f; view.y += vy * f; clamp(); vx *= 0.996 ** f; vy *= 0.996 ** f; draw();
      if (!dead && Math.hypot(vx, vy) > 0.03 && (Math.abs(view.x - x) > 0.05 || Math.abs(view.y - y) > 0.05)) glide = requestAnimationFrame(go); };
    if (Math.hypot(vx, vy) > 0.15) glide = requestAnimationFrame(go);
  }
  stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
  function cancel() { clearTimeout(hold); if (act?.prev) page.items = act.prev; live = null; act = null; paint(); }
  function finishInk() {
    clearTimeout(hold); const { live: _, ...it } = live; live = null;
    if (it.t === 'hl' && it.k && it.k !== 'solid') { // underline styles are straight, so keep evenly spaced points for the eraser
      const a = it.pts[0], z = [...it.pts.at(-1)]; if (Math.abs(z[1] - a[1]) < Math.abs(z[0] - a[0]) * 0.2) z[1] = a[1];
      const n = Math.max(1, Math.round(Math.hypot(z[0] - a[0], z[1] - a[1]) / 8)); if (n < 2) { overlay(); return; }
      it.pts = Array.from({ length: n + 1 }, (_, i) => [r1(a[0] + (z[0] - a[0]) * i / n), r1(a[1] + (z[1] - a[1]) * i / n), 0.5]);
    }
    addItem(it);
  }
  function peek(x, y) { const k = tapeAt(page.items, x, y); if (!k) return false; swap(k.id, { open: !k.open }); touch(); paint(); options(); return true; }

  // ---- zoom writing
  function clampBox() { box.x = Math.max(0, Math.min(page.w - box.w, box.x)); box.y = Math.max(0, Math.min(page.h - box.h, box.y)); }
  function sizeZoom() {
    const w = zcv.clientWidth, hh = zcv.clientHeight, d = dpr(); if (!w) return;
    zcv.width = w * d; zcv.height = hh * d; box.w = w < 600 ? 260 : 380; box.h = box.w * hh / w; clampBox();
  }
  const startX = () => page.board ? Math.max(0, toPage(12, 0)[0]) : page.rtl ? page.w - box.w - (page.paper === 'lined' ? 66 : 10) : page.paper === 'lined' ? 66 : 10;
  function setZoom(on) {
    zoomOn = on; zoomP.hidden = !on; stage.classList.toggle('zooming', on); clearTimeout(advance); sel = group = null;
    if (on) {
      if (!['pen', 'hl', 'eraser'].includes(tool)) tool = 'pen';
      sizeZoom(); const [, y] = toPage(0, insT() + 30); box.x = startX(); box.y = Math.max(y, 70); clampBox();
    }
    toolbar(); options(); overlay();
  }
  const seeBox = () => {
    const s = view.s, m = 14;
    if (box.x * s + view.x < m) view.x = m - box.x * s; else if ((box.x + box.w) * s + view.x > vw - m) view.x = vw - m - (box.x + box.w) * s;
    const T = insT(), B = insB() + 8;
    if (box.y * s + view.y < T) view.y = T - box.y * s; else if ((box.y + box.h) * s + view.y > vh - B) view.y = vh - B - (box.y + box.h) * s;
    clamp(); draw();
  };
  function moveBox(d) {
    clearTimeout(advance); const dir = page.rtl ? -d : d, end = dir > 0 ? box.x >= page.w - box.w - 1 : box.x <= 1;
    if (d > 0 && end) return newLine();
    box.x += dir * box.w * 0.6; clampBox(); seeBox();
  }
  function newLine() { clearTimeout(advance); box.x = startX(); box.y += page.paper === 'grid' || page.paper === 'dots' ? 56 : LINE; clampBox(); seeBox(); }
  let zp = null;
  const zPage = e => { const [x, y] = pos(e, zcv), k = zcv.clientWidth / box.w; return [box.x + x / k, box.y + y / k]; };
  zcv.addEventListener('pointerdown', e => {
    if (e.button > 0) return; e.preventDefault(); if (palm(e)) return;
    if (zp !== null) { if (e.pointerType !== 'pen') return; if (act?.prev) page.items = act.prev; live = act = null; }
    penSeen(e); if (e.pointerType === 'pen') penDown = true;
    clearTimeout(advance); zp = e.pointerId; zcv.setPointerCapture(zp); const [x, y] = zPage(e);
    if (tool === 'eraser') { act = { k: 'zerase', prev: page.items, lx: x, ly: y }; rub(x, y); }
    else { act = { k: 'zink' }; live = { ...inkFor(e), pts: [point(x, y, e)] }; }
    overlay();
  });
  zcv.addEventListener('pointermove', e => {
    if (e.pointerId !== zp || !act) return;
    penSeen(e);
    if (act.k === 'zerase') rub(...zPage(e)); else if (live) { extend(e, zPage); soon(); }
  });
  const zup = e => {
    if (e.pointerId !== zp) return; if (e.pointerType === 'pen') { penSeen(e); penDown = false; } zp = null; const a = act; act = null;
    if (a?.k === 'zerase') return commit(a.prev);
    if (!live) return;
    const xs = live.pts.map(p => (p[0] - box.x) / box.w), edge = page.rtl ? Math.min(...xs) < 0.2 : Math.max(...xs) > 0.8;
    finishInk(); if (edge) advance = setTimeout(() => moveBox(1), 900);
  };
  zcv.addEventListener('pointerup', zup); zcv.addEventListener('pointercancel', zup);

  // ---- tools
  function toolbar() {
    const b = (k, ic, on, fn) => h('button.tool', { 'aria-label': t(k), title: t(k), 'aria-pressed': on == null ? null : String(on), onclick: fn }, icon(ic));
    const p = k => h('button.inst', { 'aria-label': t(k), title: t(k), 'aria-pressed': String(tool === k), onclick: () => setTool(k) }, instrument(k, prefs[k].c));
    tools.replaceChildren(b('zoom', 'zoom', zoomOn, () => setZoom(!zoomOn)), b('tape', 'tape', tool === 'tape', () => setTool('tape')), b('sticker', 'sticker', null, stickerSheet),
      b('photo', 'photo', null, async () => addPhoto(await pick('image/*'))), b('text', 'text', null, () => textSheet()), h('i.sep'), p('pen'), p('hl'), p('eraser'), b('lasso', 'lasso', tool === 'lasso', () => setTool('lasso')));
  }
  function setTool(k) { if (zoomOn && ['tape', 'lasso'].includes(k)) setZoom(false); if (tool !== k) { optsOn = true; full = false; } else if (!optsOn) optsOn = true; else if (!full && k !== 'lasso') full = true; else optsOn = full = false;
    tool = k; sel = group = null; toolbar(); options(); overlay(); }
  function options() {
    const it = selected(), open = !!(it || group || optsOn);
    opts.hidden = !open; pager.hidden = zoomOn || open && vw < 700; // tablets have room for both
    if (!open) return;
    const kill = ids => { const prev = page.items; page.items = prev.filter(i => !ids.includes(i.id)); sel = group = null; commit(prev); options(); };
    const twin = ids => { const prev = page.items, add = prev.filter(i => ids.includes(i.id)).map(i => ({ ...moveItem(i, 24, 24), id: db.uid() })); page.items = [...prev, ...add]; if (group) group = add.map(i => i.id); else sel = add[0].id; commit(prev); options(); };
    if (it || group) {
      const ids = group || [it.id];
      const inkOnly = group && page.items.filter(i => ids.includes(i.id)).some(i => i.t === 'pen');
      opts.replaceChildren(h('div.opt-row', inkOnly && INK.map((col, i) => h('button.swatch', { 'aria-label': `${t('color')} ${num(i + 1)}`, style: `--c:${i === 0 && dk() ? '#F1F2F6' : col}`, onclick: () => { const prev = page.items; page.items = prev.map(q => ids.includes(q.id) && q.t === 'pen' ? { ...q, c: col } : q); commit(prev); } })),
        it?.t === 'text' && h('button.btn.small', { 'aria-label': t('text'), onclick: () => textSheet(it) }, icon('text')),
        h('button.btn.small', { 'aria-label': t('duplicate'), title: t('duplicate'), onclick: () => twin(ids) }, icon('copy')),
        h('button.btn.small.danger', { 'aria-label': t('delete'), title: t('delete'), onclick: () => kill(ids) }, icon('trash'))));
      return;
    }
    if (tool === 'lasso') return opts.replaceChildren(h('p.hint', t('lassoHint')));
    const p = prefs[tool], set = (k, v) => { p[k] = v; savePrefs(); options(); toolbar(); };
    const colors = { pen: INK, hl: GLOW, tape: WASHI }[tool], max = Math.max(...SIZES[tool]);
    const covered = page.items.some(i => i.t === 'tape' && !i.open), anyTape = page.items.some(i => i.t === 'tape');
    const styles = { pen: ['ball', 'fountain', 'pencil'], hl: ['solid', 'dash', 'wave', 'zigzag', 'double'] }[tool];
    if (full) {
      const [lo, hi] = { pen: [1, 16], hl: [10, 60], eraser: [5, 60], tape: [20, 110] }[tool], out = h('output', num(p.s));
      const all = colors && [...colors, ...prefs.custom], picker = h('input', { type: 'color', value: '#2f6bff', 'aria-label': t('custom'), onchange: e => { const v = e.target.value; prefs.custom = [v, ...prefs.custom.filter(x => x !== v)].slice(0, 8); set('c', v); } });
      return opts.replaceChildren(h('div.panel', h('h2', t(tool)),
        styles && seg(styles.map(k => [k, t(k)]), p.k || styles[0], v => { p.k = v; savePrefs(); }, t(tool)),
        h('label.slide', h('span', t('thickness'), out), h('input', { type: 'range', min: lo, max: hi, step: tool === 'pen' ? 0.5 : 1, value: p.s, oninput: e => { p.s = +e.target.value; out.textContent = num(p.s); savePrefs(); } })),
        tool === 'eraser' && seg([[false, t('whole')], [true, t('part')]], p.part, v => { p.part = v; savePrefs(); }, t('eraser')),
        colors && h('div.palette', all.map((col, i) => h('button.swatch', { 'aria-label': `${t('color')} ${num(i + 1)}`, 'aria-pressed': String(p.c === col), style: `--c:${tool === 'pen' && i === 0 && dk() ? '#F1F2F6' : col}`, onclick: () => set('c', col) })), h('label.swatch.plus', icon('plus'), picker))));
    }
    opts.replaceChildren(...[h('div.opt-row',
      colors?.map((col, i) => h('button.swatch', { 'aria-label': `${t('color')} ${num(i + 1)}`, 'aria-pressed': String(p.c === col), style: `--c:${tool === 'pen' && i === 0 && dk() ? '#F1F2F6' : col}`, onclick: () => set('c', col) })),
      colors && h('i.sep'),
      SIZES[tool].map((z, i) => h('button.dot', { 'aria-label': `${t('size')} ${num(i + 1)}`, 'aria-pressed': String(p.s === z), style: `--d:${Math.round(6 + 14 * z / max)}px`, onclick: () => set('s', z) })),
      tool === 'eraser' && [h('i.sep'), seg([[false, t('whole')], [true, t('part')]], p.part, v => { p.part = v; savePrefs(); }, t('eraser'))],
      tool === 'tape' && h('button.btn.small', { disabled: !anyTape, onclick: () => { page.items = page.items.map(i => i.t === 'tape' ? { ...i, open: covered } : i); touch(); paint(); options(); } }, t(covered || !anyTape ? 'showAll' : 'hideAll'))),
      tool === 'tape' ? h('p.hint', t('tapeHint')) : tool === 'pen' && !zoomOn ? h('p.hint', t('shapeHint')) : null].filter(Boolean));
  }

  // ---- inserting
  const centre = (w, hh) => {
    const [x, y0] = toPage(vw / 2, vh / 2), busy = page.items.filter(i => ['text', 'stk', 'img'].includes(i.t)).map(bounds), hit = y => busy.some(b => b.x < x + w / 2 && b.x + b.w > x - w / 2 && b.y < y + hh / 2 + 6 && b.y + b.h > y - hh / 2 - 6);
    let y = y0; while (hit(y) && y + hh / 2 < page.h - 40) y += 20; if (hit(y)) y = y0; // below what is already there
    return { x: r1(Math.max(10, Math.min(page.w - w - 10, x - w / 2))), y: r1(Math.max(10, Math.min(page.h - hh - 10, y - hh / 2))) }; };
  const placed = it => { if (zoomOn) setZoom(false); setTool('lasso'); sel = it.id; options(); paint(); };
  function stickerSheet() {
    sheet(t('sticker'), close => [
      h('div.stickers', STICKERS.map(k => {
        const [w, hh] = stickerSize(k), cc = h('canvas', { width: w * 2, height: hh * 2, style: `width:${w * 0.62}px` });
        const x = cc.getContext('2d'); x.scale(2, 2); drawSticker(x, k, 0, 0, w, hh, lang);
        return h('button.stk', { 'aria-label': ['exam', 'important', 'remember'].includes(k) ? t(k) : `${t('sticker')} ${num(STICKERS.indexOf(k) + 1)}`, onclick: () => { close(); placed(addItem({ t: 'stk', k, lang, ...centre(w, hh), w, h: hh })); } }, cc);
      })),
    ]);
  }
  function textSheet(it) {
    let c_ = it?.c || INK[0], s = it?.s || 28;
    const ta = h('textarea', { rows: 4, dir: 'auto', placeholder: t('textPh'), 'aria-label': t('text'), value: it?.text || '' });
    const sw = h('div.opt-row'); const drawSw = () => sw.replaceChildren(...INK.map((col, i) => h('button.swatch', { 'aria-label': `${t('color')} ${num(i + 1)}`, 'aria-pressed': String(c_ === col), style: `--c:${col}`, onclick: () => { c_ = col; drawSw(); } })));
    drawSw();
    sheet(t('text'), close => [ta, sw, seg([[20, 'S'], [28, 'M'], [42, 'L']], s, v => { s = v; }, t('size')), h('button.btn.main', { onclick: () => {
      const text = ta.value.trimEnd(); if (!text.trim()) return ta.focus();
      close(); if (it) { const prev = page.items; swap(it.id, { text, c: c_, s }); commit(prev); } else placed(addItem({ t: 'text', text, c: c_, s, w: 480, ...centre(480, 80) }));
    } }, t(it ? 'save' : 'add'))]);
    ta.focus();
  }
  async function addPhoto(f) {
    if (!f) return;
    try {
      const url = URL.createObjectURL(f), im = new Image(); im.src = url; await im.decode();
      const k = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight)), cc = document.createElement('canvas');
      cc.width = Math.round(im.naturalWidth * k); cc.height = Math.round(im.naturalHeight * k); cc.getContext('2d').drawImage(im, 0, 0, cc.width, cc.height); URL.revokeObjectURL(url);
      const type = f.type === 'image/png' ? 'image/png' : 'image/jpeg', blob = await new Promise(r => cc.toBlob(r, type, 0.86));
      const file = { id: db.uid(), type, data: await blob.arrayBuffer() }; await db.put('files', file); await loadImage(file.id);
      const fitK = Math.min(420 / cc.width, 480 / cc.height), w = r1(cc.width * fitK), hh = r1(cc.height * fitK);
      placed(addItem({ t: 'img', file: file.id, ...centre(w, hh), w, h: hh }));
    } catch (e) { console.error(e); toast(t(e.name === 'QuotaExceededError' ? 'saveFail' : 'badImg')); }
  }

  // ---- pages
  async function assets() {
    const p = page, px = Math.round(Math.max(900, Math.min(2200, (vw || innerWidth) * dpr()))), r = await loadAssets(p, px).catch(e => { console.error(e); if (!dead) toast(t('badPdf')); return null; });
    if (p !== page || dead) return;
    pdf = r; paint();
    // Get the next and previous pages ready, so turning is instant.
    for (const q of [pages[idx + 1], pages[idx - 1]]) { await new Promise(f => setTimeout(f, 250)); if (p !== page || dead) return; if (q?.pdf) await renderPdf(q.pdf.file, q.pdf.i, px).catch(() => {}); }
  }
  function show() {
    pageB.textContent = `${num(idx + 1)} / ${num(pages.length)}`; prevB.disabled = idx === 0;
    const last = idx === pages.length - 1, l = t(last ? 'addPage' : 'next'); nextB.replaceChildren(icon(last ? 'plus' : 'next', !last)); nextB.setAttribute('aria-label', l); nextB.title = l;
    sync(); options();
  }
  function goPage(i, end) {
    if (i < 0 || i >= pages.length) return;
    const from = page, keep = { ...view }; cancelAnimationFrame(glide);
    flush(); clearTimeout(advance); idx = i; page = pages[i]; pdf = null; sel = group = null; live = null; fit();
    if (from !== page && from.w === page.w && !page.board) { view.s = keep.s; view.x = keep.x; view.y = end ? -1e6 : insT(); clamp(); } // keep the zoom from page to page
    if (zoomOn) { box.x = startX(); box.y = 70; clampBox(); }
    show(); paint(); assets(); saveNb();
  }
  async function addPage(paper = page.pdf ? 'lined' : page.paper) {
    const p = page.board ? newBoard(nbId) : newPage(nbId, paper); pages.splice(idx + 1, 0, p); idx++;
    await saveNb([['put', 'pages', p]]); goPage(idx);
  }
  function paperSheet() {
    if (page.board) return addPage();
    sheet(t('choosePaper'), close => h('div.papers', [...PAPERS, ...PLANS].map(p => {
      const b = h('button.thumb', { onclick: () => { close(); addPage(p); } }, h('canvas', { style: `aspect-ratio:${W}/${H}` }), h('span', t(p)));
      thumb(newPage(nbId, p), 100, b.querySelector('canvas'), isDark()); return b;
    })));
  }
  function pagesSheet() {
    sheet(t('pages'), close => {
      const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { io.unobserve(e.target); thumb(pages[+e.target.dataset.i], 100, e.target.querySelector('canvas'), isDark()); } }));
      const grid = h('div.thumbs', pages.map((p, i) => {
        const b = h('button.thumb', { 'data-i': i, 'aria-current': i === idx ? 'page' : null, onclick: () => { close(); goPage(i); } }, h('canvas', { style: `aspect-ratio:${p.w}/${p.h}` }), h('span', num(i + 1)));
        io.observe(b); return b;
      }));
      const move = d => { const j = idx + d; if (j < 0 || j >= pages.length) return; [pages[idx], pages[j]] = [pages[j], pages[idx]]; idx = j; saveNb(); show(); close(); pagesSheet(); };
      const jump = h('input', { type: 'text', inputmode: 'numeric', enterkeyhint: 'go', autocomplete: 'off', maxlength: 5, 'aria-label': t('goTo'), placeholder: `${num(1)} – ${num(pages.length)}` });
      const leap = e => { e.preventDefault(); const n = parseInt(jump.value.replace(/[٠-٩]/g, d => d.charCodeAt(0) - 1632).replace(/[۰-۹]/g, d => d.charCodeAt(0) - 1776), 10); if (!(n >= 1 && n <= pages.length)) { jump.value = ''; return jump.focus(); } close(); goPage(n - 1); };
      setTimeout(() => grid.querySelector('[aria-current]')?.scrollIntoView({ block: 'center' }), 60);
      return [pages.length > 8 && h('form.jump', { onsubmit: leap }, h('span', t('goTo')), jump, h('button.btn', { type: 'submit' }, t('go'))), grid, h('h3', t('thisPage', { x: idx + 1 })),
        !page.pdf && !page.board && !PLANS.includes(page.paper) && seg(PAPERS.map(p => [p, t(p)]), page.paper, v => { page.paper = v; touch(); paint(); }, t('paper')),
        h('div.pair', h('button.btn', { disabled: idx === 0, onclick: () => move(-1) }, t('movePageEarlier')), h('button.btn', { disabled: idx === pages.length - 1, onclick: () => move(1) }, t('movePageLater'))),
        h('div.pair', h('button.btn', { onclick: () => { close(); addPage(); } }, t('addPage')),
          h('button.btn.danger', { disabled: pages.length === 1, onclick: () => { close(); confirmSheet(t('deletePageQ', { x: idx + 1 }), t('deletePage'), async () => {
            await flush(); const gone = page; pages.splice(idx, 1); idx = Math.min(idx, pages.length - 1); await saveNb([['del', 'pages', gone.id]]); goPage(idx);
          }); } }, t('deletePage')))];
    }, 'tall');
  }
  function moreSheet() {
    sheet(nb.name || t('untitled'), close => [
      row('mic', t('recordings'), () => { close(); recsSheet(); }),
      row('cards', t('cards'), () => { close(); go('cards/' + nbId); }),
      row('pdf', t('exportPdf'), async () => { close(); await flush(); exportNotebook(nb, pages); }),
      h('h3', t('touchTitle')), seg([[false, t('touchMove')], [true, t('touchWrite')]], !penOnly(), v => { prefs.finger = v; savePrefs(); }, t('touchTitle')), h('p.fine', t('touchBody')),
    ]);
  }

  // ---- audio
  const clock = s => `${num(Math.floor(s / 60))}:${new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en', { minimumIntegerDigits: 2 }).format(Math.floor(s % 60))}`;
  async function startRec() {
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { return toast(t('noMic'), 6000); }
    if (dead) return stream.getTracks().forEach(x => x.stop());
    const mr = new MediaRecorder(stream), r = { mr, stream, chunks: [], file: db.uid(), at: Date.now(), time: h('b', clock(0)) };
    rec = r; mr.ondataavailable = e => { if (e.data.size) r.chunks.push(e.data); };
    mr.onstop = async () => {
      clearInterval(r.tick); stream.getTracks().forEach(x => x.stop()); if (rec === r) rec = null; recBar.hidden = true;
      await saveRec(r); r.done?.(); if (!dead) toast(t('recSaved'), 1600);
    };
    mr.start(1000); r.tick = setInterval(() => { r.time.textContent = clock((Date.now() - r.at) / 1000); }, 500);
    recBar.replaceChildren(icon('mic'), h('i.wave', { 'aria-hidden': 'true' }), r.time, h('button.btn.small', { onclick: stopRec }, t('stop'))); recBar.hidden = false;
    if (!localStorage.getItem('recNote')) { localStorage.setItem('recNote', '1'); toast(t('recNote'), 6000); }
  }
  async function saveRec(r) {
    if (!r.chunks.length) return;
    const type = r.mr.mimeType || r.chunks[0].type, data = await new Blob(r.chunks, { type }).arrayBuffer(), entry = { file: r.file, at: r.at, dur: (Date.now() - r.at) / 1000 };
    nb.recs = [...(nb.recs || []).filter(x => x.file !== r.file), entry];
    try { await db.write([['put', 'files', { id: r.file, type, data }], ['put', 'notebooks', nb]]); } catch (e) { console.error(e); toast(t('saveFail'), 8000); }
  }
  const stopRec = () => rec && new Promise(res => { rec.done = res; rec.mr.state === 'inactive' ? res() : rec.mr.stop(); });
  function recsSheet() {
    const urls = [];
    const s = sheet(t('recordings'), close => (nb.recs || []).length ? nb.recs.map(r => {
      const au = h('audio', { controls: true, preload: 'metadata' }); db.get('files', r.file).then(f => { if (f) { au.src = URL.createObjectURL(new Blob([f.data], { type: f.type })); urls.push(au.src); } });
      return h('div.recording', h('div', h('strong', when(r.at)), h('small', clock(r.dur))), au, ib('trash', t('delete'), () => { close(); confirmSheet(t('delRecQ'), t('delete'), async () => { nb.recs = nb.recs.filter(x => x !== r); await db.write([['del', 'files', r.file], ['put', 'notebooks', nb]]); recsSheet(); }); }));
    }) : h('p.lead', t('noRecs')));
    s.el.addEventListener('close', () => urls.forEach(u => URL.revokeObjectURL(u)));
  }
  const onTheme = () => { options(); toolbar(); paint(); }; addEventListener('themechange', onTheme);

  toolbar(); show(); assets(); nb.at = idx;
  return async () => { dead = true; cancelAnimationFrame(glide); clearTimeout(wait.a); clearTimeout(wait.b); removeEventListener('themechange', onTheme); clearTimeout(hold); if (rec) await stopRec();
    if (nb.pdf || nb.kind) nb.thumb = await thumb(pages[0], 90).then(k => k.toDataURL('image/jpeg', 0.75)).catch(() => nb.thumb);
    clearTimeout(advance); ro.disconnect(); document.removeEventListener('visibilitychange', onHide); window.removeEventListener('pagehide', flush); dirty.add(page); await flush(); };
}
