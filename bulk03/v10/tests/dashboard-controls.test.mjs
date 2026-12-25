import test from 'node:test';
import assert from 'node:assert/strict';
import {mountMonitor,chartKey,cachedMarkets,verifiedMarkets,chartDataMarkets} from '../../../v10-assets/dashboard.mjs';
import {monitorSettings} from '../src/github/telegramMonitor.mjs';

class FakeElement{
 constructor(tag='div'){this.tagName=tag;this.children=[];this.options=[];this.style={};this.dataset={};this.attributes={};this.classList={toggle:()=>{}};this.disabled=false;this.checked=false;this.value='';this.textContent='';}
 append(...nodes){for(const node of nodes){if(node&&typeof node==='object')node.parentNode=this;this.children.push(node);}}
 replaceChildren(...nodes){this.children=[];this.append(...nodes);}
 add(option){this.options.push(option);}
 setAttribute(k,v){this.attributes[k]=v;}
 querySelectorAll(selector){if(selector==='select')return this.children.filter(x=>x?.tagName==='select');return [];}
 querySelector(selector){if(selector==='input[type=color]')return this.children.find(x=>x?.tagName==='input'&&x.type==='color')??null;return null;}
}
test('Image 1/2/3 and individual market ON/OFF buttons update and save verified settings',async()=>{
 const oldDocument=globalThis.document,oldOption=globalThis.Option;
 const panel=new FakeElement('section'),status=new FakeElement('output'),fields=new FakeElement('fieldset');
 const load=new FakeElement('button'),save=new FakeElement('button'),linePanel=new FakeElement('details');
 panel.querySelector=selector=>selector==='output'?status:selector==='fieldset'?fields:selector==='#saveMonitor'?save:load;
 const elements=new Map([['monitorSettings',panel],['hlcPanel',linePanel]]);
 const available=['AVWAP15M','AVWAP30M','AVWAP1H','AVWAP4H','VWAP_STANDARD',...['WMA12','WMA144','EMA21','EMA50','EMA200','VWAP'].flatMap(k=>['C','H','L'].map(x=>k+x))];
 for(const key of available){
  const box=new FakeElement('input');box.checked=true;
  const row=new FakeElement('label'),color=new FakeElement('input'),width=new FakeElement('select'),style=new FakeElement('select');
  color.type='color';color.value='#123456';width.value='2';style.value='solid';
  row.append(box,color,width,style);
  elements.set('hlc-'+chartKey(key),box);
 }
 globalThis.Option=class{constructor(text,value){this.text=text;this.value=value;}};
 globalThis.document={getElementById:id=>elements.get(id)??null,createElement:tag=>new FakeElement(tag)};
 const original={settings:monitorSettings(),telegram:false,mobile:false,interval:'5m'};
 let data=structuredClone(original),saved=null;
 let mismatch=false;
 const call=async(path,body)=>{
  assert.equal(path,'monitor');
  if(body){saved=structuredClone(body);data={...original,settings:structuredClone(body.settings),interval:body.interval??'5m'};}
  const result=structuredClone(data);
  if(mismatch)result.settings.indicators=['INVALID'];
  return result;
 };
 try{
  const loadHandler=mountMonitor(call,()=>{});
  await loadHandler();
  const findButton=prefix=>fields.children.find(x=>x?.tagName==='button'&&x.textContent.startsWith(prefix));
  const image1=findButton('Image 1 · Main Chart');
  const image2=findButton('Image 2 · HD MTF');
  const image3=findButton('Image 3 · Master Summary');
  const btc=findButton('BTCUSD'),eth=findButton('ETHUSD');
  assert.ok(image1&&image2&&image3&&btc&&eth,'all requested controls must render as buttons');
  assert.match(image1.textContent,/ON$/);assert.match(image2.textContent,/OFF$/);assert.match(image3.textContent,/OFF$/);
  assert.match(btc.textContent,/ON$/);assert.match(eth.textContent,/OFF$/);
  for(const market of ['SOLUSD','XRPUSD','XAUTUSD','SLVONUSD','OILUSD'])assert.match(findButton(market).textContent,/OFF$/);
  image1.onclick();image2.onclick();image3.onclick();btc.onclick();eth.onclick();
  assert.match(image1.textContent,/OFF$/);assert.match(image2.textContent,/ON$/);assert.match(image3.textContent,/ON$/);
  assert.match(btc.textContent,/OFF$/);assert.match(eth.textContent,/ON$/);
  await save.onclick();
  assert.ok(saved);
  assert.equal(saved.settings.charts,false);
  assert.equal(saved.settings.hdChart,true);
  assert.equal(saved.settings.darkChart,true);
  assert.deepEqual(saved.settings.markets,['ETHUSD']);
  await loadHandler();
  const reloaded=findButton('Image 1 · Main Chart');
  const reloaded2=findButton('Image 2 · HD MTF');
  const reloaded3=findButton('Image 3 · Master Summary');
  const reloadedBtc=findButton('BTCUSD'),reloadedEth=findButton('ETHUSD');
  assert.match(reloaded.textContent,/OFF$/);assert.match(reloaded2.textContent,/ON$/);assert.match(reloaded3.textContent,/ON$/);
  assert.match(reloadedBtc.textContent,/OFF$/);assert.match(reloadedEth.textContent,/ON$/);
  mismatch=true;
  assert.equal(await save.onclick(),false);
  assert.match(status.textContent,/indicators save could not be verified/);
 }finally{globalThis.document=oldDocument;globalThis.Option=oldOption;}
});


test('chart selection remains independent of authoritative monitoring and legacy local selectors are ignored',()=>{
 assert.deepEqual(cachedMarkets(null),['BTCUSD']);
 assert.deepEqual(cachedMarkets('["BTCUSD","UNKNOWN"]'),['BTCUSD']);
 assert.deepEqual(cachedMarkets('[]'),[]);
 assert.deepEqual(verifiedMarkets(['ETHUSD','BTCUSD']),['BTCUSD','ETHUSD']);
 assert.throws(()=>verifiedMarkets(['BTCUSD','BTCUSD']));
 assert.deepEqual(chartDataMarkets(['BTCUSD'],'ETHUSD'),['ETHUSD','BTCUSD']);
 assert.deepEqual(chartDataMarkets([],'OILUSD'),['OILUSD']);
});
