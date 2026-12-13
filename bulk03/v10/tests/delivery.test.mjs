import test from 'node:test';
import assert from 'node:assert/strict';
import {simulateDelivery} from '../src/execution/deliveryResearch.mjs';
import {readFileSync} from 'node:fs';
test('delivery simulation claims before transport and never retries uncertain outcome',async()=>{let claimed=false,calls=0;const opts={claim:async()=>{if(claimed)return false;claimed=true;return true;},transport:async()=>{calls++;throw Error('timeout');}};assert.equal(await simulateDelivery({eventId:'a'},opts),'UNCERTAIN');assert.equal(await simulateDelivery({eventId:'a'},opts),'DUPLICATE');assert.equal(calls,1);await assert.rejects(simulateDelivery({eventId:'a'},{...opts,account:'SMT'}));});
test('dashboard sends and restores selected scanner lists',()=>{const s=readFileSync(new URL('../dashboard/index.html',import.meta.url),'utf8');for(const [key,id] of [['markets','marketSelect'],['timeframes','bgTfSelect'],['strategies','strategySelect']]){assert.ok(s.includes(`${key}:selected("${id}")`));assert.ok(s.includes(`restore("${id}",data.${key})`));}});
