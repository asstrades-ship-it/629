import assert from 'node:assert/strict';
import {writeFileSync,readFileSync} from 'node:fs';
import {combinedPreview,loadCompletedCandles} from '../src/github/combinedPreview.mjs';
import {monitorSettings,HD_INDICATORS} from '../src/github/telegramMonitor.mjs';
import {primaryEntry} from '../src/engine/smartMaTargets.mjs';
import {RESOLUTION_MS} from '../src/core/dataValidator.mjs';
import {STATUS_TFS} from '../src/engine/mtfStatus.mjs';
import {workerChartPng} from '../src/github/workerChartPng.mjs';

const market='BTCUSD',tf='5m',span=RESOLUTION_MS[tf];
const settings=monitorSettings();
const output='/tmp/629-historical-alert-uat.json';
// Only select two historical examples for delivery acceptance. No trade simulation.
const anchors=[Date.UTC(2026,11,26,13,10),Date.UTC(2026,11,25,13,55)];
const use=async(side)=>{
 for(const nowMs of anchors){
  const [five,fifteen]=await Promise.all([
   loadCompletedCandles('5m',{market,nowMs}),
   loadCompletedCandles('15m',{market,nowMs})
  ]);
  const candidates=five.slice(-96).reverse().map(c=>c.ts+span)
   .filter(end=>primaryEntry({histories:{'5m':five,'15m':fifteen},tf,nowMs:end,settings}).action===side);
  for(const end of candidates.slice(0,4)){
   const result=await combinedPreview({market,tf,monitorOptions:settings,nowMs:end});
   const {decision,report}=result.monitor;
   if(decision.action!==side||decision.plan?.closed!==end||report.silent!==false)continue;
   assert.equal(result.snapshot.autoOrders,false);
   assert.equal(result.liveDelivery,false);
   assert.equal(decision.plan.qty,undefined);
   assert.equal(report.messages.length,1,'Expected one detailed text message');
   assert.deepEqual(report.charts.map(c=>c.pageNumber),[1]);
   const page=report.charts[0];
   assert.equal(page.market,market);
   assert.deepEqual(page.panels.map(p=>p.tf),STATUS_TFS);
   assert.ok(page.panels.every(p=>!p.missing&&p.candles?.length&&p.closedAt<=end),'Incomplete or future chart data');
   for(const p of page.panels){
    assert.equal(p.closedAt,p.candles.at(-1).ts+RESOLUTION_MS[p.tf]);
    assert.equal(p.close,p.candles.at(-1).close);
    assert.ok(HD_INDICATORS.every(k=>p.overlays?.[k]?.values?.length),'Missing indicator');
   }
   const signal=page.panels.find(p=>p.tf===tf);
   assert.equal(signal.closedAt,end);
   assert.equal(signal.close,decision.plan.entry);
   assert.equal(signal.signalMarker?.closedAt,end);
   assert.equal(signal.signalMarker?.price,decision.plan.entry);
   const png=Buffer.from(await workerChartPng(page));
   assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
   assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[2160,4050]);
   assert.ok(png.length<10_000_000);
   const heading='TEST — HISTORICAL '+side+' — NOT A LIVE SIGNAL — AUTO ORDERS OFF';
   const text=report.messages[0].replace(/^SIGNAL ALERT[^\n]*/,heading);
   assert.ok(text.startsWith(heading)&&text.length<=4096);
   const caption=(heading+'\n'+page.caption).slice(0,1000);
   console.log('629_HISTORICAL_IMAGE_VERIFIED',JSON.stringify({side,market,end,entry:decision.plan.entry,panels:page.panels.length,bytes:png.length}));
   return {side,end,text,caption,png:png.toString('base64')};
  }
 }
 throw Error('NO_VERIFIED_HISTORICAL_'+side+'_EXAMPLE');
};

async function prepare(){
 assert.deepEqual(settings.markets,[market]);
 assert.equal(settings.indicators.length,14);
 assert.equal(settings.frames.length,10);
 const reports=[];
 for(const side of ['BUY','SELL'])reports.push(await use(side));
 writeFileSync(output,JSON.stringify(reports),{mode:0o600});
}

async function send(){
 const reports=JSON.parse(readFileSync(output,'utf8'));
 assert.deepEqual(reports.map(x=>x.side),['BUY','SELL']);
 const env=process.env;
 assert.equal(env.GITHUB_REPOSITORY,'asstrades-ship-it/629');
 assert.equal(env.GITHUB_REF_NAME,'629-mobile-handover-b569b99');
 assert.equal(env.GITHUB_RUN_ATTEMPT,'1');
 const token=env.TELEGRAM_BOT_TOKEN,chat=env.TELEGRAM_CHAT_ID;
 assert.ok(/^\d+:[A-Za-z0-9_-]+$/.test(token??''),'Telegram secret unavailable');
 assert.ok(/^-?\d+$/.test(chat??''),'Chat secret unavailable');
 const api='https://api.telegram.org/bot'+token+'/';
 async function telegram(method,body){
  const form=body instanceof FormData;
  let r,d;
  try{
   r=await fetch(api+method,{method:'POST',redirect:'error',signal:AbortSignal.timeout(60000),...(form?{body}:{body:JSON.stringify(body),headers:{'Content-Type':'application/json'}})});
   d=await r.json();
  }catch{throw Error('TELEGRAM_'+method+'_FAILED_NO_RETRY');}
  if(!r.ok||d.ok!==true)throw Error('TELEGRAM_'+method+'_REJECTED_NO_RETRY');
  return d.result;
 }
 assert.equal((await telegram('getMe',{})).username?.toLowerCase(),'asstradesbot');
 // Only the read-only identity request may retry; no send is ever replayed.
 let destination;
 for(let attempt=1;attempt<=3&&!destination;attempt++){
  try{
   const query=new URLSearchParams({chat_id:chat});
   const r=attempt===2
    ?await fetch(api+'getChat?'+query,{method:'GET',redirect:'error',signal:AbortSignal.timeout(15000)})
    :await fetch(api+'getChat',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:chat}),signal:AbortSignal.timeout(15000)});
   console.log('629_TELEGRAM_CHAT_READ',JSON.stringify({attempt,status:r.status}));
   const d=await r.json();
   if(r.ok&&d.ok===true)destination=d.result;
  }catch(error){console.log('629_TELEGRAM_CHAT_READ',JSON.stringify({attempt,error:error.name}));}
  if(!destination&&attempt<3)await new Promise(resolve=>setTimeout(resolve,2000));
 }
 assert.ok(destination,'TELEGRAM_DESTINATION_READ_UNAVAILABLE');
 assert.equal(String(destination.id),String(chat));
 // Claim before any delivery. Ambiguous failures are never automatically retried.
 const headers={Authorization:'Bearer '+env.GITHUB_TOKEN,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'};
 const url='https://api.github.com/repos/asstrades-ship-it/629/contents/.github/test-ledger/629-mobile-historical-buy-sell-once.json';
 const old=await fetch(url+'?ref='+encodeURIComponent(env.GITHUB_REF_NAME),{headers,redirect:'error'});
 assert.equal(old.status,404,'TEST_ALREADY_CLAIMED_OR_LOCK_UNAVAILABLE');
 const claim={runId:env.GITHUB_RUN_ID,claimedAt:new Date().toISOString(),purpose:'one historical BUY and SELL TEST only'};
 const lock=await fetch(url,{method:'PUT',headers:{...headers,'Content-Type':'application/json'},redirect:'error',body:JSON.stringify({message:'Claim 629 one-time historical BUY SELL Telegram TEST (no resend)',branch:env.GITHUB_REF_NAME,content:Buffer.from(JSON.stringify(claim)+'\n').toString('base64')})});
 assert.ok(lock.ok,'TEST_LOCK_FAILED');
 for(const report of reports){
  const text=await telegram('sendMessage',{chat_id:chat,text:report.text});
  assert.ok(Number.isSafeInteger(text.message_id)&&String(text.chat.id)===String(chat));
  const body=new FormData();
  body.set('chat_id',chat);body.set('caption',report.caption);
  body.set('photo',new Blob([Buffer.from(report.png,'base64')],{type:'image/png'}),'629-'+report.side+'-test.png');
  const photo=await telegram('sendPhoto',body);
  assert.ok(Number.isSafeInteger(photo.message_id)&&String(photo.chat.id)===String(chat)&&photo.photo?.length);
  console.log('629_TELEGRAM_TEST_RECEIPTS',JSON.stringify({side:report.side,text:text.message_id,photo:photo.message_id,autoOrders:false}));
 }
}

if(process.argv[2]==='prepare')await prepare();
else if(process.argv[2]==='send')await send();
else throw Error('EXPLICIT_TEST_PHASE_REQUIRED');
