function commonVWAP(source, closeTime) {
 const step=300000;
 const periods={vwap:86400000,vwaph:86400000,vwapl:86400000,avwap15m:900000,avwap30m:1800000,avwap1h:3600000,avwap4h:14400000};
 const end=Math.floor(closeTime/step)*step;
 const rows=new Map(source.filter(c=>c.t+step<=end).map(c=>[c.t,c]));
 const result={};
 for(const [key,p] of Object.entries(periods)){
  const anchor=Math.floor((end-step)/p)*p;
  let pv=0,v=0,ok=true;
  for(let t=anchor;t<end;t+=step){
   const c=rows.get(t);
   if(!c||![c.h,c.l,c.c,c.v].every(Number.isFinite)||c.v<0){ok=false;break;}
   pv+=(key==='vwaph'?c.h:key==='vwapl'?c.l:(c.h+c.l+c.c)/3)*c.v;v+=c.v;
  }
  result[key]=ok&&v>0?pv/v:null;
 }
 return result;
}
if(typeof module!=='undefined')module.exports={commonVWAP};
