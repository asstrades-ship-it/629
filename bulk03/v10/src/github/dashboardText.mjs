export function dashboardText(d){
 if(d.account!=='ASSTRADES'||d.researchOnly!==true||d.autoOrders!==false||d.telegramLive!==false)throw Error('SAFETY_LOCK');
 const f=v=>Number.isFinite(v)?v.toFixed(2):'Unavailable';
 const c=d.candle,p=d.plan,o=d.orb;
 const status=p.status!=='WAIT'?d.signal.action:Number.isFinite(d.adx)&&d.adx<20?'CHOPPY':String(d.zone.state).includes('MIXED')?'MIXED':'WAIT';
 const icons={BUY:'🟢',SELL:'🔴',CHOPPY:'🟡',MIXED:'🟠',WAIT:'⚪'};
 const lines=['ASSTRADES | DELTA MONITOR PRO V10',d.market+' | '+d.tf+' | '+new Date(c.ts).toLocaleString('en-GB',{timeZone:'Asia/Kolkata'})+' IST (candle open)','FINAL STATUS: '+icons[status]+' '+status+' | '+d.zone.state,'ENTRY DECISION: '+(p.status==='WAIT'?'WAIT':d.signal.action),'WMA12 candidate: '+d.signal.action+' | '+d.signal.reason,'Completed close: '+f(c.close),'OHLC: '+[c.open,c.high,c.low,c.close].map(f).join(' / '),'Previous H/L: '+f(d.previousHigh)+' / '+f(d.previousLow),'MA DIRECTION',...Object.entries(d.ma).map(([k,v])=>k+' '+f(v)+' | '+d.direction[k]),'RSI '+f(d.rsi)+' | ADX '+f(d.adx)+' | ATR '+f(d.atr),'Volume '+f(d.volume)+' | SMA20 '+f(d.volumeSma20)+' | Ratio '+f(d.volumeRatio)+'x','ORB 1H H/M/L: '+(o?[o.high,o.mid,o.low].map(f).join(' / '):'Unavailable'),'MTF ATR / approximate range',...['5m','15m','30m','1h','4h','1d'].map(tf=>{const m=d.mtf[tf];return tf+': '+(m?f(m.atr)+' | '+f(m.low)+' - '+f(m.high):'Unavailable')}),'TRADE PLAN: '+p.status,...(p.status==='WAIT'?['Entry / SL / Targets: Not authorized']:['Entry '+f(p.entry)+' | SL '+f(p.sl),...p.targets.map((v,i)=>'Target '+[1,2,3,5][i]+'R: '+f(v))]),p.exit||'No confirmed entry','Research only | No orders | Live delivery OFF'];
 return lines.join('\n');
}
