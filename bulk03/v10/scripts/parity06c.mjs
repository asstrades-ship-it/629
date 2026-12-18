import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {preview629,chart629,deliver629,snapshot629} from '../src/worker/production-entry.mjs';
import {scheduledResearch} from '../src/github/scheduler629.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url));
const fixtures=JSON.parse(gunzipSync(read('previews06/delta.json.gz')));
const api=await import('data:text/javascript;base64,'+Buffer.from(read('src/worker/production-entry.mjs')+'\nexport {monitorSettings,cloudTransport}').toString('base64'));
const env={CONTROL_TOKEN:'x'.repeat(40),TELEGRAM_BOT_TOKEN:'fixture',TELEGRAM_CHAT_ID:'42',APPROVED_TEST:'true'};
const safety={account:'ASSTRADES',tf:'5m',researchOnly:true,autoOrders:false,liveDelivery:false};
const original=Date.now;
try{for(const [action,{nowMs,data}] of Object.entries(fixtures)){
 Date.now=()=>nowMs;
 const options=api.monitorSettings();
 const delta=async url=>{const q=new URL(url).searchParams;return Response.json({success:true,result:data[q.get('resolution')].filter(c=>c.time>=+q.get('start')&&c.time<+q.get('end'))});};
 const p=await preview629({tf:'5m',nowMs,fetchFn:delta,monitorOptions:options});
 assert.equal(p.monitor.decision.action,action);
 const github=[],cloud=[];
 const mock=arr=>async(url,opts)=>{const u=new URL(url);if(u.hostname==='api.telegram.org'){
 if(u.pathname.endsWith('/getMe'))return Response.json({ok:true,result:{username:'asstradesbot'}});
 if(u.pathname.endsWith('/sendPhoto'))arr.push(Buffer.from(await opts.body.get('photo').arrayBuffer()));
 return Response.json({ok:true,result:{message_id:1,chat:{id:42},photo:[{width:1440,height:2180,file_id:'fixture'}]}});
 }assert.equal(u.hostname,'629.asstrades.workers.dev');const path=u.pathname;
 if(path.endsWith('/settings'))return Response.json({ok:true,settings:{...safety,mode:'GITHUB_ACTIVE'}});
 if(path.endsWith('/monitor'))return Response.json({ok:true,settings:options});
 if(path.endsWith('/snapshot'))return opts.method==='POST'?Response.json({ok:true}):new Response(null,{status:404});
 if(path.endsWith('/notifications'))return Response.json({ok:true,preferences:{account:'ASSTRADES',automatic:true,telegram:true}});
 if(path.endsWith('/claim'))return Response.json({ok:true,claimed:true});
 if(path.endsWith('/finish'))return Response.json({ok:true,finished:true});
 throw Error(path);};
 const g=await scheduledResearch(env,{fetchFn:mock(github),previewFn:async()=>p});assert.equal(g.sent,true,JSON.stringify(g));
 const transport=await api.cloudTransport(env,{telegram:true},{fetchFn:mock(cloud)});
 const c=await deliver629({monitor:p.monitor,snapshot:snapshot629(p,nowMs),settings:{...safety,mode:'CLOUD_ACTIVE'},transport,ledger:{claim:async()=>true,finish:async()=>true},channels:{telegram:true},approved:true,nowMs,provider:'CLOUD'});assert.equal(c.sent,true,JSON.stringify(c));
 assert.equal(github.length,3);assert.equal(cloud.length,3);
 for(let i=0;i<3;i++)assert.deepEqual(github[i],cloud[i]);
 assert.equal(github[2].readUInt32BE(16),1440);assert.equal(github[2].readUInt32BE(20),2180);
 console.log(action,'3/3 PNG BYTE IDENTICAL',createHash('sha256').update(github[2]).digest('hex'));
}}finally{Date.now=original;}
