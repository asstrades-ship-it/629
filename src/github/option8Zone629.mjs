// Offline preview lane. Never modifies the existing WMA plan, scanner, or delivery state.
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
  if (fresh15&&fresh15===current&&five.breakAt!==null&&wmaApproved&&decision.action===fresh15)
    return {...base,kind:'CONFIRMED',reason:'FRESH 15M BREAK + ACTIVE 5M BREAK + APPROVED WMA',side:fresh15,confirmed:true,entryAuthorized:true,breakAt:five.breakAt};
  if (five.freshSide) return {...base,kind:'EARLY',reason:'5M BREAK - NOT A NEW ENTRY',early:true,side:five.freshSide,breakAt:five.breakAt};
  return {...base,reason:five.state==='INSIDE'?'5M INSIDE ZONE':fresh15?'15M BREAK WITHOUT ALIGNED FRESH WMA / 5M BREAK':'WAIT FOR FRESH 15M BREAK'};
}
function planLines(p,price) {
  if (!p||!['BUY','SELL'].includes(p.side)) return [];
  const sign=p.side==='BUY'?1:-1;
  const out=['ENTRY '+fmt(p.entry)+' | SL '+fmt(p.stop)];
  const ts=[1,2,3].map(r=>[r,p.entry+sign*p.risk*r]).filter(([,v])=>Number.isFinite(v)&&Number.isFinite(p.target)&&p.risk>0&&sign*(p.target-v)>=-0.000001);
  if(ts.length)out.push(ts.map(([r,v])=>'T'+r+' '+fmt(v)).join(' | '));
  out.push('FINAL '+fmt(p.target));
  if(Number.isFinite(price)&&Number.isFinite(p.entry))out.push('POINTS '+fmt(sign*(price-p.entry))+' | Money P&L unavailable (signal only)');
  return out;
}
// This builds ONE standalone offline preview envelope, not an outbox record.
// It keeps the existing monitor unmodified (including its original messages).
export function buildOption8Preview629({monitor,market,at,lastZoneClose=0,maZoneShading=true}) {
  const main=monitor?.report?.charts?.find(c=>c.pageNumber===1)??monitor?.charts?.find(c=>c.pageNumber===1);
  if (!main) throw Error('IMAGE 1 MISSING');
  if(main.market&&main.market!==market)throw Error('MARKET MISMATCH');
  const decision=monitor.decision, chart=structuredClone(main);
  const zone=evaluateZone629({panels:chart.panels,decision,market,at,lastZoneClose});
  const wma=decision?.action??'WAIT';
  const original=monitor.report?.silent===false&&Array.isArray(monitor.report.messages)&&monitor.report.messages.length>0;
  const event=zone.kind!=='WAIT';
  const fresh=Number.isSafeInteger(at)&&at%300000===0&&Number.isSafeInteger(lastZoneClose)&&lastZoneClose<at;
  const lines=['629 '+market+' | '+formatIstTimestamp(at),'HISTORICAL / OFFLINE PREVIEW - NOT LIVE','WMA SIGNAL: '+wma+(original?' (EXISTING REPORT)':''),'ZONE CHECK: '+(zone.kind==='EARLY'?'EARLY '+(zone.side==='BUY'?'UP':'DOWN')+' - NOT ENTRY':zone.kind==='CONFIRMED'?zone.side+' CONFIRMED':'WAIT - '+zone.reason),'5M '+zone.zone5+' | 15M '+zone.zone15];
  const planFrame=(decision?.completedPlan??decision?.plan)?.frame??'5m';
  const price=chart.panels.find(p=>p.tf===planFrame)?.close;
  if(original||zone.confirmed)lines.push(...planLines(decision.completedPlan??decision.plan,decision.price??price));
  lines.push('AUTO ORDERS OFF');
  chart.zonePreview=true; chart.maZoneShading=maZoneShading!==false; chart.historicalTest=true; chart.option8Preview=true;
  for(const p of chart.panels) {
    const v=readZoneFrame629(p,at);
    p.zoneStatus=v.state;
    if(p.tf==='5m'||p.tf==='15m')p.zoneLane=p.tf==='5m'&&zone.kind==='EARLY'?'EARLY '+(zone.side==='BUY'?'UP':'DOWN')+' / NO ENTRY':p.tf==='15m'&&zone.confirmed?zone.side+' CONFIRMED':'WAIT';
    if(p.signalScope==='ENTRY'&&(decision?.plan||decision?.completedPlan)) {
      const plan=decision.completedPlan??decision.plan;
      // Keep original levels and original target; add only recorded risk milestones within that target.
      const sign=plan.side==='BUY'?1:plan.side==='SELL'?-1:0;
      const newLevels=[1,2,3].map(r=>['T'+r,plan.entry+sign*plan.risk*r]).filter(([,v])=>sign&&plan.risk>0&&Number.isFinite(v)&&Number.isFinite(plan.target)&&sign*(plan.target-v)>=-0.000001);
      if(!decision.completedPlan&&Array.isArray(p.tradeLevels)) {
        p.tradeLevels=[...p.tradeLevels.filter(([k,v])=>!/^T[123]$/.test(k)&&!(k==='TARGET'&&newLevels.some(([,n])=>Math.abs(n-v)<=0.000001))),...newLevels];
        const text=planLines(plan,p.close).filter(x=>!x.includes('Money')).join(' | ');
        p.levelText=text+' | PTS '+fmt(p.points);
      }
    }
  }
  return {zone,wma,chart,text:lines.join('\n'),originalReport:monitor.report,previewCount:fresh&&(original||event)?{text:1,image:1}:{text:0,image:0},key:market+'/'+at,autoOrders:false};
}
