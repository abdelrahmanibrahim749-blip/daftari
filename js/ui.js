import { t } from './i18n.js';
/** h('div.class', {attrs,onclick}, ...children). Text is always inserted as text, never HTML. */
export function h(sel, props, ...kids) {
  if (props instanceof Node || typeof props !== 'object' || Array.isArray(props) || props === null) { kids.unshift(props); props = {}; }
  const [tag, ...cls] = sel.split('.');
  const el = document.createElement(tag || 'div');
  if (cls.length) el.className = cls.join(' ');
  if (tag === 'button') el.type = 'button';
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (/^on/i.test(k)) { if (typeof v === 'function') el.addEventListener(k.slice(2), v); }
    else if (k === 'style') el.style.cssText = v;
    else if (k === 'value' || k === 'checked') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(Infinity).filter(x => x != null && x !== false));
  return el;
}
const P = {
  back: 'M15 5l-7 7 7 7', next: 'M9 5l7 7-7 7', plus: 'M12 5v14M5 12h14', close: 'M6 6l12 12M18 6L6 18',
  undo: 'M9 7L4 12l5 5M4 12h10a6 6 0 0 1 0 12', redo: 'M15 7l5 5-5 5M20 12H10a6 6 0 0 0 0 12',
  more: 'M5 12h.01M12 12h.01M19 12h.01', gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5',
  pen: 'M4 20l1.2-4.6L16 4.6a2 2 0 0 1 2.8 0l.6.6a2 2 0 0 1 0 2.8L8.600 18.800zM14 6.600l3.400 3.400',
  hl: 'M9 15l-3-3 9-8 5 5-8 9zM6 12l-1 5 2 2 5-1M3 21h9', eraser: 'M8 20l-4.500-4.500a1.500 1.500 0 0 1 0-2.100L13 4l7 7-9 9zM9 8.500l7 7M8 20h12',
  tape: 'M3 8h18v8H3zM7 8v8M17 8v8', hand: 'M12 3v18M3 12h18M12 3l-2.500 2.500M12 3l2.500 2.500M12 21l-2.500-2.500M12 21l2.500-2.500M3 12l2.500-2.500M3 12l2.500 2.500M21 12l-2.500-2.500M21 12l-2.500 2.500',
  zoom: 'M10.500 17a6.500 6.500 0 1 0 0-13 6.500 6.500 0 0 0 0 13zM15.500 15.500L20 20M7.500 10.500h6M10.500 7.500v6',
  text: 'M5 6V4h14v2M12 4v16M9 20h6', photo: 'M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 4M15 9h.01', sticker: 'M12 3l2.700 5.700 6.300.800-4.600 4.300 1.200 6.200L12 17l-5.600 3 1.200-6.200L3 9.500l6.300-.800z',
  menu: 'M4 7h16M4 12h11M4 17h16', search: 'M10.500 17a6.500 6.500 0 1 0 0-13 6.500 6.500 0 0 0 0 13zM15.500 15.500L20 20', grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z', addpage: 'M6 3h8l4 4v14H6zM12 10v7M8.500 13.500h7', mic: 'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM6 11a6 6 0 0 0 12 0M12 17v4', board: 'M3 5h18v12H3zM8 21l2-4M16 21l-2-4M7 13c2-5 4 2 6-2s3-1 4 0', cal: 'M4 6h16v14H4zM4 10.500h16M8 3.500v4M16 3.500v4', book: 'M6 3h13v18H6zM9.500 3v18M6 7H4M6 12H4M6 17H4', copy: 'M8 8h12v12H8zM16 8V4H4v12h4', lasso: 'M12 4c5 0 8.500 2.200 8.500 5.500S17 15 12 15s-8.500-2.200-8.500-5.500S7 4 12 4zM8 14.500c-2 1-2 3.500 0 3.500s2 2.500 0 3',
  folder: 'M3 6h6l2 2h10v11H3z', pdf: 'M6 3h8l5 5v13H6zM14 3v5h5M9 13h7M9 17h5', cards: 'M7 4h13v12H7zM4 8v12h13', trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
  share: 'M12 15V3M8 7l4-4 4 4M5 12v8h14v-8', enter: 'M19 5v7H6M10 8l-4 4 4 4', check: 'M5 13l4.500 4.500L19 7',
};
export function icon(name, flip) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  s.setAttribute('class', 'i' + (flip ? ' flip' : '') + (name === 'more' ? ' fat' : ''));
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', P[name]);
  if (name === 'undo' || name === 'redo') p.setAttribute('transform', 'translate(0 -3.500)');
  s.append(p); return s;
}
const mq = matchMedia('(prefers-color-scheme: dark)');
export const theme = () => localStorage.getItem('theme') || 'auto';
export const isDark = () => document.documentElement.dataset.theme === 'dark';
export function applyTheme(v) {
  if (v) localStorage.setItem('theme', v);
  const dark = theme() === 'dark' || (theme() === 'auto' && mq.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]').content = dark ? '#17181B' : '#F4F4F6';
  dispatchEvent(new Event('themechange'));
}
mq.addEventListener('change', () => applyTheme());
export const ib = (name, label, onclick, extra = {}) => h('button.ib', { 'aria-label': label, title: label, onclick, ...extra }, icon(name, name === 'back' || name === 'next'));

export function sheet(title, build, cls = '') {
  const d = h('dialog.sheet' + (cls && '.' + cls), { 'aria-label': title });
  const close = () => { if (d.open) d.close(); };
  d.append(h('div.sheet-head', h('h2', title), ib('close', t('close'), close)), h('div.sheet-body', build(close)));
  d.addEventListener('click', e => { if (e.target === d) close(); });
  d.addEventListener('close', () => d.remove());
  document.body.append(d); d.showModal();
  return { el: d, close };
}
export const row = (ic, label, onclick, cls = '') => h('button.row' + (cls && '.' + cls), { onclick }, icon(ic), h('span', label));
export function confirmSheet(text, action, onyes) {
  sheet(action, close => [h('p.lead', text), h('div.pair', h('button.btn', { onclick: close }, t('cancel')), h('button.btn.danger', { onclick: () => { close(); onyes(); } }, action))]);
}
let tt;
export function toast(msg, ms = 3200) {
  const el = document.getElementById('toast');
  el.textContent = msg; el.classList.add('on'); clearTimeout(tt);
  if (ms) tt = setTimeout(() => el.classList.remove('on'), ms);
}
export const untoast = () => document.getElementById('toast').classList.remove('on');
export function pick(accept) {
  return new Promise(res => {
    const i = h('input', { type: 'file', accept, style: 'display:none' });
    i.onchange = () => { res(i.files[0]); i.remove(); };
    i.addEventListener('cancel', () => { res(null); i.remove(); });
    document.body.append(i); i.click();
  });
}
/** iOS only opens the share menu straight after a tap, so finished files wait behind a button. */
export function offerFile(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  sheet(t('ready'), close => [h('p.lead.file', { dir: 'auto' }, name), h('button.btn.main', {
    onclick: async () => {
      if (navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file] }); close(); return; } catch (e) { if (e.name === 'AbortError') return; }
      }
      const a = h('a', { href: URL.createObjectURL(blob), download: name });
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); close();
    },
  }, icon('share'), t('share'))]);
}
export const safeName = s => s.replace(/[\\/:*?"<>|\n]+/g, ' ').trim().slice(0, 60) || 'Daftari';
export function seg(options, value, onchange, label) {
  const el = h('div.seg', { role: 'group', 'aria-label': label });
  const draw = () => el.replaceChildren(...options.map(([v, l]) => h('button', { 'aria-pressed': String(v === value), onclick: () => { value = v; draw(); onchange(v); } }, l)));
  draw(); return el;
}
