import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const read=file=>readFileSync(new URL('../../../'+file,import.meta.url),'utf8');
const html=read('index.html');
test('629 installation and push assets stay within the project scope',()=>{
 const manifest=JSON.parse(read('manifest.json'));
 assert.equal(manifest.scope,'/629/');
 assert.equal(manifest.start_url,manifest.scope);
 for(const icon of manifest.icons)assert.ok(read(icon.src).length);
 assert.match(read('sw.js'),/notificationclick/);
 assert.match(read('push-setup-v10.html'),/registerMobilePush/);
});

test('manual Telegram test requires unlock and confirmation before any send',async()=>{
 const button={},status={},requests=[];
 let prompts=0;
 const context={document:{getElementById:id=>id==='testTelegramBtn'?button:status},
  window:{confirm(message){assert.match(message,/all saved markets/);prompts++;return prompts>1;}},
  current:null,token:'fixture',base:'https://example.invalid/background/',AbortSignal,
  fetch:async(url,options)=>{
   requests.push([url,options.method]);
   throw Error('lost reply');
  }};
 const handler=html.match(/document\.getElementById\('testTelegramBtn'\)\.onclick=[\s\S]*?(?=;btn\.onclick=)/);
 assert.ok(handler);
 runInNewContext(handler[0],context);
 await button.onclick();
 assert.equal(prompts,0);
 context.current={};
 await button.onclick();
 assert.equal(prompts,1);
 assert.deepEqual(requests,[]);
 await button.onclick();
 assert.deepEqual(requests,[['https://example.invalid/background/current-status','POST']]);
 assert.match(status.textContent,/check Telegram before retrying/);
});
