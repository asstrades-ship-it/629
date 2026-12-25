// Offline test data only. Quantity constraints here are test inputs, not live exchange rules.
export function productFixture(market){
 const [value,tick,fee]={
  BTCUSD:[.001,.5,.0005],ETHUSD:[.01,.05,.0005],SOLUSD:[1,.0001,.0005],XRPUSD:[1,.0001,.0005],
  XAUTUSD:[.001,.01,.0001],SLVONUSD:[.1,.01,.0001],OILUSD:[.1,.01,.0002]
 }[market];
 const unit=market.slice(0,-3);
 return {symbol:market,underlying_asset:{symbol:unit},contract_unit_currency:unit,contract_type:'perpetual_futures',
  settling_asset:{symbol:'USD'},quoting_asset:{symbol:'USD'},state:'live',trading_status:'operational',is_quanto:false,
  notional_type:'vanilla',product_specs:{only_reduce_only_orders_allowed:false,rate_exchange_interval:market==='XAUTUSD'?14400:28800},
  contract_value:value,tick_size:tick,taker_commission_rate:fee,maker_commission_rate:0,
  initial_margin:1,maintenance_margin:.5,default_leverage:50,position_size_limit:200000,position_notional_limit:500000,
  max_leverage_notional:40000,annualized_funding:10.95,lot_size:1,minimum_order_size:1,quantity_precision:0};
}
