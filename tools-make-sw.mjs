// Run "node tools-make-sw.mjs" after changing any file: it rebuilds sw.js so installed copies update.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const walk = d => readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]);
const files = walk('.').map(f => f.slice(2)).filter(f => !/^(sw\.js|tools-|\.)|LICENSE/.test(f)).sort();
const v = createHash('sha256'); for (const f of files) v.update(f).update(readFileSync(f));
writeFileSync('sw.js', `const CACHE = 'daftari-${v.digest('hex').slice(0, 12)}';
const FILES = ${JSON.stringify(['./', ...files])};
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('daftari-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
`);
console.log(files.length, 'files');
