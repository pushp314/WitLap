const cacheName='witlap-__BUILD__', shell=/*SHELL*/[]
// Upgrade on the next navigation, even with a second tab open. Keep the previous
// hashed chunks available for the PDF button on pages still using the old JS.
const previous=async()=> (await caches.keys()).filter(n=>/^witlap-[a-f0-9]{16}$/.test(n)&&n!==cacheName)
self.addEventListener('install', event=>event.waitUntil((async()=>{
 const cache=await caches.open(cacheName)
 await cache.addAll(shell.map(f=>new Request(f,{cache:'reload'})))
 await self.skipWaiting()
})()))
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const k of (await previous()).slice(0,-1))await caches.delete(k)
 await self.clients.claim()
})()))
self.addEventListener('fetch',event=>{
 const r=event.request, url=new URL(r.url)
 if(r.method!=='GET'||url.origin!==location.origin||r.cache==='no-store')return
 if(url.pathname.startsWith('/auth/')||url.pathname.startsWith('/rest/'))return
 const p=url.searchParams
 if(p.has('code')||p.has('error')||p.has('error_code')||p.has('sb_flow_id')||p.has('access_token')||p.has('refresh_token'))return
 const path=url.pathname==='/'?'/index.html':url.pathname
 if(shell.includes(path)){
  event.respondWith(caches.open(cacheName).then(async c=>(await c.match(path))||fetch(r)))
 }else if(path.startsWith('/assets/')){
  event.respondWith((async()=>{
   for(const k of await previous()){
    const prior=await (await caches.open(k)).match(path)
    if(prior)return prior
   }
   return fetch(r)
  })())
 }
})
