// Service-worker update marker: 629-ALERT-CONTROLS-2026.12.23. No CacheStorage page cache is used.
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
importScripts('./v12-alert-store.js');

self.addEventListener('push', event => {
  let data = {};

  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {
      body: event.data ? event.data.text() : ''
    };
  }

  const title = data.title || 'BTC EMA 9/21 Alert';

  const options = {
    body: data.body || 'New BTC signal received',
    icon: './icon-192.png',
    badge: './icon-192.png',
    tag: data.tag || 'btc-ema-alert',
    renotify: true,
    data: {
      url: data.data?.url || './'
    }
  };

  event.waitUntil(
    (async()=>{try{await V12Alerts.record({title,body:options.body,url:options.data.url,tag:options.tag,time:Date.now(),read:false});}catch{} await self.registration.showNotification(title,options);})()
  );
});

self.addEventListener('notificationclick', event => {
 event.notification.close();
 const scope=new URL(self.registration.scope);
 let target=scope;
 try {const u=new URL(event.notification.data?.url||'./',scope);if(u.origin===scope.origin&&u.pathname===scope.pathname)target=u;}catch{}
 event.waitUntil((async()=>{
 try{if((await V12Alerts.settings()).openChart===false)return;}catch{}
 for(const client of await clients.matchAll({type:'window',includeUncontrolled:true})){
 const u=new URL(client.url);
 if(u.origin===scope.origin&&(u.pathname===scope.pathname||u.pathname===scope.pathname+'index.html')){
 if(client.url===target.href)return client.focus();
 try{const updated=await client.navigate(target.href);if(updated)return updated.focus();}catch{}
 }}
 return clients.openWindow(target.href);
 })());
});
