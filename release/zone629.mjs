import {RESOLUTION_MS} from '../core/dataValidator.mjs';
import {formatIstTimestamp} from '../core/istTime.mjs';

const sideOf = z => z === 'ABOVE' ? 'BUY' : z === 'BELOW' ? 'SELL' : null;
const fmt = n => Number.isFinite(n) ? n.toFixed(2) : 'N/A';
export function zoneState629(close,wma,ema) {
  if (![close,wma,ema].every(Number.isFinite)) return 'WAIT DATA';
  return close > Math.max(wma,ema) ? 'ABOVE' : close < Math.min(wma,ema) ? 'BELOW' : 'INSIDE';
}
// Chart rows in the saved monitor are completed UTC-open bars and aligned overlay arrays.
// Reject explicitly incomplete bars, nonmatching close times, gaps, and missing series.
export function readZoneFrame629(panel,at) {
  const span=RESOLUTION_MS[panel?.tf];
  const bad={state:'WAIT DATA',bars:[],closedAt:null,freshSide:null};
  if (!span || !Number.isSafeInteger(at) || (panel?.missing||panel?.closed===false||panel?.complete===false)) return bad;
  const rows=panel.candles, w=panel.overlays?.WMA12C?.values, e=panel.overlays?.EMA21C?.values;
  if (!Array.isArray(rows)||rows.length<2||w?.length!==rows.length||e?.length!==rows.length) return bad;
  const closedAt=Math.floor(at/span)*span;
  if (panel.closedAt!==closedAt || rows.at(-1).ts+span!==closedAt) return bad;
  if (rows.some((b,i)=>!Number.isSafeInteger(b.ts)||b.ts%span!==0||b.ts+span>at||
      b.closed===false||b.complete===false||b.completed===false||
      (i>0&&b.ts!==rows[i-1].ts+span))) return bad;
  const bars=rows.map((b,i)=>({at:b.ts+span,close:b.close,low:Math.min(w[i],e[i]),high:Math.max(w[i],e[i]),state:zoneState629(b.close,w[i],e[i])}));
  const last=bars.at(-1),prev=bars.at(-2);
  if (last.state==='WAIT DATA'||prev.state==='WAIT DATA') return bad;
  const freshSide=last.state!==prev.state?sideOf(last.state):null;
  // An observed fresh 5m break remains active while every subsequent closed 5m bar stays outside.
  let i=bars.length-1;
  while(i>0&&bars[i-1].state===last.state)i--;
  const breakAt=sideOf(last.state)&&i>0&&bars[i-1].state!=='WAIT DATA'?bars[i].at:null;
  return {...last,bars,closedAt,freshSide,breakAt};
}
export function evaluateZone629({panels,decision,market,at,lastZoneClose=0}) {
  const five=readZoneFrame629(panels?.find(p=>p.tf==='5m'),at);
  const fifteen=readZoneFrame629(panels?.find(p=>p.tf==='15m'),at);
  const base={market,at,zone5:five.state,zone15:fifteen.state,early:false,confirmed:false,entryAuthorized:false,autoOrders:false,side:null,kind:'WAIT',reason:'NO FRESH ZONE BREAK'};
  if (!Number.isSafeInteger(at)||at%300000||!Number.isSafeInteger(lastZoneClose)||lastZoneClose>=at) return {...base,reason:'NOT A FRESH 5M CLOSE'};
  if (five.state==='WAIT DATA'||fifteen.state==='WAIT DATA') return {...base,reason:'WAIT DATA'};
  if(at%900000===0&&five.close!==fifteen.close)return {...base,reason:'MISMATCHED 5M / 15M CLOSE'};
  const current=sideOf(five.state),fresh15=at%900000===0?fifteen.freshSide:null;
  const wmaPanel=panels.find(p=>p.signalScope==='ENTRY'&&p.entryAuthorized===true&&p.signalFresh===true&&p.signalMarker?.authorized===true&&p.signalMarker?.completed===true&&p.signalMarker?.fresh===true&&p.signalMarker?.closedAt===at&&p.closedAt===at&&p.signal===decision?.action&&p.signalMarker.side===decision?.action);
  const plan=decision?.plan;
  const wmaApproved=wmaPanel&&plan&&plan.side===decision.action&&plan.closed===at&&plan.frame===wmaPanel.tf&&(!plan.market||plan.market===market)&&['BUY','SELL'].includes(decision.action)&&[plan.entry,plan.stop,plan.target,plan.risk].every(Number.isFinite)&&plan.risk>0;
  const p=panels.find(x=>x.tf==='5m'),m=p?.signalMarker;
  const held=decision?.action==='WAIT'&&!decision.completedPlan&&!/^WAIT.DATA/.test(decision.reason??'')&&
   plan?.frame==='5m'&&plan.side===fresh15&&(!plan.market||plan.market===market)&&
   Number.isSafeInteger(plan.closed)&&plan.closed<at&&plan.closed%300000===0&&
   [plan.entry,plan.stop,plan.target,plan.risk].every(Number.isFinite)&&plan.risk>0&&
   p.signalScope==='ENTRY'&&p.signal==='HOLD'&&p.holdSide===plan.side&&
   m?.authorized===true&&m.completed===true&&m.side===plan.side&&m.closedAt===plan.closed&&m.price===plan.entry;
  if (fresh15&&fresh15===current&&five.breakAt!==null&&five.breakAt<at&&(held||(wmaApproved&&decision.action===fresh15)))
    return {...base,kind:'CONFIRMED',reason:'FRESH 15M BREAK + ACTIVE 5M BREAK + APPROVED WMA',side:fresh15,confirmed:true,entryAuthorized:true,breakAt:five.breakAt};
  if (five.freshSide) return {...base,kind:'EARLY',reason:'5M BREAK - NOT A NEW ENTRY',early:true,side:five.freshSide,breakAt:five.breakAt};
  return {...base,reason:five.state==='INSIDE'?'5M INSIDE ZONE':fresh15?'15M BREAK WITHOUT ALIGNED FRESH WMA / 5M BREAK':'WAIT FOR FRESH 15M BREAK'};
}
