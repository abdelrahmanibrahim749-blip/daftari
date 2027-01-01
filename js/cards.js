import * as db from './db.js';
import { t, count, num } from './i18n.js';
import { h, ib, icon, sheet, confirmSheet } from './ui.js';

// Each correct answer moves a card one box up, so it returns after a longer gap.
const DAYS = [0, 1, 3, 7, 16, 35];
export const due = c => c.due <= Date.now();
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

export async function cardsView(root, nbId, go) {
  const nb = nbId && await db.get('notebooks', nbId);
  if (nbId && !nb) return go('');
  const load = async () => (nbId ? await db.byNb('cards', nbId) : ((await db.all('cards')).filter(c => ok.has(c.nb)))).sort((a, b) => b.created - a.created);
  const ok = new Set((await db.all('notebooks')).filter(n => !n.trash).map(n => n.id));
  const back = () => nbId ? list() : go('');
  const head = (title, onback) => h('header.bar', ib('back', t('back'), onback), h('h1', { dir: /\p{L}/u.test(title) ? 'auto' : null }, title));

  async function list() {
    const cards = await load(), ready = cards.filter(due);
    root.replaceChildren(h('div.cards', head(nb.name || t('untitled'), () => go('n/' + nbId)),
      h('main.card-list', cards.length ? [
        h('p.tally', count('card', cards.length)),
        h('div.pair', ready.length > 0 && h('button.btn.main', { onclick: () => study(ready, true) }, `${t('review')} (${num(ready.length)})`), h('button.btn', { onclick: () => study(cards, false) }, t('practice'))),
        h('ul', cards.map(c => h('li', h('button.qa', { onclick: () => edit(c) }, h('strong', { dir: 'auto' }, c.front), h('span', { dir: 'auto' }, c.back)))))]
        : h('div.empty', h('div.stack', { 'aria-hidden': 'true' }), h('h2', t('noCards')), h('p', t('noCardsBody')))),
      h('footer.make', h('button.btn.main', { onclick: () => edit() }, icon('plus'), t('addCard')))));
  }
  function edit(c) {
    const f = h('textarea', { rows: 2, dir: 'auto', value: c?.front || '' }), b = h('textarea', { rows: 3, dir: 'auto', value: c?.back || '' });
    sheet(t(c ? 'editCard' : 'addCard'), close => h('form', { onsubmit: async e => {
      e.preventDefault(); if (!f.value.trim()) return f.focus(); if (!b.value.trim()) return b.focus();
      await db.put('cards', { id: db.uid(), nb: nbId, box: 0, due: 0, created: Date.now(), ...c, front: f.value.trim(), back: b.value.trim() });
      list(); if (c) return close(); f.value = b.value = ''; f.focus();
    } }, h('label.field', h('span', t('front')), f), h('label.field', h('span', t('backSide')), b), h('div.pair',
      c && h('button.btn.danger', { onclick: () => { close(); confirmSheet(t('deleteCardQ'), t('delete'), async () => { await db.del('cards', c.id); list(); }); } }, t('delete')),
      h('button.btn.main', { type: 'submit' }, t(c ? 'save' : 'addCard')))));
    f.focus();
  }
  function study(cards, graded) {
    const queue = shuffle([...cards]), total = queue.length, missed = new Set(); let done = 0;
    const next = () => {
      const c = queue[0]; if (!c) return finish();
      const card = h('div.flash', h('small', t('front')), h('p', { dir: 'auto' }, c.front)), foot = h('footer.make');
      const answer = async knew => {
        queue.shift();
        if (!knew) { missed.add(c.id); queue.splice(Math.min(3, queue.length), 0, c); } else done++;
        if (graded && !(knew && missed.has(c.id))) {
          c.box = knew ? Math.min(c.box + 1, DAYS.length - 1) : 0; const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + DAYS[c.box]);
          c.due = knew ? d.getTime() : 0; await db.put('cards', c);
        } else if (graded) { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + 1); c.box = 1; c.due = d.getTime(); await db.put('cards', c); }
        next();
      };
      const reveal = () => {
        if (card.classList.contains('open')) return; card.classList.add('open'); card.append(h('hr'), h('small', t('backSide')), h('p.ans', { dir: 'auto' }, c.back));
        foot.replaceChildren(h('button.btn', { onclick: () => answer(false) }, t('again')), h('button.btn.main', { onclick: () => answer(true) }, icon('check'), t('knew')));
      };
      card.addEventListener('click', reveal); foot.append(h('button.btn.main', { onclick: reveal }, t('showAnswer')));
      root.replaceChildren(h('div.cards.studying', head(`${num(done)} / ${num(total)}`, back), h('progress', { max: total, value: done, 'aria-label': t('cards') }), h('main.study', card), foot));
    };
    const finish = () => root.replaceChildren(h('div.cards', head(t('cards'), back), h('main.study', h('div.empty', h('div.stack.won', { 'aria-hidden': 'true' }, icon('check')), h('h2', t('done')), h('p', t('doneBody', { x: total - missed.size, y: total })))), h('footer.make', h('button.btn.main', { onclick: back }, t('back')))));
    next();
  }
  if (nbId) return list();
  const ready = (await load()).filter(due); ready.length ? study(ready, true) : go('');
}
