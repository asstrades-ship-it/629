export function strategyDecision(plans,market){
 const p=plans?.find(x=>x.strategy==='WMA12C');
 const candidate=['BUY','SELL'].includes(p?.side)?p.side:'WAIT';
 const allowed=p&&candidate!=='WAIT'&&p.status!=='WAIT_DATA'&&((candidate==='BUY'&&market==='BULLISH')||(candidate==='SELL'&&market==='BEARISH'));
 return {candidate,decision:allowed?candidate:'WAIT',market,reason:allowed?'RESEARCH_CANDIDATE':p?.status==='WAIT_DATA'?'WAIT_DATA':!p?'NO_FRESH_CROSSOVER':'WAIT_TREND_CONFIRMATION',obstacle:p?.nearestObstacle??null,tradeEligibility:allowed?'SIGNAL_NOTIFICATION_ONLY':'NONE',advisoryOnly:true};
}
export function decisionText(s){
 if(Object.hasOwn(s,'researchPlan')){
  const decision=s.finalDecision?.decision??'WAIT',p=s.researchPlan;
  return {decision,text:['Research • '+decision,s.finalDecision?.reason,p&&('Entry '+p.entry+' · SL '+p.stop+' · Target '+p.target+' · net 1:'+p.rr),'Auto orders OFF'].filter(Boolean).join('\n')};
 }
 const d=s.finalDecision??{}, decision=['BUY','SELL','WAIT'].includes(d.decision)?d.decision:'WAIT';
 const candleTime=new Date(s.candleTs).toLocaleString('en-GB',{timeZone:'Asia/Kolkata',hour12:false})+' IST (candle open)';
 const span={'5m':300000,'15m':900000,'30m':1800000,'1h':3600000}[s.tf];
 const closeTime=span?new Date(s.candleTs+span).toLocaleString('en-GB',{timeZone:'Asia/Kolkata',hour12:false})+' IST':'N/A';
 const plan=s.plans?.find(p=>p.strategy==='WMA12C');
 const fmt=v=>Number.isFinite(v)?v.toFixed(2):'N/A';
 const planLines=plan?['Candidate plan only: '+plan.status,'Entry: '+fmt(plan.entry)+' | SL: '+fmt(plan.sl),...(plan.fixed??[]).map(t=>t.rr+'R: '+fmt(t.price))]:['Entry / SL / Targets: N/A'];
 const o=d.obstacle;const distance=Number.isFinite(o?.price)&&Number.isFinite(s.price)?Math.abs(s.price-o.price).toFixed(2):'N/A';
 return {decision,text:['WMA12C FINAL: '+decision,'Candidate: '+(d.candidate??'WAIT'),'Market: '+(d.market??'WAIT DATA'),'Reason: '+(d.reason??'WAIT_DATA'),'Candle: '+candleTime,'Candle close: '+closeTime,'Price: '+Number(s.price).toFixed(2),'Obstacle: '+(o?o.tf+' '+o.indicator+' '+o.price:'N/A'),'Distance: '+distance,...planLines,'Research only — Auto orders OFF'].join('\n')};
}
