import {executeGitHubScannerGuard} from '../github/githubScannerCli.mjs';
import {MARKETS,STRATEGIES_26} from '../core/constants.mjs';
// Research adapter only. Authentication must be provided by the hosting backend.
export function createResearchControl({authorize,scan=executeGitHubScannerGuard}={}){
 if(typeof authorize!=='function')throw Error('AUTH_REQUIRED');
 let busy=false, generation=0, mode='STOP', interval='15m';
 return async function control(request){
  if(!await authorize(request))return {status:401,body:{error:'UNAUTHORIZED'}};
  const {action,tf='15m'}=request;
  if(action==='STOP'){generation++;mode='STOP';return {status:200,body:{mode,busy}};}
  if(action==='STATUS')return {status:200,body:{mode,interval,busy,researchOnly:true,telegram:false,orders:false}};
  if(action!=='SCAN'||!['5m','15m'].includes(tf))return {status:400,body:{error:'INVALID_REQUEST'}};
  if(busy)return {status:409,body:{error:'BUSY'}};
  busy=true;mode='GITHUB';interval=tf;const g=++generation;
  try{
   const result=await scan({env:{REQUESTED_MODE:'GITHUB_ACTIVE',DRY_RUN:'false',INDEPENDENT_RESEARCH:'true',ACCOUNT_ISOLATION_ID:'ASSTRADES',TELEGRAM_LIVE:'false',AUTO_ORDERS:'false',SCAN_MARKETS:MARKETS.join(','),SCAN_TIMEFRAMES:tf,SCAN_STRATEGIES:STRATEGIES_26.map(s=>s.id).join(',')}});
   if(g!==generation)return {status:409,body:{mode:'STOP',discarded:true}};
   return {status:result.ok?200:503,body:{researchOnly:true,result}};
  }finally{busy=false;mode='STOP';}
 };
}
