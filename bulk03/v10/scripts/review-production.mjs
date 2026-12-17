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
 ['// src/engine/mtfStatus.mjs','function maCrossovers('],
 ['function crossoversAt(','function commonDisplayVwap('],
 ['// src/github/backgroundSettings.mjs','async function monitorApi('],
 ['// src/github/snapshotApi.mjs','async function combinedPreview('],
 ['// src/github/workerChartPng.mjs','// src/github/deliverySenders.mjs'],
 ['  if (subscription && typeof sendNotification','// src/github/sharedDelivery.mjs'],
 ['// src/worker/v13ControlAdapter.mjs','// src/worker/production-entry.mjs']
]){
 const old=block(baseline,from,to);
 assert.ok(candidate.includes(old),'Unexpected production change in '+from);
}
const pins={
  "async function monitorApi(": "ae5cf64ada2a791d6d545d6230d2d5e2cbca52863aaba21c163a1ea001925e99",
  "async function combinedPreview(": "c290412de5e8bfbdb48c55c8c7ced3bf397b368ae8f8b8dd76f0555bd9da16fc",
  "function maCrossovers(": "3ffdc7f23665a394b5cf83752d25959d6158a8f4806d7bd769fa23b070283628",
  "// src/engine/commonVwap.mjs": "8ae595694708da5bd6cb955bb4a7d451ee13fda6a07b79902d6a707775e22e49",
  "// src/github/reportPlan.mjs": "704f79b0fa01d5bb8f7e15514aaeca3b6038385a4825d1f6bf531479e606f8fe"
};
// The indicator and settings integration points changed in Repair 02.
for(const [from,to] of [
 ['async function monitorApi(','// src/github/telegramOutbox.mjs'],
 ['async function combinedPreview(','async function loadCompletedCandles('],
 ['function maCrossovers(','function crossoversAt('],
 ['// src/engine/commonVwap.mjs','// src/github/backgroundSettings.mjs'],
 ['// src/github/reportPlan.mjs','// src/engine/mtfStatus.mjs']
]){
 assert.equal(hash(block(candidate,from,to)),pins[from],'Review changes to '+from);
}
writeFileSync(output,candidate,{flag:'wx',mode:0o600});
console.log('Verified production sections. Review copy SHA-256',hash(candidate));
