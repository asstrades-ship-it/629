import {advanceRetests,confirmedRetest,consensus} from './studies.mjs';
import {evaluateVolumeFilter} from './volumeFilter.mjs';
import {evaluateStrategySignal} from './strategies26.mjs';

export function strategyEvents(rows,b,s,first,emit=()=>{}){
 const retests={};
 let final;
 for(let i=0;i<rows.length;i++){
  advanceRetests(retests,rows[i],b,i);
  if(i<first&&i!==rows.length-1)continue;
  const volume=evaluateVolumeFilter({enabled:!!s.volumeFilter,maType:s.volumeMA,multiplier:s.multiplier,volume:rows[i].volume,
   volSma20:b.volSma20[i-1],volEma20:b.volEma20[i-1]});
  const signals=s.strategies.map(id=>({id,...evaluateStrategySignal(id,{...b,candles:rows,i,orb:b.orbByIndex[i],retestState:confirmedRetest(id,retests)})}));
  final=volume.pass?consensus(signals):{action:'WAIT',reason:volume.state};
  if(i>=first&&final.action!=='WAIT')for(const signal of signals){
   if(signal.action===final.action)emit(i,signal.id+' '+signal.reason);
  }
 }
 return final;
}
