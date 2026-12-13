// Normalized chain input: one underlying, one expiry, common OI/volume units.
export function optionIntelligence({market,expiry,spot,rows,asOf,nowMs=Date.now(),maxAgeMs=300000,previous=null}){
 const wait=reason=>({market,expiry,status:'WAIT_DATA',reason,entryAuthorized:false});
 if(!market||!expiry||!Number.isFinite(spot)||spot<=0||!Number.isFinite(asOf)||asOf>nowMs||nowMs-asOf>maxAgeMs||!Array.isArray(rows)||!rows.length)return wait('Missing or stale chain');
 const seen=new Set();
 for(const r of rows){
 if(r.market!==market||r.expiry!==expiry||!['CALL','PUT'].includes(r.side)||![r.strike,r.oi,r.volume].every(Number.isFinite)||r.strike<=0||r.oi<0||r.volume<0)return wait('Invalid or mixed expiry data');
 const k=r.side+':'+r.strike;if(seen.has(k))return wait('Duplicate strike');seen.add(k);
 }
 const calls=rows.filter(r=>r.side==='CALL'),puts=rows.filter(r=>r.side==='PUT');
 const sum=(a,k)=>a.reduce((s,r)=>s+r[k],0);
 const ratio=k=>sum(calls,k)>0?sum(puts,k)/sum(calls,k):null;
 const oiPCR=ratio('oi'),volumePCR=ratio('volume');
 const rank=a=>a.filter(r=>r.oi>0).sort((a,b)=>b.oi-a.oi||Math.abs(a.strike-spot)-Math.abs(b.strike-spot));
 const resistance=rank(calls.filter(r=>r.strike>spot)),support=rank(puts.filter(r=>r.strike<spot));
 const high=resistance[0]?.strike,low=support[0]?.strike;
 if(!calls.length||!puts.length||oiPCR===null||volumePCR===null||!high||!low)return wait('Incomplete PCR or range');
 const bias=p=>p>1.1?'BULLISH':p<0.9?'BEARISH':'NEUTRAL';
 const a=bias(oiPCR),b=bias(volumePCR);
 const status=a!==b?'MIXED':a==='NEUTRAL'?'CHOPPY':a;
 const strikes=[...new Set(rows.map(r=>r.strike))].sort((a,b)=>a-b);
 const atm=strikes.reduce((a,b)=>Math.abs(a-spot)<=Math.abs(b-spot)?a:b);
 const payout=k=>rows.reduce((s,r)=>s+r.oi*Math.max(0,r.side==='CALL'?k-r.strike:r.strike-k),0);
 const maxPain=strikes.reduce((a,b)=>payout(a)<=payout(b)?a:b);
 const c=calls.find(r=>r.strike===atm),p=puts.find(r=>r.strike===atm);
 const straddle=[c?.mark,p?.mark].every(x=>Number.isFinite(x)&&x>=0)?c.mark+p.mark:null;
 const old=previous?.market===market&&previous?.expiry===expiry&&previous.asOf<asOf?previous:null;
 const changes=old?rows.flatMap(r=>{const q=old.rows?.find(x=>x.side===r.side&&x.strike===r.strike);return q&&Number.isFinite(q.oi)?[{side:r.side,strike:r.strike,oiChange:r.oi-q.oi}]:[]}):[];
 return {market,expiry,asOf,spot,status,reason:'OI PCR '+a+' / Volume PCR '+b,oiPCR,volumePCR,atm,maxPain,straddle,iv:{call:c?.iv??null,put:p?.iv??null},high,low,width:high-low,widthPct:100*(high-low)/spot,resistance:resistance.slice(0,5),support:support.slice(0,5),changes,rows,entryAuthorized:false,researchOnly:true};
}
export function combineOptionMa(ma,option){
 if(!option||option.status==='WAIT_DATA')return 'WAIT_DATA';
 if(['CHOPPY','MIXED'].includes(ma))return ma;
 if(['CHOPPY','MIXED'].includes(option.status))return option.status;
 return ma===option.status&&['BULLISH','BEARISH'].includes(ma)?ma==='BULLISH'?'BUY_WATCH':'SELL_WATCH':'MIXED';
}
export function formatOptionChain(d){
 if(d.status==='WAIT_DATA')return 'OPTION WAIT DATA | '+d.reason;
 const f=x=>Number.isFinite(x)?x.toFixed(2):'Unavailable';
 return ['ASSTRADES OPTION | '+d.market+' | '+d.expiry,'Spot '+f(d.spot)+' | '+d.status,d.reason,'OI PCR '+f(d.oiPCR)+' | Volume PCR '+f(d.volumePCR),'Range H '+f(d.high)+' / L '+f(d.low)+' | '+f(d.widthPct)+'%','Above '+f(d.high)+' BUY watch + retest','Below '+f(d.low)+' SELL watch + retest','Call OI resistance: '+d.resistance.map(r=>r.strike).join(', '),'Put OI support: '+d.support.map(r=>r.strike).join(', '),'ATM '+d.atm+' | Max Pain '+d.maxPain+' | Straddle '+f(d.straddle),'Research only — no entry authorization'].join('\n');
}
