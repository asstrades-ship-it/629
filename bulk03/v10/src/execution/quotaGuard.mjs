// Policy only: caller must supply verified account usage, not an estimate.
export function quotaGuard({account,mode,usagePercent,measuredAt,now=Date.now()}={}){
 const stop=reason=>({cloud:false,github:false,reason});
 if(account!=='ASSTRADES'||!['CLOUD','GITHUB','AUTO','STOP'].includes(mode))return stop('INVALID_CONTROL');
 if(mode==='STOP')return stop('STOP');
 if(mode==='GITHUB')return {cloud:false,github:true,reason:'GITHUB_ONLY'};
 const valid=Number.isFinite(usagePercent)&&usagePercent>=0&&Number.isFinite(measuredAt)&&measuredAt<=now&&now-measuredAt<=900000;
 if(!valid||usagePercent>=90)return {cloud:false,github:mode==='AUTO',reason:valid?'QUOTA_CUTOFF':'QUOTA_UNKNOWN'};
 return {cloud:true,github:mode==='AUTO',reason:usagePercent>=80?'QUOTA_WARNING':'QUOTA_OK'};
}
