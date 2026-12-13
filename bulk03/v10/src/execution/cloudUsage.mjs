// Read-only account usage adapter. Limits and reset window must be verified externally.
export async function readCloudUsage({token,limits,start,end,now=Date.now(),fetchFn=fetch}={}){
 const unknown=reason=>({account:'ASSTRADES',usagePercent:null,measuredAt:null,reason});
 if(!token||!Number.isFinite(start)||!Number.isFinite(end)||start>=end||end>now||now-end>900000)return unknown('INVALID_WINDOW');
 const keys=['requests','rowsRead','rowsWritten'];
 if(!keys.every(k=>Number.isFinite(limits?.[k])&&limits[k]>0))return unknown('VERIFIED_LIMITS_REQUIRED');
 const account='0be91e3375cc677d3efbb96d8f97d4a5';
 const filter='datetime_geq:"'+new Date(start).toISOString()+'",datetime_lt:"'+new Date(end).toISOString()+'"';
 const query='{ viewer { accounts(filter:{accountTag:"'+account+'"}) { workersInvocationsAdaptive(limit:100,filter:{'+filter+'}) { sum { requests } } d1AnalyticsAdaptiveGroups(limit:100,filter:{'+filter+'}) { sum { rowsRead rowsWritten } } } } }';
 try{
 const r=await fetchFn('https://api.cloudflare.com/client/v4/graphql',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({query}),signal:AbortSignal.timeout(15000)});
 if(!r.ok)return unknown('ANALYTICS_HTTP');
 const j=await r.json(),a=j.data?.viewer?.accounts;
 if(j.errors?.length||a?.length!==1)return unknown('ANALYTICS_ERROR');
 const w=a[0].workersInvocationsAdaptive,d=a[0].d1AnalyticsAdaptiveGroups;
 if(!Array.isArray(w)||!Array.isArray(d)||!w.length||!d.length||w.length>=100||d.length>=100)return unknown('INCOMPLETE_ANALYTICS');
 const sum=(rows,k)=>{if(rows.some(x=>!Number.isFinite(x.sum?.[k])||x.sum[k]<0))throw Error('INVALID_METRIC');return rows.reduce((n,x)=>n+x.sum[k],0);};
 const usage={requests:sum(w,'requests'),rowsRead:sum(d,'rowsRead'),rowsWritten:sum(d,'rowsWritten')};
 const percentages=Object.fromEntries(keys.map(k=>[k,100*usage[k]/limits[k]]));
 return {account:'ASSTRADES',usage,percentages,observedPercent:Math.max(...Object.values(percentages)),usagePercent:null,measuredAt:null,reason:'PARTIAL_METRICS_ONLY',window:{start,end}};
 }catch{return unknown('ANALYTICS_UNAVAILABLE');}
}
