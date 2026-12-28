import {targetLevels629} from './approvedEvents629.mjs';
export function cleanTelegramText629(message) {
  if (typeof message !== 'string') return message;

  // Preserve explicit historical and manual TEST labels.
  if (/^\s*(?:RESEARCH TEST|TEST\b)/i.test(message))
    return message;

  return message
    .replace(/^\s*Type:\s*Research only\s*$/gim, '')
    .replace(/\s*\|\s*CLOSE (?:BUY|SELL)(?=\s*\|)/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}


export function splitTelegramReport629(heading,market,body,limit=3900){
 const prefix=heading+'\n629 '+market;
 const text=String(body??'');
 const capacity=limit-prefix.length-64;
 if(capacity<100)throw Error('INVALID_REPORT_LIMIT');

 const chunks=[];
 let rest=text;

 while(rest.length>capacity){
  let cut=rest.lastIndexOf('\n',capacity);
  if(cut<capacity/2)cut=capacity;

  const last=rest.charCodeAt(cut-1);
  if(last>=0xD800&&last<=0xDBFF)cut--;

  chunks.push(rest.slice(0,cut));
  rest=rest.slice(cut);
 }

 if(rest.length||!chunks.length)chunks.push(rest);

 return chunks.map((chunk,i)=>{
  const label=chunks.length>1
   ?' | PART '+(i+1)+'/'+chunks.length:'';
  return prefix+label+'\n'+chunk;
 });
}

 // Single event message; essential trade fields are placed first by reportPlan.
 // Preserve Unicode boundaries and omit excess optional context rather than
 // emitting a multi-message report. The approved chart still contains MTF details.
export function singleTelegramReport629(heading,market,body,limit=3900){
 const prefix=heading+'\n629 '+market+'\n';
 const suffix='\nAdditional chart detail omitted.';
 if(!Number.isSafeInteger(limit)||limit-prefix.length-suffix.length<100)throw Error('INVALID_REPORT_LIMIT');
 const text=String(body??'');
 if(prefix.length+text.length<=limit)return [prefix+text];
 const capacity=limit-prefix.length-suffix.length;
 let cut=text.lastIndexOf('\n',capacity);
 if(cut<capacity/2)cut=capacity;
 const last=text.charCodeAt(cut-1);
 if(last>=0xD800&&last<=0xDBFF)cut--;
 return [prefix+text.slice(0,cut).trimEnd()+suffix];
}

// Presentation only: keep internal delivery validation, safety flags and event IDs unchanged.
export function alertDisplayText629(value){
 if(typeof value!=='string')return value;
 return value
  .replace(/\bRESEARCH TEST\b/gi,'TEST ALERT')
  .replace(/\bAUTOMATIC RESEARCH\b/gi,'629 MARKET ALERT')
  .replace(/\bRESEARCH ONLY\b/gi,'MARKET UPDATE — NOT AN ENTRY SIGNAL')
  .replace(/\bRESEARCH RETEST\b/gi,'RETEST ALERT')
  .replace(/\bRESEARCH(?=\b|_)/gi,'MARKET');
}

export function targetLine629(plan){
 const levels=targetLevels629(plan);
 return [1,2,3].map(n=>{
  const level=levels.find(t=>t.n===n);
  const points=level&&Number.isFinite(plan?.entry)?Math.abs(level.price-plan.entry):null;
  return 'T'+n+': '+(level?level.price.toFixed(2)+(points!==null?' (+'+points.toFixed(2)+' pts)':''):'N/A');
 }).join(' | ');
}
