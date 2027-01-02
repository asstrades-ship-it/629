import {prices} from './levels629.mjs';
import {banner} from './banner.mjs';
export function band629(close,wma,ema){
 if(![close,wma,ema].every(Number.isFinite))return null;
 if(close>=Math.min(wma,ema)&&close<=Math.max(wma,ema))return [255,224,145];
 return close>Math.max(wma,ema)?[132,229,169]:[255,150,150];
}
import {drawChartMarkers629,chartNoteLines629,directionColor629,displaySignal629} from './chartStatus629.mjs';
import {RESOLUTION_MS} from '../core/dataValidator.mjs';
import {chartLabels} from './chartLabels.mjs';
import {formatIstTimestamp} from '../core/istTime.mjs';
import {STATUS_TFS} from '../engine/mtfStatus.mjs';
const ist=ms=>formatIstTimestamp(ms);
const u32=n=>new Uint8Array([n>>>24,n>>>16,n>>>8,n]);
const join=(...a)=>{const b=new Uint8Array(a.reduce((n,x)=>n+x.length,0));let i=0;for(const x of a){b.set(x,i);i+=x.length;}return b;};
const enc=new TextEncoder();
const pngCrc=Uint32Array.from({length:256},(_,c)=>{
 for(let bit=0;bit<8;bit++)c=(c>>>1)^((c&1)?0xedb88320:0);
 return c;
});
function chunk(name,data){
 const b=join(enc.encode(name),data);
 let c=0xffffffff;
 for(let i=0;i<b.length;i++)c=(c>>>8)^pngCrc[(c^b[i])&255];
 return join(u32(data.length),b,u32(c^0xffffffff));
}
const ink=[23,41,72],muted=[84,103,128],grid=[222,230,241],blue=[0,0,255],red=[255,0,0];
const fmt=v=>Number.isFinite(v)?v.toFixed(2):'-';
// Session identity comes from the source candle, including on sub-five-minute panels.
export function samePlotWindow(name,from,to){
 const period={VWAP_STANDARD:86400000,VWAPH:86400000,VWAPL:86400000,VWAPC:86400000,
  AVWAP15M:900000,AVWAP30M:1800000,AVWAP1H:3600000,AVWAP4H:14400000}[name];
 return !period || (Number.isFinite(from)&&Number.isFinite(to)&&Math.floor(from/period)===Math.floor(to/period));
}
export async function workerChartPng(chart){
 const marketPrice=v=>Number.isFinite(v)?v.toFixed(['XRPUSD','SOLUSD'].includes(chart?.market)?4:2):'-';
 const fmt=marketPrice;
 const panels=chart?.panels??[chart],summary=chart?.summary;
 if(!panels.length||panels.length>10||summary?.length>10)throw Error('INVALID_CHART');
 const master=summary&&chart.masterDetails;
 const wrap=(v)=>String(v??'').replace(/[^\x20-\x7e]/g,' ').split(/\s+/).reduce((a,t)=>{if(!a.length||a.at(-1).length+t.length+1>55)a.push(t);else a[a.length-1]+=' '+t;return a;},[]);
 const detailRows=master?[...wrap('SIGNAL '+master.action),...String(master.sharedDetails??'').split('\n').flatMap(wrap),...master.events.flatMap(wrap),...String(master.studies??'').split('\n').flatMap(wrap)]:[];
 const compact=!!chart?.compact&&!summary,hd=!!chart?.hd&&compact,scale=(hd||compact&&chart.pageNumber===1)?1.5:1;
 if(chart?.hd&&(!hd||panels.length!==STATUS_TFS.length||panels.some((p,i)=>p.tf!==STATUS_TFS[i])))throw Error('INVALID_HD_LAYOUT');
 const hero=compact&&!hd&&chart.pageNumber===1&&chart.option8Preview&&panels.length===10;
 const five=hero&&panels.find(p=>p.tf==='5m');
 if(hero&&(!five||five.missing))throw Error('Missing top 5M');
 const logicalWidth=master?1440:compact?1440:720,logicalHeight=hero?3756:hd?2700:540*(compact?Math.ceil(panels.length/2):panels.length);
 const w=logicalWidth*scale,h=master?430+Math.ceil(summary.length/2)*280+summary.length*76+detailRows.length*22:summary?120+summary.length*74:logicalHeight*scale,stride=w*3+1; let offsetX=0;
 const raw=new Uint8Array(stride*h).fill(255);
 for(let i=0;i<h;i++)raw[i*stride]=0;
 function rect(x,y,width,height,color){
  x=Math.round((x+offsetX)*scale);y=Math.round(y*scale);width=Math.round(width*scale);height=Math.round(height*scale);
  for(let j=Math.max(0,y);j<Math.min(h,y+height);j++)
   for(let i=Math.max(0,x);i<Math.min(w,x+width);i++)raw.set(color,j*stride+1+i*3);
 }
 function blendPixel(x,y,color,alpha){
  if(x<0||x>=w||y<0||y>=h||alpha<=0)return;
  const at=y*stride+1+x*3;
  for(let k=0;k<3;k++)raw[at+k]=Math.round(raw[at+k]*(1-alpha)+color[k]*alpha);
 }
 function strokeSegment(x0,y0,x1,y1,color,width=2){
  x0=(x0+offsetX)*scale;x1=(x1+offsetX)*scale;y0*=scale;y1*=scale;
  const dx=x1-x0,dy=y1-y0,steps=Math.max(1,Math.ceil(Math.max(Math.abs(dx),Math.abs(dy))*1.5));
  const radius=Math.max(0.5,width*scale/2);
  for(let i=0;i<=steps;i++){
   const x=x0+dx*i/steps,y=y0+dy*i/steps;
   for(let py=Math.floor(y-radius-0.5);py<=Math.ceil(y+radius+0.5);py++)
    for(let px=Math.floor(x-radius-0.5);px<=Math.ceil(x+radius+0.5);px++){
     const coverage=Math.max(0,Math.min(1,radius+0.5-Math.hypot(px+0.5-x,py+0.5-y)));
     blendPixel(px,py,color,coverage);
    }
  }
 }
 const label=chartLabels(raw,stride,w,h,scale,()=>offsetX,ink);
 if(master){
  const bg=[15,23,36],fg=[230,238,248],green=[74,222,128],bear=[248,113,113],yellow=[250,204,21];

  rect(0,0,w,h,bg);
  label(20,18,'629 / '+(chart.market??'BTCUSD')+' - MTF TREND',fg,3);
  label(20,54,'CLOSED CANDLES / IST / AUTO ORDERS OFF',fg,2);

  summary.forEach((p,i)=>{
    const x=12+(i%2)*714;
    const y=90+Math.floor(i/2)*280;

    rect(x,y,702,268,[24,37,53]);
    rect(x,y,702,36,[31,47,65]);

    label(x+12,y+8,String(p.tf).toUpperCase(),fg,3);

    if(p.missing){
      label(x+180,y+10,'WAIT DATA',yellow,2);
      label(x+12,y+65,String(p.reason??'MISSING DATA').slice(0,90),fg,1);
      return;
    }

    const signal=p.signal??'WAIT';
    const sc=signal==='BUY'?blue:signal==='SELL'?red:signal==='HOLD'?green:yellow;

    label(x+180,y+10,signal,sc,3);
    label(x+420,y+10,p.direction??'MIXED',fg,2);

    const c=p.candle;
    const valid=c&&['open','high','low','close'].every(
      k=>Number.isFinite(c[k])
    )&&c.high>=Math.max(c.open,c.close)
     &&c.low<=Math.min(c.open,c.close);

    if(valid){
      const color=c.close>c.open?blue:c.close<c.open?red:yellow;
      const range=c.high-c.low;
      const Y=v=>range>0?y+60+(c.high-v)*132/range:y+126;

      rect(x+74,Y(c.high),4,
        Math.max(2,Y(c.low)-Y(c.high)),color);

      rect(x+48,Y(Math.max(c.open,c.close)),56,
        Math.max(3,Math.abs(Y(c.open)-Y(c.close))),color);

      label(x+12,y+207,p.candleColor??'DOJI',color,2);
      label(x+155,y+48,'CLOSE PRICE',fg,2);

      label(x+155,y+72,marketPrice(c.close),color,3);
      label(x+155,y+110,'VOLUME '+fmt(c.volume),fg,2);
    }else{
      label(x+12,y+90,'WAIT DATA',yellow,2);
    }

    const v=p.volumeInfo;

    label(x+155,y+136,'VOL '+(
      v?.status==='OK'?v.strength+' '+fmt(v.ratio)+'X':'WAIT DATA'
    ),fg,2);

    label(x+155,y+162,'RSI '+fmt(p.rsi)+' / ADX '+fmt(p.adx),fg,2);

    label(x+155,y+188,'MA ABOVE '+(p.above??'-')+
      ' BELOW '+(p.below??'-')+' / '+(p.total??'-'),fg,2);

    label(x+155,y+212,'TREND '+(p.direction??'MIXED'),fg,2);

    label(x+12,y+234,
      Number.isFinite(p.closedAt)?ist(p.closedAt):'WAIT DATA',fg,1);

    const cross=(p.crosses??[])[0];

    label(x+12,y+250,cross?
      ('CROSS '+(cross.pair??'MA')+' '+(cross.direction??'')).slice(0,100):
      'NO CROSS IN AVAILABLE HISTORY',fg,1);

    label(x+360,y+234,
      String(p.statusText??signal).slice(0,50),yellow,1);
  });

  let y=100+Math.ceil(summary.length/2)*280;

label(12,y,'NEAREST MA LEVELS',fg,2);y+=24;
  label(12,y,'TF',fg,2);label(90,y,'SUPPORT',green,2);label(300,y,'CLOSE',yellow,2);label(490,y,'RESISTANCE',bear,2);y+=22;
  const shortName=n=>String(n??'-').replace('VWAP_STANDARD','VWAP').replace(/^(WMA12|WMA144|EMA21|EMA50|EMA200)C$/,'$1');
  summary.forEach((p,i)=>{rect(0,y,w,42,i%2?[24,37,53]:[31,47,65]);label(12,y+10,p.tf,fg,2);if(p.missing)label(90,y+10,'WAIT DATA',yellow,2);else{label(90,y+3,fmt(p.maSupport?.value),green,2);label(90,y+20,shortName(p.maSupport?.name),green,1);label(300,y+10,marketPrice(p.close),yellow,2);label(490,y+3,fmt(p.maResistance?.value),bear,2);label(490,y+20,shortName(p.maResistance?.name),bear,1);}y+=44;});
  y+=8;label(12,y,'ATR / ESTIMATED RANGE',fg,2);y+=24;
  label(12,y,'TF',fg,2);label(90,y,'LOW',bear,2);label(300,y,'CLOSE',yellow,2);label(490,y,'HIGH',green,2);y+=22;
  summary.forEach((p,i)=>{rect(0,y,w,30,i%2?[24,37,53]:[31,47,65]);label(12,y+7,p.tf,fg,2);if(p.missing){label(90,y+7,'WAIT DATA',yellow,2);}else{label(90,y+7,Number.isFinite(p.atr)?fmt(p.close-p.atr):'-',bear,2);label(300,y+7,marketPrice(p.close),yellow,2);label(490,y+7,Number.isFinite(p.atr)?fmt(p.close+p.atr):'-',green,2);}y+=32;});
  y+=10;label(12,y,'INDICATOR DETAILS / RESEARCH ONLY',fg,2);y+=25;for(const line of detailRows){label(12,y,line,fg,2);y+=22;}
 }else if(summary){
  rect(0,0,w,54,ink);
  label(18,16,'ASSTRADES / '+(chart.market??'BTCUSD')+'    MASTER SUMMARY',[255,255,255],3);
  label(18,76,'TF      CLOSE       ABOVE   BELOW    ATR14     RANGE');
  summary.forEach((p,i)=>{
   const y=112+i*74;
   rect(0,y,w,72,i%2? [250,252,254]:[239,245,252]);
   label(18,y+24,p.tf,ink,3);
   if(p.missing)return label(114,y+26,'WAIT DATA',muted);
   if(p.candleColor)rect(88,y+21,14,14,p.candleColor==="BLUE"?blue:p.candleColor==="RED"?red:[128,128,128]);
   label(114,y+21,marketPrice(p.close));
   label(114,y+46,ist(p.closedAt),muted,1);
   label(258,y+14,p.above+'/'+p.total,[20,120,65]);
   if(p.direction==='MIXED')rect(254,y+40,78,22,[250,210,75]);
   label(258,y+44,p.direction??'-',p.direction==='LONG'?[20,120,65]:p.direction==='SHORT'?[180,35,45]:ink,2);
   label(354,y+14,p.below+'/'+p.total,red);
   label(390,y+44,p.signal??'-',muted,2);
   label(462,y+26,fmt(p.atr));
   label(576,y+26,(p.phase??'-').replace('FAILED_','FAIL ').replaceAll('_',' '),ink,p.phase?.length>11?1:2);
  });
  }else (hero?[five,...panels]:panels).forEach((p,pos)=>{
  const wide=hero&&pos===0,index=hero?pos-1:pos;
  offsetX=compact&&!wide?(index%2)*720:0; const top=wide?0:(hero?940:0)+(compact?Math.floor(index/2):index)*(hero?520:540);
  rect(0,top,720,42,[237,243,252]);
  if(p?.missing){label(18,top+12,p.tf+' / WAIT DATA');if(p.reason)label(18,top+48,String(p.reason).slice(0,110),muted,1);return;}
  const rows=p?.candles?.slice(-60);
  if(!rows?.length||rows.some(c=>!['open','high','low','close'].every(k=>Number.isFinite(c[k]))||c.high<Math.max(c.open,c.close)||c.low>Math.min(c.open,c.close)))throw Error('INVALID_CHART');
  const end=rows.at(-1);
  label(12,top+11,p.tf??'BTC',ink,3);
  label(86,top+14,(chart.market??'BTCUSD')+'  '+marketPrice(end.close));
  if(p.study)label(350,top+14,p.study.replace('_',' '),muted);
  else if(Number.isFinite(p.atr))label(350,top+14,'ATR '+fmt(p.atr),muted);
  if(Number.isFinite(p.closedAt))label(534,top+14,ist(p.closedAt),muted);
  if(compact){
   const direction=p.direction??'MIXED',signal=p.signal??'WAIT',phase=(p.phase??'NO RETEST').replaceAll('_',' ');
   const green=[20,120,65],bear=[180,35,45],amber=[250,210,75],white=[255,255,255];
   rect(0,top,720,42,[237,243,252]);
   label(10,top+8,p.tf,ink,2);
    if(chart.pageNumber===1)label(10,top+20,chart.market??'BTCUSD',ink,1);
   rect(65,top+4,100,22,directionColor629(direction));
   label(72,top+5,'MA TREND',direction.startsWith('WAIT')?ink:white,1);
   label(72,top+12,direction,direction.startsWith('WAIT')?ink:white,2);
   const {text:signalLabel,color:signalColor}=displaySignal629(p);
   rect(170,top+4,100,22,signalColor);
   label(176,top+8,signalLabel,['BUY','SELL','HOLD','RUNNING','SL','EXIT','TARGET','MIXED','T1','T2','T3'].includes(signal)?white:ink,2);
   const headerReason=p.entryReasonText||('RANGE '+phase);
   rect(275,top+4,205,22,[220,230,240]);label(280,top+9,headerReason.slice(0,32),ink,1);
   label(490,top+7,'C '+marketPrice(end.close),end.close>=end.open?blue:red,2);
   if(Number.isFinite(p.closedAt))label(490,top+29,ist(p.closedAt),muted,1);
   if(p.statusText)label(10,top+30,(p.statusText+(p.entryReasonText?' | RANGE '+phase:'')).slice(0,76),ink,1);
   if(hd){
    const crosses=(p.crosses??[]).slice(0,3).map(e=>(e.fresh?'NEW ':'HIST ')+e.pair.replace('dailyVwap','VWAP')+' '+e.direction).join(' | ')||'NO CROSS HISTORY';
    if(chart.offlinePreview)label(10,top+517,chart.market+' / OFFLINE SYNTHETIC / AUTO ORDERS OFF',ink,2);
    label(10,top+44,'CROSS '+crosses,muted,1);
    const retest=p.retest||(/^RETEST_/.test(p.phase??'')?p.phase:'NONE');
    const range=['BO '+(p.breakout|| (p.phase==='BREAKOUT'?'ACTIVE':'NONE')),'BD '+(p.breakdown|| (p.phase==='BREAKDOWN'?'ACTIVE':'NONE')),'RETEST '+retest].join(' | ');
    label(10,top+59,(p.levelText?p.levelText+'  RETEST '+retest:range).slice(0,112),ink,1);
   }else{
    if(!p.statusText&&Number.isFinite(p.atr))label(10,top+30,'ATR '+fmt(p.atr),muted,1);
    // Compact main chart: keep notes above plotTop=58; retest first.
    if(!hero)chartNoteLines629(p.retest,p.breakout).forEach((note,i)=>label(10,top+43+i*8,note,ink,1));
   }
  }
  if(hero&&!wide){
   rect(0,top,720,49,[232,240,250]);
   const dir=p.direction??'MIXED', badge=displaySignal629(p);
   label(10,top+11,p.tf,ink,3.4);
   const chip=(x,w,t,c)=>{
    rect(x,top+6,w,34,c);
    label(x+8,top+14,t,c[0]*.3+c[1]*.59+c[2]*.11>157?ink:[255,255,255],Math.min(2.6,(w-14)/(6*t.length)));
   };
   chip(80,122,dir,directionColor629(dir));
   chip(210,144,badge.text,badge.color);
   label(366,top+12,marketPrice(end.close),ink,2.7);
   if(Number.isFinite(p.closedAt))label(554,top+14,ist(p.closedAt).slice(11,16)+' IST',ink,2.3);
  }
  if(p.plot){
   const values=p.plot.filter(Number.isFinite);
   if(!values.length)return label(20,top+180,'WAIT DATA');
   const low=Math.min(...values),high=Math.max(...values);
   const y=v=>top+88+(high-v)*246/(high-low||1);
   for(let j=0;j<=4;j++){
    rect(14,top+88+j*61.5,574,1,grid);
    label(596,top+82+j*61.5,fmt(high-j*(high-low)/4),muted,1);
   }
   for(let j=1;j<p.plot.length;j++){
    const a=p.plot[j-1],b=p.plot[j];
    if(!Number.isFinite(a)||!Number.isFinite(b))continue;
    const n=Math.max(12,Math.ceil(Math.abs(y(a)-y(b))));
    for(let i=0;i<=n;i++)rect(14+570*(j-1+i/n)/(p.plot.length-1),y(a)+(y(b)-y(a))*i/n,3,3,blue);
   }
   label(16,top+366,p.study+'  '+fmt(values.at(-1)));
   return;
  }
  const lines=Object.entries(p.overlays??{}).filter(([,o])=>o.enabled!==false&&Array.isArray(o.values));
  const levels=(p.levels??[]).filter(Number.isFinite);
  const values=[...rows.flatMap(c=>[c.high,c.low]),...lines.flatMap(([,o])=>o.values.slice(-rows.length).filter(Number.isFinite)),...(p.study?levels:[])];
  const min=Math.min(...values),max=Math.max(...values),pad=(max-min||1)*0.04; const lo=min-pad,hi=max+pad,span=hi-lo;
  const height=wide?680:hero?322:hd?236:p.volume?260:324; const plotWidth=wide?1195:hero?698:hd?630:compact?475:582,plotTop=wide?106:hd?82:58;
  const X=i=>Math.round(10+(i+.5)*plotWidth/rows.length),Y=v=>top+plotTop+Math.round((hi-v)*height/span);
  for(let i=0;i<=4;i++){
   const y=top+plotTop+i*height/4;
   rect(8,y,plotWidth+4,1,grid);if(!compact||hd)label(hd?650:602,y-6,fmt(hi-i*span/4),muted,1);
  }
  // Option 8 historical preview: visible band, aligned to each completed candle.
  if(chart.zonePreview===true&&chart.maZoneShading!==false){
   const wa=p.overlays?.WMA12C?.values?.slice(-rows.length),ea=p.overlays?.EMA21C?.values?.slice(-rows.length);
   if(wa?.length===rows.length&&ea?.length===rows.length){
    for(let i=0;i<rows.length;i++){
     const fill=band629(rows[i].close,wa[i],ea[i]);
     if(!fill)continue;
     const edge=fill[0]===132?[17,152,78]:fill[1]===150?[207,55,55]:[180,120,20];
     const a=Math.max(lo,Math.min(wa[i],ea[i])),b=Math.min(hi,Math.max(wa[i],ea[i]));
     if(b<a)continue;
     const x=10+i*plotWidth/rows.length, width=plotWidth/rows.length+0.5, y=Y(b);
     rect(x,y,width,Math.max(1,Y(a)-y),fill);
     rect(x,y,width,1,edge);rect(x,Y(a),width,1,edge);
    }
   }
  }
  for(const level of levels.filter(v=>v>=lo&&v<=hi))for(let x=10;x<plotWidth+8;x+=12)rect(x,Y(level),7,2,muted);
  for(const [name,value] of p.tradeLevels??[]){
   if(!Number.isFinite(value)||value<lo||value>hi)continue;
   const color=name==='SL'?[220,38,38]:(chart.option8Preview?['T1','T2','T3','TARGET']:['T1','TARGET']).includes(name)?[0,128,0]:[0,0,255];
   for(let x=10;x<plotWidth+8;x+=12)rect(x,Y(value),7,hero?2:1,color);
   label(12,Math.max(top+plotTop, Y(value)-(wide?19:12)),name+' '+fmt(value),color,wide?2.2:hero?1.4:1);
  }
  const peak=Math.max(1,...rows.map(c=>c.volume??0),...(p.volumeLine??[]).filter(Number.isFinite));
    for (const [name,o] of lines) {
      const a = o.values.slice(-rows.length), offset = rows.length - a.length;
      const color = /^#[0-9a-f]{6}$/i.test(o.color) ? o.color.slice(1).match(/../g).map((v) => parseInt(v, 16)) : ink;
      const baseWidth = Number.isInteger(o.width) && o.width >= 1 && o.width <= 5 ? o.width : 2;
      const width=hero?Math.max(wide?3:2,baseWidth+1):baseWidth;
      for (let i = 1; i < a.length; i++) {
        if (!Number.isFinite(a[i - 1]) || !Number.isFinite(a[i])) continue;
        if (!samePlotWindow(name,rows[i-1+offset].ts,rows[i+offset].ts)) continue;
        const x = X(i - 1 + offset), y = Y(a[i - 1]), dx = X(i + offset) - x, dy = Y(a[i]) - y, n = Math.max(dx, Math.abs(dy));
        for (let j = 0; j < n; j++) {
          const pos = x + j * dx / n;
          if (o.style === "dashed" && pos % 12 >= 8 || o.style === "dotted" && pos % 8 >= 2) continue;
          if(hd)strokeSegment(pos,y+j*dy/n,pos+dx/n,y+(j+1)*dy/n,color,width);
          else rect(pos - Math.floor(width / 2), y + j * dy / n - Math.floor(width / 2), width, width, color);
        }
      }
    }

  drawChartMarkers629({p,rows,span:RESOLUTION_MS[p.tf],X,Y,rect,label,top:top+plotTop,plotHeight:height,plotWidth});
  rows.forEach((c,i)=>{
   const x=X(i),color=c.close>=c.open?blue:red;
   rect(x,Y(c.high),hero?(wide?3:2):1,Y(c.low)-Y(c.high)+1,color);
   rect(x-(wide?7:3),Y(Math.max(c.open,c.close)),wide?15:7,Math.max(2,Math.abs(Y(c.close)-Y(c.open))),color);
   const vol=Math.round(57*c.volume/peak);
   if(!hero&&p.volume&&vol>0)rect(x-3,top+398-vol,7,vol,color);
  });

   if(hero&&!wide){
    const vs=rows.map(c=>Number.isFinite(c.volume)&&c.volume>=0?c.volume:null);
    const avg=vs.map((_,i)=>{
     const window=vs.slice(Math.max(0,i-19),i+1);
     return window.length===20&&window.every(Number.isFinite)?window.reduce((a,b)=>a+b,0)/20:null;
    });
    const ratio=avg.at(-1)>0?vs.at(-1)/avg.at(-1):null;
    const base=top+484,black=[0,0,0];
    rect(4,top+386,710,101,[242,246,252]);
    label(12,top+390,'VOL '+(vs.at(-1)??'-'),ink,2.3);
    label(275,top+390,'MA20',black,2.5);
    for(const x of [495,496])label(x,top+390,ratio===null?'N/A':ratio.toFixed(2)+'X',ink,2.5);
    vs.forEach((v,i)=>{
     if(v>0){const h=Math.max(1,Math.round(v/peak*70));rect(X(i)-4,base-h,8,h,rows[i].close>=rows[i].open?blue:red);}
    });
    const y=v=>base-v/peak*70;
    for(const [stroke,size] of [[[255,255,255],7],[black,3.5]])for(let i=1;i<avg.length;i++)if(avg[i]!=null&&avg[i-1]!=null){
     strokeSegment(X(i-1),y(avg[i-1]),X(i),y(avg[i]),stroke,size);
    }
   }
   if(!hero&&p.volume){
   label(compact?494:604,top+374,p.volumeMA??'VOL',muted);
   if(compact&&p.volumeStrength)label(494,top+392,p.volumeStrength+' '+fmt(p.volumeRatio)+'X',ink,1);
   for(let i=1;i<(p.volumeLine?.length??0);i++){
    const a=p.volumeLine[i-1],b=p.volumeLine[i];
    if(!Number.isFinite(a)||!Number.isFinite(b))continue;
    const n=Math.ceil(Math.max(X(i)-X(i-1),57*Math.abs(a-b)/peak));
    for(let j=0;j<=n;j++)rect(X(i-1)+(X(i)-X(i-1))*j/n,top+398-57*(a+(b-a)*j/n)/peak,2,2,[255,144,0]);
   }
  }
  if(hd){
   const supportColor=[20,120,65],resistanceColor=[180,35,45];
   if(Number.isFinite(p.closedAt))label(10,top+325,ist(p.closedAt),muted,1);
   label(180,top+325,'O '+marketPrice(end.open)+' H '+marketPrice(end.high)+' L '+marketPrice(end.low)+' C '+marketPrice(end.close),ink,1);
   const overlays=Object.entries(p.overlays??{}).filter(([,o])=>o.enabled!==false&&Array.isArray(o.values)).slice(0,14);
   overlays.forEach(([name,o],i)=>{
    const value=o.values.at(-1),delta=value-end.close;
    const color=/^#[0-9a-f]{6}$/i.test(o.color)?o.color.slice(1).match(/../g).map(v=>parseInt(v,16)):ink;
    const x=10+(i<7?0:355),y=top+350+(i%7)*14;
    rect(x,y+3,9,3,color);
    label(x+13,y,name+' '+fmt(value)+' Δ '+(delta>0?'+':'')+fmt(delta)+' '+(delta>0?'ABOVE':delta<0?'BELOW':'EQUAL'),delta>0?red:delta<0?[0,128,0]:ink,1);
   });
   for(const [name,items,x,color] of [['SUP',p.nearestSupports??[],10,supportColor],['RES',p.nearestResistances??[],365,resistanceColor]]){
    items.slice(0,3).forEach((item,i)=>{
     const delta=item.value-end.close;
     label(x,top+451+i*18,name+' '+(i+1)+' '+item.name+' '+fmt(item.value)+' Δ '+(delta>0?'+':'')+fmt(delta),color,1);
    });
   }
  }else{
   if(!hero&&Number.isFinite(p.closedAt)){label(10,top+(compact?410:407),ist(p.closedAt),muted,1);label(250,top+407,'O '+marketPrice(end.open)+' H '+marketPrice(end.high)+' L '+marketPrice(end.low)+' C '+marketPrice(end.close),muted,1);}
   if(!hero)Object.entries(p.overlays??{}).filter(([,o])=>o.enabled!==false&&Array.isArray(o.values)).slice(0,15).forEach(([k,o],i)=>{const v=o.values.at(-1),color=/^#[0-9a-f]{6}$/i.test(o.color)?o.color.slice(1).match(/../g).map(x=>parseInt(x,16)):ink;const x=10+(i%3)*236,y=top+425+Math.floor(i/3)*19;rect(x,y+3,10,3,color);label(x+14,y,k+' '+fmt(v)+' '+(end.close>v?'ABOVE':end.close<v?'BELOW':'EQUAL'),v>end.close?red:v<end.close?[0,128,0]:ink,1);});
  }
  if(wide)offsetX=720;
  if(compact&&!hd&&(!hero||wide)){const ladder=[{name:'CLOSE',value:end.close,color:end.close>=end.open?blue:red},...Object.entries(p.overlays??{}).filter(([,o])=>o.enabled!==false&&Array.isArray(o.values)).map(([name,o])=>({name,value:o.values.at(-1),color:/^#[0-9a-f]{6}$/i.test(o.color)?o.color.slice(1).match(/../g).map(v=>parseInt(v,16)):ink}))].filter(o=>Number.isFinite(o.value)).sort((a,b)=>b.value-a.value);rect(494,top+(wide?106:48),226,wide?540:300,[245,248,252]);label(500,top+(wide?118:54),'PRICE / DIFF',ink,2);ladder.slice(0,18).forEach((o,i)=>{const large=ladder.length<=10, size=chart.pageNumber===1?1:large?2:1;const y=wide?160+i*30:top+78+i*(large?25:14);if(o.name==='CLOSE')rect(498,y-2,218,large?22:13,[220,235,255]);rect(500,y,8,large?14:7,o.color);label(512,y,o.name.replace('VWAP_STANDARD','VWAP').replace(/^(WMA12|WMA144|EMA21|EMA50|EMA200)C$/,'$1'),ink,size);const val=fmt(o.value);if(chart.pageNumber===1){label(636-val.length*6,y,val,o.name==='CLOSE'?o.color:o.value>end.close?red:o.value<end.close?[0,128,0]:ink,1);const difference=o.name==='CLOSE'?'':(o.value-end.close>=0?'+':'')+fmt(o.value-end.close);label(714-difference.length*6,y,difference,o.value>end.close?red:o.value<end.close?[0,128,0]:ink,1);}else label(714-val.length*6*size,y,val,o.name==='CLOSE'?o.color:o.value>end.close?red:o.value<end.close?[0,128,0]:ink,size);});}
  if(wide){
   offsetX=0;
   for(const i of [0,15,30,45,59])label(Math.min(1115,Math.max(10,X(i)-32)),800,ist(rows[i].ts+RESOLUTION_MS[p.tf]).slice(11,16),muted,2.6);
   rect(0,834,1440,106,[238,244,250]);
   label(18,851,'5M CLOSE '+p.zoneStatus+'   WMA12 '+fmt(p.overlays.WMA12C.values.at(-1))+'   EMA21 '+fmt(p.overlays.EMA21C.values.at(-1)),ink,2.65);
   if(chart.maZoneShading!==false){
    [[132,229,169],[255,224,145],[255,150,150]].forEach((rgb,i)=>{
     rect(830+i*194,844,174,30,rgb);label(850+i*194,852,['ABOVE','INSIDE','BELOW'][i],ink,2.5);
    });
   }
   label(18,894,(p.levelText||p.statusText||'').slice(0,112),ink,2);
   return;
  }
  if(compact&&!hd){
   if(hero){const [s,r]=prices(p,chart.market);label(115,top+493,'S '+s,[0,104,61],2.2);label(440,top+493,'R '+r,[169,24,41],2.2);} for(const i of (hero?[0,rows.length-1]:[0,Math.floor((rows.length-1)/2),rows.length-1])){const ts=rows[i].ts+RESOLUTION_MS[p.tf];if(Number.isFinite(ts))label(Math.min(plotWidth-54,Math.max(10,X(i)-15)),top+(hero?494:400),formatIstTimestamp(ts).slice(11,16),muted,hero?1.65:1);}
   if(hero){rect(0,top+517,720,3,[208,218,228]);return;}
   rect(0,top+420,720,120,[250,252,254]);
   if(chart.historicalTest&&index===0)label(10,top+532,'629 HISTORICAL TEST - NOT A LIVE SIGNAL',muted,1);
   if(p.levelText)label(10,top+424,p.levelText.slice(0,112),ink,1);
   if(!p.levelText)label(10,top+424,'LATEST MA CROSSES - COMPLETED CANDLES',ink,1);
   const crosses=p.crosses??[];
   if(!crosses.length)label(10,top+440,'NO CROSS IN AVAILABLE HISTORY',muted,1);
   crosses.slice(0,8).forEach((e,i)=>{
    const x=10+(i%2)*355,y=top+438+Math.floor(i/2)*23;
    const color=[126,34,206];
    label(x,y,(e.pair.replace('dailyVwap','VWAP')+' '+e.direction).slice(0,48),color,1);
    label(x+190,y+10,e.fresh?'NEW':'OLD',e.fresh?[20,120,65]:muted,1);
    label(x,y+10,ist(e.closedAt),muted,1);
   });
  }
  if(chart.zonePreview===true&&compact){
   const a=p.overlays?.WMA12C?.values?.at(-1),b=p.overlays?.EMA21C?.values?.at(-1);
   const valid=Number.isFinite(a)&&Number.isFinite(b)&&p.zoneStatus!=='WAIT DATA';
   const z=valid?(end.close>Math.max(a,b)?'ABOVE':end.close<Math.min(a,b)?'BELOW':'INSIDE / WAIT'):'WAIT DATA';
   const zone='MA ZONE '+(valid?fmt(Math.min(a,b))+' - '+fmt(Math.max(a,b))+' | '+z:z);
   rect(0,top+529,720,11,chart.maZoneShading===false?[235,240,245]:band629(end.close,a,b)??[235,240,245]);
   label(10,top+531,(zone+(p.zoneLane?' | ZONE '+p.zoneLane:'')+(chart.historicalTest?' | HISTORICAL TEST':'')).slice(0,110),ink,1);
  }
  if(levels.length&&!hd&&!compact)label(10,top+510,'LEVELS '+levels.slice(0,4).map(fmt).join(' / '),muted,1);
 });
 if(hero){
  offsetX=0;
  raw.copyWithin(stride*456,stride*132,stride*5310);
  const marker=chart.alertSwitches629?.wma===false?null:five.milestoneMarkers?.at(-1);
  const direction=five.holdSide??five.signalMarker?.side;
  const wma=chart.alertSwitches629?.wma===false?'ALERTS OFF':five.signalScope!=='ENTRY'?'CHART ONLY':five.signal==='HOLD'&&['BUY','SELL'].includes(direction)?'HOLD '+direction:five.signal??'WAIT';
  banner({rect,label,market:chart.market||'BTCUSD',time:ist(five.closedAt),wma,zone:chart.alertSwitches629?.zone===false?'ALERTS OFF':panels.find(x=>x.tf==='15m')?.zoneLane||'WAIT',close:fmt(five.close),test:chart.historicalTest,hit:marker?marker.side+' HIT '+ist(marker.closedAt).slice(11,16)+' IST':''});
 }
 const compressed=new Uint8Array(await new Response(new ReadableStream({start(c){c.enqueue(raw);c.close();}}).pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
 const png=join(new Uint8Array([137,80,78,71,13,10,26,10]),chunk('IHDR',join(u32(w),u32(h),new Uint8Array([8,2,0,0,0]))),chunk('IDAT',compressed),chunk('IEND',new Uint8Array()));
 if(png.length>10_000_000)throw Error('TELEGRAM_PHOTO_LIMIT_EXCEEDED');
 return png;
}
