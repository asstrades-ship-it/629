import {formatIstTimestamp} from '../core/istTime.mjs';
import {targetLevels629} from './approvedEvents629.mjs';
import {statusEmoji629} from './chartStatus629.mjs';

const FRAMES=['1m','3m','5m','15m','30m','1h','2h','4h','6h','1d'];
const ENTRY=['BUY','SELL'];
const TERMINAL=['SL','TARGET','EXIT'];
const fmt=n=>Number.isFinite(n)?n.toFixed(2):'N/A';
const date=t=>Number.isSafeInteger(t)?formatIstTimestamp(t):'WAIT DATA';
const unique=lines=>[...new Set(lines.filter(Boolean))];
const actionName=a=>String(a??'EVENT').replaceAll('_',' ');
const eventName=a=>/^TARGET_[123]$/.test(a??'')?actionName(a)+' REACHED':actionName(a);
const safePanel=(panels,frame,at)=>panels.find(p=>p.tf===frame&&!p.missing&&Number.isSafeInteger(p.closedAt)&&p.closedAt<=at);
const signalStatus=p=>{
 const d=p?.direction??'WAIT DATA',s=p?.signal??'WAIT';
 const label=s==='HOLD'?'HOLD'+(ENTRY.includes(p?.holdSide)?' '+p.holdSide:''):s;
 return statusEmoji629(d)+' '+d+' / '+statusEmoji629(s)+' '+label;
};
export function compactMtf629(panels,at){
 const entries=[],groups=new Map();
 for(const tf of FRAMES){
  const p=safePanel(panels,tf,at);
  const status=p?signalStatus(p):'🟡 WAIT DATA';
  if(p?.signalScope==='ENTRY'){entries.push(tf+' | '+status+' | ENTRY FRAME');continue;}
  const list=groups.get(status)??[];list.push(tf);groups.set(status,list);
 }
 return ['ALL TIMEFRAMES — STATUS ONLY',...entries,'CHART ONLY (not new entries)',...[...groups].map(([status,frames])=>frames.join(', ')+' | '+status)];
}
function exactPrimary(claim,decision){
 const plan=decision?.completedPlan??decision?.plan,action=decision?.action;
 if(!claim||!plan||![...ENTRY,...TERMINAL].includes(action)||plan.frame!==claim.frame)return null;
 if(ENTRY.includes(action)&&(!decision.completedPlan&&plan.side===action&&plan.closed===claim.close))return {plan,action};
 if(TERMINAL.includes(action)&&decision.completedPlan===plan&&decision.closed===claim.close&&ENTRY.includes(plan.side))return {plan,action};
 return null;
}
function confirmedHold(g,decision,panels,at){
 const p=decision?.plan,chart=safePanel(panels,g.frame,at);
 // Never label an old event or another frame as the active entry. A chart
 // available at the exact event candle must corroborate the HOLD direction.
 if(decision?.action!=='WAIT'||!p||!ENTRY.includes(p.side)||p.frame!==g.frame||!Number.isSafeInteger(p.closed)||p.closed>=g.close||g.close!==at||/^WAIT.DATA/.test(decision.reason??''))return null;
 if(chart&&(chart.closedAt!==g.close||chart.signal!=='HOLD'||chart.holdSide!==p.side||chart.signalScope!=='ENTRY'))return null;
 return p;
}
const levelsLine=p=>{
 const levels=targetLevels629(p);
 const lines=levels.map(t=>'T'+t.n+': '+fmt(t.price)+(t.final?' (FINAL)':''));
 if(!levels.some(t=>t.final))lines.push('Final target: '+fmt(p.target));
 return lines.join('\n');
};
const original=p=>'Original '+p.side+': '+fmt(p.entry)+' | '+date(p.closed);

function closedTargetLines629(plan,decision,chart,events,verified){
 const levels=targetLevels629(plan);
 const reached=new Map();
 const marker=chart?.signalMarker;
 const terminal=chart?.terminalMarker;

 const samePrice=(a,b)=>
  Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-7;

 const exactChart=
  chart?.closedAt===decision.closed&&
  chart.signalScope==='ENTRY'&&
  marker?.authorized===true&&
  marker.closedAt===plan.closed&&
  marker.side===plan.side&&
  samePrice(marker.price,plan.entry)&&
  terminal?.side===decision.action&&
  terminal.closeSide===plan.side&&
  terminal.closedAt===decision.closed&&
  samePrice(terminal.price,decision.price);

 if(exactChart){
  for(const m of chart.milestoneMarkers??[]){
   const level=levels.find(x=>
    m.side==='T'+x.n&&samePrice(x.price,m.price)
   );

   if(!level||level.final||
      !Number.isSafeInteger(m.closedAt)||
      m.closedAt<=plan.closed||
      m.closedAt>decision.closed||
      (decision.action==='SL'&&m.closedAt===decision.closed))
    continue;

   const prior=reached.get(level.n);

   if(!Number.isSafeInteger(prior)||m.closedAt<prior)
    reached.set(level.n,m.closedAt);
  }
 }

 const finalHit=decision.action==='TARGET'&&
  samePrice(decision.price,plan.target)&&
  Number.isSafeInteger(decision.closed)&&
  decision.closed>plan.closed;

 if(finalHit){
  for(const level of levels)
   if(level.final)reached.set(level.n,decision.closed);
 }

 for(const e of events){
  const match=String(e.action).match(/^TARGET_([123])$/);
  if(!match)continue;

  const n=Number(match[1]);
  const level=levels.find(x=>x.n===n);

  if(!level||reached.get(n)!==e.close)continue;

  const expected=[
   'TARGET '+n+' REACHED | '+plan.side+' | NOT A NEW ENTRY',
   'Original '+plan.side+' candle close: '+date(plan.closed),
   'Entry: '+fmt(plan.entry)+' | T'+n+': '+fmt(level.price)+' | SL: '+fmt(plan.stop)+' | Final target: '+fmt(plan.target)
  ];

  const raw=String(e.message??'').split('\n').map(x=>x.trim());

  if(expected.every(line=>raw.includes(line)))
   verified.add(e);
 }

 const lines=levels.map(level=>
  'T'+level.n+': '+fmt(level.price)+
  (level.final?' (FINAL)':'')+
  (reached.has(level.n)?
   ' | HIT @ '+date(reached.get(level.n)):
   ' | NOT CONFIRMED')
 );

 if(!levels.some(x=>x.final))
  lines.push('Final target: '+fmt(plan.target)+
   (finalHit?' | HIT @ '+date(decision.closed):' | NOT CONFIRMED'));

 return lines;
}

function oldDetail(claim,market){
 return (claim.report.messages??[]).flatMap(m=>String(m).split('\n').slice(1)).filter(l=>l&&l!=='629 '+market&&l!=='Auto orders OFF'&&!l.startsWith('Candle close: ')&&!l.startsWith('629 '+market+' | '));
}
function eventLine(e,hold,primary){
 const raw=String(e.message??'');
 const line=raw.split('\n')[0];
 const short=line.split(' | ')[0];
 const a=e.action;
 if(a==='RETEST'){
  const dir=line.match(/RETEST CONFIRMED (LONG|SHORT)\b/i)?.[1]?.toUpperCase()??(line.match(/^RETEST_(BUY|SELL)\b/i)?.[1]?.toUpperCase()==='BUY'?'LONG':/^RETEST_SELL\b/i.test(line)?'SHORT':null);
  const side=dir==='LONG'?'BUY':dir==='SHORT'?'SELL':null;
  const entry=primary&&ENTRY.includes(primary.action)&&primary.plan.reason==='CONFIRMED_RETEST_NO_FRESH_CROSSOVER'&&side===primary.action;
  const active=hold&&side===hold.side;
  return '🔄 '+short+(entry?' | ENTRY RETEST':active?' | EXISTING SIGNAL':' | INFORMATION ONLY — NOT A NEW ENTRY');
 }
 if(/^TARGET_[123]$/.test(a??''))return '🟩 '+line+' | '+date(e.close)+(hold||primary?'':(raw.includes('\n')?'\n'+raw.split('\n').slice(1).join('\n'):''));
 if(['MA_CROSSOVER','MA_CROSSUNDER'].includes(a))
  return statusEmoji629(a)+' '+short.toUpperCase()+' | INFORMATION ONLY';
 return statusEmoji629(a)+' '+line.replace(/\s*\|\s*information only\s*\|/i,' | ')+' | INFORMATION ONLY';
}
export function compactGroups629({market,claims,monitor,panels,at,prefs}){
 const groups=new Map();
 for(const claim of claims){
  const key=claim.frame+':'+claim.close;
  const g=groups.get(key)??{frame:claim.frame,close:claim.close,claims:[],actions:[]};
  g.claims.push(claim);
  g.actions.push(...(claim.report.actions??[claim.report.action??(claim.primary?monitor?.decision?.action:undefined)]).filter(Boolean));
  groups.set(key,g);
 }
 const notes=[],labels=[];
 const priority=g=>{
        const pc=g.claims.find(x=>x.primary);
        if(exactPrimary(pc,monitor?.decision))return 0;
        if(!pc&&confirmedHold(g,monitor?.decision,panels,at))return 1;
        return 2;
    };
    for(const g of [...groups.values()].sort((a,b)=>priority(a)-priority(b))){
  const pc=g.claims.find(x=>x.primary),primary=exactPrimary(pc,monitor?.decision);
  const hold=!pc?confirmedHold(g,monitor?.decision,panels,at):null;
  const actions=unique(g.actions);
  const events=(monitor?.approvedEvents??[]).filter(e=>e.frame===g.frame&&e.close===g.close&&(pc||actions.includes(e.action)));
  const chart=safePanel(panels,g.frame,at);
  const close=chart?.closedAt===g.close?chart.close:null;
  const lines=[];
  const verifiedHoldTargets=new Set();
  let label=actions.map(a=>statusEmoji629(a)+' '+eventName(a)).join(' + ')||'EVENT';
  if(primary){
   const {plan,action}=primary;
   if(ENTRY.includes(action)){
    const retest=plan.reason==='CONFIRMED_RETEST_NO_FRESH_CROSSOVER';
    label=statusEmoji629(action)+' FRESH '+action+' — '+(retest?'RETEST ENTRY CONFIRMED':'ENTRY CONFIRMED');
    lines.push('NEW ENTRY CONFIRMED',
      'Entry: '+fmt(plan.entry),
      'SL: '+fmt(plan.stop),
      levelsLine(plan));
    if(plan.reason&&!retest)lines.push('Reason: '+actionName(plan.reason));
    if(Array.isArray(prefs?.strategies)&&prefs.strategies.length)lines.push('Strategy: '+prefs.strategies.join('+'));
   }else{
    label=statusEmoji629(action)+' '+(action==='TARGET'?'FINAL TARGET':action==='SL'?'STOP LOSS':'EXIT')+' — '+plan.side+' CLOSED — NOT A NEW ENTRY';
    lines.push(
     'CYCLE CLOSED',
     'NO NEW ENTRY',
     original(plan),
     'Closed: '+date(monitor.decision.closed),
     actionName(action)+' level: '+fmt(monitor.decision.price)
    );

    if(action!=='SL')lines.push('SL: '+fmt(plan.stop));

    lines.push(...closedTargetLines629(
     plan,monitor.decision,chart,events,verifiedHoldTargets
    ));
    if(monitor.decision.reason)lines.push('Reason: '+actionName(monitor.decision.reason));
   }
  }else if(hold){
   label='🟢 HOLD '+hold.side+' — EXISTING SIGNAL';
   lines.push('NO NEW ENTRY',
      original(hold));
   if(Number.isFinite(close)){
      const movement=Number.isFinite(hold.entry)?
        (hold.side==='BUY'?1:-1)*(close-hold.entry):null;
      lines.push('Current close: '+fmt(close)+
        (movement===null?'':' ('+(movement>=0?'+':'')+
        fmt(movement)+' pts)'));
    }
    lines.push('SL: '+fmt(hold.stop));

const levels=targetLevels629(hold);
const reached=new Map();

const remember=(n,time)=>{
 const old=reached.get(n);
 if(!Number.isSafeInteger(old)||time<old)
  reached.set(n,time);
};

const marker=chart?.signalMarker;

if(marker?.authorized===true&&
   marker.closedAt===hold.closed&&
   marker.side===hold.side){
 for(const m of chart.milestoneMarkers??[]){
  const level=levels.find(t=>
   'T'+t.n===m.side&&
   Math.abs(t.price-m.price)<1e-7
  );
  if(level&&!level.final&&
     Number.isSafeInteger(m.closedAt)&&
     m.closedAt>hold.closed&&
     m.closedAt<=g.close)
   remember(level.n,m.closedAt);
 }
}

for(const e of events){
 const match=String(e.action).match(/^TARGET_([123])$/);
 if(!match)continue;

 const n=Number(match[1]);
 const level=levels.find(x=>x.n===n);
 if(!level||level.final)continue;

 const raw=String(e.message??'');
 const expected=[
  'TARGET '+n+' REACHED | '+hold.side+' | NOT A NEW ENTRY',
  'Original '+hold.side+' candle close: '+date(hold.closed),
  'Entry: '+fmt(hold.entry)+' | T'+n+': '+fmt(level.price)+' | SL: '+fmt(hold.stop)+' | Final target: '+fmt(hold.target)
 ];

 const eventLines=raw.split('\n').map(x=>x.trim());

 if(expected.every(x=>eventLines.includes(x))&&
    e.close===g.close&&e.close>hold.closed)
 {
   remember(n,e.close);
   verifiedHoldTargets.add(e);
 }
}

for(const level of levels){
 const hit=reached.get(level.n);

 lines.push('T'+level.n+': '+fmt(level.price)+
  (level.final?' (FINAL)':'')+
  (Number.isSafeInteger(hit)?
   ' | HIT @ '+date(hit):
   ' | NOT CONFIRMED'));
}

if(!levels.some(x=>x.final))
 lines.push('Final target: '+fmt(hold.target)+' | NOT CONFIRMED');

}else if(!pc){
   label+=' — NOT A NEW ENTRY';
  }
  // Only actual same-frame, same-close approved events. Their text cannot
  // promote a standalone retest to a fresh entry.
  if(events.length)lines.push(...events.map(e=>
   (hold||(primary&&TERMINAL.includes(primary.action)))&&/^TARGET_[123]$/.test(e.action)&&
   !verifiedHoldTargets.has(e)
    ?actionName(e.action)+' EVENT | NOT VERIFIED FOR THIS ENTRY | INFORMATION ONLY'
    :eventLine(e,hold,primary)
  ));
  for(const c of g.claims){
   const raw=oldDetail(c,market);
   const claimActions=c.report.actions??[c.report.action];
   const hasStructured=events.some(e=>c.primary||claimActions.includes(e.action));
   if(!hasStructured&&(!c.primary||!primary))lines.push(...raw);
   else if(!c.primary)lines.push(...raw.filter(l=>/^HIGHER TF\b/.test(l)));
  }
  // Existing event-only/legacy callers without structured metadata retain
  // their supplied entry/exit fields. No strategy is inferred from wording.
  if(pc&&!primary&&events.length)lines.push(...oldDetail(pc,market));
  // Put event and exact candle first; all groups keep their own timestamps.
  const header=g.frame.toUpperCase()+' | '+(g.close===at?'':date(g.close)+' | ')+label;
  notes.push([header,...unique(lines)].join('\n'));
  labels.push(g.frame+' '+label+(g.close===at?'':' @ '+date(g.close)));
 }
 return {notes,labels};
}
