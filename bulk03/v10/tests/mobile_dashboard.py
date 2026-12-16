from playwright.sync_api import sync_playwright
from pathlib import Path
from urllib.parse import urlparse
base=Path(__file__).resolve().parents[3]
settings=dict(telegram=True,settings=dict(frames=['1m','3m','5m','15m','30m','1h','2h','4h'],widths={},indicators=['EMA21C'],alerts=['status'],strategies=[],charts=True,volume=True,atr=True,levels=True,master=True,summary=True,details=True))
def route(r):
 u=urlparse(r.request.url)
 if u.hostname=='localhost':
  f=base/u.path.strip('/')
  if f.is_file():return r.fulfill(path=f,content_type='text/javascript' if f.suffix in ['.js','.mjs'] else 'text/html')
 if u.path.startswith('/background/'):
  if r.request.method=='POST' and u.path.endswith('/monitor'):settings.update(r.request.post_data_json)
  return r.fulfill(json=dict(ok=True,**(settings if u.path.endswith('/monitor') else dict(settings=dict(account='ASSTRADES',mode='STOP',tf='5m'),preferences=dict(account='ASSTRADES',automatic=False,telegram=True)))),headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'})
 r.abort()
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True)
 page=b.new_page(viewport={'width':390,'height':844},service_workers='block')
 page.set_default_timeout(4000)
 page.route('**/*',route)
 errors=[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 page.goto('http://localhost/index.html')
 print(errors)
 for i in range(2):
  page.fill('#masterToken','z'*34)
  page.click('#pauseAlertsBtn')
  page.wait_for_selector('#masterToken',state='hidden')
  page.click('#monitorSettings summary')
  page.click('#monitorSettings button:first-of-type')
  page.wait_for_selector('#saveMonitor:enabled')
  if i==0:
   for name in ['2h / 4h','Master Summary image','S01 WMA12','Telegram delivery','WMA12H']:
    page.locator('#monitorSettings label').filter(has_text=name).locator('input').click()
   page.select_option('[aria-label="WMA12H width"]','6')
   page.click('#saveMonitor')
   page.get_by_text('Saved and applied').wait_for()
   page.reload()
  else:
   assert page.input_value('[aria-label="WMA12H width"]')=='6'
   assert page.is_checked('#hlc-wma12h')
   assert not settings['telegram'] and settings['settings']['strategies']==['S01'] and not settings['settings']['summary'] and '4h' not in settings['settings']['frames']
   assert not errors,errors
   print('PASS 390px dashboard save, reload, width, Telegram, layouts, strategies')
 b.close()
