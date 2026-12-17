// Offline only. Apply alert changes to a copy of the audited Cloudflare module.
// Never substitute the older GitHub renderer or overwrite the supplied file.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const [, ,input,output]=process.argv;
let source=readFileSync(input,'utf8');
if(createHash('sha256').update(source).digest('hex')!=='84ec4c7602083221b34f8b9baaa3a19ef9038f063814d5850d0dadd48c3f7df9')
 throw Error('Worker changed. Audit the new version before proceeding.');
function replace(before,after){
 if(source.split(before).length!==2)throw Error('Unexpected Worker structure');
 source=source.replace(before,()=>after);
}
const plans=readFileSync(new URL('../src/github/reportPlan.mjs',import.meta.url),'utf8');
replace(source.slice(source.indexOf('function reportPlan('),source.indexOf('__name(reportParts,')),
 plans.slice(plans.indexOf('export function reportPlan')).replaceAll('export function','function'));
replace('fallback = job.messages.length === 0;', 'fallback = false; state = "FAILED";');
replace('queued && channels.telegram && !muted2 ?', 'queued && channels.telegram && !muted2 && !result.monitor?.report?.silent ?');
// Keep production push triggers independent of Telegram.
replace('const telegramTriggered = monitor ? monitor.triggered : pushTriggered;',`
  if (monitor?.report) {
    const report = monitor.report;
    return [
      ...(!report.silent ? [{channel:"telegram",id:push.tag+":telegram",messages:report.messages}] : []),
      ...(pushTriggered ? [{channel:"push",id:push.tag+":push",payload:push}] : [])
    ];
  }
  const telegramTriggered = monitor ? monitor.triggered : pushTriggered;`);
replace('charts: monitor?.charts, chart: snapshot.chart','testMode: !automatic, charts: monitor?.report?.charts ?? monitor?.charts, chart: snapshot.chart');
replace('|| !event.messages.length)', '|| (!event.messages.length && !charts?.length))');
replace('renderChart, chart, charts, fetchFn = fetch','renderChart, chart, charts, testMode = false, fetchFn = fetch');
replace('await client.text(message);','await client.text(testMode ? message.replace(/^AUTOMATIC RESEARCH/,"RESEARCH TEST") : message);');
replace('await client.photo(frame)',`await client.photo(testMode || event.messages.some(m=>m.startsWith("RESEARCH TEST"))
 ? {...frame,caption:("TEST • "+(frame.caption??"")).slice(0,1000)} : frame)`);
writeFileSync(output,source,{flag:'wx',mode:0o600});
