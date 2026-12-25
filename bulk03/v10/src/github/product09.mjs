import {MARKETS} from '../core/constants.mjs';

// Public data only. An integer order-size type does not establish a product's minimum order.
export function product09(market,p){
 const n=x=>typeof x==='number'||typeof x==='string'&&/^\d+(\.\d+)?$/.test(x)?Number(x):NaN;
 const reject=detail=>({ok:false,market,reason:'INVALID_PRODUCT_DATA',detail});
 if(!MARKETS.includes(market)||p?.symbol!==market||p.contract_type!=='perpetual_futures'||
    p.state!=='live'||p.trading_status!=='operational'||p.notional_type!=='vanilla'||p.is_quanto!==false||
    p.product_specs?.only_reduce_only_orders_allowed!==false||p.underlying_asset?.symbol!==market.slice(0,-3)||
    p.contract_unit_currency!==p.underlying_asset.symbol||p.quoting_asset?.symbol!=='USD'||p.settling_asset?.symbol!=='USD')
  return reject('UNSUPPORTED_OR_INACTIVE_PRODUCT');
 const value=n(p.contract_value),tick=n(p.tick_size),fee=n(p.taker_commission_rate),maker=n(p.maker_commission_rate);
 const initial=n(p.initial_margin)/100,maintenance=n(p.maintenance_margin)/100;
 const leverage=n(p.default_leverage),limit=n(p.position_size_limit),notional=n(p.position_notional_limit);
 const tier=n(p.max_leverage_notional),interval=n(p.product_specs.rate_exchange_interval),annual=n(p.annualized_funding);
 if(![value,tick,fee,initial,maintenance,leverage,limit,notional,tier,interval].every(v=>Number.isFinite(v)&&v>0)||
    !Number.isFinite(maker)||maker<0||maker>=1||fee>=1||!Number.isFinite(annual)||annual<0||
    maintenance>=initial||initial>1||leverage<1||initial*leverage>1.000001||!Number.isSafeInteger(limit)||
    86400%interval!==0)return reject('INVALID_MARGIN_FEE_OR_CONTRACT');
 const lotSize=n(p.lot_size??p.quantity_step),minimum=n(p.minimum_order_size??p.min_order_size);
 const precision=n(p.quantity_precision??0); // Delta v2 derivatives size is integer contracts.
 if(!Number.isSafeInteger(lotSize)||lotSize<1||!Number.isSafeInteger(minimum)||minimum<1||
    minimum%lotSize||minimum>limit||precision!==0)return reject('MISSING_OR_INVALID_LOT_OR_MINIMUM');
 return {ok:true,market,unit:p.contract_unit_currency,contractSizeUsd:value,tickSize:tick,lotSize,minimum,
  quantityPrecision:precision,positionLimit:limit,notionalLimit:Math.min(tier,notional),
  marginRate:Math.max(.05,initial,1/leverage),maximumLeverage:1/initial,feeRate:fee,makerRate:maker,
  slippagePct:.0002,fundingIntervalSeconds:interval,fundingRatePer8h:annual/100/365/3};
}
export async function loadProduct09(market,fetchFn=fetch){
 try{
  if(!MARKETS.includes(market))throw Error();
  const r=await fetchFn('https://api.india.delta.exchange/v2/products/'+market,
   // workerd supports manual redirects. The status check rejects redirect responses.
   {redirect:'manual',signal:AbortSignal.timeout(8000),headers:{Accept:'application/json'}});
  if(!r.ok)throw Error();
  const body=await r.json();
  return product09(market,body.success===true?body.result:null);
 }catch{return {ok:false,market,reason:'INVALID_PRODUCT_DATA',detail:'PRODUCT_UNAVAILABLE'}}
}
