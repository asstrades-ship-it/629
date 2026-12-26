export function cleanTelegramText629(message) {
  if (typeof message !== 'string') return message;

  // Preserve explicit historical and manual TEST labels.
  if (/^\s*(?:RESEARCH TEST|TEST\b)/i.test(message))
    return message;

  return message
    .replace(/^AUTOMATIC RESEARCH[^\r\n]*\r?\n/i, '')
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
