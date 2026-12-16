import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(process.argv[2],'utf8')+'\nexport {reportLevels,RESOLUTION_MS};';
const {default:worker,reportLevels,RESOLUTION_MS}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const env={CONTROL_TOKEN:'x'.repeat(32),TELEGRAM_BOT_TOKEN:'test',TELEGRAM_CHAT_ID:'123'};
let photos=[],calls=[],failAt,stale;
globalThis.fetch=async(url,init)=>{
  const u=new URL(url), action=u.pathname.split('/').pop();
  calls.push(action);
  if(action==='candles'){
    const span=RESOLUTION_MS[u.searchParams.get('resolution')]/1000;
    return Response.json({success:true,result:Array.from({length:300},(_,i)=>({
      time:+u.searchParams.get('end')-(300-i+Number(!!stale))*span,
      open:50000+i,high:50002+i,low:49998+i,close:50001+i,volume:100+i
    }))});
  }
  if(action==='getMe')return Response.json({ok:true,result:{username:'ASSTRADESBOT'}});
  if(action==='sendMessage')return Response.json({ok:true});
  assert.equal(action,'sendPhoto');
  photos.push({caption:init.body.get('caption'),bytes:new Uint8Array(await init.body.get('photo').arrayBuffer())});
  return Response.json({ok:true,result:{message_id:photos.length,photo:photos.length===failAt?[]:[{width:720,height:420,file_id:'test'}]}});
};
async function run(query,token=env.CONTROL_TOKEN){
  photos=[];calls=[];
  const r=await worker.fetch(new Request('https://example.org/background/'+(query?'telegram-report?'+query:'telegram-test'),
    {method:'POST',headers:{Authorization:'Bearer '+token}}),env,{});
  return [r.status,await r.json()];
}
test('auth and frame validation before network',async()=>{
  assert.equal((await run('mode=master&tf=5m','bad'))[0],401);
  for(const q of ['mode=master&tf=5m&tf=5m','mode=master&tf=8m','mode=fake&tf=1h']){
    assert.equal((await run(q))[0],400);assert.deepEqual(calls,[]);
  }
});
test('legacy text test',async()=>{
  assert.equal((await run(''))[0],200);assert.deepEqual(calls,['getMe','sendMessage']);
});
test('master and individual PNG',async()=>{
  const result=await run('mode=master&tf=5m&tf=15m');
  assert.deepEqual(result[1].receipts,[1,2]);
  for(const p of photos){
    assert.deepEqual([...p.bytes.slice(0,8)],[137,80,78,71,13,10,26,10]);
    assert.match(p.caption,/ATR14.*\nVolume.*\nS /);
  }
  const first=photos[0];
  assert.equal((await run('mode=EMA21C&tf=5m'))[0],200);
  assert.doesNotMatch(photos[0].caption,/WMA12/);
  assert.notDeepEqual(photos[0].bytes,first.bytes);
});
test('partial receipt and stale history',async()=>{
  failAt=2;
  const [status,data]=await run('mode=master&tf=5m&tf=1h');
  assert.equal(status,503);assert.deepEqual(data.receipts,[1]);
  stale=true;
  assert.equal((await run('mode=master&tf=15m'))[0],503);
  assert.deepEqual(calls,['candles']);
});
test('prior range excludes breakout and retest',()=>{
  const rows=Array(21).fill({low:9,high:11,close:10});
  for(const [close,pattern] of [[12,/Breakout/],[8,/Breakdown/]]){
    const breakout={close,high:13,low:7};
    assert.match(reportLevels([...rows,breakout]).event,pattern);
    assert.match(reportLevels([...rows,breakout,breakout]).event,/retested/);
  }
});
