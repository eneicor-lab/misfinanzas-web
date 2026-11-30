/* Cache only public help resources. Never intercept authentication or financial requests. */
const CACHE='mf-help-2.7.6',FILES=['help-offline.html','help-offline.js','help-content.js','help-center.js','integrated.css','brand-icon.png'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(FILES))));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('mf-help-')&&k!==CACHE).map(k=>caches.delete(k))))));
self.addEventListener('fetch',event=>{const url=new URL(event.request.url),base=new URL('./',self.location.href);if(event.request.method!=='GET'||url.origin!==base.origin||!FILES.some(f=>url.pathname===base.pathname+f))return;event.respondWith(fetch(event.request).then(response=>{if(response.ok){const copy=response.clone();void caches.open(CACHE).then(cache=>cache.put(event.request,copy));}return response;}).catch(()=>caches.match(event.request,{ignoreSearch:true})));});
