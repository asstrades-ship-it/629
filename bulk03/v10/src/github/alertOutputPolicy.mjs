// The scheduled scanner may calculate WAIT and information for charts and
// snapshots, but neither those decisions nor periodic status are deliveries.
export const actionableAlert=action=>['BUY','SELL','EXIT','SL','TARGET'].includes(action);
export function queuedAlertAction(job){
 if(actionableAlert(job?.action))return job.action;
 if(job?.action!==undefined)return null;
 const first=job?.messages?.[0]??'';
 const entry=/^SIGNAL ALERT — FRESH (BUY|SELL) — AUTO ORDERS OFF(?:\n|$)/.exec(first);
 if(entry)return entry[1];
 const close=/^TRADE MANAGEMENT ALERT — (EXIT|SL|TARGET) — NOT A NEW ENTRY — AUTO ORDERS OFF(?:\n|$)/.exec(first);
 if(close)return close[1];
 // Old queued trade-management events have the original close in their key.
 const match=/^\w+:\d+:(EXIT|SL|TARGET)$/.exec(job?.eventKey??'');
 return match?match[1]:null;
}
export function enabledAlertPhoto(chart,settings){
 const field={1:'charts',2:'hdChart',3:'darkChart'}[chart.pageNumber];
 return field?settings[field]===true:true;
}
