const enc=new TextEncoder();
const bytes=s=>enc.encode(s);
const concat=(...parts)=>{const a=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let i=0;for(const p of parts){a.set(p,i);i+=p.length;}return a;};
const decode=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));
const encode=a=>btoa(String.fromCharCode(...new Uint8Array(a))).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
async function derive(secret,salt,info,length){
 const k=await crypto.subtle.importKey('raw',secret,'HKDF',false,['deriveBits']);
 return new Uint8Array(await crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt,info},k,length*8));
}
export function workerWebPush(env,{fetchFn=fetch}={}){
 return async(subscription,payload,{TTL=120}={})=>{
 let stage='INVALID_PUSH_ENDPOINT';
 try {
 const endpoint=new URL(subscription.endpoint);
 if(endpoint.protocol!=='https:'||endpoint.username||endpoint.password||endpoint.port||endpoint.hash||endpoint.pathname==="/"||!['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com'].includes(endpoint.hostname))throw Error('INVALID_PUSH_ENDPOINT');
 if(subscription.expirationTime!=null && !(Number(subscription.expirationTime)>Date.now()))throw Error('PUSH_EXPIRED');
 stage='INVALID_PUSH_KEYS';
 const ua=decode(subscription.keys.p256dh),auth=decode(subscription.keys.auth),pub=decode(env.VAPID_PUBLIC_KEY.trim()),priv=decode(env.VAPID_PRIVATE_KEY.trim());
 if(ua.length!==65||auth.length!==16||pub.length!==65||priv.length!==32)throw Error('INVALID_PUSH_KEYS');
 const data=bytes(payload);if(data.length>3993)throw Error('PUSH_TOO_LARGE');
 const pair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
 const server=new Uint8Array(await crypto.subtle.exportKey('raw',pair.publicKey));
 const receiver=await crypto.subtle.importKey('raw',ua,{name:'ECDH',namedCurve:'P-256'},false,[]);
 stage='PUSH_ENCRYPTION';
 const shared=new Uint8Array(await crypto.subtle.deriveBits({name:'ECDH',public:receiver},pair.privateKey,256));
 const ikm=await derive(shared,auth,concat(bytes('WebPush: info\0'),ua,server),32);
 const salt=crypto.getRandomValues(new Uint8Array(16));
 const key=await derive(ikm,salt,bytes('Content-Encoding: aes128gcm\0'),16);
 const nonce=await derive(ikm,salt,bytes('Content-Encoding: nonce\0'),12);
 const aes=await crypto.subtle.importKey('raw',key,'AES-GCM',false,['encrypt']);
 const ciphertext=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce},aes,concat(data,new Uint8Array([2]))));
 const header=concat(salt,new Uint8Array([0,0,16,0,65]),server);
 stage='VAPID_PAIR_INVALID';
 const signing=await crypto.subtle.importKey('jwk',{kty:'EC',crv:'P-256',x:encode(pub.slice(1,33)),y:encode(pub.slice(33)),d:encode(priv),ext:true},{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
 const jwt=encode(bytes(JSON.stringify({typ:'JWT',alg:'ES256'})))+'.'+encode(bytes(JSON.stringify({aud:endpoint.origin,exp:Math.floor(Date.now()/1000)+3600,sub:'https://asstrades-ship-it.github.io/629/'})));
 const sig=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},signing,bytes(jwt));
 const verifier=await crypto.subtle.importKey('raw',pub,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
 if(!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},verifier,sig,bytes(jwt)))throw Error(stage);
 stage='PUSH_NETWORK';
 const r=await fetchFn(endpoint.href,{method:'POST',redirect:'manual',headers:{Authorization:'vapid t='+jwt+'.'+encode(sig)+', k='+encode(pub),'Content-Encoding':'aes128gcm','Content-Type':'application/octet-stream',TTL:String(Math.max(0,Math.min(3600,Number(TTL)||120)))},body:concat(header,ciphertext),signal:AbortSignal.timeout(15000)});
 // workerd rejects redirect: error before dispatch. Never follow a provider redirect.
 if(r.status>=300 && r.status<400)throw Error('PUSH_REDIRECT');
 if(!r.ok)throw Object.assign(Error('PUSH_HTTP_'+r.status),{statusCode:r.status});
 }catch(e){
  if(stage==='PUSH_NETWORK' && Number.isInteger(e.statusCode) && e.statusCode>=400 && e.statusCode<=599)
   throw Object.assign(Error('PUSH_HTTP_'+e.statusCode),{statusCode:e.statusCode});
  if(stage==='PUSH_NETWORK' && ['AbortError','TimeoutError'].includes(e.name))throw Error('PUSH_TIMEOUT');
  throw Error(['PUSH_EXPIRED','PUSH_TOO_LARGE','PUSH_REDIRECT'].includes(e.message)?e.message:stage);
 }
 };
}
