export async function setCloudCron({enabled,token,fetchFn=fetch}={}){
 if(typeof enabled!=='boolean'||typeof token!=='string'||token.length<32)throw Error('INVALID_CONTROL');
 const response=await fetchFn('https://delta-monitor-pro-v10.asstrades.workers.dev/background/cron',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({enabled}),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)});
 const result=await response.json();
 if(!response.ok||result.ok!==true||result.configured!==enabled)throw Error('CRON_NOT_VERIFIED');
 return {configured:enabled,propagationPending:result.propagationPending===true};
}
