import test from 'node:test';
import assert from 'node:assert/strict';
import {alertDisplayText629} from '../src/github/telegramText629.mjs';
import {telegramClient} from '../src/github/telegramClient.mjs';

test('market and test labels retain distinct safety meaning',()=>{
 assert.equal(alertDisplayText629('AUTOMATIC RESEARCH — NOT A LIVE SIGNAL'),'629 MARKET ALERT — NOT A LIVE SIGNAL');
 assert.equal(alertDisplayText629('RESEARCH TEST — NOT A LIVE SIGNAL'),'TEST ALERT — NOT A LIVE SIGNAL');
 assert.equal(alertDisplayText629('629 BTCUSD | RESEARCH ONLY | EVENT-TIME SNAPSHOT'),'629 BTCUSD | MARKET UPDATE — NOT AN ENTRY SIGNAL | EVENT-TIME SNAPSHOT');
 assert.equal(alertDisplayText629('5m RESEARCH RETEST LONG'),'5m RETEST ALERT LONG');
 for(const action of ['BUY','SELL','SL','TARGET','EXIT','HOLD BUY','HOLD SELL']){
  const m='629 BTCUSD | '+action+'\nAuto orders OFF';
  assert.equal(alertDisplayText629(m),m);
 }
});
test('actual outgoing text and image caption contain no research label, no duplicate sends',async()=>{
 const writes=[];
 const client=telegramClient({botToken:'fake',chatId:'42',renderChart:async()=>new Uint8Array([1]),fetchFn:async(url,opts)=>{
  const method=url.split('/').at(-1);
  const message=method==='sendMessage'?JSON.parse(opts.body).text:opts.body.get('caption');
  writes.push({method,message});
  return new Response(JSON.stringify({ok:true,result:{message_id:writes.length,chat:{id:42}}}),{status:200});
 }});
 await client.text('RESEARCH TEST — NOT A LIVE SIGNAL\nAuto orders OFF');
 await client.photo({caption:'TEST • RESEARCH ONLY • Image 1'});
 assert.deepEqual(writes.map(x=>x.method),['sendMessage','sendPhoto']);
 assert.ok(writes.every(x=>!/research/i.test(x.message)));
 assert.match(writes[0].message,/^TEST ALERT — NOT A LIVE SIGNAL/);
 assert.match(writes[1].message,/^TEST.*NOT AN ENTRY SIGNAL.*Image 1/);
});
