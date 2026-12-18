import {validateSharedSnapshot} from './sharedAlertSnapshot.mjs';
export async function publishSnapshot({baseUrl,token,snapshot,fetchFn=fetch,nowMs=Date.now()}){
 const url=new URL(baseUrl);
 if(url.protocol!=='https:'||url.username||url.password||typeof token!=='string'||token.length<32)throw Error('INVALID_CONTROL_CONFIG');
 if(!['BTCUSD','ETHUSD'].includes(snapshot?.market)||!['5m','15m'].includes(snapshot.tf)||!validateSharedSnapshot(snapshot,{market:snapshot.market,tf:snapshot.tf,nowMs}))throw Error('INVALID_SNAPSHOT');
 const r=await fetchFn(new URL('/background/snapshot',url),{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(snapshot),signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw Error('PUBLISH_HTTP_'+r.status);
 const d=await r.json();if(d.ok!==true)throw Error('PUBLISH_REJECTED');return d;
}
