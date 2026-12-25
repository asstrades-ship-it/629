import test from 'node:test';
import assert from 'node:assert/strict';
import {scannerDelivery} from '../src/execution/scannerDelivery.mjs';
import {deliverTelegram} from '../src/execution/telegramTransport.mjs';
test('scheduled research scanner never sends live Telegram even with enabled environment',async()=>{
 const event={eventId:'test',market:'BTCUSD',tf:'15m',strategy:'S01',signal:{action:'BUY'}};
 const result=await scannerDelivery(event,{TELEGRAM_LIVE:'true',TELEGRAM_BOT_TOKEN:'123:mock',TELEGRAM_CHAT_ID:'123'},()=>{throw Error('Network forbidden')});
 assert.equal(result,'DISABLED');
});
test('wrong account rejected before network',async()=>{
 await assert.rejects(deliverTelegram({eventId:'test',text:'test'},{account:'SMT',enabled:true,token:'123:mock',chatId:'123',claim:async()=>true,fetchFn:()=>{throw Error('Network forbidden')}}),/TELEGRAM_CONFIG_INVALID/);
});
