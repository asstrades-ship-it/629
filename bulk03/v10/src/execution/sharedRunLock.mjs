// A single cross-slot lock. No automatic expiry: an uncertain owner must fail closed.
export async function acquireSharedRunLock(env,fetchFn=fetch){
 const repo=env.RESEARCH_LEDGER_REPOSITORY||env.GITHUB_REPOSITORY, branch=env.RESEARCH_LEDGER_BRANCH;
 if(repo!=='asstrades-ship-it/delta-btc-monitor'||!branch||!env.RESEARCH_LEDGER_TOKEN)throw Error('LOCK_CONFIG');
 const url=`https://api.github.com/repos/${repo}/contents/.asstrades-run-lock.json`;
 const headers={Authorization:`Bearer ${env.RESEARCH_LEDGER_TOKEN}`,Accept:'application/vnd.github+json','Content-Type':'application/json'};
 const owner=crypto.randomUUID();
 const r=await fetchFn(url,{method:'PUT',headers,body:JSON.stringify({branch,message:'Acquire research run lock',content:btoa(JSON.stringify({account:'ASSTRADES',owner}))})});
 if([409,422].includes(r.status))return null;
 if(r.status!==201)throw Error('LOCK_UNCONFIRMED');
 const sha=(await r.json()).content?.sha;if(!sha)throw Error('LOCK_SHA_MISSING');
 return async()=>{const d=await fetchFn(url,{method:'DELETE',headers,body:JSON.stringify({branch,sha,message:'Release research run lock'})});if(!d.ok)throw Error('LOCK_RELEASE_UNCONFIRMED');};
}

// Explicit operator recovery; never delete a lock on age alone.
export async function recoverSharedRunLock(env,{bothStopped=false,expectedOwner,expectedSha}={},fetchFn=fetch){
 if(bothStopped!==true||!expectedOwner||!expectedSha)throw Error('RECOVERY_CONFIRMATION_REQUIRED');
 const repo=env.RESEARCH_LEDGER_REPOSITORY||env.GITHUB_REPOSITORY,branch=env.RESEARCH_LEDGER_BRANCH;
 if(repo!=='asstrades-ship-it/delta-btc-monitor'||!branch||!env.RESEARCH_LEDGER_TOKEN)throw Error('LOCK_CONFIG');
 const url=`https://api.github.com/repos/${repo}/contents/.asstrades-run-lock.json`;
 const headers={Authorization:`Bearer ${env.RESEARCH_LEDGER_TOKEN}`,Accept:'application/vnd.github+json','Content-Type':'application/json'};
 const r=await fetchFn(`${url}?ref=${encodeURIComponent(branch)}`,{headers});
 if(!r.ok)throw Error('RECOVERY_READ_UNCONFIRMED');
 const b=await r.json();const lock=JSON.parse(atob(b.content));
 if(b.sha!==expectedSha||lock.owner!==expectedOwner||lock.account!=='ASSTRADES')throw Error('RECOVERY_LOCK_CHANGED');
 const d=await fetchFn(url,{method:'DELETE',headers,body:JSON.stringify({branch,sha:expectedSha,message:'Operator confirmed stopped ASSTRADES scanners'})});
 if(!d.ok)throw Error('RECOVERY_DELETE_UNCONFIRMED');
 return {recovered:true};
}
