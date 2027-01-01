const labels={
 WAIT_DATA:'DATA UNAVAILABLE',
 NO_SIGNAL:'NO FRESH ENTRY SIGNAL',
 WAIT_MASTER_TREND_CONFIRMATION:'15M MASTER TREND CONFIRMATION',
 MASTER_TREND_LONG_ONLY:'15M LONG ONLY',
 MASTER_TREND_SHORT_ONLY:'15M SHORT ONLY',
 WAIT_ENABLED_TIMEFRAME_CONFIRMATION:'TIMEFRAME CONFIRMATION',
 LOW_VOLUME:'LOW VOLUME',
 INVALID_STOP:'INVALID STOP LEVEL',
 INVALID_PRODUCT_DATA:'INVALID PRODUCT DATA',
 ACTIVE_TRADE_ORIGINAL_TIMEFRAME:'ACTIVE CYCLE ORIGINAL TIMEFRAME',
 WAIT_FOR_EXIT:'WAIT FOR EXIT',
 WAIT_FOR_RETEST:'WAIT FOR RETEST'
};

const filters={
 trend1m:'1M CONFIRMATION',
 trend3m:'3M CONFIRMATION',
 trend15m:'15M MASTER TREND',
 trend1h:'1H CONFIRMATION',
 volumeFilter:'VOLUME',
 adxFilter:'ADX',
 vwapFilter:'VWAP',
 rsiFilter:'RSI',
 avwapFilter:'AVWAP',
 cprFilter:'CPR',
 orbFilter:'ORB',
 obstacleFilter:'OBSTACLE'
};

export function waitReason(decision,settings={}){
 if(decision?.action!=='WAIT')return null;

 const reason=decision.reason??'NO_SIGNAL';

 if(decision.plan){
  if(reason==='WAIT_FOR_EXIT'||
     decision.plan.managementState==='EXIT_WARNING')
   return 'WAIT FOR EXIT';

  if(reason==='HOLD'||reason==='RECOVERY'||
     reason==='STRONG_LONG'||reason==='STRONG_SHORT')
   return null;
 }

 const failed=Object.entries(decision.checks??{})
  .filter(([key,value])=>
   Object.hasOwn(filters,key)&&
   settings[key]===true&&
   ['FAIL','WAIT DATA'].includes(value)
  )
  .map(([key,value])=>
   filters[key]+(value==='WAIT DATA'?' DATA UNAVAILABLE':'')
  );

 if(failed.length)return failed.join(' / ');

 const reasonFilters={
  WAIT_MASTER_TREND_CONFIRMATION:'trend15m',
  MASTER_TREND_LONG_ONLY:'trend15m',
  MASTER_TREND_SHORT_ONLY:'trend15m',
  LOW_VOLUME:'volumeFilter'
 };

 if(Object.hasOwn(reasonFilters,reason)&&
    settings[reasonFilters[reason]]===false)
  return 'NO FRESH ENTRY SIGNAL';

 if(reason==='WAIT_ENABLED_TIMEFRAME_CONFIRMATION'&&
    !['trend1m','trend3m','trend15m','trend1h']
     .some(k=>settings[k]===true))
  return 'NO FRESH ENTRY SIGNAL';

 return labels[reason]??String(reason).replaceAll('_',' ');
}