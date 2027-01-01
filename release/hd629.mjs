const host='https://629.asstrades.workers.dev';
export async function addHD629(form,png,env,send=fetch){
 if(env?.HD629_ACTIVE!=='true'||!env.CONTROL_TOKEN||env.CONTROL_URL!==host)return false;
 try{
  const id='hd629_'+crypto.randomUUID().replaceAll('-','');
  const r=await send(host+'/hd629/store/'+id,{method:'POST',redirect:'error',headers:{authorization:'Bearer '+env.CONTROL_TOKEN,'content-type':'image/png'},body:png,signal:AbortSignal.timeout(10000)});
  if(r.status!==204)return false;
  form.set('reply_markup',JSON.stringify({inline_keyboard:[[{text:'View Original HD · 48h',callback_data:id}]]}));
  return true;
 }catch{return false}
}
