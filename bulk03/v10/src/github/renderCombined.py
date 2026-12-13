import json,sys
from datetime import datetime,timezone,timedelta
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.patches import Rectangle
d=json.load(open(sys.argv[1],encoding='utf-8'))
s=d['snapshot']; chart=d['chart']; rows=chart['candles']
assert s['account']=='ASSTRADES' and s['researchOnly'] and not s['autoOrders'] and not d['liveDelivery']
fig,(ax,vol)=plt.subplots(2,1,figsize=(10,8),dpi=130,sharex=True,gridspec_kw={'height_ratios':[4,1]})
for i,c in enumerate(rows):
    o,h,l,k=[c[x] for x in ('open','high','low','close')]
    color='#0000FF' if k>=o else '#FF0000'
    ax.vlines(i,l,h,color=color,linewidth=1)
    ax.add_patch(Rectangle((i-.32,min(o,k)),.64,max(abs(k-o),1e-8),color=color))
    vol.bar(i,c['volume'],color=color,width=.65)
for key,label,color,style in [('wma12High','WMA12 H','#000000','--'),('wma12','WMA12 C','#000000','-'),('wma12Low','WMA12 L','#000000',':'),('wma144','WMA144','#00FFFF','-'),('ema21','EMA21','#00FF00','-'),('ema50','EMA50','#008000','-'),('ema200','EMA200','#FF00FF','-'),('dailyVwap','VWAP','#6A6AFF','-')]:
    values=chart['series'][key]
    ax.plot(values,color=color,linestyle=style,linewidth=3*72/130,label=f'{label} {values[-1]:.2f}' if values[-1] is not None else label)
if s['orb']:
    for k,color in [('high','#f97316'),('mid','#eab308'),('low','#ec4899')]:
        ax.axhline(s['orb'][k],color=color,linestyle='--',label=f"ORB {k} {s['orb'][k]:.2f}")
vol.plot(chart['series']['volSma20'],color='#555555',label='SMA20')
vol.legend(loc='upper left'); ax.legend(ncol=2,fontsize=8);ax.autoscale_view()
for a in (ax,vol):
    a.yaxis.tick_right();a.grid(alpha=.15)
tz=timezone(timedelta(hours=5,minutes=30))
ticks=list(range(0,len(rows),12))
vol.set_xticks(ticks,[datetime.fromtimestamp(rows[i]['ts']/1000,tz).strftime('%d/%m %H:%M') for i in ticks],fontsize=8)
vol.set_xlabel('Candle open time IST')
ax.set_title(s['market']+' '+s['tf']+' | '+chart['type']+' | Research only')
fig.tight_layout();fig.savefig(sys.argv[2]);plt.close(fig)
