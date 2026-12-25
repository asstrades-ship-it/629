export function cloudReadiness(env={}){
 const present=k=>typeof env[k]==='string'&&env[k].trim().length>0;
 const checks={database:typeof env.CONTROL_DB?.prepare==='function',controlToken:present('CONTROL_TOKEN')&&env.CONTROL_TOKEN.length>=32,cronToken:present('CF_CRON_TOKEN'),telegram:present('TELEGRAM_BOT_TOKEN')&&present('TELEGRAM_CHAT_ID'),webPush:present('VAPID_PUBLIC_KEY')&&present('VAPID_PRIVATE_KEY'),scanEnabled:env.CLOUD_SCAN_READY==='true',deliveryEnabled:env.CLOUD_DELIVERY_READY==='true',cronEnabled:env.CLOUD_CRON_READY==='true'};
 return {account:'ASSTRADES',checks,configured:Object.values(checks).every(Boolean),deliveryVerified:false,autoOrders:false};
}
