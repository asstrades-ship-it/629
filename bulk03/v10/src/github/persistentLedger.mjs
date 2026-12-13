// Runtime-neutral immutable claim, usable by Workers and Node.
export async function claimResearchEvent(event,{token,repository,branch='main',fetchFn=fetch}={}){
 if(repository!=='asstrades-ship-it/delta-btc-monitor'||!token||!event?.eventId)throw Error('LEDGER_CONFIG_INVALID');
 const bytes=new TextEncoder().encode(event.eventId);
 const key=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 const url=`https://api.github.com/repos/${repository}/contents/.asstrades-research-ledger/${key}.json`;
 const headers={Authorization:`Bearer ${token}`,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'};
 const get=()=>fetchFn(`${url}?ref=${encodeURIComponent(branch)}`,{headers});
 const verify=async r=>{const b=await r.json();const prior=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b.content),c=>c.charCodeAt(0))));if(prior.eventId!==event.eventId||prior.account!=='ASSTRADES')throw Error('LEDGER_MISMATCH');return false;};
 const before=await get();if(before.ok)return verify(before);if(before.status!==404)throw Error('LEDGER_READ_FAILED');
 const content=btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify({account:'ASSTRADES',eventId:event.eventId}))));
 const result=await fetchFn(url,{method:'PUT',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({branch,message:'Record ASSTRADES research event',content})});
 if(result.status===201)return true;
 if([409,422].includes(result.status)){const after=await get();if(after.ok)return verify(after);}
 throw Error('LEDGER_CLAIM_UNCONFIRMED');
}
