const CACHE_NAME = "portafoglio-pro-shell-v2";
const APP_SHELL = ["./","./index.html","./manifest.webmanifest","./icon-180.png","./icon-192.png","./icon-512.png"];
self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(c=>c.addAll(APP_SHELL)).then(()=>self.skipWaiting()));
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE_NAME).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});
self.addEventListener("fetch", event => {
  const req=event.request, url=new URL(req.url);
  if(req.method!=="GET" || url.origin!==self.location.origin) return;
  if(req.mode==="navigate"){
    event.respondWith(fetch(req).then(res=>{const copy=res.clone();caches.open(CACHE_NAME).then(c=>c.put("./index.html",copy));return res;}).catch(()=>caches.match("./index.html")));
  } else event.respondWith(caches.match(req).then(c=>c||fetch(req)));
});
self.addEventListener("push", event => {
  let data={title:"Portafoglio Pro",body:"Hai un nuovo avviso di mercato.",url:"/"};
  try { if(event.data) data={...data,...event.data.json()}; } catch(e) {}
  event.waitUntil(self.registration.showNotification(data.title,{
    body:data.body, icon:"./icon-192.png", badge:"./icon-180.png",
    tag:data.tag || "portafoglio-pro-alert", renotify:false,
    data:{url:data.url || "/"}
  }));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  const target=new URL(event.notification.data?.url || "/", self.location.origin).href;
  event.waitUntil(clients.matchAll({type:"window",includeUncontrolled:true}).then(list=>{
    for(const c of list){if("focus" in c){c.navigate(target);return c.focus();}}
    return clients.openWindow(target);
  }));
});
