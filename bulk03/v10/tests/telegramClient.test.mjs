import test from 'node:test';
import assert from 'node:assert/strict';
import {telegramClient} from '../src/github/telegramClient.mjs';

test('read-only Telegram bot identity check retries a definite server error',async()=>{
 const client=telegramClient({botToken:'123:fixture',chatId:'42',fetchFn:async()=>Response.json(
  {ok:false,error_code:500},{status:500})});
 await assert.rejects(client.verify(),error=>error.retry===true&&error.uncertain!==true);
});

test('Telegram 429 is a definite rejection and preserves retry_after',async()=>{
 let calls=0;
 const client=telegramClient({botToken:'123:fixture',chatId:'42',fetchFn:async()=>{
  calls++;
  if(calls===1)return Response.json({ok:true,result:{username:'asstradesbot'}});
  return Response.json({ok:false,error_code:429,parameters:{retry_after:17}},{status:429});
 }});
 await client.verify();
 await assert.rejects(client.text('SIGNAL ALERT — FRESH BUY — AUTO ORDERS OFF'),
  error=>error.retry===true&&error.uncertain!==true&&error.delay===17000);
});

test('Telegram 5xx on a write is quarantined instead of retried',async()=>{
 let calls=0;
 const client=telegramClient({botToken:'123:fixture',chatId:'42',fetchFn:async()=>{
  calls++;
  if(calls===1)return Response.json({ok:true,result:{username:'asstradesbot'}});
  return Response.json({ok:false,error_code:500},{status:500});
 }});
 await client.verify();
 await assert.rejects(client.text('SIGNAL ALERT — FRESH SELL — AUTO ORDERS OFF'),
  error=>error.uncertain===true&&error.retry===false);
});
