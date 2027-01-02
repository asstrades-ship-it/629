export function banner({rect,label,market,time,wma,zone,close,hit,test}){
 const white=[255,255,255],sky=[204,235,255],gold=[255,222,126],mint=[126,251,192];
 rect(0,0,1440,304,[8,24,47]);
 const line=(x,y,str,max,size,color)=>{
  const z=Math.min(size,(max-12)/(str.length*6));
  if(!/^[a-z0-9.: +/-]+$/i.test(str))throw Error(str);
  label(x,y,str,color,z);
 };
 line(32,23,market+' 5M',600,7,white);
 line(650,29,time.replace(':00 IST',' IST'),766,5.6,sky);
 rect(32,91,1376,2,[69,103,144]);
 const badge=s=>/EXIT/.test(s)?[255,162,80]:/WAIT/.test(s)?gold:/SELL|STOP|^SL/.test(s)?[255,177,174]:/^BUY/.test(s)?[137,203,255]:mint;
 line(32,114,'WMA '+wma,650,7,badge(wma));
 line(700,114,'15M ZONE '+zone,714,7,badge(zone));
 line(32,188,'CLOSE '+close,650,5.8,white);
 if(hit)line(700,188,hit,710,5.8,mint);
 line(32,253,test?'HISTORICAL TEST V2B / NOT A LIVE SIGNAL':'AUTO ORDERS OFF',1370,4.2,sky);
}
