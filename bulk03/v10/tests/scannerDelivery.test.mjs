import test from 'node:test';
import assert from 'node:assert/strict';
import {scannerDelivery} from '../src/execution/scannerDelivery.mjs';
test('scanner delivery remains locked even with live flags and credentials',async()=>{let calls=0;const status=await scannerDelivery({eventId:'x',market:'BTCUSD',tf:'15m',strategy:'S01',signal:{action:'BUY'}},{TELEGRAM_LIVE:'true',TELEGRAM_BOT_TOKEN:'123:fake',TELEGRAM_CHAT_ID:'42'},async()=>{calls++;throw Error('unexpected network');});assert.equal(status,'DISABLED');assert.equal(calls,0);});
