const prefix = 'synapse-shell-'
const cacheName = prefix + version

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache =>
    cache.addAll(shell.map(url => new Request(url, {cache:'reload'})))))
})

self.addEventListener('message', event => {
  if (event.data !== 'apply' || !event.source) return
  event.waitUntil((async()=>{
    const tabs = await self.clients.matchAll({type:'window',includeUncontrolled:true})
    if (tabs.some(tab => tab.id !== event.source.id)) {
      event.source.postMessage('close-other-tabs')
      return
    }
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', event => {
  event.waitUntil((async()=>{
    await self.clients.claim()
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key)
    }
  })())
})

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== location.origin) return
  const path = url.pathname === '/' ? '/index.html' : url.pathname
  if (!shell.includes(path)) return
  event.respondWith(caches.open(cacheName).then(cache => cache.match(path))
    .then(file => file || Response.error()))
})
