const base='https://629.asstrades.workers.dev';
const origin='https://asstrades-ship-it.github.io';
const checks=[
 ['GET','/background/settings'],
 ['GET','/background/notifications'],
 ['GET','/background/controls'],
 ['POST','/background/lock']
];
let failed=false;
for(const [method,path] of checks){
 try{
  const r=await fetch(base+path,{method,headers:{Origin:origin,'Content-Type':'application/json'},...(method==='POST'?{body:'{}'}:{ }),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000)});
  const expected=401;
  console.log(method+' '+path+' -> HTTP '+r.status+' (expected '+expected+' unauthenticated; 404 means route missing)');
  if(r.status!==expected)failed=true;
 }catch(e){console.error(method+' '+path+' -> '+e.message);failed=true;}
}
if(failed)process.exitCode=1;
