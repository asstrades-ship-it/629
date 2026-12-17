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
 ['// src/core/istTime.mjs','function getDailySessionStartMs('],
 ['function getCalendarPeriodRange(','// src/github/reportPlan.mjs'],
 ['// src/engine/mtfStatus.mjs','function maCrossovers('],
 ['function crossoversAt(','function commonDisplayVwap('],
 ['// src/github/backgroundSettings.mjs','async function monitorApi('],
 ['// src/github/cloudReadiness.mjs','// src/worker/legacy-production.mjs'],
 ['// src/github/strategyDecision.mjs','async function combinedPreview('],
 ['var ink = [23, 41, 72]','async function workerChartPng('],
 ['  if (summary) {\n    const bg=[23,37,84]', '    const e=summary.find(p=>p.plan'],
 ['  return join(new Uint8Array([137, 80, 78, 71', '// src/github/workerWebPush.mjs'],
 ['// src/github/remotePushSubscription.mjs','// src/github/deliverySenders.mjs'],
 ['  if (subscription && typeof sendNotification','// src/github/sharedAlertSnapshot.mjs'],
 ['// src/github/sharedAlertSnapshot.mjs','// src/github/cloudScanner.mjs'],
 ['// src/worker/v13ControlAdapter.mjs','function withV13Controls('],
 ['    if (new URL(request.url).pathname === "/background/connectivity")','// src/worker/production-entry.mjs']
]){
 const old=block(baseline,from,to).replaceAll(['delta','monitor','pro','v10'].join('-'),'629');
 assert.ok(candidate.includes(old),'Unexpected production change in '+from);
}
// Pin the complete reviewed candidate too, including changed transport and safety code.
assert.equal(hash(candidate),'e3a5a709a5cedd0fd3244eda7c5cd7509232c7b41449b5ed264302b540f99373','Unreviewed Worker changes');
const pins={
  "async function monitorApi(": "ae5cf64ada2a791d6d545d6230d2d5e2cbca52863aaba21c163a1ea001925e99",
  "async function combinedPreview(": "71eaa6f57ea9598b216b49680d4ab6ec3ddc29fb7b9a6294d0f58ce8b8791f44",
  "function maCrossovers(": "3ffdc7f23665a394b5cf83752d25959d6158a8f4806d7bd769fa23b070283628",
  "// src/engine/commonVwap.mjs": "1ae3ed6b557c40a48a5edf170f21a8381e9655e3db8be517800d617f6f604796",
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
