export async function telegramTest({env={},fetchFn=fetch}={}){
 if(env.ACCOUNT_ISOLATION_ID!=='ASSTRADES'||env.TELEGRAM_TEST_APPROVED!=='true'||env.AUTO_ORDERS!=='false'||env.TELEGRAM_LIVE!=='false')return {ok:false,reason:'TEST_NOT_AUTHORIZED'};
 const token=env.ASSTRADES_TELEGRAM_BOT_TOKEN,chat=env.ASSTRADES_TELEGRAM_CHAT_ID;
 if(!/^\d+:[A-Za-z0-9_-]+$/.test(token||'')||! /^-?\d+$/.test(chat||''))return {ok:false,reason:'MISSING_TEST_SECRETS'};
 try{
 const identity=await fetchFn('https://api.telegram.org/bot'+token+'/getMe',{signal:AbortSignal.timeout(10000)});
 const data=await identity.json();
 if(!identity.ok||data.ok!==true||data.result?.username?.toLowerCase()!=='asstradesbot')return {ok:false,reason:'BOT_IDENTITY_MISMATCH'};
 const response=await fetchFn('https://api.telegram.org/bot'+token+'/sendMessage',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:chat,text:'ASSTRADES V10 | TELEGRAM TEST | BTCUSD 15m | Research only | No orders'}),signal:AbortSignal.timeout(10000)});
 const body=await response.json();return {ok:response.ok&&body.ok===true,reason:response.ok&&body.ok===true?'TEST_SENT':'DELIVERY_FAILED'};
 }catch{return {ok:false,reason:'TELEGRAM_REQUEST_FAILED'}}
}
