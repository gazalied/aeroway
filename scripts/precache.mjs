// Precache emitted static assets for offline play. All requests and cache removal
// are kept within Aeroway's own service-worker scope (other Pages apps coexist).
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
async function paths(base, folder='') {
  const out=[];
  for (const entry of await readdir(join(base,folder), { withFileTypes:true })) {
    const path = folder ? folder + '/' + entry.name : entry.name;
    if (entry.isDirectory()) out.push(...await paths(base,path));
    else if (entry.name !== 'sw.js') out.push(path);
  }
  return out.sort();
}
const files = await paths('dist');
const hash = createHash('sha256');
for (const path of files) hash.update(path).update(await readFile(join('dist',path)));
const version = hash.digest('hex').slice(0,12);
const worker = `
const ROOT = new URL('./', self.registration.scope);
const PREFIX = 'aeroway-pages-' + ROOT.pathname + '-';
const CACHE = PREFIX + '${version}';
const CORE = ${JSON.stringify(['./', ...files.map(p=>'./'+p)])}.map(path=>new URL(path, ROOT).href);
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(CORE)));
  self.skipWaiting();
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith(PREFIX)&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method!=='GET' || url.origin!==ROOT.origin || !url.pathname.startsWith(ROOT.pathname)) return;
  if (event.request.mode==='navigate') {
    event.respondWith(fetch(event.request).catch(()=>caches.match(ROOT.href, {cacheName:CACHE})));
  } else {
    event.respondWith(caches.match(event.request,{cacheName:CACHE}).then(cached=>cached||fetch(event.request)));
  }
});
`;
await writeFile('dist/sw.js', worker);
console.log('Precached '+files.length+' assets, revision '+version);
