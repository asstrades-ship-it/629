export function strategyDecision(plans,market){
 const p=plans?.find(x=>x.strategy==='WMA12C');
 const candidate=['BUY','SELL'].includes(p?.side)?p.side:'WAIT';
 const allowed=p?.status==='RESEARCH_CANDIDATE'&&((candidate==='BUY'&&market==='BULLISH')||(candidate==='SELL'&&market==='BEARISH'));
 return {candidate,decision:allowed?candidate:'WAIT',market,reason:allowed?'RESEARCH_CANDIDATE':!p?'NO_FRESH_CROSSOVER':p.status!=='RESEARCH_CANDIDATE'?p.status:'WAIT_TREND_CONFIRMATION',obstacle:p?.nearestObstacle??null};
}
export function decisionText(s){
 const d=s.finalDecision??{}, decision=['BUY','SELL','WAIT'].includes(d.decision)?d.decision:'WAIT';
 const candleTime=new Date(s.candleTs).toLocaleString('en-GB',{timeZone:'Asia/Kolkata',hour12:false})+' IST (candle open)';
 const o=d.obstacle;const distance=Number.isFinite(o?.price)&&Number.isFinite(s.price)?Math.abs(s.price-o.price).toFixed(2):'N/A';
 return {decision,text:['WMA12C FINAL: '+decision,'Candidate: '+(d.candidate??'WAIT'),'Market: '+(d.market??'WAIT DATA'),'Reason: '+(d.reason??'WAIT_DATA'),'Candle: '+candleTime,'Price: '+Number(s.price).toFixed(2),'Obstacle: '+(o?o.tf+' '+o.indicator+' '+o.price:'N/A'),'Distance: '+distance,'Research only — Auto orders OFF'].join('\n')};
}
