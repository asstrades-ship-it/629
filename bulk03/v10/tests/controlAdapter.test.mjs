import test from 'node:test';
import assert from 'node:assert/strict';
import {createResearchControl} from '../src/research/controlAdapter.mjs';
test('control requires authentication',async()=>{assert.throws(()=>createResearchControl());const c=createResearchControl({authorize:()=>false,scan:()=>assert.fail()});assert.equal((await c({action:'SCAN'})).status,401)});
test('STOP discards pending scan and rejects overlap',async()=>{let release;const c=createResearchControl({authorize:()=>true,scan:({env})=>{assert.equal(env.TELEGRAM_LIVE,'false');assert.equal(env.AUTO_ORDERS,'false');assert.equal(env.ACCOUNT_ISOLATION_ID,'ASSTRADES');return new Promise(r=>release=r)}});const p=c({action:'SCAN',tf:'5m'});await Promise.resolve();assert.equal((await c({action:'SCAN'})).status,409);await c({action:'STOP'});release({ok:true});assert.equal((await p).body.discarded,true);assert.equal((await c({action:'STATUS'})).body.mode,'STOP')});
test('invalid interval rejected',async()=>{const c=createResearchControl({authorize:()=>true,scan:()=>assert.fail()});assert.equal((await c({action:'SCAN',tf:'1m'})).status,400)});
