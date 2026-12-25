import {readFileSync,writeFileSync,readdirSync,mkdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {gunzipSync} from 'node:zlib';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {MARKETS} from '../src/core/constants.mjs';
import {STATUS_TFS} from '../src/engine/mtfStatus.mjs';
import {loadProduct09} from '../src/github/product09.mjs';
import {audit} from './candles629.mjs';
const [mode='all',flag,path]=process.argv.slice(2);
if(+process.versions.node.split('.')[0]<24||!['all','candles','alerts','cpu','offline','products'].includes(mode)||flag&&(flag!=='--historical'&&(flag!=='--capture'||!path)))throw Error('Use Node 24+, mode all|candles|alerts|cpu|offline|products [--capture folder]');
const capture=path&&resolve(path);
process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const dir=resolve('../../reports-629',new Date().toISOString().replace(/[:.]/g,'-'));
mkdirSync(dir,{recursive:true});
const sha=spawnSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).stdout?.trim();
const matrix=MARKETS.flatMap(market=>STATUS_TFS.map(tf=>({market,tf,status:'NOT TESTED'})));
const report={sha:/^[a-f0-9]{40}$/.test(sha)?sha:'unknown',mode,node:process.version,source:'offline',matrix,checks:[],hostedCPU:'NOT TESTED'};
const source=readFileSync('src/worker/production-entry.mjs','utf8');
const api=await import('data:text/javascript;base64,'+Buffer.from(source+'\nexport {monitorSettings,telegramMonitor,loadCompletedCandles,computeIndicatorBundle,applyCommonVwap,commonVwap,hlcOverlays}').toString('base64'));
function suite(modular){
 const base='src/worker/monitor.integration.test.mjs';
 const tests=readdirSync('tests').filter(f=>f.endsWith('.test.mjs')&&(mode!=='alerts'||/alert|delivery|telegram|market.*0[89]|automatic06a/i.test(f))).map(f=>'tests/'+f);
 if(mode!=='alerts')for(const dir of ['src/github','src/worker']){
  for(const file of readdirSync(dir))if(file.endsWith('.test.mjs')&&dir+'/'+file!==base)tests.push(dir+'/'+file);
 }
 const omit='6[.] Backtester rules|ATR14 requires 14 true ranges|backtest ignores a partial|comparison matrix synthetic smoke|missing contract specs block every configuration|blocked batch reports full progress';
 const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(path|systemroot|temp|tmp|home|userprofile|windir)$/i.test(k)));
 const args=['--import','./scripts/local629.mjs','--test','--test-reporter=spec','--test-isolation=none','--test-skip-pattern='+omit,...modular?[]:tests,base];
 const child=spawnSync(process.execPath,args,{encoding:'utf8',timeout:240000,maxBuffer:16000000,env:{...env,NODE_DISABLE_COLORS:'1',TEST_MODULAR:modular?'1':'0'}});
 const log=(child.stdout??'')+'\n'+(child.stderr??'');
 const count=k=>Number(log.match(new RegExp('(?:ℹ|#) '+k+' ([0-9]+)'))?.[1]??0);
 const failures=log.split('\n').filter(l=>/^✖ |^test at |^not ok |^  (?:AssertionError|TypeError|ReferenceError|Error|SyntaxError)/.test(l))
 .map(l=>l.replace(/data:.*|https?:.*|[\w-]{32,}/g,'[redacted]').slice(0,200)).slice(-35);
 if(!count('pass'))failures.push(child.error?.code??'No test totals from Node child process. Check permissions and Node version.');
 const check={excludedBacktestCases:modular||mode==='alerts'?0:6,suite:modular?'offline modular Worker':'offline production bundle + '+mode,pass:count('pass'),fail:count('fail'),exit:child.status,files:modular?[base]:[...tests,base],failures};
 report.checks.push(check);
 if(child.status!==0||!check.pass||check.fail||count('cancelled'))process.exitCode=1;
 console.log(check.suite,check.pass,'passed',check.fail,'failed',failures);
}
async function cpu(){
 const fixture=JSON.parse(gunzipSync(readFileSync('previews06/delta.json.gz'))).SELL;
 const fetchFn=async url=>{
  const q=new URL(url).searchParams;
  return Response.json({success:true,result:fixture.data[q.get('resolution')].filter(c=>c.time>=+q.get('start')&&c.time<+q.get('end'))});
 };
 report.localCPU=[];
 for(let i=0;i<3;i++){
  const start=process.cpuUsage();
  const elapsed=()=>{const v=process.cpuUsage(start);return (v.user+v.system)/1000};
  const r=await api.preview629({automatic:true,monitorOptions:api.monitorSettings(),tf:'5m',nowMs:fixture.nowMs,fetchFn});
  const scanMs=elapsed();
  if(r.snapshot.autoOrders!==false||r.monitor.decision.action!=='SELL')throw Error('unsafe fixture');
  const png=Buffer.from(await api.chart629({...r.monitor.report.charts[0],historicalTest:true}));
  if(png.readUInt32BE(16)!==2880||png.readUInt32BE(20)!==2640)throw Error('PNG dimensions');
  report.localCPU.push({scanMs,scanAndPage1Ms:elapsed(),processPeakMiB:process.resourceUsage().maxRSS/1024});
 }
 console.table(report.localCPU);
}
try{
 if(['all','alerts','offline'].includes(mode)){suite(false);suite(true)}
 if(['all','cpu','offline'].includes(mode))await cpu();
 if(['all','candles','products'].includes(mode)&&!capture&&flag!=='--historical'){
  report.source='live Delta India GET';
  report.products=[];
  for(const market of MARKETS){
   const product=await loadProduct09(market);
   report.products.push(product);
   console.log(market,product.ok?'PASS':'WAIT — INVALID PRODUCT DATA',product.detail??'');
   if(!product.ok)process.exitCode ||= 2;
  }
  writeFileSync(join(dir,'products.csv'),['market,status,detail',...report.products.map(p=>
   [p.market,p.ok?'PASS':'WAIT DATA',p.detail??''].join(','))].join('\r\n'));
 }
 if(['all','candles'].includes(mode)){
  report.source=capture?'public capture replay':'live Delta India GET';
  report.cutoff=capture?Number(readFileSync(join(capture,'at'),'utf8'))*1000:flag==='--historical'?1797886800000:Date.now();
  await audit(api,matrix,report.cutoff,capture);
  if(matrix.some(x=>x.status==='FAIL'))process.exitCode=1;
  else if(matrix.some(x=>x.status!=='PASS'))process.exitCode ||= 2;
 }
}catch(err){
 report.error='incomplete '+mode+' '+err.name+' '+(err.stack?.match(/(?:pc629|candles629)\.mjs:\d+/)?.[0]??'Worker or fixture');
 process.exitCode=1;
}
const table=['market '+STATUS_TFS.join(' '),...MARKETS.map(m=>m+' '+matrix.filter(x=>x.market===m).map(x=>x.status.replace(' ','_')).join(' '))].join('\n');
const cols=['market','tf','status','reason','count','gaps','openIST','closeIST','price','file'];
const csv=[cols.join(','),...matrix.map(x=>cols.map(k=>JSON.stringify(k==='price'?x.bar?.close??'':x[k]??'')).join(','))].join('\r\n');
const detail=matrix.filter(x=>x.reason).map(x=>[x.market,x.tf,x.reason,x.count,x.gaps,x.file].join(' '));
report.exit=process.exitCode??0;
writeFileSync(join(dir,'report.json'),JSON.stringify(report,null,2));
writeFileSync(join(dir,'matrix.csv'),csv);
writeFileSync(join(dir,'report.txt'),[JSON.stringify({...report,matrix:undefined},null,2),table,...detail].join('\n'));
console.log(dir,report.source,report.error??'');
if(mode==='all'||mode==='candles')console.log([table,...detail].join('\n'));
