from playwright.sync_api import sync_playwright
from pathlib import Path
from urllib.parse import urlparse,parse_qs
import math,os
base=Path(__file__).resolve().parents[3]
settings=dict(mobile=False,telegram=True,settings=dict(frames=['1m','3m','5m','15m','30m','1h','2h','4h'],widths={},indicators=['EMA21C'],alerts=['status'],strategies=[],charts=True,volume=True,atr=True,levels=True,master=True,summary=True,details=True))
samples=base/'bulk03/v10/samples'
def screenshot(page,name,selector):
 if os.environ.get('CAPTURE'):
  page.locator(selector).evaluate("e=>e.scrollIntoView({block:'start'})")
  page.wait_for_timeout(320)
  page.screenshot(path=samples/(name+'.png'))
def route(r):
 u=urlparse(r.request.url)
 if u.hostname=='localhost':
  f=base/u.path.strip('/')
  if f.is_file():return r.fulfill(path=f,content_type='text/javascript' if f.suffix in ['.js','.mjs'] else 'text/html')
 if u.path.endswith('/history/candles'):
  q=parse_qs(u.query)
  step=dict(zip('1m 3m 5m 15m 30m 1h 2h 4h 6h 1d'.split(),[60,180,300,900,1800,3600,7200,14400,21600,86400]))[q['resolution'][0]]
  bars=[]
  for stamp in range(int(q['start'][0]),int(q['end'][0]),step):
   i=stamp//step
   price=lambda x:round(90200+110*math.sin(x/5)+60*math.sin(x/13)+27*math.sin(3*x),2)
   a,b=price(i-1),price(i)
   bars.append(dict(time=stamp,open=a,close=b,high=max(a,b)+15,low=min(a,b)-10,volume=100+i%23))
  return r.fulfill(json=dict(success=True,result=bars),headers={'Access-Control-Allow-Origin':'*'})
 if u.path.startswith('/background/'):
  if r.request.method=='POST' and u.path.endswith('/monitor'):settings.update(r.request.post_data_json)
  return r.fulfill(json=dict(ok=True,**(settings if u.path.endswith('/monitor') else dict(settings=dict(account='ASSTRADES',mode='STOP',tf='5m'),preferences=dict(account='ASSTRADES',automatic=False,telegram=True)))),headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'})
 r.abort()
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True)
 page=b.new_page(viewport={'width':390,'height':844},service_workers='block',has_touch=True,is_mobile=True)
 page.set_default_timeout(9000)
 page.route('**/*',route)
 errors=[]
 page.on('pageerror',lambda e:print(e.stack) or errors.append(str(e)))
 page.goto('http://localhost/index.html')
 page.wait_for_selector('#chartZoomCount')
 page.wait_for_function("document.getElementById('statusText').textContent.includes('Verified')")
 count=page.inner_text('#chartZoomCount')
 page.click('#zoomInBtn')
 assert count!=page.inner_text('#chartZoomCount')
 page.tap('#priceCanvas')
 assert 'INSPECT' in page.inner_text('#chartReadout') and 'IST' in page.inner_text('#chartReadout')
 screenshot(page,'mobile-chart','#expandedChart')
 chart=page.locator('#priceCanvas')
 box=chart.bounding_box()
 touch=page.context.new_cdp_session(page)
 for dx,dy in [(75,0),(0,60)]:
  before=chart.evaluate('c=>c.toDataURL()')
  for kind,x,y in [('touchStart',0,0),('touchMove',dx,dy),('touchEnd',0,0)]:
   touch.send('Input.dispatchTouchEvent',dict(type=kind,touchPoints=[] if kind=='touchEnd' else [dict(x=box['x']+90+x,y=box['y']+120+y)]))
  assert before!=chart.evaluate('c=>c.toDataURL()')
 page.click('#research summary')
 page.click('#research button')
 page.wait_for_selector('#research a:visible')
 assert 'Equity' in page.inner_text('#research pre')
 screenshot(page,'mobile-backtest','#research')
 page.click('#research summary')
 for i in range(2):
  page.fill('#masterToken','z'*34)
  page.click('#pauseAlertsBtn')
  page.wait_for_selector('#masterToken',state='hidden')
  page.click('#monitorSettings summary')
  page.click('#monitorSettings button:first-of-type')
  page.wait_for_selector('#saveMonitor:enabled')
  if i==0:
   screenshot(page,'mobile-settings','#monitorSettings')
   for name in ['Mobile push','Night mode','Photo · EMA21C','2h / 4h','Master Summary image','S01 WMA12','Telegram delivery']:
    page.locator('#monitorSettings label').filter(has_text=name).first.locator('input').first.click()
   page.click('#hlcPanel summary')
   page.click('#hlc-wma12h')
   page.select_option('[aria-label="WMA12H width"]','6')
   page.click('#saveMonitor')
   page.wait_for_function("!document.querySelector('#saveMonitor').disabled")
   assert 'Saved and applied' in page.inner_text('#monitorSettings output'),page.inner_text('#monitorSettings output')
   page.get_by_text('Saved and applied').wait_for()
   page.reload()
  else:
   assert page.input_value('[aria-label="WMA12H width"]')=='6'
   assert page.is_checked('#hlc-wma12h')
   assert not settings['telegram'] and settings['settings']['strategies']==['S01'] and not settings['settings']['summary'] and '4h' not in settings['settings']['frames']
   assert settings['mobile'] and settings['settings']['night'] and settings['settings']['images']==['EMA21C']
   assert not errors,errors
   print('PASS 390px dashboard save, reload, width, Telegram, layouts, strategies')
 b.close()
