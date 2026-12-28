import {RESOLUTION_MS} from '../core/dataValidator.mjs';
export function freshEntry(monitor,now){
 const d=monitor?.decision;
 const report=monitor?.report;
 const action=d?.action;
 const terminal=['SL','TARGET','EXIT'].includes(action);
 const entry=['BUY','SELL'].includes(action);

 if(!entry&&!terminal)return null;
 if(monitor.muted||report?.silent!==false)return null;

 const plan=terminal?d.completedPlan:d.plan;
 if(!plan)return null;

 const frame=plan.frame;
 const closed=d.closed??(entry?plan.closed:undefined);
 const span=RESOLUTION_MS[frame];

 if(!Number.isSafeInteger(closed)||!span||
    closed%span||closed>now||now-closed>600000)
   return null;

 const reportFrame=report.eventKey?.split(':')[0];
 const reportSpan=RESOLUTION_MS[reportFrame];

 if(!reportSpan)return null;

 const expected=reportFrame+':'+
   (closed-reportSpan)+(terminal?':'+action:'');

 if(report.eventKey!==expected)return null;

 if(!report.messages?.length&&!report.charts?.length)
   return null;

 const heading=entry
   ?'SIGNAL ALERT \u2014 FRESH '+action+' \u2014 AUTO ORDERS OFF'
   :'TRADE MANAGEMENT ALERT \u2014 '+action+' \u2014 NOT A NEW ENTRY \u2014 AUTO ORDERS OFF';

 if(report.messages?.length&&
    !report.messages[0].startsWith(heading))
   return null;

 return {action,frame,closed};
}
