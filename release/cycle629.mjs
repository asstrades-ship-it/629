import {targetLevels629} from './approvedEvents629.mjs';
import {evaluateZone629,readZoneFrame629} from './zone629.mjs';
const step=300000,quarter=900000;
const valid=p=>p&&['BUY','SELL'].includes(p.side)&&[p.closed,p.entry,p.stop,p.target,p.risk].every(Number.isFinite)&&p.risk>0&&Math.min(p.entry,p.stop,p.target)>0&&(p.side==='BUY'?p.stop<p.entry&&p.entry<p.target:p.stop>p.entry&&p.entry>p.target);
export function advance629({prior,panels,decision,market,at}){
 const old=prior??{version:1,market,cursor:0,plan:null,hits:{}};
 const quiet=reason=>({state:old,events:[],reason});
 if(old.version!==1||old.market!==market||!Number.isSafeInteger(old.cursor)||!Number.isSafeInteger(at)||at%step||old.cursor>=at)return quiet('STALE');
 const five=panels.find(p=>p.tf==='5m'),fifteen=panels.find(p=>p.tf==='15m');
 const f=readZoneFrame629(five,at),q=readZoneFrame629(fifteen,at);
 if(!f.closedAt||!q.closedAt||(at%quarter===0&&f.close!==q.close))return quiet('WAIT DATA');
 const state={...old,cursor:at,hits:{...old.hits}},events=[];
 const zone=evaluateZone629({panels,decision,market,at,lastZoneClose:old.cursor});
 if(!old.plan){
  const p=decision?.plan;
  if(zone.confirmed&&valid(p)&&p.side===zone.side){
   const sign=p.side==='BUY'?1:-1,entry=f.close,risk=(fifteen.zoneAtr??fifteen.atr)*1.5,rr=p.rr??Math.abs(p.target-p.entry)/p.risk;
   if(!Number.isFinite(risk)||risk<=0||!Number.isFinite(rr)||rr<=0)return quiet('WAIT DATA');
   const stop=entry-sign*risk,target=entry+sign*risk*rr;
   if(!(stop>0&&target>0))return quiet('INVALID LEVELS');
   state.plan={side:p.side,closed:at,entry,risk,stop,target,rr,frame:'15m',market};
   state.hits={};events.push({action:p.side,at});
  }
  return {state,events,zone,price:f.close};
 }
 const p=old.plan;
 if(!valid(p)||p.closed>old.cursor||p.market!==market||p.frame!=='15m')return quiet('INVALID PLAN');
 const rows=five.candles.filter(r=>r.ts>=old.cursor);
 if(!rows.length||rows[0].ts!==old.cursor)return quiet('GAP');
 const long=p.side==='BUY';
 for(const bar of rows){
  if(![bar.low,bar.high,bar.close].every(Number.isFinite)||bar.high<bar.close||bar.low>bar.close)return quiet('WAIT DATA');
  const t=bar.ts+step;
  let action=null,price=null;
  if(long?bar.low<=p.stop:bar.high>=p.stop){action='SL';price=p.stop}
  else{
   for(const level of targetLevels629(p)){
    if(!state.hits[level.n]&&(long?bar.high>=level.price:bar.low<=level.price)){
     state.hits[level.n]=t;
     if(!level.final)events.push({action:'T'+level.n,at:t});
    }
   }
   if(long?bar.high>=p.target:bar.low<=p.target){action='TARGET';price=p.target}
   else if(t%quarter===0){
    const i=q.bars.findIndex(x=>x.at===t),w=fifteen.overlays.WMA12C.values;
    if(i<1||![w[i],w[i-1]].every(Number.isFinite)||q.bars[i].close!==bar.close)return quiet('GAP');
    const prev=q.bars[i-1].close-w[i-1],now=bar.close-w[i];
    if(long?prev>=0&&now<0:prev<=0&&now>0){action='EXIT';price=bar.close}
   }
  }
  if(action){
   events.push({action,at:t});
   const completed={plan:p,action,closed:t,price,hits:state.hits};
   state.plan=null;state.hits={};
   return {state,events,zone,completed,price:f.close};
  }
 }
 return {state,events,zone,price:f.close};
}
