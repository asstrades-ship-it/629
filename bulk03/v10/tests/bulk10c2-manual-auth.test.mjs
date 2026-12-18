import test from 'node:test';
import assert from 'node:assert/strict';
import {deviceAuthorization} from '../src/github/deviceAuthorization.mjs';
const token='device_'+'a'.repeat(64);
const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))),x=>x.toString(16).padStart(2,'0')).join('');
const routes=['mobile-test','telegram-test','telegram-report','current-status'];
function fixture(expiry){let row=expiry;return {CONTROL_TOKEN:'m'.repeat(32),CONTROL_DB:{prepare(sql){return {bind(...args){return {async first(){return args[0]===digest&&row>args[1]?{expires_at:row}:null},async run(){if(sql.startsWith('DELETE')&&args[0]===digest)row=0;return {success:true}}}}}}}}}
function req(path,t=token){return new Request('https://example.test'+path,{method:'POST',headers:{Authorization:'Bearer '+t}})}
for(const route of routes){test('manual '+route+' accepts valid session and rejects expired, invalid and revoked',async()=>{const p='/background/'+route,env=fixture(Date.now()+60000);assert.equal((await deviceAuthorization(req(p),env,p)).allowed,true);assert.equal((await deviceAuthorization(req(p),fixture(Date.now()-1),p)).allowed,false);assert.equal((await deviceAuthorization(req(p,'device_'+'b'.repeat(64)),env,p)).allowed,false);assert.equal((await deviceAuthorization(req(p,'wrong'),env,p)).allowed,false);await deviceAuthorization(req('/background/lock'),env,'/background/lock');assert.equal((await deviceAuthorization(req(p),env,p)).allowed,false);assert.equal((await deviceAuthorization(req(p,'m'.repeat(32)),env,p)).allowed,true)})}
