import {workerChartPng as render} from './pricePng629.mjs';
import {evaluateZone629,readZoneFrame629} from './zone629.mjs';
const frames=['1m','3m','5m','15m','30m','1h','2h','4h','6h','1d'];
export function prepare629(chart,decision,market,shading=true){
 if(chart?.pageNumber!==1||!chart.compact||chart.hd||chart.panels?.length!==10)return null;
 const panels=frames.map(tf=>chart.panels.find(p=>p.tf===tf));
 if(panels.some(p=>!p)||panels[2].missing||!panels[2].candles?.length)return null;
 const five=panels[2],at=five.closedAt;
 if(!Number.isSafeInteger(at)||chart.eventSnapshotClose&&chart.eventSnapshotClose<at)return null;
 const z=evaluateZone629({panels,decision,market,at});
 const lane=chart.activeZone629??(z.confirmed?z.side+' CONFIRMED':z.reason==='WAIT DATA'?'WAIT DATA':'WAIT');
 const display=panels.map(p=>({...p,zoneStatus:readZoneFrame629(p,at).state,zoneLane:p.tf==='15m'?(chart.alertSwitches629?.zone===false?'ALERTS OFF':lane):undefined}));
 return {...chart,market,panels:display,option8Preview:true,zonePreview:true,maZoneShading:shading};
}
export async function imageOne629(chart,decision,market,shading,original){
 try{
  const prepared=prepare629(chart,decision,market,shading);
  if(prepared){
   const bytes=await render(prepared);
   console.log('629 PRICE_ZONE_IMAGE1 2160x5634',prepared.panels[3].zoneLane);
   return bytes;
  }
 }catch{console.warn('629 IMAGE1 ORIGINAL RENDERER FALLBACK')}
 return original(chart);
}
