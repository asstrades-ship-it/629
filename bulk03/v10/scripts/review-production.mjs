// Offline verification only. Supply a freshly downloaded production-entry.js
// module (without multipart boundaries). Never overwrite an existing artifact.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {strict as assert} from 'node:assert';
const [, ,input,output]=process.argv;
const baseline=readFileSync(input,'utf8');
const candidate=readFileSync(new URL('../src/worker/production-entry.mjs',import.meta.url),'utf8');
const hash=s=>createHash('sha256').update(s).digest('hex');
assert.equal(hash(baseline),'84ec4c7602083221b34f8b9baaa3a19ef9038f063814d5850d0dadd48c3f7df9',
 'Worker changed. Reconcile the new source before proceeding.');
function block(source,from,to){
 const start=source.indexOf(from),end=source.indexOf(to,start+from.length);
 assert.ok(start>=0&&end>start,'Missing section '+from);
 return source.slice(start,end);
}
// Keep the actual deployed code for presentation, calculations, defaults,
// account guards, push transport and schedule. No textual patches at review time.
for(const [from,to] of [
 ['// src/core/istTime.mjs','// src/github/reportPlan.mjs'],
 ['// src/engine/mtfStatus.mjs','function telegramMonitor('],
 ['// src/github/backgroundSettings.mjs','// src/github/telegramOutbox.mjs'],
 ['// src/github/snapshotApi.mjs','async function loadCompletedCandles('],
 ['// src/github/workerChartPng.mjs','// src/github/deliverySenders.mjs'],
 ['  if (subscription && typeof sendNotification','// src/github/sharedDelivery.mjs'],
 ['// src/worker/v13ControlAdapter.mjs','// src/worker/production-entry.mjs']
]){
 const old=block(baseline,from,to);
 assert.ok(candidate.includes(old),'Unexpected production change in '+from);
}
writeFileSync(output,candidate,{flag:'wx',mode:0o600});
console.log('Verified production sections. Review copy SHA-256',hash(candidate));
