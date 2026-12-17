import test from 'node:test';
import assert from 'node:assert/strict';
import {coordinateDelivery} from '../src/github/deliveryCoordinator.mjs';
const now=Date.now(),snapshot={version:1,account:'ASSTRADES',market:'BTCUSD',tf:'5m',candleTs:Math.floor(now/300000)*300000-300000,generatedAt:now,price:47882,signal:{action:'WAIT'},summary:'BTCUSD WAIT',mtfSummary:'MTF STATUS',changes:[{type:'CROSS'}],researchOnly:true,autoOrders:false,liveDelivery:false};
const settings={account:'ASSTRADES',mode:'GITHUB_ACTIVE',tf:'5m',researchOnly:true,autoOrders:false,liveDelivery:false};
test('approval and STOP prevent all delivery',async()=>{
 assert.equal((await coordinateDelivery({snapshot,settings})).reason,'NOT_APPROVED');
 assert.equal((await coordinateDelivery({snapshot,settings:{...settings,mode:'STOP'},approved:true})).reason,'INACTIVE_OR_UNSAFE');
 assert.equal((await coordinateDelivery({snapshot,settings:{...settings,account:'SMT'},approved:true})).reason,'INACTIVE_OR_UNSAFE');
});
test('same snapshot delivers once per channel',async()=>{
 const claimed=new Set(),sent=[];
 const ledger={async claim(e){if(claimed.has(e.id))return false;claimed.add(e.id);return true;},async finish(){}};
 const transport={botToken:'mock',chatId:'mock',subscription:{endpoint:'https://example.com',keys:{p256dh:'mock',auth:'mock'}},async sendNotification(s,p){sent.push(JSON.parse(p));},async fetchFn(url,opts){if(url.endsWith('/getMe'))return Response.json({ok:true,result:{username:'asstradesbot'}});sent.push(JSON.parse(opts.body));return Response.json({ok:true,result:{message_id:1}});}};
 const args={snapshot,settings,ledger,transport,approved:true,nowMs:now};
 assert.equal((await coordinateDelivery(args)).sent,true);
 assert.equal(sent.length,2);
 assert.equal((await coordinateDelivery(args)).sent,false);
 assert.equal(sent.length,2);
});
