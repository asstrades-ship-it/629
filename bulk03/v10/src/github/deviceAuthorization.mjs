const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const hash=async s=>hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)));
export async function deviceAuthorization(request,env,path){
 const bearer=request.headers.get('Authorization')||'';
 const master=typeof env.CONTROL_TOKEN==='string'&&env.CONTROL_TOKEN.length>=32&&bearer==='Bearer '+env.CONTROL_TOKEN;
 const db=env.CONTROL_DB,now=Date.now();
 const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
 if(path==='/background/device-session'&&request.method==='POST'&&master){
 const token='device_'+hex(crypto.getRandomValues(new Uint8Array(32))),expires=now+7*86400000;
 await db.prepare('DELETE FROM v12_device_sessions WHERE expires_at<=?').bind(now).run();
 await db.prepare('INSERT INTO v12_device_sessions(token_hash,expires_at) VALUES(?,?)').bind(await hash(token),expires).run();
 return {response:reply({ok:true,token,expires})};
 }
 if(master&&path!=='/background/device-session')return {allowed:true};
 const token=bearer.slice(7);
 if(!/^device_[a-f0-9]{64}$/.test(token)||!bearer.startsWith('Bearer '))return {allowed:false};
 const digest=await hash(token);
 if(path==='/background/device-session'&&request.method==='DELETE'){await db.prepare('DELETE FROM v12_device_sessions WHERE token_hash=?').bind(digest).run();return {response:reply({ok:true})};}
 if(!['/background/monitor','/background/settings','/background/notifications'].includes(path))return {allowed:false};
 const row=await db.prepare('SELECT expires_at FROM v12_device_sessions WHERE token_hash=? AND expires_at>?').bind(digest,now).first();
 return {allowed:!!row};
}
