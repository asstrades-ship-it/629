import {backgroundStore} from '../github/backgroundStore.mjs';
import {notificationChannels} from '../github/backgroundSettings.mjs';
import {deliveryApi} from '../github/deliveryApi.mjs';
import {snapshotApi} from '../github/snapshotApi.mjs';
import {pushSubscriptionApi} from '../github/pushSubscriptionApi.mjs';
import {backgroundControlApi} from '../github/backgroundControlApi.mjs';
import {executePortableScanner} from '../github/portableScanner.mjs';
export default {async fetch(request,env){
 const path=new URL(request.url).pathname;
 if(path==='/background/control'&&request.method==='GET')return new Response("<!doctype html><html lang=\"en\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>ASSTRADES Background</title><style>body{font:16px system-ui;background:#111827;color:#eee;padding:20px;max-width:480px;margin:auto}input,select,button{box-sizing:border-box;width:100%;padding:12px;margin:8px 0}pre{white-space:pre-wrap}</style><h2>ASSTRADES Background Control</h2><p>Research only. Live delivery and orders OFF.</p><label>Control token<input id=\"token\" type=\"password\" autocomplete=\"off\"></label><label>Provider<select id=\"provider\"><option>GITHUB</option><option>CLOUD</option></select></label><label>Interval<select id=\"tf\"><option>5m</option><option selected>15m</option></select></label><button id=\"read\">Read status</button><button id=\"start\" disabled>START</button><button id=\"stop\" disabled>STOP</button><pre id=\"out\">Not connected</pre><script>const g=id=>document.getElementById(id);let busy=false;async function call(mode){if(busy)return;busy=true;g('start').disabled=g('stop').disabled=true;try{const r=await fetch('/background/settings',{method:mode?'POST':'GET',headers:{Authorization:'Bearer '+g('token').value,'Content-Type':'application/json'},body:mode?JSON.stringify({mode,tf:g('tf').value}):undefined,cache:'no-store'});const d=await r.json();if(!r.ok||!d.ok)throw Error('HTTP '+r.status);g('tf').value=d.settings.tf;g('out').textContent=JSON.stringify(d.settings,null,2);g('start').disabled=g('stop').disabled=false;}catch(e){g('out').textContent=e.message;}finally{busy=false;}}g('read').onclick=()=>call();g('start').onclick=()=>call(g('provider').value+'_ACTIVE');g('stop').onclick=()=>call('STOP');g('token').oninput=()=>{g('start').disabled=g('stop').disabled=true;};</script></html>",{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'"}});
 if(path==='/background/push-subscription'||path==='/background/push-subscription/transport')return pushSubscriptionApi(request,env);
if(path==='/background/snapshot')return snapshotApi(request,env);
if(path==='/background/delivery/claim'||path==='/background/delivery/finish')return deliveryApi(request,env);
if(path.startsWith('/background/')){const origin=request.headers.get('Origin');const headers={'Access-Control-Allow-Origin':'https://asstrades-ship-it.github.io','Access-Control-Allow-Methods':'GET, POST, DELETE, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type','Vary':'Origin'};if(request.method==='OPTIONS')return new Response(null,{status:204,headers});const r=await backgroundControlApi(request,env);if(origin==='https://asstrades-ship-it.github.io'){const h=new Headers(r.headers);for(const [k,v] of Object.entries(headers))h.set(k,v);return new Response(r.body,{status:r.status,headers:h});}return r;}
 if(path==='/control'&&request.method==='GET')return new Response("<!doctype html><html><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>ASSTRADES V10 Research Control</title><style>body{font:16px system-ui;background:#111827;color:#eee;padding:20px}input,button{box-sizing:border-box;width:100%;padding:14px;margin:8px 0}pre{white-space:pre-wrap;overflow-wrap:anywhere}</style><h2>V10 Research Control</h2><p>BTCUSD · 15m · S01 · One-shot test only. Telegram and orders OFF.</p><label>Control token<input id=\"token\" type=\"password\" autocomplete=\"off\"></label><button id=\"scan\">Test research scan</button><pre id=\"out\"></pre><script>document.getElementById('scan').onclick=async()=>{const b=document.getElementById('scan'),t=document.getElementById('token'),o=document.getElementById('out');b.disabled=true;try{const token=t.value;t.value='';const r=await fetch('/research/scan',{method:'POST',headers:{Authorization:'Bearer '+token},cache:'no-store'});o.textContent='HTTP '+r.status+'\\n'+await r.text()}catch(e){o.textContent=e.message}finally{b.disabled=false}};</script></html>",{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'"}});
  if (path === "/" || path === "/health") {
    let scanner="NOT_CONFIGURED",telegram=false,mobile=false;
    if(env.CONTROL_DB?.prepare){
      try {
        const store=backgroundStore(env.CONTROL_DB),settings=await store.read();
        scanner=settings.mode;
        // Channel lookup failures must not hide scheduler ownership.
        const prefs=await store.readNotifications().catch(()=>null);
        if(prefs){
        const channels=notificationChannels(settings,prefs,scanner==="CLOUD_ACTIVE"?"CLOUD":"GITHUB");
        telegram=channels.telegram;
        mobile=channels.mobile;
        }
      } catch {scanner="UNAVAILABLE";}
    }
    return Response.json({app:"629",account:"ASSTRADES",status:"ONLINE",scanner,
      cloudReady:env.CLOUD_SCAN_READY==="true",deliveryReady:env.CLOUD_DELIVERY_READY==="true",
      researchOnly:true,telegram,mobile,autoOrders:false,portableScanner:true},{headers:{"Cache-Control":"no-store"}});
  }
 if(path!=='/research/scan'||request.method!=='POST')return new Response('Not found',{status:404});
 if(!env.CONTROL_TOKEN||env.CONTROL_TOKEN.length<32||request.headers.get('Authorization')!=='Bearer '+env.CONTROL_TOKEN)return new Response('Unauthorized',{status:401});
 const r=await executePortableScanner({env:{REQUESTED_MODE:'GITHUB_ACTIVE',DRY_RUN:'false',INDEPENDENT_RESEARCH:'true',ACCOUNT_ISOLATION_ID:'ASSTRADES',TELEGRAM_LIVE:'false',AUTO_ORDERS:'false',SCAN_MARKETS:'BTCUSD,ETHUSD',SCAN_TIMEFRAMES:'15m',SCAN_STRATEGIES:'S01'}});
 return Response.json(r,{status:r.ok?200:503,headers:{'Cache-Control':'no-store'}});
}};