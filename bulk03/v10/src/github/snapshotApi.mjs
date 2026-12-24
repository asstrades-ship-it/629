import {MARKETS} from '../core/constants.mjs';
import {enqueue} from './telegramOutbox.mjs';
export async function snapshotApi(request,env,provider='GITHUB',expectedGeneration,report){
 if(!['GITHUB','CLOUD'].includes(provider))return Response.json({ok:false},{status:400});
 const url=new URL(request.url),origin=request.headers.get('Origin'),allowed='https://asstrades-ship-it.github.io';
 const headers={'Cache-Control':'no-store','Vary':'Origin'};
 if(origin===allowed)headers['Access-Control-Allow-Origin']=allowed;
 const json=(body,status=200)=>Response.json(body,{status,headers});
 if(origin&&origin!==allowed)return json({ok:false},403);
 if(!env.CONTROL_DB)return json({ok:false},503);
 const db=env.CONTROL_DB;
 try{
 if(request.method==='GET'){
 const tf=url.searchParams.get('tf'),market=url.searchParams.get('market')??'BTCUSD';
 if(!MARKETS.includes(market))return json({ok:false},400);
 if(!['5m','15m'].includes(tf))return json({ok:false},400);
 const checkpoint=url.searchParams.get('checkpoint')==='1';
 if(checkpoint&&(env.HYBRID_FREE_MODE!=='true'||typeof env.CONTROL_TOKEN!=='string'||env.CONTROL_TOKEN.length<32||request.headers.get('Authorization')!=='Bearer '+env.CONTROL_TOKEN))return json({ok:false},401);
 const row=await db.prepare("SELECT payload FROM v10_latest_snapshot WHERE account='ASSTRADES' AND market=? AND tf=?"+(checkpoint?'':' AND generated_at>=?')).bind(market,tf,...(checkpoint?[]:[Date.now()-900000])).first();
 const stored=row?JSON.parse(row.payload):null;
      if(stored?.account!=='ASSTRADES'||stored.market!==market||stored.tf!==tf||
         stored.autoOrders!==false||stored.researchOnly!==true||stored.liveDelivery!==false)
        return json({ok:false,error:'WAIT_DATA'},404);
      return json(stored);
 }
 if(request.method!=='POST')return json({ok:false},405);
 if(typeof env.CONTROL_TOKEN!=='string'||env.CONTROL_TOKEN.length<32||request.headers.get('Authorization')!=='Bearer '+env.CONTROL_TOKEN)return json({ok:false},401);
 if(env.HYBRID_FREE_MODE==='true'&&provider==='GITHUB'){
  const header=request.headers.get('X-Expected-Generation');
  if(header==='null')expectedGeneration=null;
  else if(header&&/^\d+$/.test(header)&&Number.isSafeInteger(Number(header)))expectedGeneration=Number(header);
  else return json({ok:false,error:'CHECKPOINT_REQUIRED'},400);
 }
 const raw=await request.text();if(raw.length>200000)return json({ok:false},413);
 const s=JSON.parse(raw),now=Date.now(),span={'5m':300000,'15m':900000}[s.tf];
 if(s.version!==1||s.account!=='ASSTRADES'||!MARKETS.includes(s.market)||!span||s.researchOnly!==true||s.autoOrders!==false||s.liveDelivery!==false||!Number.isFinite(s.price)||!Number.isInteger(s.candleTs)||s.candleTs%span!==0||s.candleTs+span>now||now-s.candleTs>span*3||!Number.isInteger(s.generatedAt)||s.generatedAt>now||now-s.generatedAt>900000)return json({ok:false,error:'INVALID_SNAPSHOT'},400);
 const fields=['version','account','market','tf','candleTs','generatedAt','price','marketZone','signal','plans','ranges','changes','summary','mtfSummary','chart','researchOnly','autoOrders','liveDelivery'];
 if(s.fastCloses)fields.push('fastCloses','alertState','entryFrame','entryChecks','entryStrategies','researchPlan','finalDecision','directionCheckpoint','missedEntry');
 // Reject concurrent scans that calculated overlapping events from the same checkpoint.
 const guard=expectedGeneration===undefined?'':` AND (SELECT generated_at FROM v10_latest_snapshot WHERE account='ASSTRADES' AND market=? AND tf=?) IS ?`;
 const args=expectedGeneration===undefined?[]:[s.market,s.tf,expectedGeneration];
 const payload=JSON.stringify(Object.fromEntries(fields.filter(k=>Object.hasOwn(s,k)).map(k=>[k,s[k]])));
 const publish=db.prepare("INSERT INTO v10_latest_snapshot(account,market,tf,candle_ts,generated_at,payload) SELECT 'ASSTRADES',?,?,?,?,? FROM v10_background_settings WHERE account='ASSTRADES' AND mode=? AND tf=?"+guard+" ON CONFLICT(account,market,tf) DO UPDATE SET candle_ts=excluded.candle_ts,generated_at=excluded.generated_at,payload=excluded.payload WHERE excluded.candle_ts>v10_latest_snapshot.candle_ts OR (excluded.candle_ts=v10_latest_snapshot.candle_ts AND excluded.generated_at>v10_latest_snapshot.generated_at)").bind(s.market,s.tf,s.candleTs,s.generatedAt,payload,provider+'_ACTIVE',s.tf,...args);
 const r=report&&provider==='CLOUD'?(await db.batch([publish,enqueue(db,s,report)]))[0]:await publish.run();
 return r.meta?.changes===1?json({ok:true}):json({ok:false,error:'STOPPED_OR_STALE'},409);
 }catch{return json({ok:false,error:'SNAPSHOT_FAILED'},400);}
}
