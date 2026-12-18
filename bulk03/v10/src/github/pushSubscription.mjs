export async function registerMobilePush({publicKey,save,nav=globalThis.navigator,notification=globalThis.Notification}={}){
 if(typeof save!=='function'||typeof publicKey!=='string'||!/^[A-Za-z0-9_-]+$/.test(publicKey))throw Error('PUSH_CONFIG_REQUIRED');
 if(!nav?.serviceWorker||!notification)throw Error('PUSH_UNSUPPORTED');
 const ua=typeof nav?.userAgent==='string'?nav.userAgent:'';
 if(ua&&!/Android/i.test(ua))throw Error('PUSH_ANDROID_ONLY');
 const raw=atob(publicKey.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(publicKey.length/4)*4,'='));
 const key=Uint8Array.from(raw,c=>c.charCodeAt(0));
 if(key.length!==65||key[0]!==4)throw Error('INVALID_VAPID_KEY');
 if(await notification.requestPermission()!=='granted')throw Error('PERMISSION_DENIED');
 const reg=await nav.serviceWorker.ready;
 if(!reg.pushManager)throw Error('PUSH_UNSUPPORTED');
 let sub=await reg.pushManager.getSubscription();
 if(sub){
 const old=sub.options?.applicationServerKey;
 if(!old||new Uint8Array(old).length!==key.length||!new Uint8Array(old).every((v,i)=>v===key[i]))throw Error('EXISTING_SUBSCRIPTION_KEY_MISMATCH');
 }else sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
 await save({account:'ASSTRADES',subscription:sub.toJSON()});
 return {registered:true,account:'ASSTRADES'};
}
