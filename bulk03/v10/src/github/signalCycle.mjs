import {MARKETS} from '../core/constants.mjs';
import {RESOLUTION_MS} from '../core/dataValidator.mjs';

export function cycleIdentity(market,plan){
 if(!MARKETS.includes(market))
  throw Error('INVALID_CYCLE_MARKET');

 if(!plan||!['BUY','SELL'].includes(plan.side))
  throw Error('INVALID_CYCLE_SIDE');

 const span=RESOLUTION_MS[plan.frame];

 if(!span||!Number.isSafeInteger(plan.closed)||
    plan.closed<=0||plan.closed%span!==0)
  throw Error('INVALID_CYCLE_TIME');

 return [
  '629','ASSTRADES',market,
  plan.frame,plan.side,plan.closed
 ].join(':');
}

export function cycleEntry(market,plan){
 const cycleId=cycleIdentity(market,plan);

 const {entry,stop,target}=plan;

 if(![entry,stop,target].every(
  n=>Number.isFinite(n)&&n>0
 ))throw Error('INVALID_CYCLE_PRICE');

 const valid=plan.side==='BUY'
  ?stop<entry&&target>entry
  :target<entry&&stop>entry;

 if(!valid)throw Error('INVALID_CYCLE_LEVELS');

 const entryType=plan.entryType??
  (plan.side==='BUY'?'LONG':'SHORT');

 const allowed=plan.side==='BUY'
  ?['LONG','STRONG_LONG']
  :['SHORT','STRONG_SHORT'];

 if(!allowed.includes(entryType))
  throw Error('INVALID_ENTRY_TYPE');

 return {
  cycleId,market,tf:plan.frame,
  side:plan.side,entryType,
  entry,stop,target,
  entryAt:plan.closed,
  state:'ACTIVE',
  autoOrders:false
 };
}

export function cycleCompletion(market,decision){
 if(!['SL','TARGET','EXIT'].includes(decision?.action))
  throw Error('INVALID_CYCLE_EXIT');

 const cycle=cycleEntry(market,decision.completedPlan);

 const exitAt=decision.closed;
 const exitPrice=decision.price;
 const span=RESOLUTION_MS[cycle.tf];

 if(!Number.isSafeInteger(exitAt)||
    exitAt<=cycle.entryAt||exitAt%span!==0||
    !Number.isFinite(exitPrice)||exitPrice<=0)
  throw Error('INVALID_CYCLE_COMPLETION');

 if(
  (decision.action==='SL'&&exitPrice!==cycle.stop)||
  (decision.action==='TARGET'&&exitPrice!==cycle.target)
 )throw Error('INVALID_TERMINAL_PRICE');

 const movement=cycle.side==='BUY'
  ?exitPrice-cycle.entry
  :cycle.entry-exitPrice;

 return {
  ...cycle,
  state:'CLOSED',
  exitType:decision.action,
  exitAt,exitPrice,
  durationMs:exitAt-cycle.entryAt,
  signalMovement:movement,
  autoOrders:false
 };
}
