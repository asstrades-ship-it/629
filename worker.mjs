export function wrap629HD(base){
 const enc=new TextEncoder();
 const hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('');
 const secret=async env=>hex(await crypto.subtle.digest('SHA-256',enc.encode('629:telegram:hd:v1:'+env.TELEGRAM_BOT_TOKEN.trim())));
 const equal=(a,b)=>{if(!a||!b||a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0};
 const reply=status=>new Response(null,{status,headers:{'Cache-Control':'no-store'}});
 const valid=k=>/^hd629_[0-9a-f]{32}$/.test(k);
 async function handle(req,env,ctx,path){
  if(req.method!=='POST')return reply(405);
  if(path==='/hd629/telegram'){
   if(!equal(req.headers.get('X-Telegram-Bot-Api-Secret-Token'),await secret(env)))return reply(403);
   const q=(await req.json()).callback_query,m=q?.message,chat=String(env.TELEGRAM_CHAT_ID).trim();
   if(!q||!valid(q.data)||m?.chat?.type!=='private'||String(m.chat.id)!==chat||String(q.from.id)!==chat||!m.photo?.length||!m.reply_markup?.inline_keyboard?.some(row=>row.some(b=>b.callback_data===q.data)))return reply(200);
   const api=async(method,body)=>{
    const multi=body instanceof FormData;
    const r=await fetch('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN.trim()+'/'+method,{method:'POST',redirect:'manual',headers:multi?{}:{'Content-Type':'application/json'},body:multi?body:JSON.stringify(body)});
    return r.json();
   };
   const answer=text=>api('answerCallbackQuery',{callback_query_id:q.id,text}).catch(()=>null);
   const png=await env.HD629.get(q.data,'arrayBuffer');
   if(!png){await answer(Date.now()/1000-m.date>=172800?'HD copy expired after 48 hours.':'HD copy unavailable. Try again in one minute.');return reply(200)}
   ctx.waitUntil(answer('Loading original PNG in this message'));
   const form=new FormData();
   form.set('chat_id',chat);form.set('message_id',String(m.message_id));
   form.set('media',JSON.stringify({type:'document',media:'attach://original',caption:m.caption??'',disable_content_type_detection:true}));
   form.set('original',new Blob([png],{type:'image/png'}),'629-Original-HD.png');
   const r=await api('editMessageMedia',form);
   if(!r.ok&&r.error_code>=500)return reply(503);
   return reply(200);
  }
  if(!equal(req.headers.get('authorization'),'Bearer '+env.CONTROL_TOKEN)||!env.CONTROL_TOKEN)return reply(403);
  if(path==='/hd629/ready'){
   if(!equal(req.headers.get('X-HD-Proof'),await secret(env))||!equal(req.headers.get('X-HD-Chat'),String(env.TELEGRAM_CHAT_ID).trim()))return reply(403);
   await env.HD629.get('probe');return reply(204);
  }
  const id=path.slice('/hd629/store/'.length);
  if(!path.startsWith('/hd629/store/')||!valid(id))return reply(404);
  const bytes=await req.arrayBuffer(),view=new DataView(bytes);
  if(bytes.byteLength<32||bytes.byteLength>10000000||view.getUint32(0)!==0x89504e47||view.getUint32(16)!==2160||view.getUint32(20)!==5634)return reply(422);
  await env.HD629.put(id,bytes,{expirationTtl:172800});return reply(204);
 }
 return {...base,fetch(req,env,ctx){
  const path=new URL(req.url).pathname;
  if(!path.startsWith('/hd629/'))return base.fetch(req,env,ctx);
  return handle(req,env,ctx,path).catch(()=>reply(503));
 }};
}
