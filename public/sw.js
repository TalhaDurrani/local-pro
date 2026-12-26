// Push-only worker: deliberately no fetch interception and no cache of authenticated/private data.
self.addEventListener("install",()=>self.skipWaiting());
self.addEventListener("activate",event=>event.waitUntil(self.clients.claim()));
self.addEventListener("push",event=>{
  let data={};
  try{data=event.data?.json()||{};}catch{}
  const tag=typeof data.tag==="string"&&/^prolocal-[0-9a-f-]{36}$/.test(data.tag)?data.tag:"prolocal-update";
  const body=typeof data.body==="string"?data.body.slice(0,160):"You have a new account update.";
  event.waitUntil(self.registration.showNotification("ProLocal",{body,tag,icon:"/pwa-icon-192.png",badge:"/pwa-icon-192.png",data:{url:"/dashboard#bookings"},renotify:false}));
});
self.addEventListener("notificationclick",event=>{
  event.notification.close();
  event.waitUntil((async()=>{
    const path="/dashboard#bookings",target=new URL(path,self.location.origin).href;
    const clients=await self.clients.matchAll({type:"window",includeUncontrolled:true});
    const existing=clients.find(client=>new URL(client.url).origin===self.location.origin);
    if(existing){await existing.navigate(target);await existing.focus();return;}
    await self.clients.openWindow(target);
  })());
});
