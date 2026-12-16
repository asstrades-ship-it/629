const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true});
 try {
 const page=await browser.newPage({viewport:{width:390,height:844}});
 page.setDefaultTimeout(4500);
 page.on('pageerror',e=>console.error(e.message));
 await page.route('**/*',async r=>{
   const url=new URL(r.request().url());
   if(url.href==='https://local.test/')return r.fulfill({path:'index.html',contentType:'text/html'});
   if(url.pathname.startsWith('/background/')){
     const record={account:'ASSTRADES',automatic:false,mode:'STOP',tf:'5m'};
     return r.fulfill({headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization'},json:{ok:true,settings:record,preferences:record,receipts:[11,12]}});
   }
   return r.abort();
 });
 await page.goto('https://local.test/');
 const panel=page.locator('#btcReports');
 console.log('panel visible',await panel.isVisible());
 await panel.evaluate(el=>{for(let p=el;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;});
 await page.fill('#masterToken','x'.repeat(32));
 await page.click('#pauseAlertsBtn');
 await page.waitForSelector('#masterToken',{state:'hidden'});
 await page.selectOption('#reportMode','EMA21C');
 await page.click('#sendReport');
 await page.waitForFunction(()=>document.querySelector('#reportStatus').textContent.includes('confirmed 2'));
 await page.reload();
 assert.equal(await page.inputValue('#reportMode'),'EMA21C');
 console.log('Mobile report controls passed');
 } finally {await browser.close()}
})();
