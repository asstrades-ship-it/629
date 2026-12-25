// No network delivery in this build. Classify a simulated Telegram response.
export function classifyTelegramOutcome({status,body,transportError=false}={}){
 if(transportError || !Number.isInteger(status) || status>=500) return 'UNCERTAIN';
 if(status>=200 && status<300 && body?.ok===true && Number.isInteger(body?.result?.message_id)) return 'SENT';
 if(status>=400 && status<500 && body?.ok===false) return 'FAILED';
 return 'UNCERTAIN';
}

// Explicitly injected transport for research tests only; no production sending.
export async function simulateDelivery(event,{claim,transport,account='ASSTRADES'}={}) {
 if(account!=='ASSTRADES'||!event?.eventId||typeof claim!=='function'||typeof transport!=='function') throw Error('DELIVERY_CONFIG_INVALID');
 if(!await claim(event)) return 'DUPLICATE';
 try {return classifyTelegramOutcome(await transport(event));} catch {return 'UNCERTAIN';}
}
