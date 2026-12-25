import test from 'node:test';
import assert from 'node:assert/strict';
import {runBackground} from '../src/github/backgroundRunner.mjs';
test('background runner fails closed and exports only claimed slots',async()=>{
 const active={account:'ASSTRADES',mode:'GITHUB_ACTIVE',tf:'15m',researchOnly:true,autoOrders:false,liveDelivery:false};
 let settings={...active},claimed=true,changed=false,exports=0,claims=0;
 const run=()=>runBackground({baseUrl:'https://control.example',token:'x'.repeat(32),fetchFn:async(url,opts)=>{
 assert.equal(opts.headers.Authorization,'Bearer '+'x'.repeat(32));
 if(url.pathname.endsWith('/claim')){claims++;if(changed)settings={...settings,mode:'STOP'};return Response.json({ok:true,claimed});}
 return Response.json({ok:true,settings});
 },exportFn:async(o)=>{exports++;assert.equal(o.destination,'snapshots/BTCUSD-'+settings.tf+'.json');return {account:'ASSTRADES'};}});
 settings.mode='STOP';assert.equal((await run()).scanned,false);assert.equal(claims,0);
 settings={...active,mode:'CLOUD_ACTIVE'};assert.equal((await run()).scanned,false);
 settings={...active};claimed=false;assert.equal((await run()).scanned,false);
 claimed=true;changed=true;assert.equal((await run()).reason,'SETTINGS_CHANGED');assert.equal(exports,0);
 changed=false;settings={...active};assert.equal((await run()).scanned,true);
 settings={...active,tf:'5m'};assert.equal((await run()).scanned,true);assert.equal(exports,2);
 settings={...active,autoOrders:true};await assert.rejects(run(),/SAFETY_LOCK/);
 settings={...active,account:'SMT'};await assert.rejects(run(),/SAFETY_LOCK/);
});
