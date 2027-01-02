import {formatIstTimestamp as date} from '../core/istTime.mjs';
import {RESOLUTION_MS} from '../core/dataValidator.mjs';
import {targetMilestones629,targetLevels629} from './approvedEvents629.mjs';
function finalPoints629(market,p,price){
 if(!Number.isFinite(price)||!Number.isFinite(p?.entry)||!['BUY','SELL'].includes(p.side))return 'Final points unavailable';
 const pts=(price-p.entry)*(p.side==='BUY'?1:-1);
 const n=pts.toFixed(['SOLUSD','XRPUSD'].includes(market)?4:2);
 return (Number(n)>0?'🟢 ':Number(n)<0?'🔴 ':'')+'Final '+(Number(n)>0?'+':'')+(Number(n)===0?n.replace('-',''):n)+' pts';
}
export function closedNotes629(notes,d,market,panels){
 const p=d?.completedPlan;
 if(!p||!['EXIT','SL','TARGET'].includes(d.action))return notes;
 const span=RESOLUTION_MS[p.frame];
 const panel=panels.find(x=>x.tf===p.frame);
 const rows=(panel?.candles??[]).filter(c=>c.ts>=p.closed&&c.ts<d.closed);
 const full=rows.length>0&&rows.length*span===d.closed-p.closed&&rows.every((c,i)=>c.ts===p.closed+i*span&&Number.isFinite(c.high)&&Number.isFinite(c.low)&&c.high>=c.low);
 const reached=full?targetMilestones629({plan:p,rows,span,decision:d}):[];
 return notes.map(note=>{
  if(!note.includes('CYCLE CLOSED')||!note.startsWith(p.frame.toUpperCase()+' |'))return note;
  return note.split('\n').flatMap(line=>{
   if(/^(EXIT|SL|TARGET) level:/.test(line))return [line,finalPoints629(market,p,d.price)];
   const match=/^(T([123])|Final target): .* \| NOT CONFIRMED$/.exec(line);
   if(!match)return line;
   const hit=reached.find(x=>x.n===Number(match[2]));
   const status=hit?'HIT @ '+date(hit.closedAt):d.action==='TARGET'?'Reached':full?'Not Reached':'NOT CONFIRMED';
   return line.replace(/NOT CONFIRMED$/,status);
  }).join('\n');
 });
}
export function cycleLines629(market,title,cycle){
 const {plan:p,action,price,hits={},closed}=cycle;
 const fmt=x=>Number.isFinite(x)?x.toFixed(['XRPUSD','SOLUSD'].includes(market)?4:2):'—';
 if(!p)return [title+' | 🟡 WAIT'];
 const terminal=['EXIT','SL','TARGET'].includes(action);
 const badge={BUY:'🔵 FRESH BUY',SELL:'🔴 FRESH SELL',SL:'🛑 STOP LOSS',EXIT:'🟠 EXIT',TARGET:'🎯 FINAL TARGET'}[action]??((p.side==='SELL'?'🔴':'🟢')+' HOLD '+p.side);
 const lines=[title+' | '+badge+(terminal?' '+p.side+' CLOSED':''),'Entry '+fmt(p.entry)+' · '+date(p.closed)];
 const pts=(price-p.entry)*(p.side==='BUY'?1:-1);
 if(terminal)lines.push('Closed '+fmt(price)+' · '+date(closed),finalPoints629(market,p,price));
 else if(Number.isFinite(price))lines.push('Current '+fmt(price)+' ('+(pts>=0?'+':'')+fmt(pts)+' pts)');
 lines.push('SL '+fmt(p.stop));
 const levels=targetLevels629(p);
 for(const t of levels)lines.push('T'+t.n+' '+fmt(t.price)+(t.final?' FINAL':'')+(hits[t.n]?' ✅ '+date(hits[t.n]):terminal?(action==='TARGET'?' · Reached':' · Not Reached'):''));
 if(!levels.some(t=>t.final))lines.push('Final '+fmt(p.target)+(terminal?(action==='TARGET'?' · Reached':' · Not Reached'):''));
 return lines;
}
export function briefEvents629(events){
 const groups=new Map();
 for(const e of events){
  if(!['RETEST','MA_CROSSOVER','MA_CROSSUNDER'].includes(e.action))continue;
  const key=e.frame.toUpperCase()+' '+(e.action==='RETEST'?'RETEST':'MA CROSS');
  const dir=e.action==='MA_CROSSOVER'||/RETEST_BUY|CONFIRMED LONG/.test(e.message)?'BULLISH':e.action==='MA_CROSSUNDER'||/RETEST_SELL|CONFIRMED SHORT/.test(e.message)?'BEARISH':'';
  const set=groups.get(key)??new Set();if(dir)set.add(dir);groups.set(key,set);
 }
 return [...groups].map(([k,d])=>k+' · '+(d.size>1?'MIXED':[...d][0]||'INFO'));
}
export function dualBody629({notes,monitor,at,market,claims}){
 const d=monitor.decision,p=d.completedPlan??d.plan,z=monitor.zone629;
 const events=(monitor.approvedEvents??[]).filter(e=>claims.some(c=>!c.zone&&c.frame===e.frame&&c.close===e.close));
 const price=z.price;
 const head=notes.find(n=>/HOLD (BUY|SELL) — EXISTING SIGNAL|FRESH (BUY|SELL) —|CYCLE CLOSED/.test(n));
 const plain=n=>n.split('\n').filter(l=>!/^🔄 |^HIGHER TF |^NO NEW ENTRY$|^NEW ENTRY CONFIRMED$|^CYCLE CLOSED$/.test(l)&&!l.includes('CROSSED ABOVE')&&!l.includes('CROSSED BELOW')).map(l=>l.replace(' — EXISTING SIGNAL','').replace('CROSSOVER BELOW','CROSSUNDER BELOW').replace(/(FRESH (?:BUY|SELL) — )ENTRY CONFIRMED/,'$1WMA ENTRY CONFIRMED').replace(' — NOT A NEW ENTRY','').replace(' | NOT CONFIRMED',n.includes('CYCLE CLOSED')?' · Unverified':' · pending').replace('Current close: ','Current ').replace(/ \| INFORMATION ONLY$/,'')).join('\n');
 const rows=monitor.charts?.find(c=>c.pageNumber===1)?.panels.find(x=>x.tf===p?.frame)?.candles??[];
 const hits=Object.fromEntries(targetMilestones629({plan:p,rows,span:RESOLUTION_MS[p?.frame],decision:d}).map(x=>[x.n,x.closedAt]));
 const top=head?['① WMA · '+plain(head)]:cycleLines629(market,'① WMA · '+(p?.frame??'5m').toUpperCase(),{plan:p,hits,action:d.action,price:d.price??price,closed:d.closed});
 for(const n of notes)if(n!==head&&/TARGET|STOP LOSS|EXIT|NOT VERIFIED/.test(n))top.push(plain(n));
 const active=z.state.plan;
 const lower=cycleLines629(market,'② MA ZONE · 15M',z.completed??{plan:active,hits:z.state.hits,price,action:active?.closed===at?active.side:'HOLD'});
 if(z.zone){
  const state=z.zone.zone5;
  lower.push(({ABOVE:'🟢',BELOW:'🔴',INSIDE:'🟡'}[state]??'⚪')+' 5M '+state+' · 15M '+(z.completed?'CLOSED':active&&active.closed<at?'HOLD '+active.side:z.zone.confirmed?z.zone.side+' CONFIRMED':'WAIT'));
 }
 if(z.events?.some(e=>/^T[123]$/.test(e.action)))lower.push('🎯 '+z.events.filter(e=>/^T[123]$/.test(e.action)).map(e=>e.action+' HIT').join(' · '));
 if(!active&&!z.completed&&!z.zone?.confirmed&&['BUY','SELL'].includes(d.action)){
  const last=monitor.charts?.find(c=>c.pageNumber===1)?.panels?.find(x=>x.tf==='15m'&&!x.missing)?.closedAt;
  const next=last+RESOLUTION_MS['15m'];
  if(Number.isSafeInteger(last)&&last<=at&&at<next)
   lower.push('15M close '+date(last).slice(11,16)+' · Next close '+date(next).slice(11,16)+' IST');
 }
 const extra=briefEvents629(events);
 const showWma=monitor.alertSwitches629?.wma!==false;
 const showZone=monitor.alertSwitches629?.zone!==false;
 return [date(at),showWma&&top.join('\n'),showZone&&lower.join('\n'),showWma&&extra.length?'Info · '+extra.join(' | '):''].filter(Boolean).join('\n\n');
}
