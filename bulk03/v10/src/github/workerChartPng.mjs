const u32=n=>new Uint8Array([n>>>24,n>>>16,n>>>8,n]);
const join=(...a)=>{const b=new Uint8Array(a.reduce((n,x)=>n+x.length,0));let i=0;for(const x of a){b.set(x,i);i+=x.length;}return b;};
const enc=new TextEncoder();
function chunk(name,data){const b=join(enc.encode(name),data);let c=0xffffffff;for(const v of b){c^=v;for(let j=0;j<8;j++)c=(c>>>1)^((c&1)?0xedb88320:0);}return join(u32(data.length),b,u32(c^0xffffffff));}
export async function workerChartPng(chart){
 const candles=chart?.candles?.slice(-60);
 if(!candles?.length||candles.some(c=>!['open','high','low','close'].every(k=>Number.isFinite(c[k]))||c.high<Math.max(c.open,c.close)||c.low>Math.min(c.open,c.close)))throw Error('INVALID_CHART');
 const w=720,h=420,raw=new Uint8Array((w*3+1)*h);
 const pixel=(x,y,c)=>{x=Math.round(x);y=Math.round(y);if(x<0||x>=w||y<0||y>=h)return;raw.set(c,y*(w*3+1)+1+x*3);};
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)pixel(x,y,[16,23,35]);
 const lines=Object.values(chart.overlays??{}).filter(v=>v.enabled&&Array.isArray(v.values)).slice(0,12);
 const levels=(chart.levels??[]).filter(Number.isFinite);
 const vals=[...levels,...candles.flatMap(c=>[c.high,c.low]),...lines.flatMap(v=>v.values.slice(-candles.length).filter(Number.isFinite))];
 const lo=Math.min(...vals),hi=Math.max(...vals),span=hi-lo||1;
 const height=chart.volume?300:365;
 const Y=v=>Math.round(25+(hi-v)/span*height),X=i=>Math.round(20+(i+.5)*680/candles.length);
 const line=(x,y,x2,y2,c)=>{const n=Math.max(Math.abs(x2-x),Math.abs(y2-y),1);for(let i=0;i<=n;i++)pixel(x+(x2-x)*i/n,y+(y2-y)*i/n,c);};
 for(let i=0;i<=5;i++)line(15,25+i*height/5,705,25+i*height/5,[45,55,70]);
 for(const level of levels)for(let x=15;x<700;x+=10)line(x,Y(level),x+5,Y(level),[184,196,213]);
 const peak=Math.max(1,...candles.map(c=>c.volume??0));
 candles.forEach((c,i)=>{const x=X(i),col=c.close>=c.open?[38,190,130]:[240,80,90];if(chart.volume&&c.volume>0)for(let dx=-3;dx<=3;dx++)line(x+dx,400,x+dx,400-Math.round(60*c.volume/peak),col);line(x,Y(c.high),x,Y(c.low),col);const half=Math.max(1,Math.floor(220/candles.length));for(let dx=-half;dx<=half;dx++)line(x+dx,Y(Math.max(c.open,c.close)),x+dx,Y(Math.min(c.open,c.close)),col);});
 const colors=[[255,210,70],[60,220,255],[255,115,200],[80,220,100],[255,140,50],[165,130,255]];
 lines.forEach((v,j)=>{const a=v.values.slice(-candles.length),offset=candles.length-a.length;for(let i=1;i<a.length;i++)if(Number.isFinite(a[i-1])&&Number.isFinite(a[i]))line(X(i-1+offset),Y(a[i-1]),X(i+offset),Y(a[i]),colors[j%colors.length]);});
 const compressed=new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
 return join(new Uint8Array([137,80,78,71,13,10,26,10]),chunk('IHDR',join(u32(w),u32(h),new Uint8Array([8,2,0,0,0]))),chunk('IDAT',compressed),chunk('IEND',new Uint8Array()));
}
