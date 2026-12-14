import {scanCloud} from './cloudScanner.mjs';

// Scheduled entry point for integration into the existing Worker.
// STOP or GITHUB_ACTIVE is enforced by scanCloud before any market request.
// This does not modify the Cloudflare platform trigger itself.
export async function cloudScheduled(controller,env,ctx,{scan=scanCloud,log=console}={}){
 const task=(async()=>{
  try{
   const result=await scan({env});
   log.log(JSON.stringify({component:'ASSTRADES_CLOUD_CRON',scheduledTime:controller?.scheduledTime??null,scanned:result.scanned===true,reason:result.reason??'SCAN_ONLY',published:false,delivery:false,autoOrders:false}));
   return result;
  }catch{
   log.error('ASSTRADES_CLOUD_CRON_SCAN_FAILED');
   throw Error('CLOUD_SCAN_FAILED');
  }
 })();
 if(ctx&&typeof ctx.waitUntil==='function')ctx.waitUntil(task);
 return task;
}
