import {createServer} from 'node:http';
import {timingSafeEqual} from 'node:crypto';
import {createResearchControl} from './controlAdapter.mjs';
export function makeControlServer({token,scan}={}){
 if(typeof token!=='string'||token.length<32)throw Error('CONTROL_TOKEN_REQUIRED');
 const expected=Buffer.from('Bearer '+token);
 const control=createResearchControl({scan,authorize:r=>{const actual=Buffer.from(r.authorization||'');return actual.length===expected.length&&timingSafeEqual(actual,expected)}});
 return createServer(async(req,res)=>{
  const send=(status,body)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(body))};
  if(req.url!=='/control'||req.method!=='POST')return send(404,{error:'NOT_FOUND'});
  try{
   const actual=Buffer.from(req.headers.authorization||'');
   if(actual.length!==expected.length||!timingSafeEqual(actual,expected))return send(401,{error:'UNAUTHORIZED'});
   let raw='';for await(const chunk of req){raw+=chunk;if(Buffer.byteLength(raw)>4096)return send(413,{error:'TOO_LARGE'});}
   const body=JSON.parse(raw);
   const r=await control({action:body.action,tf:body.tf,authorization:req.headers.authorization});
   send(r.status,r.body);
  }catch{send(400,{error:'CONTROL_REQUEST_FAILED'});}
 });
}
if(process.argv[1]?.endsWith('/controlServer.mjs'))makeControlServer({token:process.env.CONTROL_TOKEN}).listen(8768,'127.0.0.1');
