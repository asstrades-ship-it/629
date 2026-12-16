import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
let code=readFileSync(process.argv[2],'utf8');
if(createHash('sha256').update(code).digest('hex')!=='7fd0df8f21ded3f67cc0a26d39006115d0c2888347ebbedcf3a36c9c64f02193')
  throw Error('Review changes to production before rebuilding');
function patch(before,after){
  if(code.split(before).length!==2) throw Error(before);
  code=code.replace(before,()=>after);
}
patch('function withV13Controls(existing) {',readFileSync(new URL('report.mjs',import.meta.url),'utf8')+'\nfunction withV13Controls(existing) {');
patch('if (new URL(request.url).pathname === "/background/telegram-test")', 'if (["/background/telegram-test","/background/telegram-report"].includes(new URL(request.url).pathname))');
patch('try {const transport=await cloudTransport(env,{telegram:true,mobile:false});',
  'if(new URL(request.url).pathname==="/background/telegram-report")return sendReports(request,env,headers); try {const transport=await cloudTransport(env,{telegram:true,mobile:false});');
patch('const png = await renderChart(chart);','for(const item of Array.isArray(chart)?chart:[chart]) {\n          const png = await renderChart(item);');
patch('form.set("caption", "ASSTRADES BTCUSD | Research candle chart");','form.set("caption", Array.isArray(chart)?item.caption:"ASSTRADES BTCUSD | Research candle chart");');
patch('if (!r.ok || (await r.json()).ok !== true) throw Error("PHOTO_FAILED");',`
          const response = await r.json();
          if (!r.ok || response.ok !== true) throw Error("PHOTO_FAILED");
          if(Array.isArray(chart)){
            const msg=response.result;
            if(!Number.isSafeInteger(msg?.message_id)||msg.message_id<=0||
               !Array.isArray(msg.photo)||!msg.photo.some(p=>p.file_id&&p.width>0&&p.height>0))
              throw Error("PHOTO_UNCONFIRMED");
            event.receipts.push(msg.message_id);
          }
          }`);
patch('console.warn("ASSTRADES_TELEGRAM_PHOTO_FAILED_TEXT_SENT");','if(Array.isArray(chart))throw Error("PHOTO_FAILED");\n          console.warn("ASSTRADES_TELEGRAM_PHOTO_FAILED_TEXT_SENT");');
patch('const vals = [...candles.flatMap',`
  if(chart.caption && chart.levels) {
    chart.levels.forEach((level,i)=>lines.push({values:candles.map(()=>level),
      color:i?"#be123c":"#047857",style:"dashed",width:2}));
  }
  const vals = [...candles.flatMap`);
writeFileSync(process.argv[3],code);
