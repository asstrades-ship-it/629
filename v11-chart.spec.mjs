import {test,expect} from '@playwright/test';
test('notification chart links select requested timeframe',async({page})=>{
 await page.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
 for(const tf of ['5m','15m']){
 await page.goto('http://127.0.0.1:8765/?symbol=BTCUSD&tf='+tf+'&view=chart&account=ASSTRADES');
 await expect(page.locator('#symbolSelect')).toHaveValue('BTCUSD');
 await expect(page.locator('.tf-btn.active')).toHaveAttribute('data-tf',tf);
 }
});
